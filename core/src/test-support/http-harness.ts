import { randomUUID } from 'node:crypto';
import { Writable } from 'node:stream';
import type {
  FastifyInstance,
  InjectOptions,
  LightMyRequestResponse,
} from 'fastify';
import { buildApp } from '../app';
import { bootstrap, type Application } from '../bootstrap';
import { LessonsQueryFacade } from '../modules/lessons/facades/lessons-query-facade';
import { Lesson, type LessonProps, type LessonStatus } from '../modules/lessons/models/domain/lesson';
import type {
  LessonAuditMetadata,
  LessonListFilter,
  LessonReportQueryFilter,
  LessonRepository,
  LessonScheduleConflictQuery,
  ProcessedLessonOperation,
  TaughtLessonsHistoryFilter,
} from '../modules/lessons/models/repositories/lesson-repository';
import type { TransactionContext } from '../shared/transaction-context';
import { AcademicCatalogLessonConsumerFacade } from './stub-academic-catalog-facade';
import { StubAttendanceTrackingFacade } from './stub-attendance-tracking-facade';
import { StubEnrollmentsFacade } from './stub-enrollments-facade';
import { StubFileUploadFacade } from './stub-file-upload-facade';
import { StubLessonsPeopleManagementFacade } from './stub-lessons-people-management-facade';
import { StubObjectStorageFacade } from './stub-object-storage-facade';
import { DrizzleORMUserRepository } from '../modules/identity-access-management/models/repositories/drizzle-user-repository';
import { User } from '../modules/identity-access-management/models/domain/user';
import { UserRole } from '../modules/identity-access-management/models/domain/user-role';
import { UserAuditEventType } from '../modules/identity-access-management/models/repositories/user-repository';
import { UserStatus } from '../modules/identity-access-management/models/domain/user-status';
import { loadConfig, type AppConfig } from '../shared/config';
import { createLogger } from '../shared/logger';
import { StubAcademicCatalogFacade } from './stub-academic-catalog-facade';
import { StubLessonsFacade } from './stub-lessons-facade';
import { StubPeopleManagementFacade } from './stub-people-management-facade';
import type { TestDatabase } from './test-database';
import { Member } from '../modules/people-management/models/domain/member';
import { MemberAffiliationType } from '../modules/people-management/models/domain/member-affiliation-type';
import { DrizzleORMMemberRepository } from '../modules/people-management/models/repositories/drizzle-member-repository';
import { MemberAuditEventType } from '../modules/people-management/models/repositories/member-repository';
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
} from '../modules/lessons/models/services';

export const PASSWORD = 'TestPassword123!';
export const TEST_SECRET = 'integration-test-secret-not-for-production-123456';

export function testConfig(overrides: Partial<AppConfig> = {}): AppConfig {
  const defaults = loadConfig({
    NODE_ENV: 'test',
    DATABASE_URL: 'postgres://localhost/singular_test',
    JWT_SECRET: TEST_SECRET,
    LOG_LEVEL: 'debug',
    PASSWORD_HASH_MEMORY_KIB: '8192',
    PASSWORD_HASH_TIME_COST: '1',
    PASSWORD_HASH_PARALLELISM: '1',
  });
  return {
    ...defaults,
    ...overrides,
    jwt: { ...defaults.jwt, ...overrides.jwt },
    cookie: { ...defaults.cookie, ...overrides.cookie },
    passwordHasher: { ...defaults.passwordHasher, ...overrides.passwordHasher },
  };
}

class HarnessLessonRepository implements LessonRepository {
  private readonly items = new Map<string, LessonProps>();

  async findById(lessonId: string): Promise<Lesson | null> {
    const snap = this.items.get(lessonId);
    return snap ? Lesson.with(snap) : null;
  }

  async findByIdempotencyKey(_idempotencyKey: string): Promise<Lesson | null> {
    return null;
  }

  async findConflictingLessons(params: LessonScheduleConflictQuery): Promise<Lesson[]> {
    return [...this.items.values()]
      .filter(
        (item) =>
          item.lessonId !== params.excludeLessonId &&
          item.scheduledFor === params.scheduledFor &&
          (item.status ?? 'SCHEDULED') === 'SCHEDULED' &&
          (item.classroomGroupId === params.classroomGroupId || item.memberId === params.memberId),
      )
      .map((snap) => Lesson.with(snap));
  }

