import type { FastifyInstance } from "fastify";
import { sql } from "drizzle-orm";
import type { Logger } from "pino";
import { buildApp } from "./app";
import type { AcademicCatalogClassroomEnrollmentContract } from "./modules/academic-catalog/facades/classroom-enrollment-contract";
import type { AttendanceTrackingEnrollmentContract } from "./modules/attendance-tracking/facades/enrollment-attendance-contract";
import { EnrollmentsFacade } from "./modules/enrollments/facades/enrollments-facade";
import { EnrollmentsQueryFacade } from "./modules/enrollments/facades/enrollments-query-facade";
import { DrizzleORMEnrollmentRepository } from "./modules/enrollments/models/repositories/drizzle-enrollment-repository";
import {
  ActivateEnrollmentService,
  AddEnrollmentSubjectService,
  ApproveEnrollmentLockRequestService,
  CancelEnrollmentLockRequestService,
  CancelEnrollmentService,
  ConcludeEnrollmentService,
  CreateEnrollmentService,
  EnrollmentCommandService,
  GetEnrollmentService,
  ListEnrollmentsService,
  LockEnrollmentService,
  ReactivateEnrollmentService,
  RejectEnrollmentLockRequestService,
  RemoveEnrollmentSubjectService,
  RequestEnrollmentLockService,
  UpdateEnrollmentSubjectsService,
} from "./modules/enrollments/models/services";
import type { LessonsEnrollmentContract } from "./modules/lessons/facades/enrollment-lessons-contract";
import type { PeopleManagementEnrollmentContract } from "./modules/people-management/facades/enrollment-member-contract";
import { IamFacade } from "./modules/identity-access-management/facades/iam-facade";
import { IamQueryFacade } from "./modules/identity-access-management/facades/iam-query-facade";
import { AccessTokenVerifier } from "./modules/identity-access-management/facades/access-token-verifier";
import { TokenSignerFacade } from "./modules/identity-access-management/facades/token-signer-facade";
import { configurePasswordHasher } from "./modules/identity-access-management/models/domain/password-hasher";
import { DrizzleORMUserRepository } from "./modules/identity-access-management/models/repositories/drizzle-user-repository";
import {
  ActivateUserService,
  AuthenticateUserService,
  CreateUserService,
  GetCurrentUserService,
  InactivateUserService,
  ListUsersService,
  UpdateCredentialsService,
} from "./modules/identity-access-management/models/services";
import type { LessonsTeacherScheduleLookup } from "./modules/lessons/facades/teacher-schedule-contract";
import type { PeopleManagementMemberLookup } from "./modules/people-management/facades/member-lookup-contract";
import type { AppConfig } from "./shared/config";
import type { DrizzleDatabase } from "./shared/drizzle-transaction";
import { DrizzleORMMemberRepository } from "./modules/people-management/models/repositories/drizzle-member-repository";
import { PeopleQueryFacade } from "./modules/people-management/facades/people-query-facade";
import { PeopleManagementFacade } from "./modules/people-management/facades/people-management-facade";
import {
  GetMemberService,
  InactivateMemberService,
  LinkUserToMemberService,
  ListMembersService,
  ReactivateMemberService,
  RegisterMemberService,
  UpdateMemberDetailsService,
} from "./modules/people-management/models/services";
import type { LessonsPeopleContract } from "./modules/lessons/facades/lessons-contract";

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
  lessonsPeople?: LessonsPeopleContract;
  peopleManagement: PeopleManagementMemberLookup;
  /** Facade de Lessons (stub que responde como a real até o BC Lessons existir, ADR-023/ADR-033). */
  lessons: LessonsTeacherScheduleLookup;
  enrollments: EnrollmentDependencies;
}

