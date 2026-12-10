import type { FastifyInstance } from 'fastify';
import { sql } from 'drizzle-orm';
import type { Logger } from 'pino';
import { buildApp } from './app';
import {
  AcademicCatalogFacade,
  AcademicCatalogQueryFacade,
} from './modules/academic-catalog/facades';
import { DrizzleORMClassroomGroupRepository } from './modules/academic-catalog/models/repositories/drizzle-classroom-group-repository';
import { DrizzleORMCourseRepository } from './modules/academic-catalog/models/repositories/drizzle-course-repository';
import { DrizzleORMSubjectRepository } from './modules/academic-catalog/models/repositories/drizzle-subject-repository';
import {
  ActivateCourseService,
  AddCourseSubjectService,
  AssignClassroomTeacherService,
  CancelClassroomGroupService,
  CloseClassroomGroupService,
  CreateClassroomGroupService,
  CreateCourseService,
  GetClassroomGroupService,
  GetCourseService,
  InactivateCourseService,
  ListClassroomGroupsService,
  ListCoursesService,
  OfferClassroomSubjectService,
  ReleaseClassroomSeatService,
  RemoveCourseSubjectService,
  ReserveClassroomSeatService,
  StartClassroomClassesService,
  UpdateCourseDetailsService,
  UpdateCourseSubjectPrerequisitesService,
} from './modules/academic-catalog/models/services';
import type { EnrollmentsClassroomContract } from './modules/enrollments/facades/classroom-enrollment-contract';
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
import type { LessonsSubjectClassroomContract } from './modules/lessons/facades/subject-classroom-lessons-contract';
import type { LessonsTeacherScheduleLookup } from './modules/lessons/facades/teacher-schedule-contract';
import type { PeopleManagementMemberLookup } from './modules/people-management/facades/member-lookup-contract';
import type { PeopleManagementTeacherValidation } from './modules/people-management/facades/teacher-validation-contract';
import type { AppConfig } from './shared/config';
import type { DrizzleDatabase } from './shared/drizzle-transaction';

export interface BootstrapDependencies {
  config: AppConfig;
  db: DrizzleDatabase;
  logger: Logger;
  /** Facade de People Management (stub tipado até o Step 5 do slice IAM). */
  peopleManagement: PeopleManagementMemberLookup & PeopleManagementTeacherValidation;
  /** Facade de Lessons (stub que responde como a real até o BC Lessons existir, ADR-023/ADR-033). */
  lessons: LessonsTeacherScheduleLookup & LessonsSubjectClassroomContract;
  /** Facade de Enrollments (stub tipado até o slice Enrollments existir, ADR-023). */
  enrollments: EnrollmentsClassroomContract;
}

export interface Application {
  app: FastifyInstance;
  /** Facade pública do IAM, a ser injetada no People Management (spec §4.5.15). */
  iamFacade: IamFacade;
  /** Facade pública do Academic Catalog (spec §4.6.30, ADR-023). */
  academicCatalogFacade: AcademicCatalogFacade;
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

  const courseRepository = new DrizzleORMCourseRepository(db);
  const subjectRepository = new DrizzleORMSubjectRepository(db);
  const classroomGroupRepository = new DrizzleORMClassroomGroupRepository(db);
  const academicCatalogQueryFacade = new AcademicCatalogQueryFacade(
    courseRepository,
    classroomGroupRepository,
  );
  const academicCatalogFacade = new AcademicCatalogFacade(
    courseRepository,
    subjectRepository,
    classroomGroupRepository,
  );

  const createCourse = new CreateCourseService(courseRepository, academicCatalogQueryFacade);
  const updateCourseDetails = new UpdateCourseDetailsService(courseRepository, academicCatalogQueryFacade);
  const activateCourse = new ActivateCourseService(courseRepository);
  const inactivateCourse = new InactivateCourseService(courseRepository);
  const addCourseSubject = new AddCourseSubjectService(courseRepository);
  const updateCourseSubjectPrerequisites = new UpdateCourseSubjectPrerequisitesService(courseRepository);
  const removeCourseSubject = new RemoveCourseSubjectService(
    courseRepository,
    classroomGroupRepository,
    deps.lessons,
    deps.enrollments,
  );
  const listCourses = new ListCoursesService(courseRepository);
  const getCourse = new GetCourseService(courseRepository);

  const createClassroomGroup = new CreateClassroomGroupService(
    classroomGroupRepository,
    academicCatalogQueryFacade,
  );
  const offerClassroomSubject = new OfferClassroomSubjectService(
    classroomGroupRepository,
    courseRepository,
    academicCatalogQueryFacade,
    deps.peopleManagement,
  );
  const assignClassroomTeacher = new AssignClassroomTeacherService(
    classroomGroupRepository,
    academicCatalogQueryFacade,
    deps.peopleManagement,
  );
  const startClassroomClasses = new StartClassroomClassesService(classroomGroupRepository);
  const closeClassroomGroup = new CloseClassroomGroupService(classroomGroupRepository);
  const cancelClassroomGroup = new CancelClassroomGroupService(classroomGroupRepository);
  const listClassroomGroups = new ListClassroomGroupsService(classroomGroupRepository);
  const getClassroomGroup = new GetClassroomGroupService(classroomGroupRepository);

  const app = await buildApp({
    logger: deps.logger,
    corsOrigins: config.corsOrigins,
    healthCheck: async () => {
      await db.execute(sql`select 1`);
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
    academicCatalog: {
      createCourse,
      updateCourseDetails,
      activateCourse,
      inactivateCourse,
      addCourseSubject,
      updateCourseSubjectPrerequisites,
      removeCourseSubject,
      listCourses,
      getCourse,
      createClassroomGroup,
      offerClassroomSubject,
      assignClassroomTeacher,
      startClassroomClasses,
      closeClassroomGroup,
      cancelClassroomGroup,
      listClassroomGroups,
      getClassroomGroup,
      tokenVerifier,
      cookieName: config.cookie.name,
    },
  });
  return { app, iamFacade, academicCatalogFacade };
}