  async findTaughtHistory(
    _filter: TaughtLessonsHistoryFilter,
  ): Promise<{ items: Lesson[]; totalItems: number; totalWorkloadMinutes: number }> {
    return { items: [], totalItems: 0, totalWorkloadMinutes: 0 };
  }

  async findPage(filter: LessonListFilter): Promise<{ items: Lesson[]; total: number }> {
    const items = [...this.items.values()]
      .filter((item) =>
        (!filter.classroomGroupId || item.classroomGroupId === filter.classroomGroupId) &&
        (!filter.subjectId || item.subjectId === filter.subjectId) &&
        (!filter.memberId || item.memberId === filter.memberId) &&
        (!filter.status || item.status === filter.status) &&
        (!filter.startDate || item.scheduledFor >= filter.startDate) &&
        (!filter.endDate || item.scheduledFor <= filter.endDate),
      )
      .sort((a, b) =>
        a.scheduledFor.localeCompare(b.scheduledFor) ||
        a.startTime.localeCompare(b.startTime) ||
        a.lessonId.localeCompare(b.lessonId),
      );
    const offset = (filter.page - 1) * filter.limit;
    return {
      items: items.slice(offset, offset + filter.limit).map((snapshot) => Lesson.with(snapshot)),
      total: items.length,
    };
  }

  async findForReport(
    _filter: LessonReportQueryFilter,
  ): Promise<{ lessons: Lesson[]; totalCount: number }> {
    return { lessons: [], totalCount: 0 };
  }

  async listTaughtLessonIdsForClassroomSubject(
    _classroomGroupId: string,
    _subjectId: string,
  ): Promise<string[]> {
    return [];
  }

  async hasScheduledLessonsByClassroomAndSubject(
    _classroomGroupId: string,
    _subjectId?: string,
  ): Promise<boolean> {
    return false;
  }

  async hasScheduledLessonsForTeacher(
    memberId: string,
    referenceDate?: Date | null,
  ): Promise<Lesson[]> {
    const fromDate = referenceDate ? referenceDate.toISOString().slice(0, 10) : null;
    return [...this.items.values()]
      .filter(
        (snap) =>
          snap.memberId === memberId &&
          (snap.status ?? 'SCHEDULED') === 'SCHEDULED' &&
          (!fromDate || snap.scheduledFor >= fromDate),
      )
      .map((snap) => Lesson.with(snap));
  }

  async hasLessonsBySubjectAndClassrooms(
    _subjectId: string,
    _classroomGroupIds?: string[],
  ): Promise<Lesson[]> {
    return [];
  }

  async hasLessonsBySubject(_subjectId: string): Promise<boolean> {
    return false;
  }

  async create(lesson: Lesson, _auditMetadata: LessonAuditMetadata): Promise<Lesson> {
    const snap = lesson.toSnapshot();
    this.items.set(snap.lessonId, snap);
    return Lesson.with(snap);
  }

  async save(lesson: Lesson, _auditMetadata?: LessonAuditMetadata): Promise<void> {
    const snap = lesson.toSnapshot();
    this.items.set(snap.lessonId, snap);
  }

  async findProcessedOperation(
    _idempotencyKey: string,
  ): Promise<ProcessedLessonOperation | null> {
    return null;
  }

  withTransaction(_transaction: TransactionContext): LessonRepository {
    return this;
  }
}

export interface TestActorHeaders {
  userId?: string;
  role?: 'STUDENT' | 'TEACHER' | 'COORDINATOR' | 'ADMINISTRATIVE_STAFF';
  memberId?: string | null;
  correlationId?: string;
  idempotencyKey?: string;
}

export interface HttpTestHarness {
  app: FastifyInstance;
  deps: {
    lessonRepository: HarnessLessonRepository;
    lessonsQueryFacade: LessonsQueryFacade;
    academicCatalogFacade: AcademicCatalogLessonConsumerFacade;
    peopleManagementFacade: StubLessonsPeopleManagementFacade;
    fileUploadFacade: StubFileUploadFacade;
    storageFacade: StubObjectStorageFacade;
    enrollmentsFacade: StubEnrollmentsFacade;
    attendanceTrackingFacade: StubAttendanceTrackingFacade;
  };
  buildHeaders: (actor?: TestActorHeaders) => Record<string, string>;
  close: () => Promise<void>;
}

