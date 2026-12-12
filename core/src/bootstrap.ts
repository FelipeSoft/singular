import { sql } from 'drizzle-orm';
import type { FastifyInstance } from 'fastify';
import type { Logger } from 'pino';
import { buildApp } from './app';
import {
  AcademicCatalogFacade,
  AcademicCatalogQueryFacade,
} from './modules/academic-catalog/facades';
import type { AcademicCatalogContract } from './modules/academic-catalog/facades/academic-catalog-contract';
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
  RemoveCourseSubjectService,
  StartClassroomClassesService,
  UpdateCourseDetailsService,
  UpdateCourseSubjectPrerequisitesService,
} from './modules/academic-catalog/models/services';
import type { AcademicCatalogClassroomEnrollmentContract } from './modules/academic-catalog/facades/classroom-enrollment-contract';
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
import type { AttendanceTrackingEnrollmentContract } from './modules/attendance-tracking/facades/enrollment-attendance-contract';
import type { EnrollmentsClassroomContract } from './modules/enrollments/facades/classroom-enrollment-contract';
import { EnrollmentsFacade } from './modules/enrollments/facades/enrollments-facade';
import { EnrollmentsQueryFacade } from './modules/enrollments/facades/enrollments-query-facade';
import type { ActiveStudentEnrollmentContract } from './modules/enrollments/facades/enrollments-contract';
import { DrizzleORMEnrollmentRepository } from './modules/enrollments/models/repositories/drizzle-enrollment-repository';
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
} from './modules/enrollments/models/services';
import { AccessTokenVerifier } from './modules/identity-access-management/facades/access-token-verifier';
import { IamFacade } from './modules/identity-access-management/facades/iam-facade';
import { IamQueryFacade } from './modules/identity-access-management/facades/iam-query-facade';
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
import type { LessonsEnrollmentContract } from './modules/lessons/facades/enrollment-lessons-contract';
import type { LessonsContract } from './modules/lessons/facades/lessons-contract';
import type { LessonsSubjectClassroomContract } from './modules/lessons/facades/subject-classroom-lessons-contract';
import type { LessonsTeacherScheduleLookup } from './modules/lessons/facades/teacher-schedule-contract';
import type { FileUploadLessonConsumerContract } from './modules/lessons/facades/file-upload-contract';
import type { ObjectStorageLessonConsumerContract } from './modules/lessons/facades/object-storage-contract';
import { LessonsFacade } from './modules/lessons/facades/lessons-facade';
import { LessonsQueryFacade } from './modules/lessons/facades/lessons-query-facade';
import { DrizzleORMLessonRepository } from './modules/lessons/models/repositories/drizzle-lesson-repository';
import {
  AttachLessonMaterialService,
  CancelLessonService,
  GetLessonDetailsService,
  ListLessonsService,
  MarkLessonAsTaughtService,
  RemoveLessonMaterialService,
  RemoveLessonService,
  ScheduleLessonService,
  UpdateLessonService,
} from './modules/lessons/models/services';
import { DrizzleORMMemberRepository } from './modules/people-management/models/repositories/drizzle-member-repository';
import { PeopleManagementFacade } from './modules/people-management/facades/people-management-facade';
import { PeopleQueryFacade } from './modules/people-management/facades/people-query-facade';
import type { PeopleManagementEnrollmentContract } from './modules/people-management/facades/enrollment-member-contract';
import type { PeopleManagementMemberLookup } from './modules/people-management/facades/member-lookup-contract';
import type { PeopleManagementTeacherValidation } from './modules/people-management/facades/teacher-validation-contract';
import {
  ChangeMemberAffiliationsService,
  GetMemberService,
  InactivateMemberService,
  LinkUserToMemberService,
  ListMembersService,
  ListLinkableUsersService,
  ReactivateMemberService,
  RegisterMemberService,
  UpdateMemberDetailsService,
} from './modules/people-management/models/services';
import type { AppConfig } from './shared/config';
import { runInTransaction, type DrizzleDatabase } from './shared/drizzle-transaction';
import type { TransactionRunner } from './shared/transaction-context';
import { DependencyUnavailableError } from './shared/errors';
import { registerFileUploadRoutes } from './shared/storage/file-upload.controller';
import { FileUploadFacade } from './shared/storage/file-upload-facade';
import { DrizzleFileUploadRepository } from './shared/storage/file-upload-repository';
import {
  S3ObjectStorageFacade,
  UnavailableObjectStorageFacade,
  type ObjectStorageFacade,
} from './shared/storage/object-storage-facade';
import { createAuthenticator } from './shared/http/auth';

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
  peopleManagement?: PeopleManagementMemberLookup;
  /** Override opcional para contatos; por padrão usa a facade real de People Management. */
  peopleManagementContacts?: PeopleManagementContactsContract;
  peopleManagementTeacherValidation?: PeopleManagementTeacherValidation;
  /** Facade de Lessons usada por Attendance e Academic Catalog. */
  lessons?: LessonsContract & LessonsSubjectClassroomContract & LessonsEnrollmentContract &
    LessonsTeacherScheduleLookup;
  lessonsPeople?: LessonsTeacherScheduleLookup;
  enrollmentsClassroom?: EnrollmentsClassroomContract;
  enrollments?: ActiveStudentEnrollmentContract;
  enrollmentDependencies?: Partial<EnrollmentDependencies>;
  academicCatalog?: AcademicCatalogContract;
  fileUpload?: FileUploadConsumerContract;
  lessonFileUpload?: FileUploadLessonConsumerContract;
  objectStorage?: ObjectStorageLessonConsumerContract;
  /** Porta do S3; por padrão usa `S3ObjectStorageFacade` quando `S3_BUCKET` está configurado. */
  objectStorageFacade?: ObjectStorageFacade;
}

