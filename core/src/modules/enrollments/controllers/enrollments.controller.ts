import type { FastifyInstance, FastifyRequest, FastifySchema } from 'fastify';
import { createAuthenticator, requireRoles, type AccessTokenVerification } from '../../../shared/http/auth';
import { requireIdempotencyKey } from '../../../shared/http/idempotency';
import { parsePagination, QUERY_DETAILS } from '../../../shared/http/pagination';
import { HttpProblemError } from '../../../shared/http/problem';
import type {
  ActivateEnrollmentService, ApproveEnrollmentLockRequestService, CancelEnrollmentLockRequestService, CancelEnrollmentService,
  ConcludeEnrollmentService, CreateEnrollmentInput, CreateEnrollmentService, ListEnrollmentsService, LockEnrollmentService,
  ReactivateEnrollmentService, RejectEnrollmentLockRequestService, RequestEnrollmentLockService, UpdateEnrollmentSubjectsService,
} from '../models/services';
import type { EnrollmentStatus } from '../models/domain/enrollment-status';
import type { EnrollmentLockRequestStatus } from '../models/domain/enrollment-lock-request-status';
import { toCreatedEnrollmentResponse, toEnrollmentListResponse, toEnrollmentLockRequestResponse } from '../views/enrollments-views';
import {
  approveLockSchema, cancelEnrollmentSchema, concludeEnrollmentSchema, createEnrollmentSchema, enrollmentParams, listEnrollmentsSchema,
  lockEnrollmentSchema, maxSortKey, rejectLockSchema, requestLockSchema, updateSubjectsSchema,
} from './enrollments-schemas';

type Executable<T> = Pick<T, 'execute' & keyof T>;
interface EnrollmentParams { enrollmentId: string }
interface EnrollmentQuery {
  page?: string;
  limit?: string;
  studentId?: string;
  classroomGroupId?: string;
  status?: EnrollmentStatus;
  sortKey?: string;
  lockRequestStatus?: EnrollmentLockRequestStatus;
}
type CreateBody = Omit<CreateEnrollmentInput, 'actorId' | 'correlationId' | 'idempotencyKey'>;

export interface EnrollmentsControllerDeps {
  tokenVerifier: AccessTokenVerification;
  cookieName: string;
  createEnrollment: Executable<CreateEnrollmentService>;
  activateEnrollment: Executable<ActivateEnrollmentService>;
  updateSubjects: Executable<UpdateEnrollmentSubjectsService>;
  lockEnrollment: Executable<LockEnrollmentService>;
  reactivateEnrollment: Executable<ReactivateEnrollmentService>;
  cancelEnrollment: Executable<CancelEnrollmentService>;
  concludeEnrollment: Executable<ConcludeEnrollmentService>;
  listEnrollments: Executable<ListEnrollmentsService>;
  requestLock: Executable<RequestEnrollmentLockService>;
  cancelLockRequest: Executable<CancelEnrollmentLockRequestService>;
  approveLockRequest: Executable<ApproveEnrollmentLockRequestService>;
  rejectLockRequest: Executable<RejectEnrollmentLockRequestService>;
}

const prefix = '/api/v1/enrollments';
const item = `${prefix}/:enrollmentId`;
const staff = ['ADMINISTRATIVE_STAFF', 'COORDINATOR'] as const;
const coordinator = ['COORDINATOR'] as const;
const student = ['STUDENT'] as const;
const readers = ['STUDENT', 'TEACHER', ...staff] as const;
const forbidden = 'You do not have permission to perform this enrollment operation.';

function principal(request: FastifyRequest) {
  const auth = request.auth!;
  return { actorUserId: auth.userId, actorRole: auth.role, actorMemberId: auth.memberId?.toLowerCase() ?? null, correlationId: request.id };
}

function command(request: FastifyRequest<{ Params: EnrollmentParams }>) {
  const actor = principal(request);
  return { ...actor, actorId: actor.actorMemberId ?? actor.actorUserId, enrollmentId: request.params.enrollmentId.toLowerCase(),
    idempotencyKey: request.idempotencyKey! };
}

async function defaultOptionalBody(request: FastifyRequest) {
  if (request.body === undefined) request.body = {};
}

function parseSortKey(raw: string | undefined): number | undefined {
  if (raw === undefined) return undefined;
  const value = Number(raw);
  if (!/^[0-9]+$/.test(raw) || value < 1 || value > maxSortKey) {
    throw HttpProblemError.validation([{ field: 'sortKey', message: 'Sort key must be a positive integer' }], QUERY_DETAILS);
  }
  return value;
}