export interface Application {
  app: FastifyInstance;
  /** Facade pública do IAM, a ser injetada no People Management (spec §4.5.15). */
  iamFacade: IamFacade;
  peopleManagementFacade: PeopleManagementFacade;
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
export async function bootstrap(
  deps: BootstrapDependencies,
): Promise<Application> {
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

  const userRepository = new DrizzleORMUserRepository(db);
  const iamQueryFacade = new IamQueryFacade(userRepository);

  const createUser = new CreateUserService(userRepository, iamQueryFacade);
  const updateCredentials = new UpdateCredentialsService(
    userRepository,
    iamQueryFacade,
  );
  const inactivateUser = new InactivateUserService(
    userRepository,
    deps.peopleManagement,
    deps.lessons,
  );
  const activateUser = new ActivateUserService(userRepository);
  const listUsers = new ListUsersService(userRepository);
  const iamFacade = new IamFacade(
    userRepository,
    updateCredentials,
    inactivateUser,
    activateUser,
  );

  const memberRepository = new DrizzleORMMemberRepository(db);
  const peopleQueryFacade = new PeopleQueryFacade(memberRepository);
  const peopleManagementFacade = new PeopleManagementFacade(memberRepository);
  const peopleManagementLookup =
    deps.peopleManagement ?? peopleManagementFacade;

  const authenticateUser = new AuthenticateUserService(
    userRepository,
    peopleManagementLookup,
    tokenSigner,
  );
  const getCurrentUser = new GetCurrentUserService(
    userRepository,
    peopleManagementLookup,
  );

  const lessonsPeople: LessonsPeopleContract = deps.lessonsPeople ?? {
    hasScheduledLessonsForTeacher: async () => ({
      hasBlockingLessons: false,
      lessonIds: [],
    }),
  };

  const registerMember = new RegisterMemberService(
    memberRepository,
    peopleQueryFacade,
    iamFacade,
  );
  const linkUserToMember = new LinkUserToMemberService(
    memberRepository,
    iamFacade,
  );
  const updateMemberDetails = new UpdateMemberDetailsService(
    memberRepository,
    peopleQueryFacade,
    iamFacade,
  );
  const inactivateMember = new InactivateMemberService(
    memberRepository,
    iamFacade,
    lessonsPeople,
  );
  const reactivateMember = new ReactivateMemberService(
    memberRepository,
    iamFacade,
  );
  const getMember = new GetMemberService(peopleQueryFacade);
  const listMembers = new ListMembersService(memberRepository);

  const enrollmentRepository = new DrizzleORMEnrollmentRepository(db);
  const enrollmentQuery = new EnrollmentsQueryFacade(enrollmentRepository);
  const enrollmentCommands = new EnrollmentCommandService(enrollmentRepository);
  const enrollmentsFacade = new EnrollmentsFacade(enrollmentRepository);
  const { academicCatalog, attendanceTracking, lessons, peopleManagement } =
    deps.enrollments;
  const updateSubjects = new UpdateEnrollmentSubjectsService(
    enrollmentCommands,
    enrollmentQuery,
    academicCatalog,
    attendanceTracking,
  );
  const enrollmentServices = {
    addSubject: new AddEnrollmentSubjectService(updateSubjects),
    removeSubject: new RemoveEnrollmentSubjectService(updateSubjects),
    getEnrollment: new GetEnrollmentService(
      enrollmentRepository,
      peopleManagement,
    ),
  };

  const app = await buildApp({
    logger: deps.logger,
    corsOrigins: config.corsOrigins,
    healthCheck: async () => {
      await db.execute(sql`select 1`);
    },
    enrollments: {
      tokenVerifier,
      cookieName: config.cookie.name,
      updateSubjects,
      createEnrollment: new CreateEnrollmentService(
        enrollmentRepository,
        enrollmentQuery,
        peopleManagement,
        academicCatalog,
      ),
      activateEnrollment: new ActivateEnrollmentService(
        enrollmentCommands,
        academicCatalog,
      ),
      lockEnrollment: new LockEnrollmentService(
        enrollmentCommands,
        academicCatalog,
      ),
      reactivateEnrollment: new ReactivateEnrollmentService(
        enrollmentCommands,
        enrollmentRepository,
        academicCatalog,
      ),
      cancelEnrollment: new CancelEnrollmentService(
        enrollmentCommands,
        academicCatalog,
      ),
      concludeEnrollment: new ConcludeEnrollmentService(
        enrollmentCommands,
        lessons,
        attendanceTracking,
      ),
      listEnrollments: new ListEnrollmentsService(
        enrollmentRepository,
        peopleManagement,
      ),
      requestLock: new RequestEnrollmentLockService(enrollmentCommands),
      cancelLockRequest: new CancelEnrollmentLockRequestService(
        enrollmentCommands,
      ),
      approveLockRequest: new ApproveEnrollmentLockRequestService(
        enrollmentCommands,
        academicCatalog,
      ),
      rejectLockRequest: new RejectEnrollmentLockRequestService(
        enrollmentCommands,
      ),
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
    people: {
      registerMember,
      linkUserToMember,
      updateMemberDetails,
      inactivateMember,
      reactivateMember,
      getMember,
      listMembers,
      tokenVerifier,
      cookieName: config.cookie.name,
    },
  });
  return {
    app,
    iamFacade,
    peopleManagementFacade,
    enrollmentsFacade,
    enrollmentServices,
  };
}
