import { randomUUID } from 'node:crypto';
import { FastifyInstance, FastifyPluginAsync, FastifyRequest } from 'fastify';
import { requireRoles } from '../../../shared/http/auth.js';
import { requireIdempotencyKey } from '../../../shared/http/idempotency.js';
import { parsePagination } from '../../../shared/http/pagination.js';
import { HttpProblemError } from '../../../shared/http/problem.js';
import { AbsenceJustificationStatus } from '../models/domain/absence-justification.js';
import { AttendanceStatus } from '../models/domain/attendance.js';
import {
  ApproveAbsenceJustificationService,
  GetAbsenceJustificationFileService,
  GetStudentAttendanceSummaryService,
  ListAbsenceJustificationsService,
  RecordAttendanceItemInput,
  RecordAttendanceService,
  RectifiedAttendanceStatus,
  RejectAbsenceJustificationService,
  RequestAbsenceJustificationService,
  UpdateAttendanceService,
} from '../models/services/index.js';
import {
  presentAbsenceJustificationsPage,
  presentCreatedAbsenceJustification,
  presentStudentAttendanceSummary,
} from '../views/attendance-tracking-views.js';
import {
  absenceJustificationIdParamsSchema,
  approveAbsenceJustificationBodySchema,
  attendanceIdParamsSchema,
  lessonIdParamsSchema,
  listAbsenceJustificationsQuerySchema,
  listAttendancesQuerySchema,
  recordAttendanceBodySchema,
  rejectAbsenceJustificationBodySchema,
  requestAbsenceJustificationBodySchema,
  updateAttendanceBodySchema,
} from './attendance-tracking-schemas.js';

declare module 'fastify' {
  interface FastifyRequest {
    correlationId: string;
  }
}

export interface AttendanceTrackingControllerDeps {
  authenticate: (request: FastifyRequest) => Promise<void>;
  recordAttendanceService: RecordAttendanceService;
  updateAttendanceService: UpdateAttendanceService;
  requestAbsenceJustificationService: RequestAbsenceJustificationService;
  approveAbsenceJustificationService: ApproveAbsenceJustificationService;
  rejectAbsenceJustificationService: RejectAbsenceJustificationService;
  getStudentAttendanceSummaryService: GetStudentAttendanceSummaryService;
  listAbsenceJustificationsService: ListAbsenceJustificationsService;
  /** Comprovante da justificativa; ausente, a rota não é registrada. */
  getAbsenceJustificationFileService?: GetAbsenceJustificationFileService;
  now?: () => Date;
}

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function getCorrelationId(request: FastifyRequest): string {
  if (typeof request.correlationId === 'string' && UUID_REGEX.test(request.correlationId)) {
    return request.correlationId;
  }
  if (typeof request.id === 'string' && UUID_REGEX.test(request.id)) {
    return request.id;
  }
  return randomUUID();
}

function parseQueryPaginationOrThrow(query: { page?: string; limit?: string }) {
  try {
    return parsePagination(query);
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Invalid pagination parameters';
    const field = message.toLowerCase().startsWith('limit') ? 'limit' : 'page';
    throw new HttpProblemError(
      400,
      'VALIDATION_ERROR',
      'Validation failed',
      'One or more query parameters failed validation.',
      [{ field, message }],
    );
  }
}