export function registerEnrollmentsRoutes(app: FastifyInstance, deps: EnrollmentsControllerDeps): void {
  const authenticate = createAuthenticator(deps.tokenVerifier, deps.cookieName);
  const write = (roles: readonly string[], schema: FastifySchema, optionalBody = false) => ({
    schema, onRequest: [authenticate, requireRoles(roles, forbidden)],
    preValidation: optionalBody ? [requireIdempotencyKey, defaultOptionalBody] : [requireIdempotencyKey],
  });

  app.post<{ Body: CreateBody }>(prefix, write(staff, createEnrollmentSchema), async (request, reply) => {
    const actor = principal(request);
    const data = request.body;
    const output = await deps.createEnrollment.execute({
      studentId: data.studentId.toLowerCase(), courseId: data.courseId.toLowerCase(), classroomGroupId: data.classroomGroupId.toLowerCase(),
      sortKey: data.sortKey, subjectIds: data.subjectIds.map((id) => id.toLowerCase()), actorId: actor.actorMemberId ?? actor.actorUserId,
      idempotencyKey: request.idempotencyKey!, correlationId: actor.correlationId,
    });
    return reply.code(201).send(toCreatedEnrollmentResponse(output));
  });

  app.get<{ Querystring: EnrollmentQuery }>(prefix,
    { schema: listEnrollmentsSchema, onRequest: [authenticate, requireRoles(readers, forbidden)] }, async (request) => {
      const query = request.query;
      const studentId = query.studentId?.toLowerCase();
      const classroomGroupId = query.classroomGroupId?.toLowerCase();
      const sortKey = parseSortKey(query.sortKey);
      const output = await deps.listEnrollments.execute({
        ...principal(request), ...parsePagination(query),
        ...(studentId === undefined ? {} : { studentId }),
        ...(classroomGroupId === undefined ? {} : { classroomGroupId }),
        ...(query.status === undefined ? {} : { status: query.status }),
        ...(query.lockRequestStatus === undefined ? {} : { lockRequestStatus: query.lockRequestStatus }),
        ...(sortKey === undefined ? {} : { sortKey }),
      });
      return toEnrollmentListResponse(output);
    });

  app.patch<{ Params: EnrollmentParams }>(`${item}/activate`, write(staff, { params: enrollmentParams }), async (request, reply) => {
    await deps.activateEnrollment.execute(command(request));
    return reply.code(204).send();
  });
  app.put<{ Params: EnrollmentParams; Body: { subjectIds: string[] } }>(`${item}/subjects`, write(staff, updateSubjectsSchema), async (request, reply) => {
    await deps.updateSubjects.execute({ ...command(request), subjectIds: request.body.subjectIds.map((id) => id.toLowerCase()) });
    return reply.code(204).send();
  });
  app.patch<{ Params: EnrollmentParams; Body: { reason?: string | null } }>(`${item}/lock`, write(staff, lockEnrollmentSchema, true), async (request, reply) => {
    await deps.lockEnrollment.execute({ ...command(request), reason: request.body.reason ?? null });
    return reply.code(204).send();
  });
  app.patch<{ Params: EnrollmentParams }>(`${item}/reactivate`, write(staff, { params: enrollmentParams }), async (request, reply) => {
    await deps.reactivateEnrollment.execute(command(request));
    return reply.code(204).send();
  });
  app.patch<{ Params: EnrollmentParams; Body: { reason: string } }>(`${item}/cancel`, write(coordinator, cancelEnrollmentSchema), async (request, reply) => {
    await deps.cancelEnrollment.execute({ ...command(request), reason: request.body.reason });
    return reply.code(204).send();
  });
  app.patch<{ Params: EnrollmentParams; Body: { outcome: 'COMPLETED' | 'FAILED' } }>(`${item}/conclude`,
    write(coordinator, concludeEnrollmentSchema), async (request, reply) => {
      await deps.concludeEnrollment.execute({ ...command(request), outcome: request.body.outcome });
      return reply.code(204).send();
    });

  app.post<{ Params: EnrollmentParams; Body: { reason: string } }>(`${item}/lock-request`, write(student, requestLockSchema), async (request) => {
    return toEnrollmentLockRequestResponse(await deps.requestLock.execute({ ...command(request), reason: request.body.reason }));
  });
  app.patch<{ Params: EnrollmentParams }>(`${item}/lock-request/cancel`, write(student, { params: enrollmentParams }), async (request) => {
    return toEnrollmentLockRequestResponse(await deps.cancelLockRequest.execute(command(request)));
  });
  app.patch<{ Params: EnrollmentParams; Body: { response?: string | null } }>(`${item}/lock-request/approve`,
    write(staff, approveLockSchema, true), async (request) => {
      return toEnrollmentLockRequestResponse(await deps.approveLockRequest.execute({ ...command(request), response: request.body.response ?? null }));
    });
  app.patch<{ Params: EnrollmentParams; Body: { response: string } }>(`${item}/lock-request/reject`, write(staff, rejectLockSchema), async (request) => {
    return toEnrollmentLockRequestResponse(await deps.rejectLockRequest.execute({ ...command(request), response: request.body.response }));
  });
}
