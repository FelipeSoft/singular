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
import { registerIamRoutes, type IamControllerDeps } from './modules/identity-access-management/controllers/iam.controller';
import {
  registerPeopleManagementRoutes,
  type PeopleManagementControllerDeps,
} from './modules/people-management/controllers/people-management.controller';
import { resolveCorrelationId, runWithCorrelationId, CORRELATION_HEADER } from './shared/correlation';
import { installProblemHandlers } from './shared/http/error-handler';

export interface AppOptions {
  logger: Logger;
  iam: IamControllerDeps;
  people: PeopleManagementControllerDeps;
  attendanceTracking: AttendanceTrackingControllerDeps;
  academicCatalog?: AcademicCatalogControllerDeps;
  enrollments?: EnrollmentsControllerDeps;
  corsOrigins?: string[];
  /** Verifica dependências críticas para `GET /health` (ex.: `SELECT 1`). Rejeita se indisponível. */
  healthCheck?: () => Promise<void>;
}

/** Monta a aplicação Fastify (sem `listen`), para uso por `server.ts` e pelos testes HTTP (`app.inject`). */
export async function buildApp(options: AppOptions): Promise<FastifyInstance> {
  const app = Fastify({
    loggerInstance: options.logger as FastifyBaseLogger,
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

  app.addHook("onRequest", (request, reply, done) => {
    reply.header(CORRELATION_HEADER, request.id);
    runWithCorrelationId(request.id, done);
  });

  // Log de depuração do que chegou. Só aparece em LOG_LEVEL=debug; a redaction do Pino mascara segredos (LGPD).
  app.addHook("preHandler", async (request) => {
    request.log.debug(
      {
        incoming: {
          method: request.method,
          url: request.url,
          headers: request.headers,
        },
        body: request.body,
      },
      "request received",
    );
  });

  await app.register(cookie);
  await app.register(cors, {
    origin:
      options.corsOrigins && options.corsOrigins.length > 0
        ? options.corsOrigins
        : false,
    credentials: true,
    methods: ["GET", "POST", "PATCH", "PUT", "DELETE", "OPTIONS"],
    allowedHeaders: ["Content-Type", "X-Idempotency-Key", "X-Correlation-Id"],
    exposedHeaders: ["X-Correlation-Id"],
  });

  installProblemHandlers(app);

  app.get("/health", async (_request, reply) => {
    if (options.healthCheck) await options.healthCheck();
    return reply.status(200).send({ status: "ok" });
  });

  registerIamRoutes(app, options.iam);
  registerPeopleManagementRoutes(app, options.people);
  await app.register(createAttendanceTrackingController(options.attendanceTracking));
  if (options.academicCatalog) {
    registerAcademicCatalogRoutes(app, options.academicCatalog);
  }
  if (options.enrollments) {
    registerEnrollmentsRoutes(app, options.enrollments);
  }
  return app;
}