export interface Application {
  app: FastifyInstance;
  /** Facade pública do IAM, a ser injetada no People Management (spec §4.5.15). */
  iamFacade: IamFacade;
  /** Facade pública do Academic Catalog (spec §4.6.30, ADR-023). */
  academicCatalogFacade: AcademicCatalogFacade;
  peopleManagementFacade: PeopleManagementFacade;
  enrollmentsFacade: EnrollmentsFacade;
  enrollmentServices: {
    addSubject: AddEnrollmentSubjectService;
    removeSubject: RemoveEnrollmentSubjectService;
    getEnrollment: GetEnrollmentService;
  };
  people: {
    registerMember: RegisterMemberService;
    linkUserToMember: LinkUserToMemberService;
    updateMemberDetails: UpdateMemberDetailsService;
    inactivateMember: InactivateMemberService;
    reactivateMember: ReactivateMemberService;
    getMember: GetMemberService;
    listMembers: ListMembersService;
    changeMemberAffiliations: ChangeMemberAffiliationsService;
    tokenVerifier: AccessTokenVerifier;
    cookieName: string;
  };
  /** Facade pública de escrita do Attendance Tracking (para Lessons e Enrollments). */
  attendanceTrackingFacade: AttendanceTrackingFacade;
  /** Facade pública de leitura do Attendance Tracking (para Enrollments e Reports). */
  attendanceQueryFacade: AttendanceQueryFacade;
  /** Reservas de upload compartilhadas (spec 01 §4.8.5); o job de limpeza chama `purgeExpiredUploads`. */
  fileUploadFacade: FileUploadFacade;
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
  const memberRepository = new DrizzleORMMemberRepository(db);
  const peopleQueryFacade = new PeopleQueryFacade(memberRepository);
  const peopleManagementFacade = new PeopleManagementFacade(memberRepository);
  const peopleManagementLookup = deps.peopleManagement ?? peopleManagementFacade;
  const lessonRepository = new DrizzleORMLessonRepository(db);
  const lessonsQueryFacade = new LessonsQueryFacade(lessonRepository);
  const lessonsFacade = deps.lessons ?? new LessonsFacade(lessonRepository);
  const lessonsPeople: LessonsTeacherScheduleLookup = deps.lessonsPeople ?? lessonsFacade;

  const enrollmentRepository = new DrizzleORMEnrollmentRepository(db);
  const enrollmentQuery = new EnrollmentsQueryFacade(enrollmentRepository);
  const enrollmentCommands = new EnrollmentCommandService(enrollmentRepository);
  const enrollmentsFacade = new EnrollmentsFacade(enrollmentRepository);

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

  // --- Identity & Access Management ---
  const userRepository = new DrizzleORMUserRepository(db);
  const iamQueryFacade = new IamQueryFacade(userRepository);

