import type { FastifyInstance } from 'fastify';
import { sql } from 'drizzle-orm';
import type { Logger } from 'pino';
import { buildApp } from './app';
import type { AcademicCatalogContract } from './modules/academic-catalog/facades/academic-catalog-contract';
import { AttendanceQueryFacade } from './modules/attendance-tracking/facades/attendance-query-facade';
import { AttendanceTrackingFacade } from './modules/attendance-tracking/facades/attendance-tracking-facade';
import { DrizzleAbsenceJustificationRepository } from './modules/attendance-tracking/models/repositories/drizzle-absence-justification-repository';
import { DrizzleAttendanceRepository } from './modules/attendance-tracking/models/repositories/drizzle-attendance-repository';
import {
  ApproveAbsenceJustificationService,
  GetStudentAttendanceSummaryService,
  ListAbsenceJustificationsService,
  RecordAttendanceService,
  RejectAbsenceJustificationService,
  RequestAbsenceJustificationService,
  UpdateAttendanceService,
  type FileUploadConsumerContract,
  type PeopleManagementContactsContract,
} from './modules/attendance-tracking/models/services';
import type { EnrollmentsContract } from './modules/enrollments/facades/enrollments-contract';
import type { AcademicCatalogClassroomEnrollmentContract } from './modules/academic-catalog/facades/classroom-enrollment-contract';
import type { AttendanceTrackingEnrollmentContract } from './modules/attendance-tracking/facades/enrollment-attendance-contract';
import { EnrollmentsFacade } from './modules/enrollments/facades/enrollments-facade';
import { EnrollmentsQueryFacade } from './modules/enrollments/facades/enrollments-query-facade';
import { DrizzleORMEnrollmentRepository } from './modules/enrollments/models/repositories/drizzle-enrollment-repository';
import {
  ActivateEnrollmentService, AddEnrollmentSubjectService, ApproveEnrollmentLockRequestService, CancelEnrollmentLockRequestService,
  CancelEnrollmentService, ConcludeEnrollmentService, CreateEnrollmentService, EnrollmentCommandService, GetEnrollmentService,
  ListEnrollmentsService, LockEnrollmentService, ReactivateEnrollmentService, RejectEnrollmentLockRequestService,
  RemoveEnrollmentSubjectService, RequestEnrollmentLockService, UpdateEnrollmentSubjectsService,
} from './modules/enrollments/models/services';
import type { LessonsEnrollmentContract } from './modules/lessons/facades/enrollment-lessons-contract';
import type { PeopleManagementEnrollmentContract } from './modules/people-management/facades/enrollment-member-contract';
import { IamFacade } from './modules/identity-access-management/facades/iam-facade';
import { IamQueryFacade } from './modules/identity-access-management/facades/iam-query-facade';
import { AccessTokenVerifier } from './modules/identity-access-management/facades/access-token-verifier';
import { TokenSignerFacade } from './modules/identity-access-management/facades/token-signer-facade';
import { configurePasswordHasher } from './modules/identity-access-management/models/domain/password-hasher';
import { DrizzleORMUserRepository } from './modules/identity-access-management/models/repositories/drizzle-user-repository';
import {
  ActivateUserService,
  AuthenticateUserService,
  CreateUserService,
  GetCurrentUserService,
  InactivateUserService,
  ListUsersService,
  UpdateCredentialsService,
} from './modules/identity-access-management/models/services';
import type { LessonsContract } from './modules/lessons/facades/lessons-contract';
import type { LessonsTeacherScheduleLookup } from './modules/lessons/facades/teacher-schedule-contract';
import type { PeopleManagementMemberLookup } from './modules/people-management/facades/member-lookup-contract';
import type { AppConfig } from './shared/config';
import type { DrizzleDatabase } from './shared/drizzle-transaction';
import { StubAcademicCatalogFacade } from './test-support/stub-academic-catalog-facade';
import { StubEnrollmentsFacade } from './test-support/stub-enrollments-facade';
import { StubLessonsFacade } from './test-support/stub-lessons-facade';
import { StubPeopleManagementFacade } from './test-support/stub-people-management-facade';

export interface EnrollmentDependencies {
  academicCatalog: AcademicCatalogClassroomEnrollmentContract;
  attendanceTracking: AttendanceTrackingEnrollmentContract;
  lessons: LessonsEnrollmentContract;
  peopleManagement: PeopleManagementEnrollmentContract;
}

