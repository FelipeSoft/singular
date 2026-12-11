import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import { getRequestContext } from '../../../shared/http/request-context';
import { parsePagination } from '../../../shared/http/pagination';
import { HttpProblemError } from '../../../shared/http/problem';
import { createAuthenticator, type AccessTokenVerification } from '../../../shared/http/auth';
import type { LessonsQueryFacade } from '../facades/lessons-query-facade';
import type {
  AttachLessonMaterialUseCase,
  CancelLessonUseCase,
  GetLessonDetailsUseCase,
  ListLessonsUseCase,
  MarkLessonAsTaughtUseCase,
  RemoveLessonMaterialUseCase,
  RemoveLessonUseCase,
  ScheduleLessonUseCase,
  UpdateLessonUseCase,
} from '../models/services';
import {
  toLessonDetailsResponse,
  toLessonListResponse,
  toLessonResponse,
} from '../views/lessons-views';
import {
  attachLessonMaterialSchema,
  cancelLessonSchema,
  getLessonDetailsSchema,
  lessonIdParams,
  listLessonsSchema,
  markLessonAsTaughtSchema,
  removeLessonMaterialSchema,
  removeLessonSchema,
  scheduleLessonSchema,
  updateLessonSchema,
} from './lessons-schemas';

export interface LessonsControllerDeps {
  tokenVerifier: AccessTokenVerification;
  cookieName: string;
  scheduleLesson: ScheduleLessonUseCase;
  updateLesson: UpdateLessonUseCase;
  attachLessonMaterial: AttachLessonMaterialUseCase;
  removeLessonMaterial: RemoveLessonMaterialUseCase;
  markLessonAsTaught: MarkLessonAsTaughtUseCase;
  cancelLesson: CancelLessonUseCase;
  removeLesson: RemoveLessonUseCase;
  getLessonDetails: GetLessonDetailsUseCase;
  listLessons: ListLessonsUseCase;
  lessonsQueryFacade: Pick<LessonsQueryFacade, 'findLessonById'>;
}

function readIdempotencyKey(request: FastifyRequest): string {
  const raw = request.headers['x-idempotency-key'];
  const key = Array.isArray(raw) ? raw[0] : raw;
  if (!key || key.trim().length === 0) {
    throw HttpProblemError.validation(
      [{ field: 'X-Idempotency-Key', message: 'X-Idempotency-Key header is required' }],
      'Missing X-Idempotency-Key header.',
    );
  }
  return key.trim();
}

function currentIsoDate(): string {
  return new Date().toISOString().slice(0, 10);
}

