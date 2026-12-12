import cookie from '@fastify/cookie';
import cors from '@fastify/cors';
import Fastify, { type FastifyBaseLogger, type FastifyInstance } from 'fastify';
import type { Logger } from 'pino';
import {
  createAttendanceTrackingController,
  type AttendanceTrackingControllerDeps,
} from './modules/attendance-tracking/controllers/attendance-tracking.controller';
import {
  registerAcademicCatalogRoutes,
  type AcademicCatalogControllerDeps,
} from './modules/academic-catalog/controllers/academic-catalog.controller';
import {
  registerEnrollmentsRoutes,
  type EnrollmentsControllerDeps,
} from './modules/enrollments/controllers/enrollments.controller';
import {
  registerIamRoutes,
  type IamControllerDeps,
} from './modules/identity-access-management/controllers/iam.controller';
import {
  registerLessonsRoutes,
  type LessonsControllerDeps,
} from './modules/lessons/controllers/lessons.controller';
import {
  registerPeopleManagementRoutes,
  type PeopleManagementControllerDeps,
} from './modules/people-management/controllers/people-management.controller';
import { CORRELATION_HEADER, resolveCorrelationId, runWithCorrelationId } from './shared/correlation';
import { installProblemHandlers } from './shared/http/error-handler';
import { registerFileUploadRoutes, type FileUploadControllerDeps } from './shared/storage/file-upload.controller';

export interface AppOptions {
  logger?: Logger;
  iam?: IamControllerDeps;
  people?: PeopleManagementControllerDeps;
  attendanceTracking?: AttendanceTrackingControllerDeps;
  lessons?: LessonsControllerDeps;
  academicCatalog?: AcademicCatalogControllerDeps;
  enrollments?: EnrollmentsControllerDeps;
  fileUploads?: FileUploadControllerDeps;
  corsOrigins?: string[];
  healthCheck?: () => Promise<void>;
  testActorHeaders?: boolean;
}

export type AppDependencies = AppOptions;

export async function buildApp(options: AppOptions): Promise<FastifyInstance> {
  const app = Fastify({
    ...(options.logger
      ? { loggerInstance: options.logger as FastifyBaseLogger }
      : { logger: false }),
    genReqId: (request) =>
      resolveCorrelationId(request.headers[CORRELATION_HEADER]),
    bodyLimit: 64 * 1024,
    ajv: {
      customOptions: {
        allErrors: true,
        removeAdditional: false,
        coerceTypes: false,
        useDefaults: false,
      },
    },
  });

  app.addHook('onRequest', (request, reply, done) => {
    reply.header(CORRELATION_HEADER, request.id);
    runWithCorrelationId(request.id, done);
  });

  app.addHook('preHandler', async (request) => {
    request.log.debug(
      {
        incoming: {
          method: request.method,
          url: request.url,
          headers: request.headers,
        },
        body: request.body,
      },
      'request received',
    );
  });

  if (options.testActorHeaders) {
    app.addHook('onRequest', async (request) => {
      const header = (name: string): string | undefined => {
        const value = request.headers[name];
        return Array.isArray(value) ? value[0] : value;
      };
      const userId = header('x-actor-user-id');
      const role = header('x-actor-role');
      if (userId && role) {
        request.auth = {
          userId,
          role,
          memberId: header('x-actor-member-id') ?? null,
          expiresAt: new Date(Date.now() + 60_000),
        };
      }
    });
  }

  await app.register(cookie);
  await app.register(cors, {
    origin:
      options.corsOrigins && options.corsOrigins.length > 0
        ? options.corsOrigins
        : false,
    credentials: true,
    methods: ['GET', 'POST', 'PATCH', 'PUT', 'DELETE', 'OPTIONS'],
    allowedHeaders: ['Content-Type', 'X-Idempotency-Key', 'X-Correlation-Id'],
    exposedHeaders: ['X-Correlation-Id'],
  });

  installProblemHandlers(app);

  app.get('/health', async (_request, reply) => {
    if (options.healthCheck) await options.healthCheck();
    return reply.status(200).send({ status: 'ok' });
  });

  if (options.iam) registerIamRoutes(app, options.iam);
  if (options.people) registerPeopleManagementRoutes(app, options.people);
  if (options.attendanceTracking) {
    await app.register(createAttendanceTrackingController(options.attendanceTracking));
  }
  if (options.lessons) {
    const lessonsDeps = options.lessons;
    await app.register(async (lessonsApp) => {
      registerLessonsRoutes(lessonsApp, lessonsDeps);
    }, { prefix: '/api/v1' });
  }
  if (options.academicCatalog) {
    registerAcademicCatalogRoutes(app, options.academicCatalog);
  }
  if (options.enrollments) {
    registerEnrollmentsRoutes(app, options.enrollments);
  }
  if (options.fileUploads) {
    const fileUploadDeps = options.fileUploads;
    await app.register(async (filesApp) => {
      registerFileUploadRoutes(filesApp, fileUploadDeps);
    }, { prefix: '/api/v1' });
  }
  return app;
}