export interface BootstrapDependencies {
  config: AppConfig;
  db: DrizzleDatabase;
  logger: Logger;
  /** Facade de People Management (stub tipado até o slice People Management existir). */
  peopleManagement: PeopleManagementMemberLookup;
  /** Contrato de contatos de membros (ADR-029); usa `peopleManagement` se implementar ou stub tipado. */
  peopleManagementContacts?: PeopleManagementContactsContract;
  /** Facades externas opcionais (usam stubs tipados até os respectivos slices serem integrados). */
  lessons?: LessonsContract;
  enrollments?: EnrollmentsContract;
  academicCatalog?: AcademicCatalogContract;
  fileUpload?: FileUploadConsumerContract;
  /** Facade de Lessons (stub que responde como a real até o BC Lessons existir, ADR-023/ADR-033). */
  lessons: LessonsTeacherScheduleLookup;
  enrollments: EnrollmentDependencies;
}

export interface Application {
  app: FastifyInstance;
  /** Facade pública do IAM, a ser injetada no People Management (spec §4.5.15). */
  iamFacade: IamFacade;
  /** Facade pública de escrita do Attendance Tracking (para Lessons e Enrollments). */
  attendanceTrackingFacade: AttendanceTrackingFacade;
  /** Facade pública de leitura do Attendance Tracking (para Enrollments e Reports). */
  attendanceQueryFacade: AttendanceQueryFacade;
}

function resolvePeopleManagementContacts(
  deps: BootstrapDependencies,
): PeopleManagementContactsContract {
  if (deps.peopleManagementContacts) {
    return deps.peopleManagementContacts;
  }
  const candidate = deps.peopleManagement as Partial<PeopleManagementContactsContract>;
  if (typeof candidate.getMemberContacts === 'function') {
    return candidate as PeopleManagementContactsContract;
  }
  return new StubPeopleManagementFacade();
  enrollmentsFacade: EnrollmentsFacade;
  enrollmentServices: {
    addSubject: AddEnrollmentSubjectService;
    removeSubject: RemoveEnrollmentSubjectService;
    getEnrollment: GetEnrollmentService;
  };
}

/**
 * Raiz de composição (DI manual, sem container). É o único lugar que conhece as implementações
 * concretas: lê a configuração já validada, instancia repositórios, services, facades e rotas.
 */
