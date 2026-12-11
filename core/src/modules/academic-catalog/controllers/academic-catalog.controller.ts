import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import { createAuthenticator, requireRoles, type AccessTokenVerification } from '../../../shared/http/auth';
import { requireIdempotencyKey } from '../../../shared/http/idempotency';
import { parsePagination } from '../../../shared/http/pagination';
import { HttpProblemError } from '../../../shared/http/problem';
import type { CourseStatus } from '../models/domain/course';
import type { ClassroomGroupStatus } from '../models/domain/classroom-group';
import { isUserRole, UserRole } from '../../identity-access-management/facades/iam-contract';
import type {
  ActivateCourseUseCase,
  AddCourseSubjectUseCase,
  AssignClassroomTeacherUseCase,
  CancelClassroomGroupUseCase,
  CloseClassroomGroupUseCase,
  CreateClassroomGroupUseCase,
  CreateCourseUseCase,
  GetClassroomGroupUseCase,
  GetCourseUseCase,
  InactivateCourseUseCase,
  ListClassroomGroupsUseCase,
  ListCoursesUseCase,
  OfferClassroomSubjectUseCase,
  RemoveCourseSubjectUseCase,
  StartClassroomClassesUseCase,
  UpdateCourseDetailsUseCase,
  UpdateCourseSubjectPrerequisitesUseCase,
} from '../models/services';
import {
  toClassroomGroupDetailResponse,
  toClassroomGroupListResponse,
  toCourseDetailResponse,
  toCourseListResponse,
  toCourseMatrixResponse,
  toCreatedCourseResponse,
} from '../views/academic-catalog-views';
import {
  addCourseSubjectSchema,
  assignClassroomTeacherSchema,
  classroomGroupLifecycleSchema,
  courseStatusParamsSchema,
  createClassroomGroupSchema,
  createCourseSchema,
  getClassroomGroupSchema,
  getCourseSchema,
  listClassroomGroupsSchema,
  listCoursesSchema,
  offerClassroomSubjectSchema,
  removeCourseSubjectSchema,
  updateCourseDetailsSchema,
  updateCourseSubjectPrerequisitesSchema,
} from './academic-catalog-schemas';

export interface AcademicCatalogControllerDeps {
  createCourse: CreateCourseUseCase;
  updateCourseDetails: UpdateCourseDetailsUseCase;
  activateCourse: ActivateCourseUseCase;
  inactivateCourse: InactivateCourseUseCase;
  addCourseSubject: AddCourseSubjectUseCase;
  updateCourseSubjectPrerequisites: UpdateCourseSubjectPrerequisitesUseCase;
  removeCourseSubject: RemoveCourseSubjectUseCase;
  listCourses: ListCoursesUseCase;
  getCourse: GetCourseUseCase;
  createClassroomGroup: CreateClassroomGroupUseCase;
  offerClassroomSubject: OfferClassroomSubjectUseCase;
  assignClassroomTeacher: AssignClassroomTeacherUseCase;
  startClassroomClasses: StartClassroomClassesUseCase;
  closeClassroomGroup: CloseClassroomGroupUseCase;
  cancelClassroomGroup: CancelClassroomGroupUseCase;
  listClassroomGroups: ListClassroomGroupsUseCase;
  getClassroomGroup: GetClassroomGroupUseCase;
  tokenVerifier: AccessTokenVerification;
  cookieName: string;
}

const MSG_COORDINATOR_ONLY = 'Only coordinators can perform this academic catalog action.';
const MSG_READ = 'You do not have permission to view academic catalog resources.';
const COORDINATORS = [UserRole.COORDINATOR] as const;
const ALL_ROLES = [
  UserRole.STUDENT,
  UserRole.TEACHER,
  UserRole.ADMINISTRATIVE_STAFF,
  UserRole.COORDINATOR,
] as const;

function actor(request: FastifyRequest): { actorUserId: string; actorRole: UserRole } {
  const principal = request.auth;
  if (!principal || !isUserRole(principal.role)) throw HttpProblemError.unauthorized();
  return { actorUserId: principal.userId, actorRole: principal.role };
}

const idempotencyKeyOf = (request: FastifyRequest): string => {
  if (!request.idempotencyKey) throw new Error('idempotencyKey hook not applied');
  return request.idempotencyKey;
};