  const createUser = new CreateUserService(userRepository, iamQueryFacade);
  const updateCredentials = new UpdateCredentialsService(
    userRepository,
    iamQueryFacade,
  );
  const inactivateUser = new InactivateUserService(
    userRepository,
    peopleManagementLookup,
    lessonsPeople,
  );
  const activateUser = new ActivateUserService(userRepository);
  const listUsers = new ListUsersService(userRepository);
  const iamFacade = new IamFacade(
    userRepository,
    updateCredentials,
    inactivateUser,
    activateUser,
    peopleManagementFacade,
  );

  const authenticateUser = new AuthenticateUserService(
    userRepository,
    peopleManagementLookup,
    tokenSigner,
  );
  const getCurrentUser = new GetCurrentUserService(
    userRepository,
    peopleManagementLookup,
  );

  // Multi-vínculo (2026-12-12): vínculos da pessoa + revogação das contas desligadas na mesma transação.
  const peopleTransactions: TransactionRunner = (work) => runInTransaction(db, work);
  const registerMember = new RegisterMemberService(
    memberRepository,
    peopleQueryFacade,
    iamFacade,
  );
  const linkUserToMember = new LinkUserToMemberService(
    memberRepository,
    iamFacade,
  );
  const changeMemberAffiliations = new ChangeMemberAffiliationsService(
    memberRepository,
    iamFacade,
    lessonsPeople,
    peopleTransactions,
  );
  const listLinkableUsers = new ListLinkableUsersService(memberRepository, iamFacade);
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

  // --- Attendance Tracking ---
  const peopleManagementContacts: PeopleManagementContactsContract =
    deps.peopleManagementContacts ?? peopleManagementFacade;
  const attendanceEnrollmentsFacade = deps.enrollments ?? enrollmentsFacade;
  const attendanceAcademicCatalogFacade: AcademicCatalogContract =
    deps.academicCatalog ?? academicCatalogFacade;
  // --- Upload de arquivos (spec 01 §4.8, ADR-024/025/026) ---
  const objectStorageFacade: ObjectStorageFacade =
    deps.objectStorageFacade ?? (config.s3 ? new S3ObjectStorageFacade(config.s3) : new UnavailableObjectStorageFacade());
  if (objectStorageFacade instanceof S3ObjectStorageFacade && config.nodeEnv !== 'production') {
    // Em desenvolvimento o bucket do MinIO é criado na primeira subida; falha aqui não derruba a API.
    await objectStorageFacade.ensureBucket().catch((error: unknown) => {
      deps.logger.warn({ err: error }, 'object storage bucket check failed');
    });
  }
  const sharedFileUploadFacade = new FileUploadFacade(new DrizzleFileUploadRepository(db), objectStorageFacade);
  const fileUploadFacade: FileUploadConsumerContract = deps.fileUpload ?? {
    async consumeUpload(input, transaction) {
      await sharedFileUploadFacade.consumeUpload({ ...input, ...(transaction ? { transaction } : {}) });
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
    enrollmentsFacade: attendanceEnrollmentsFacade,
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
    academicCatalogFacade: attendanceAcademicCatalogFacade,
    enrollmentsFacade: attendanceEnrollmentsFacade,
    lessonsFacade,
    peopleManagementFacade: peopleManagementContacts,
  });
  const listAbsenceJustificationsService = new ListAbsenceJustificationsService({
    attendanceQueryFacade,
    peopleManagementFacade: peopleManagementContacts,
  });

  const academicCatalog =
    deps.enrollmentDependencies?.academicCatalog ?? academicCatalogFacade;
  const attendanceTracking =
    deps.enrollmentDependencies?.attendanceTracking ?? attendanceTrackingFacade;
  const lessons =
    deps.enrollmentDependencies?.lessons ?? lessonsFacade;
  const peopleManagement =
    deps.enrollmentDependencies?.peopleManagement ?? peopleManagementFacade;
  const updateSubjects = new UpdateEnrollmentSubjectsService(
    enrollmentCommands,
    enrollmentQuery,
    academicCatalog,
  );
  const enrollmentServices = {
    addSubject: new AddEnrollmentSubjectService(updateSubjects),
    removeSubject: new RemoveEnrollmentSubjectService(updateSubjects),
    getEnrollment: new GetEnrollmentService(
      enrollmentRepository,
      peopleManagement,
    ),
  };