export async function bootstrap(deps: BootstrapDependencies): Promise<Application> {
  const { config, db } = deps;
  configurePasswordHasher(config.passwordHasher);

  const tokenConfig = {
    secret: config.jwt.secret,
    issuer: config.jwt.issuer,
    audience: config.jwt.audience,
    ttlSeconds: config.jwt.expiresInSeconds,
  };
  const tokenSigner = new TokenSignerFacade(tokenConfig);
  const tokenVerifier = new AccessTokenVerifier(tokenConfig);

  // --- Identity & Access Management ---
  const userRepository = new DrizzleORMUserRepository(db);
  const iamQueryFacade = new IamQueryFacade(userRepository);

  const createUser = new CreateUserService(userRepository, iamQueryFacade);
  const authenticateUser = new AuthenticateUserService(userRepository, deps.peopleManagement, tokenSigner);
  const updateCredentials = new UpdateCredentialsService(userRepository, iamQueryFacade);
  const inactivateUser = new InactivateUserService(userRepository, deps.peopleManagement, deps.lessons);
  const activateUser = new ActivateUserService(userRepository);
  const listUsers = new ListUsersService(userRepository);
  const getCurrentUser = new GetCurrentUserService(userRepository, deps.peopleManagement);
  const iamFacade = new IamFacade(userRepository, updateCredentials, inactivateUser, activateUser);

  // --- Attendance Tracking ---
  const peopleManagementContacts = resolvePeopleManagementContacts(deps);
  const lessonsFacade = deps.lessons ?? new StubLessonsFacade();
  const enrollmentsFacade = deps.enrollments ?? new StubEnrollmentsFacade();
  const academicCatalogFacade = deps.academicCatalog ?? new StubAcademicCatalogFacade();
  const fileUploadFacade: FileUploadConsumerContract = deps.fileUpload ?? {
    async consumeUpload() {
      // No-op stub até o slice File Upload ser integrado
    },
  };

  const attendanceRepository = new DrizzleAttendanceRepository(db);
  const absenceJustificationRepository = new DrizzleAbsenceJustificationRepository(db);
  const attendanceTrackingFacade = new AttendanceTrackingFacade(attendanceRepository);
  const attendanceQueryFacade = new AttendanceQueryFacade(
    attendanceRepository,
    absenceJustificationRepository,
  );

  const recordAttendanceService = new RecordAttendanceService({
    attendanceRepository,
    lessonsFacade,
    enrollmentsFacade,
  });
  const updateAttendanceService = new UpdateAttendanceService({
    attendanceRepository,
    lessonsFacade,
    attendanceQueryFacade,
  });
  const requestAbsenceJustificationService = new RequestAbsenceJustificationService({
    attendanceRepository,
    absenceJustificationRepository,
    attendanceQueryFacade,
    lessonsFacade,
    fileUploadFacade,
  });
  const approveAbsenceJustificationService = new ApproveAbsenceJustificationService({
    attendanceRepository,
    absenceJustificationRepository,
    attendanceQueryFacade,
    lessonsFacade,
  });
  const rejectAbsenceJustificationService = new RejectAbsenceJustificationService({
    attendanceRepository,
    absenceJustificationRepository,
    attendanceQueryFacade,
    lessonsFacade,
  });
  const getStudentAttendanceSummaryService = new GetStudentAttendanceSummaryService({
    attendanceRepository,
    attendanceQueryFacade,
    academicCatalogFacade,
    enrollmentsFacade,
    lessonsFacade,
    peopleManagementFacade: peopleManagementContacts,
  });
  const listAbsenceJustificationsService = new ListAbsenceJustificationsService({
    attendanceQueryFacade,
    peopleManagementFacade: peopleManagementContacts,
  });

  const enrollmentRepository = new DrizzleORMEnrollmentRepository(db);
  const enrollmentQuery = new EnrollmentsQueryFacade(enrollmentRepository);
  const enrollmentCommands = new EnrollmentCommandService(enrollmentRepository);
  const enrollmentsFacade = new EnrollmentsFacade(enrollmentRepository);
  const { academicCatalog, attendanceTracking, lessons, peopleManagement } = deps.enrollments;
  const updateSubjects = new UpdateEnrollmentSubjectsService(enrollmentCommands, enrollmentQuery, academicCatalog, attendanceTracking);
  const enrollmentServices = {
    addSubject: new AddEnrollmentSubjectService(updateSubjects),
    removeSubject: new RemoveEnrollmentSubjectService(updateSubjects),
    getEnrollment: new GetEnrollmentService(enrollmentRepository, peopleManagement),
  };

  const app = await buildApp({
    logger: deps.logger,
    corsOrigins: config.corsOrigins,
    healthCheck: async () => {
      await db.execute(sql`select 1`);
    },
    enrollments: {
      tokenVerifier, cookieName: config.cookie.name, updateSubjects,
      createEnrollment: new CreateEnrollmentService(enrollmentRepository, enrollmentQuery, peopleManagement, academicCatalog),
      activateEnrollment: new ActivateEnrollmentService(enrollmentCommands, academicCatalog),
      lockEnrollment: new LockEnrollmentService(enrollmentCommands, academicCatalog),
      reactivateEnrollment: new ReactivateEnrollmentService(enrollmentCommands, enrollmentRepository, academicCatalog),
      cancelEnrollment: new CancelEnrollmentService(enrollmentCommands, academicCatalog),
      concludeEnrollment: new ConcludeEnrollmentService(enrollmentCommands, lessons, attendanceTracking),
      listEnrollments: new ListEnrollmentsService(enrollmentRepository, peopleManagement),
      requestLock: new RequestEnrollmentLockService(enrollmentCommands),
      cancelLockRequest: new CancelEnrollmentLockRequestService(enrollmentCommands),
      approveLockRequest: new ApproveEnrollmentLockRequestService(enrollmentCommands, academicCatalog),
      rejectLockRequest: new RejectEnrollmentLockRequestService(enrollmentCommands),
    },
    iam: {
      createUser,
      authenticateUser,
      updateCredentials,
      inactivateUser,
      activateUser,
      listUsers,
      getCurrentUser,
      tokenVerifier,
      cookie: config.cookie,
    },
    attendanceTracking: {
      recordAttendanceService,
      updateAttendanceService,
      requestAbsenceJustificationService,
      approveAbsenceJustificationService,
      rejectAbsenceJustificationService,
      getStudentAttendanceSummaryService,
      listAbsenceJustificationsService,
    },
  });

  return {
    app,
    iamFacade,
    attendanceTrackingFacade,
    attendanceQueryFacade,
    enrollmentsFacade, 
    enrollmentServices,
  };
}