export async function createHttpTestHarness(): Promise<HttpTestHarness> {
  const lessonRepository = new HarnessLessonRepository();
  const lessonsQueryFacade = new LessonsQueryFacade(lessonRepository);
  const academicCatalogFacade = new AcademicCatalogLessonConsumerFacade();
  const peopleManagementFacade = new StubLessonsPeopleManagementFacade();
  const fileUploadFacade = new StubFileUploadFacade();
  const storageFacade = new StubObjectStorageFacade();
  const enrollmentsFacade = new StubEnrollmentsFacade();
  const attendanceTrackingFacade = new StubAttendanceTrackingFacade();

  const deps: HttpTestHarness['deps'] = {
    lessonRepository,
    lessonsQueryFacade,
    academicCatalogFacade,
    peopleManagementFacade,
    fileUploadFacade,
    storageFacade,
    enrollmentsFacade,
    attendanceTrackingFacade,
  };

  const scheduleLesson = new ScheduleLessonService(
    lessonRepository,
    lessonsQueryFacade,
    academicCatalogFacade,
    peopleManagementFacade,
  );
  const updateLesson = new UpdateLessonService(lessonRepository, lessonsQueryFacade);
  const attachLessonMaterial = new AttachLessonMaterialService(
    lessonRepository,
    fileUploadFacade,
  );
  const removeLessonMaterial = new RemoveLessonMaterialService(
    lessonRepository,
    fileUploadFacade,
  );
  const markLessonAsTaught = new MarkLessonAsTaughtService(
    lessonRepository,
    enrollmentsFacade,
    attendanceTrackingFacade,
  );
  const cancelLesson = new CancelLessonService(lessonRepository, attendanceTrackingFacade);
  const removeLesson = new RemoveLessonService(lessonRepository);
  const getLessonDetails = new GetLessonDetailsService(
    lessonRepository,
    enrollmentsFacade,
    fileUploadFacade,
    storageFacade,
  );
  const listLessons = new ListLessonsService(
    lessonRepository,
    enrollmentsFacade,
    academicCatalogFacade,
  );

  const app = await buildApp({
    testActorHeaders: true,
    lessons: {
      tokenVerifier: {
        async verify() {
          throw new Error('HTTP harness uses test actor headers');
        },
      },
      cookieName: 'test-session',
      scheduleLesson,
      updateLesson,
      attachLessonMaterial,
      removeLessonMaterial,
      markLessonAsTaught,
      cancelLesson,
      removeLesson,
      getLessonDetails,
      listLessons,
      lessonsQueryFacade,
    },
  });

  const buildHeaders = (actor: TestActorHeaders = {}): Record<string, string> => {
    const headers: Record<string, string> = {
      'x-actor-user-id': actor.userId ?? '11111111-1111-4111-8111-111111111111',
      'x-actor-role': actor.role ?? 'TEACHER',
      'x-correlation-id': actor.correlationId ?? '22222222-2222-4222-8222-222222222222',
      'x-idempotency-key': actor.idempotencyKey ?? '33333333-3333-4333-8333-333333333333',
    };

    if (actor.memberId !== null) {
      headers['x-actor-member-id'] =
        actor.memberId ?? '44444444-4444-4444-8444-444444444444';
    }

    return headers;
  };

  const close = async (): Promise<void> => {
    await app.close();
  };

  return {
    app,
    deps,
    buildHeaders,
    close,
  };
}

export type { LessonStatus };

export interface HttpHarness {
  app: FastifyInstance;
  people: StubPeopleManagementFacade;
  lessons: StubLessonsFacade;
  enrollments: StubEnrollmentsFacade;
  academicCatalog: StubAcademicCatalogFacade;
  attendanceTracking: StubAttendanceTrackingFacade;
  enrollmentServices: Application['enrollmentServices'];
  logs: () => string;
  seedUser(email: string, role: UserRole, password?: string): Promise<{ userId: string; email: string }>;
  seedMember(input?: Partial<{
    fullName: string; cpf: string; cnpj: string | null; email: string; affiliation: string;
  }>): Promise<{ memberId: string; fullName: string; cpf: string; cnpj: string | null; email: string }>;
  /** Faz login pelo endpoint real e devolve o cookie `name=value`. */
  login(email: string, password?: string): Promise<string>;
  call(options: InjectOptions & { cookie?: string; key?: string | null }): Promise<LightMyRequestResponse>;
  close(): Promise<void>;
}