  const createCourse = new CreateCourseService(courseRepository, academicCatalogQueryFacade);
  const updateCourseDetails = new UpdateCourseDetailsService(courseRepository, academicCatalogQueryFacade);
  const activateCourse = new ActivateCourseService(courseRepository);
  const inactivateCourse = new InactivateCourseService(courseRepository);
  const addCourseSubject = new AddCourseSubjectService(courseRepository);
  const updateCourseSubjectPrerequisites = new UpdateCourseSubjectPrerequisitesService(courseRepository);
  const removeCourseSubject = new RemoveCourseSubjectService(
    courseRepository,
    classroomGroupRepository,
    lessonsFacade,
    deps.enrollmentsClassroom ?? enrollmentsFacade,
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
    deps.peopleManagementTeacherValidation ?? peopleManagementFacade,
  );
  const assignClassroomTeacher = new AssignClassroomTeacherService(
    classroomGroupRepository,
    academicCatalogQueryFacade,
    deps.peopleManagementTeacherValidation ?? peopleManagementFacade,
  );
  const startClassroomClasses = new StartClassroomClassesService(classroomGroupRepository);
  const closeClassroomGroup = new CloseClassroomGroupService(classroomGroupRepository);
  const cancelClassroomGroup = new CancelClassroomGroupService(classroomGroupRepository);
  const listClassroomGroups = new ListClassroomGroupsService(classroomGroupRepository);
  const getClassroomGroup = new GetClassroomGroupService(classroomGroupRepository);

  const lessonFileUpload: FileUploadLessonConsumerContract = deps.lessonFileUpload ?? sharedFileUploadFacade;
  const objectStorage: ObjectStorageLessonConsumerContract = deps.objectStorage ?? objectStorageFacade;
  const lessonsControllerDeps = {
    scheduleLesson: new ScheduleLessonService(
      lessonRepository,
      lessonsQueryFacade,
      academicCatalogFacade,
      deps.peopleManagementTeacherValidation ?? peopleManagementFacade,
    ),
    updateLesson: new UpdateLessonService(lessonRepository, lessonsQueryFacade),
    attachLessonMaterial: new AttachLessonMaterialService(lessonRepository, lessonFileUpload),
    removeLessonMaterial: new RemoveLessonMaterialService(lessonRepository, lessonFileUpload),
    markLessonAsTaught: new MarkLessonAsTaughtService(
      lessonRepository,
      enrollmentsFacade,
      attendanceTrackingFacade,
    ),
    cancelLesson: new CancelLessonService(lessonRepository, attendanceTrackingFacade),
    removeLesson: new RemoveLessonService(lessonRepository),
    getLessonDetails: new GetLessonDetailsService(
      lessonRepository,
      enrollmentsFacade,
      lessonFileUpload,
      objectStorage,
    ),
    listLessons: new ListLessonsService(
      lessonRepository,
      enrollmentsFacade,
      academicCatalogFacade,
    ),
    lessonsQueryFacade,
    tokenVerifier,
    cookieName: config.cookie.name,
  };

  const app = await buildApp({
    logger: deps.logger,
    fileUploads: {
      tokenVerifier,
      cookieName: config.cookie.name,
      fileUploadFacade: sharedFileUploadFacade,
    },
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
      listLinkableUsers,
      updateMemberDetails,
      inactivateMember,
      reactivateMember,
      getMember,
      listMembers,
      changeMemberAffiliations,
      tokenVerifier,
      cookieName: config.cookie.name,
    },
    attendanceTracking: {
      authenticate: createAuthenticator(tokenVerifier, config.cookie.name),
      recordAttendanceService,
      updateAttendanceService,
      requestAbsenceJustificationService,
      approveAbsenceJustificationService,
      rejectAbsenceJustificationService,
      getStudentAttendanceSummaryService,
      listAbsenceJustificationsService,
    },
    lessons: lessonsControllerDeps,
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

  return {
    app,
    iamFacade,
    academicCatalogFacade,
    peopleManagementFacade,
    enrollmentsFacade,
    enrollmentServices,
    attendanceTrackingFacade,
    attendanceQueryFacade,
    fileUploadFacade: sharedFileUploadFacade,
    people: {
      registerMember,
      linkUserToMember,
      updateMemberDetails,
      inactivateMember,
      reactivateMember,
      getMember,
      listMembers,
      changeMemberAffiliations,
      tokenVerifier,
      cookieName: config.cookie.name,
    },
  };
}