export function registerAcademicCatalogRoutes(
  app: FastifyInstance,
  deps: AcademicCatalogControllerDeps,
): void {
  const authenticate = createAuthenticator(deps.tokenVerifier, deps.cookieName);

  app.post(
    '/api/v1/courses',
    {
      schema: createCourseSchema,
      onRequest: [authenticate, requireRoles(COORDINATORS, MSG_COORDINATOR_ONLY)],
      preValidation: [requireIdempotencyKey],
    },
    async (request: FastifyRequest, reply: FastifyReply) => {
      const body = request.body as { name: string; description?: string | null };
      const { actorUserId } = actor(request);
      const out = await deps.createCourse.execute({
        idempotencyKey: idempotencyKeyOf(request),
        name: body.name,
        description: body.description ?? null,
        actorUserId,
        correlationId: request.id,
      });
      return reply.status(201).send(toCreatedCourseResponse(out));
    },
  );

  app.put(
    '/api/v1/courses/:courseId',
    {
      schema: updateCourseDetailsSchema,
      onRequest: [authenticate, requireRoles(COORDINATORS, MSG_COORDINATOR_ONLY)],
      preValidation: [requireIdempotencyKey],
    },
    async (request: FastifyRequest, reply: FastifyReply) => {
      const { courseId } = request.params as { courseId: string };
      const body = request.body as { name: string; description?: string | null };
      const { actorUserId } = actor(request);
      await deps.updateCourseDetails.execute({
        idempotencyKey: idempotencyKeyOf(request),
        courseId: courseId.toLowerCase(),
        name: body.name,
        description: body.description ?? null,
        actorUserId,
        correlationId: request.id,
      });
      return reply.status(204).send();
    },
  );

  const courseStatusRoute = (
    action: 'activate' | 'inactivate',
    useCase: ActivateCourseUseCase | InactivateCourseUseCase,
  ) =>
    app.patch(
      `/api/v1/courses/:courseId/${action}`,
      {
        schema: courseStatusParamsSchema,
        onRequest: [authenticate, requireRoles(COORDINATORS, MSG_COORDINATOR_ONLY)],
        preValidation: [requireIdempotencyKey],
      },
      async (request: FastifyRequest, reply: FastifyReply) => {
        const { courseId } = request.params as { courseId: string };
        const { actorUserId } = actor(request);
        await useCase.execute({
          idempotencyKey: idempotencyKeyOf(request),
          courseId: courseId.toLowerCase(),
          actorUserId,
          correlationId: request.id,
        });
        return reply.status(204).send();
      },
    );
  courseStatusRoute('activate', deps.activateCourse);
  courseStatusRoute('inactivate', deps.inactivateCourse);

  app.post(
    '/api/v1/courses/:courseId/subjects',
    {
      schema: addCourseSubjectSchema,
      onRequest: [authenticate, requireRoles(COORDINATORS, MSG_COORDINATOR_ONLY)],
      preValidation: [requireIdempotencyKey],
    },
    async (request: FastifyRequest, reply: FastifyReply) => {
      const { courseId } = request.params as { courseId: string };
      const body = request.body as {
        name: string;
        workloadHours: number;
        credits?: number | null;
        sortKey: number;
        prerequisiteSubjectIds?: string[];
      };
      const { actorUserId } = actor(request);
      const out = await deps.addCourseSubject.execute({
        idempotencyKey: idempotencyKeyOf(request),
        courseId: courseId.toLowerCase(),
        name: body.name,
        workloadHours: body.workloadHours,
        credits: body.credits ?? null,
        sortKey: body.sortKey,
        ...(body.prerequisiteSubjectIds && {
          prerequisiteSubjectIds: body.prerequisiteSubjectIds.map((id) => id.toLowerCase()),
        }),
        actorUserId,
        correlationId: request.id,
      });
      return reply.status(201).send(toCourseMatrixResponse(out));
    },
  );

  app.put(
    '/api/v1/courses/:courseId/subjects/:subjectId/prerequisites',
    {
      schema: updateCourseSubjectPrerequisitesSchema,
      onRequest: [authenticate, requireRoles(COORDINATORS, MSG_COORDINATOR_ONLY)],
      preValidation: [requireIdempotencyKey],
    },
    async (request: FastifyRequest, reply: FastifyReply) => {
      const { courseId, subjectId } = request.params as { courseId: string; subjectId: string };
      const body = request.body as { prerequisiteSubjectIds: string[] };
      const { actorUserId } = actor(request);
      await deps.updateCourseSubjectPrerequisites.execute({
        idempotencyKey: idempotencyKeyOf(request),
        courseId: courseId.toLowerCase(),
        subjectId: subjectId.toLowerCase(),
        prerequisiteSubjectIds: body.prerequisiteSubjectIds.map((id) => id.toLowerCase()),
        actorUserId,
        correlationId: request.id,
      });
      return reply.status(204).send();
    },
  );

  app.delete(
    '/api/v1/courses/:courseId/subjects/:subjectId',
    {
      schema: removeCourseSubjectSchema,
      onRequest: [authenticate, requireRoles(COORDINATORS, MSG_COORDINATOR_ONLY)],
      preValidation: [requireIdempotencyKey],
    },
    async (request: FastifyRequest, reply: FastifyReply) => {
      const { courseId, subjectId } = request.params as { courseId: string; subjectId: string };
      const { actorUserId } = actor(request);
      await deps.removeCourseSubject.execute({
        idempotencyKey: idempotencyKeyOf(request),
        courseId: courseId.toLowerCase(),
        subjectId: subjectId.toLowerCase(),
        actorUserId,
        correlationId: request.id,
      });
      return reply.status(204).send();
    },
  );

  app.get(
    '/api/v1/courses',
    {
      schema: listCoursesSchema,
      onRequest: [authenticate, requireRoles(ALL_ROLES, MSG_READ)],
    },
    async (request: FastifyRequest, reply: FastifyReply) => {
      const query = request.query as {
        page?: string;
        limit?: string;
        status?: CourseStatus;
        search?: string;
      };
      const { page, limit } = parsePagination(query);
      const out = await deps.listCourses.execute({
        page,
        limit,
        ...(query.status && { status: query.status }),
        ...(query.search !== undefined && { search: query.search }),
        correlationId: request.id,
      });
      return reply.status(200).send(toCourseListResponse(out));
    },
  );

  app.get(
    '/api/v1/courses/:courseId',
    {
      schema: getCourseSchema,
      onRequest: [authenticate, requireRoles(ALL_ROLES, MSG_READ)],
    },
    async (request: FastifyRequest, reply: FastifyReply) => {
      const { courseId } = request.params as { courseId: string };
      const out = await deps.getCourse.execute({
        courseId: courseId.toLowerCase(),
        correlationId: request.id,
      });
      return reply.status(200).send(toCourseDetailResponse(out));
    },
  );

  app.post(
    '/api/v1/classroom-groups',
    {
      schema: createClassroomGroupSchema,
      onRequest: [authenticate, requireRoles(COORDINATORS, MSG_COORDINATOR_ONLY)],
      preValidation: [requireIdempotencyKey],
    },
    async (request: FastifyRequest, reply: FastifyReply) => {
      const body = request.body as {
        courseId: string;
        academicTerm: string;
        sortKey: number;
        maxCapacity: number;
      };
      const { actorUserId } = actor(request);
      const out = await deps.createClassroomGroup.execute({
        idempotencyKey: idempotencyKeyOf(request),
        courseId: body.courseId.toLowerCase(),
        academicTerm: body.academicTerm,
        sortKey: body.sortKey,
        maxCapacity: body.maxCapacity,
        actorUserId,
        correlationId: request.id,
      });
      return reply.status(201).send(toClassroomGroupDetailResponse({ classroomGroup: out }));
    },
  );

  app.post(
    '/api/v1/classroom-groups/:classroomGroupId/offerings',
    {
      schema: offerClassroomSubjectSchema,
      onRequest: [authenticate, requireRoles(COORDINATORS, MSG_COORDINATOR_ONLY)],
      preValidation: [requireIdempotencyKey],
    },
    async (request: FastifyRequest, reply: FastifyReply) => {
      const { classroomGroupId } = request.params as { classroomGroupId: string };
      const body = request.body as {
        subjectId: string;
        teacherId: string;
        scheduleSlot: string;
      };
      const { actorUserId } = actor(request);
      await deps.offerClassroomSubject.execute({
        idempotencyKey: idempotencyKeyOf(request),
        classroomGroupId: classroomGroupId.toLowerCase(),
        subjectId: body.subjectId.toLowerCase(),
        teacherId: body.teacherId.toLowerCase(),
        scheduleSlot: body.scheduleSlot,
        actorUserId,
        correlationId: request.id,
      });
      return reply.status(204).send();
    },
  );

  app.patch(
    '/api/v1/classroom-groups/:classroomGroupId/offerings/:subjectId/teacher',
    {
      schema: assignClassroomTeacherSchema,
      onRequest: [authenticate, requireRoles(COORDINATORS, MSG_COORDINATOR_ONLY)],
      preValidation: [requireIdempotencyKey],
    },
    async (request: FastifyRequest, reply: FastifyReply) => {
      const { classroomGroupId, subjectId } = request.params as {
        classroomGroupId: string;
        subjectId: string;
      };
      const body = request.body as { teacherId: string };
      const { actorUserId } = actor(request);
      await deps.assignClassroomTeacher.execute({
        idempotencyKey: idempotencyKeyOf(request),
        classroomGroupId: classroomGroupId.toLowerCase(),
        subjectId: subjectId.toLowerCase(),
        teacherId: body.teacherId.toLowerCase(),
        actorUserId,
        correlationId: request.id,
      });
      return reply.status(204).send();
    },
  );

  const lifecycleRoute = (
    action: 'start' | 'close' | 'cancel',
    useCase:
      | StartClassroomClassesUseCase
      | CloseClassroomGroupUseCase
      | CancelClassroomGroupUseCase,
  ) =>
    app.patch(
      `/api/v1/classroom-groups/:classroomGroupId/${action}`,
      {
        schema: classroomGroupLifecycleSchema,
        onRequest: [authenticate, requireRoles(COORDINATORS, MSG_COORDINATOR_ONLY)],
        preValidation: [requireIdempotencyKey],
      },
      async (request: FastifyRequest, reply: FastifyReply) => {
        const { classroomGroupId } = request.params as { classroomGroupId: string };
        const { actorUserId } = actor(request);
        await useCase.execute({
          idempotencyKey: idempotencyKeyOf(request),
          classroomGroupId: classroomGroupId.toLowerCase(),
          actorUserId,
          correlationId: request.id,
        });
        return reply.status(204).send();
      },
    );
  lifecycleRoute('start', deps.startClassroomClasses);
  lifecycleRoute('close', deps.closeClassroomGroup);
  lifecycleRoute('cancel', deps.cancelClassroomGroup);

  app.get(
    '/api/v1/classroom-groups',
    {
      schema: listClassroomGroupsSchema,
      onRequest: [authenticate, requireRoles(ALL_ROLES, MSG_READ)],
    },
    async (request: FastifyRequest, reply: FastifyReply) => {
      const query = request.query as {
        page?: string;
        limit?: string;
        courseId?: string;
        academicTerm?: string;
        status?: ClassroomGroupStatus;
      };
      const { page, limit } = parsePagination(query);
      const out = await deps.listClassroomGroups.execute({
        page,
        limit,
        ...(query.courseId && { courseId: query.courseId.toLowerCase() }),
        ...(query.academicTerm !== undefined && { academicTerm: query.academicTerm }),
        ...(query.status && { status: query.status }),
        correlationId: request.id,
      });
      return reply.status(200).send(toClassroomGroupListResponse(out));
    },
  );

  app.get(
    '/api/v1/classroom-groups/:classroomGroupId',
    {
      schema: getClassroomGroupSchema,
      onRequest: [authenticate, requireRoles(ALL_ROLES, MSG_READ)],
    },
    async (request: FastifyRequest, reply: FastifyReply) => {
      const { classroomGroupId } = request.params as { classroomGroupId: string };
      const out = await deps.getClassroomGroup.execute({
        classroomGroupId: classroomGroupId.toLowerCase(),
        correlationId: request.id,
      });
      return reply.status(200).send(toClassroomGroupDetailResponse(out));
    },
  );
}