export function createAttendanceTrackingController(
  deps: AttendanceTrackingControllerDeps,
): FastifyPluginAsync {
  const getNow = deps.now ?? (() => new Date());
  const authPreHandler = [deps.authenticate];

  return async function attendanceTrackingRoutes(fastify: FastifyInstance): Promise<void> {
    // 1. Registrar Frequência da Aula (Chamada)
    fastify.post<{
      Params: { lessonId: string };
      Body: { records: RecordAttendanceItemInput[] };
    }>(
      '/api/v1/lessons/:lessonId/attendances',
      {
        preHandler: [
          ...authPreHandler,
          requireRoles(
            ['TEACHER', 'ADMINISTRATIVE_STAFF', 'COORDINATOR'],
            'You do not have permission to record lesson attendances.',
          ),
          requireIdempotencyKey,
        ],
        schema: {
          params: lessonIdParamsSchema,
          body: recordAttendanceBodySchema,
        },
      },
      async (request, reply) => {
        const auth = request.auth!;
        await deps.recordAttendanceService.execute({
          idempotencyKey: request.idempotencyKey!,
          lessonId: request.params.lessonId,
          records: request.body.records,
          referenceDate: getNow(),
          actorUserId: auth.userId,
          actorRole: auth.role as 'TEACHER' | 'ADMINISTRATIVE_STAFF' | 'COORDINATOR',
          actorMemberId: auth.memberId,
          correlationId: getCorrelationId(request),
        });

        return reply.status(204).send();
      },
    );

    // 2. Retificar Registro de Frequência
    fastify.patch<{
      Params: { attendanceId: string };
      Body: {
        status: RectifiedAttendanceStatus;
        reason: string;
        specialAuthorization?: boolean;
      };
    }>(
      '/api/v1/attendances/:attendanceId',
      {
        preHandler: [
          ...authPreHandler,
          requireRoles(
            ['TEACHER', 'COORDINATOR'],
            'You do not have permission to update attendance records.',
          ),
          requireIdempotencyKey,
        ],
        schema: {
          params: attendanceIdParamsSchema,
          body: updateAttendanceBodySchema,
        },
      },
      async (request, reply) => {
        const auth = request.auth!;
        await deps.updateAttendanceService.execute({
          idempotencyKey: request.idempotencyKey!,
          attendanceId: request.params.attendanceId,
          newStatus: request.body.status,
          reason: request.body.reason,
          ...(request.body.specialAuthorization !== undefined
            ? { specialAuthorization: request.body.specialAuthorization }
            : {}),
          referenceDate: getNow(),
          actorUserId: auth.userId,
          actorRole: auth.role as 'TEACHER' | 'COORDINATOR',
          actorMemberId: auth.memberId,
          correlationId: getCorrelationId(request),
        });

        return reply.status(204).send();
      },
    );

    // 3. Solicitar Justificativa de Falta
    fastify.post<{
      Params: { attendanceId: string };
      Body: { reason: string; fileId?: string | null };
    }>(
      '/api/v1/attendances/:attendanceId/justifications',
      {
        preHandler: [
          ...authPreHandler,
          requireRoles(
            ['STUDENT', 'ADMINISTRATIVE_STAFF', 'COORDINATOR'],
            'You do not have permission to request absence justifications.',
          ),
          requireIdempotencyKey,
        ],
        schema: {
          params: attendanceIdParamsSchema,
          body: requestAbsenceJustificationBodySchema,
        },
      },
      async (request, reply) => {
        const auth = request.auth!;
        const created = await deps.requestAbsenceJustificationService.execute({
          idempotencyKey: request.idempotencyKey!,
          attendanceId: request.params.attendanceId,
          reason: request.body.reason,
          fileId: request.body.fileId ?? null,
          referenceDate: getNow(),
          actorUserId: auth.userId,
          actorRole: auth.role as 'STUDENT' | 'ADMINISTRATIVE_STAFF' | 'COORDINATOR',
          actorMemberId: auth.memberId,
          correlationId: getCorrelationId(request),
        });

        return reply.status(201).send(presentCreatedAbsenceJustification(created));
      },
    );

    // 4. Aprovar Justificativa de Falta
    fastify.patch<{
      Params: { absenceJustificationId: string };
      Body: { response?: string | null };
    }>(
      '/api/v1/absence-justifications/:absenceJustificationId/approve',
      {
        preHandler: [
          ...authPreHandler,
          requireRoles(
            ['ADMINISTRATIVE_STAFF', 'COORDINATOR'],
            'You do not have permission to approve absence justifications.',
          ),
          requireIdempotencyKey,
        ],
        schema: {
          params: absenceJustificationIdParamsSchema,
          body: approveAbsenceJustificationBodySchema,
        },
      },
      async (request, reply) => {
        const auth = request.auth!;
        await deps.approveAbsenceJustificationService.execute({
          idempotencyKey: request.idempotencyKey!,
          absenceJustificationId: request.params.absenceJustificationId,
          response: request.body.response ?? null,
          referenceDate: getNow(),
          actorUserId: auth.userId,
          correlationId: getCorrelationId(request),
        });

        return reply.status(204).send();
      },
    );

    // 4b. Abrir comprovante da justificativa (URL assinada de curta duração)
    const fileService = deps.getAbsenceJustificationFileService;
    if (fileService) {
      fastify.get<{ Params: { absenceJustificationId: string } }>(
        '/api/v1/absence-justifications/:absenceJustificationId/file',
        {
          preHandler: [
            ...authPreHandler,
            requireRoles(
              ['STUDENT', 'ADMINISTRATIVE_STAFF', 'COORDINATOR'],
              'You do not have permission to view justification files.',
            ),
          ],
          schema: { params: absenceJustificationIdParamsSchema },
        },
        async (request, reply) => {
          const auth = request.auth!;
          const file = await fileService.execute({
            absenceJustificationId: request.params.absenceJustificationId,
            actorRole: auth.role,
            actorMemberId: auth.memberId,
            correlationId: getCorrelationId(request),
          });
          return reply.status(200).send({ ...file, expiresAt: file.expiresAt.toISOString() });
        },
      );
    }

    // 5. Reprovar Justificativa de Falta
    fastify.patch<{
      Params: { absenceJustificationId: string };
      Body: { response: string };
    }>(
      '/api/v1/absence-justifications/:absenceJustificationId/reject',
      {
        preHandler: [
          ...authPreHandler,
          requireRoles(
            ['ADMINISTRATIVE_STAFF', 'COORDINATOR'],
            'You do not have permission to reject absence justifications.',
          ),
          requireIdempotencyKey,
        ],
        schema: {
          params: absenceJustificationIdParamsSchema,
          body: rejectAbsenceJustificationBodySchema,
        },
      },
      async (request, reply) => {
        const auth = request.auth!;
        await deps.rejectAbsenceJustificationService.execute({
          idempotencyKey: request.idempotencyKey!,
          absenceJustificationId: request.params.absenceJustificationId,
          response: request.body.response,
          referenceDate: getNow(),
          actorUserId: auth.userId,
          correlationId: getCorrelationId(request),
        });

        return reply.status(204).send();
      },
    );

    // 6. Consultar Frequência e Percentual por Aluno ou Turma
    fastify.get<{
      Querystring: {
        page?: string;
        limit?: string;
        memberId?: string;
        classroomGroupId?: string;
        subjectId?: string;
        lessonId?: string;
        status?: AttendanceStatus;
      };
    }>(
      '/api/v1/attendances',
      {
        preHandler: [
          ...authPreHandler,
          requireRoles(
            ['STUDENT', 'TEACHER', 'ADMINISTRATIVE_STAFF', 'COORDINATOR'],
            'You do not have permission to list attendances.',
          ),
        ],
        schema: {
          querystring: listAttendancesQuerySchema,
        },
      },
      async (request, reply) => {
        const auth = request.auth!;
        const { page, limit } = parseQueryPaginationOrThrow(request.query);

        const result = await deps.getStudentAttendanceSummaryService.execute({
          actorUserId: auth.userId,
          actorRole: auth.role as
            | 'ADMINISTRATIVE_STAFF'
            | 'COORDINATOR'
            | 'STUDENT'
            | 'TEACHER',
          actorMemberId: auth.memberId,
          correlationId: getCorrelationId(request),
          ...(request.query.memberId !== undefined && {
            studentId: request.query.memberId,
          }),
          ...(request.query.classroomGroupId !== undefined && {
            classroomGroupId: request.query.classroomGroupId,
          }),
          ...(request.query.subjectId !== undefined && {
            subjectId: request.query.subjectId,
          }),
          ...(request.query.lessonId !== undefined && {
            lessonId: request.query.lessonId,
          }),
          ...(request.query.status !== undefined && {
            status: request.query.status,
          }),
          page,
          limit,
        });

        return reply.status(200).send(presentStudentAttendanceSummary(result));
      },
    );

    // 7. Consultar Justificativas de Falta (Paginada)
    fastify.get<{
      Querystring: {
        page?: string;
        limit?: string;
        status?: AbsenceJustificationStatus;
        memberId?: string;
        lessonId?: string;
      };
    }>(
      '/api/v1/absence-justifications',
      {
        preHandler: [
          ...authPreHandler,
          requireRoles(
            ['ADMINISTRATIVE_STAFF', 'COORDINATOR', 'STUDENT'],
            'You do not have permission to list absence justifications.',
          ),
        ],
        schema: {
          querystring: listAbsenceJustificationsQuerySchema,
        },
      },
      async (request, reply) => {
        const auth = request.auth!;
        const { page, limit } = parseQueryPaginationOrThrow(request.query);

        const result = await deps.listAbsenceJustificationsService.execute({
          page,
          limit,
          ...(request.query.status !== undefined && {
            status: request.query.status,
          }),
          ...(request.query.memberId !== undefined && {
            memberId: request.query.memberId,
          }),
          ...(request.query.lessonId !== undefined && {
            lessonId: request.query.lessonId,
          }),
          actorUserId: auth.userId,
          actorMemberId: auth.memberId,
          actorRole: auth.role as
            | 'ADMINISTRATIVE_STAFF'
            | 'COORDINATOR'
            | 'STUDENT',
          correlationId: getCorrelationId(request),
        });

        return reply.status(200).send(presentAbsenceJustificationsPage(result));
      },
    );
  };
}