export function registerLessonsRoutes(app: FastifyInstance, deps: LessonsControllerDeps): void {
  const verifySession = createAuthenticator(deps.tokenVerifier, deps.cookieName);
  const authenticate = async (request: FastifyRequest): Promise<void> => {
    if (!request.auth) await verifySession(request);
  };

  // POST /lessons
  app.post('/lessons', { schema: scheduleLessonSchema, onRequest: [authenticate] }, async (request, reply: FastifyReply) => {
    const ctx = getRequestContext(request);
    const idempotencyKey = readIdempotencyKey(request);
    const body = request.body as {
      classroomGroupId: string;
      subjectId: string;
      memberId: string;
      content: string;
      scheduledFor: string;
      startTime: string;
      endTime: string;
      lessonDurationMinutes: number;
      room?: string | null;
    };

    const result = await deps.scheduleLesson.execute({
      idempotencyKey,
      actorUserId: ctx.actor.userId,
      actorRole: ctx.actor.role,
      actorMemberId: ctx.actor.memberId,
      correlationId: ctx.correlationId,
      classroomGroupId: body.classroomGroupId,
      subjectId: body.subjectId,
      memberId: body.memberId,
      content: body.content,
      scheduledFor: body.scheduledFor,
      startTime: body.startTime,
      endTime: body.endTime,
      lessonDurationMinutes: body.lessonDurationMinutes,
      ...(body.room !== undefined && { room: body.room }),
    });

    const created = await deps.lessonsQueryFacade.findLessonById(result.lessonId);
    if (!created) {
      return reply.status(201).send({
        lessonId: result.lessonId,
        status: result.status,
      });
    }
    return reply.status(201).send(toLessonResponse(created));
  });

  // PATCH /lessons/:lessonId
  app.patch(
    '/lessons/:lessonId',
    { schema: updateLessonSchema, onRequest: [authenticate] },
    async (request, reply: FastifyReply) => {
      const ctx = getRequestContext(request);
      const idempotencyKey = readIdempotencyKey(request);
      const params = request.params as { lessonId: string };
      const body = request.body as {
        content?: string;
        scheduledFor?: string;
        startTime?: string;
        endTime?: string;
        lessonDurationMinutes?: number;
        room?: string | null;
      };

      await deps.updateLesson.execute({
        idempotencyKey,
        lessonId: params.lessonId,
        actorUserId: ctx.actor.userId,
        actorRole: ctx.actor.role,
        actorMemberId: ctx.actor.memberId,
        correlationId: ctx.correlationId,
        ...(body.content !== undefined && { content: body.content }),
        ...(body.scheduledFor !== undefined && { scheduledFor: body.scheduledFor }),
        ...(body.startTime !== undefined && { startTime: body.startTime }),
        ...(body.endTime !== undefined && { endTime: body.endTime }),
        ...(body.lessonDurationMinutes !== undefined && {
          lessonDurationMinutes: body.lessonDurationMinutes,
        }),
        ...(body.room !== undefined && { room: body.room }),
      });

      const updated = await deps.lessonsQueryFacade.findLessonById(params.lessonId);
      if (!updated) {
        return reply.status(200).send({ lessonId: params.lessonId });
      }
      return reply.status(200).send(toLessonResponse(updated));
    },
  );

  // POST /lessons/:lessonId/materials
  app.post(
    '/lessons/:lessonId/materials',
    { schema: attachLessonMaterialSchema, onRequest: [authenticate] },
    async (request, reply: FastifyReply) => {
      const ctx = getRequestContext(request);
      const idempotencyKey = readIdempotencyKey(request);
      const params = request.params as { lessonId: string };
      const body = request.body as { fileId: string };

      const result = await deps.attachLessonMaterial.execute({
        idempotencyKey,
        lessonId: params.lessonId,
        fileId: body.fileId,
        actorUserId: ctx.actor.userId,
        actorRole: ctx.actor.role,
        actorMemberId: ctx.actor.memberId,
        correlationId: ctx.correlationId,
      });

      return reply.status(200).send(result);
    },
  );

  // DELETE /lessons/:lessonId/materials/:fileId
  app.delete(
    '/lessons/:lessonId/materials/:fileId',
    { schema: removeLessonMaterialSchema, onRequest: [authenticate] },
    async (request, reply: FastifyReply) => {
      const ctx = getRequestContext(request);
      const idempotencyKey = readIdempotencyKey(request);
      const params = request.params as { lessonId: string; fileId: string };

      const result = await deps.removeLessonMaterial.execute({
        idempotencyKey,
        lessonId: params.lessonId,
        fileId: params.fileId,
        actorUserId: ctx.actor.userId,
        actorRole: ctx.actor.role,
        actorMemberId: ctx.actor.memberId,
        correlationId: ctx.correlationId,
      });

      return reply.status(200).send(result);
    },
  );

  // POST /lessons/:lessonId/teach
  app.post(
    '/lessons/:lessonId/teach',
    { schema: markLessonAsTaughtSchema, onRequest: [authenticate] },
    async (request, reply: FastifyReply) => {
      const ctx = getRequestContext(request);
      const idempotencyKey = readIdempotencyKey(request);
      const params = request.params as { lessonId: string };
      const body = request.body as { content: string };

      const result = await deps.markLessonAsTaught.execute({
        idempotencyKey,
        lessonId: params.lessonId,
        content: body.content,
        referenceDate: currentIsoDate(),
        actorUserId: ctx.actor.userId,
        actorRole: ctx.actor.role,
        actorMemberId: ctx.actor.memberId,
        correlationId: ctx.correlationId,
      });

      const taught = await deps.lessonsQueryFacade.findLessonById(params.lessonId);
      if (!taught) {
        return reply.status(200).send({
          lessonId: result.lessonId,
          status: result.status,
          attendanceSheetCount: result.attendanceSheetCount,
        });
      }
      return reply.status(200).send({
        ...toLessonResponse(taught),
        attendanceSheetCount: result.attendanceSheetCount,
      });
    },
  );

  // POST /lessons/:lessonId/cancel
  app.post(
    '/lessons/:lessonId/cancel',
    { schema: cancelLessonSchema, onRequest: [authenticate] },
    async (request, reply: FastifyReply) => {
      const ctx = getRequestContext(request);
      const idempotencyKey = readIdempotencyKey(request);
      const params = request.params as { lessonId: string };
      const body = (request.body ?? {}) as { reason?: string | null };

      const result = await deps.cancelLesson.execute({
        idempotencyKey,
        lessonId: params.lessonId,
        ...(body.reason !== undefined && { reason: body.reason }),
        referenceDate: currentIsoDate(),
        actorUserId: ctx.actor.userId,
        actorRole: ctx.actor.role,
        actorMemberId: ctx.actor.memberId,
        correlationId: ctx.correlationId,
      });

      const canceled = await deps.lessonsQueryFacade.findLessonById(params.lessonId);
      if (!canceled) {
        return reply.status(200).send({
          lessonId: result.lessonId,
          status: result.status,
          reason: result.reason,
        });
      }
      return reply.status(200).send({
        ...toLessonResponse(canceled),
        reason: result.reason,
      });
    },
  );

  // GET /lessons/:lessonId
  app.get(
    '/lessons/:lessonId',
    { schema: getLessonDetailsSchema, onRequest: [authenticate] },
    async (request, reply: FastifyReply) => {
      const ctx = getRequestContext(request);
      const params = request.params as { lessonId: string };

      const details = await deps.getLessonDetails.execute({
        lessonId: params.lessonId,
        actorUserId: ctx.actor.userId,
        actorRole: ctx.actor.role,
        actorMemberId: ctx.actor.memberId,
        correlationId: ctx.correlationId,
      });

      return reply.status(200).send(toLessonDetailsResponse(details.lesson, details.materials));
    },
  );

  // GET /lessons
  app.get('/lessons', { schema: listLessonsSchema, onRequest: [authenticate] }, async (request, reply: FastifyReply) => {
    const ctx = getRequestContext(request);
    const query = request.query as {
      page?: string;
      limit?: string;
      classroomGroupId?: string;
      subjectId?: string;
      memberId?: string;
      status?: 'SCHEDULED' | 'TAUGHT' | 'CANCELED';
      startDate?: string;
      endDate?: string;
    };
    const pagination = parsePagination(query);

    const result = await deps.listLessons.execute({
      actorUserId: ctx.actor.userId,
      actorRole: ctx.actor.role,
      actorMemberId: ctx.actor.memberId,
      correlationId: ctx.correlationId,
      ...(query.classroomGroupId !== undefined && { classroomGroupId: query.classroomGroupId }),
      ...(query.subjectId !== undefined && { subjectId: query.subjectId }),
      ...(query.memberId !== undefined && { memberId: query.memberId }),
      ...(query.status !== undefined && { status: query.status }),
      ...(query.startDate !== undefined && { startDate: query.startDate }),
      ...(query.endDate !== undefined && { endDate: query.endDate }),
      page: pagination.page,
      limit: pagination.limit,
    });

    return reply
      .status(200)
      .send(toLessonListResponse(result.items, pagination.page, pagination.limit, result.totalItems, result.labels));
  });

  // DELETE /lessons/:lessonId
  app.delete(
    '/lessons/:lessonId',
    { schema: removeLessonSchema, onRequest: [authenticate] },
    async (request, reply: FastifyReply) => {
      const ctx = getRequestContext(request);
      const idempotencyKey = readIdempotencyKey(request);
      const params = request.params as { lessonId: string };

      await deps.removeLesson.execute({
        idempotencyKey,
        lessonId: params.lessonId,
        actorUserId: ctx.actor.userId,
        actorRole: ctx.actor.role,
        actorMemberId: ctx.actor.memberId,
        correlationId: ctx.correlationId,
      });

      return reply.status(204).send();
    },
  );

  void lessonIdParams;
}