export async function createHttpHarness(database: TestDatabase, config: AppConfig = testConfig()): Promise<HttpHarness> {
  let captured = '';
  const destination = new Writable({
    write(chunk: Buffer, _encoding, callback) {
      captured += chunk.toString();
      callback();
    },
  });
  const logger = createLogger({ level: config.logLevel, destination });
  const people = new StubPeopleManagementFacade();
  const lessons = new StubLessonsFacade();
  const academicCatalog = new StubAcademicCatalogFacade();
  const attendanceTracking = new StubAttendanceTrackingFacade();
  const enrollments = new StubEnrollmentsFacade();
  const { app, enrollmentServices } = await bootstrap({
    config,
    db: database.db,
    logger,
    peopleManagement: people,
    peopleManagementTeacherValidation: people,
    lessons,
    lessonsPeople: lessons,
    enrollmentsClassroom: enrollments,
    enrollments,
    academicCatalog,
    enrollmentDependencies: {
      academicCatalog,
      attendanceTracking,
      lessons,
      peopleManagement: people,
    },
  });
  await app.ready();
  const repository = new DrizzleORMUserRepository(database.db);
  const memberRepository = new DrizzleORMMemberRepository(database.db);

  const harness: HttpHarness = {
    app,
    people,
    lessons,
    enrollments,
    academicCatalog,
    attendanceTracking,
    enrollmentServices,
    logs: () => captured,
    async seedUser(email, role, password = PASSWORD) {
      const user = await User.create({ email, plainPassword: password, role });
      const key = randomUUID();
      await repository.create(user, key, {
        eventType: UserAuditEventType.USER_CREATED,
        previousStatus: null,
        newStatus: UserStatus.ACTIVE,
        actorId: user.userId,
        correlationId: randomUUID(),
        idempotencyKey: key,
        details: { role },
      });
      return { userId: user.userId, email: user.email };
    },
    async seedMember(input = {}) {
      const affiliation = input.affiliation as 'STUDENT' | 'TEACHER' | 'COORDINATOR' | 'ADMINISTRATIVE_STAFF' | undefined;
      const member = Member.create({
        userId: null,
        fullName: input.fullName ?? 'John Doe',
        cpf: input.cpf ?? '52998224725',
        cnpj: input.cnpj ?? null,
        phoneCountryCode: '55',
        phoneAreaCode: '19',
        phoneNumber: '999887744',
        email: input.email ?? 'john.doe@example.com',
        addressStreet: 'Rua Teste',
        addressNumber: '17',
        addressComplement: null,
        addressNeighborhood: 'Centro',
        addressCity: 'Mogi Mirim',
        addressState: 'SP',
        addressZipCode: '13800000',
        addressCountry: 'Brasil',
        memberAffiliationTypes: [affiliation ?? MemberAffiliationType.STUDENT],
      });
      const key = randomUUID();
      await memberRepository.create(member, key, {
        eventType: MemberAuditEventType.MEMBER_CREATED,
        previousStatus: null,
        newStatus: 'ACTIVE',
        actorId: randomUUID(),
        correlationId: randomUUID(),
        idempotencyKey: key,
      });
      const props = member.toSnapshot();
      return { memberId: props.memberId, fullName: props.fullName, cpf: props.cpf, cnpj: props.cnpj, email: props.email };
    },
    async login(email, password = PASSWORD) {
      const response = await app.inject({ method: 'POST', url: '/api/v1/auth/login', payload: { email, password } });
      if (response.statusCode !== 200) throw new Error(`login failed with ${response.statusCode}: ${response.body}`);
      const cookie = response.cookies[0];
      if (!cookie) throw new Error('login did not set a cookie');
      return `${cookie.name}=${cookie.value}`;
    },
    call({ cookie, key, headers, ...rest }) {
      const merged: Record<string, string> = { ...(headers as Record<string, string> | undefined) };
      if (cookie) merged['cookie'] = cookie;
      if (key !== null && key !== undefined) merged['x-idempotency-key'] = key;
      else if (key === undefined && rest.method && rest.method !== 'GET') merged['x-idempotency-key'] = randomUUID();
      return app.inject({ ...rest, headers: merged });
    },
    close: () => app.close(),
  };
  return harness;
}
