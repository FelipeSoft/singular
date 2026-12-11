import { randomUUID } from 'node:crypto';
import { Writable } from 'node:stream';
import type { FastifyInstance, InjectOptions, LightMyRequestResponse } from 'fastify';
import { bootstrap, type Application } from '../bootstrap';
import { DrizzleORMUserRepository } from '../modules/identity-access-management/models/repositories/drizzle-user-repository';
import { User } from '../modules/identity-access-management/models/domain/user';
import { UserRole } from '../modules/identity-access-management/models/domain/user-role';
import { UserAuditEventType } from '../modules/identity-access-management/models/repositories/user-repository';
import { UserStatus } from '../modules/identity-access-management/models/domain/user-status';
import type { AppConfig } from '../shared/config';
import { createLogger } from '../shared/logger';
import { StubAcademicCatalogFacade } from './stub-academic-catalog-facade';
import { StubEnrollmentsFacade } from './stub-enrollments-facade';
import { StubAttendanceTrackingFacade } from './stub-attendance-tracking-facade';
import { StubLessonsFacade } from './stub-lessons-facade';
import { StubPeopleManagementFacade } from './stub-people-management-facade';
import type { TestDatabase } from './test-database';
import { Member } from '../modules/people-management/models/domain/member';
import { MemberAffiliationType } from '../modules/people-management/models/domain/member-affiliation-type';
import { DrizzleORMMemberRepository } from '../modules/people-management/models/repositories/drizzle-member-repository';
import { MemberAuditEventType } from '../modules/people-management/models/repositories/member-repository';

export const TEST_SECRET = 'a-very-long-test-secret-with-32-bytes-min!!';
export const PASSWORD = 'SenhaForte@2026';

export function testConfig(overrides: Partial<AppConfig> = {}): AppConfig {
  return {
    nodeEnv: 'test',
    port: 0,
    host: '127.0.0.1',
    logLevel: 'debug',
    databaseUrl: 'unused',
    jwt: { secret: TEST_SECRET, issuer: 'singular-api', audience: 'singular-web', expiresInSeconds: 28_800 },
    cookie: { name: 'singular_session', secure: false, sameSite: 'lax' },
    corsOrigins: [],
    passwordHasher: {},
    ...overrides,
  };
}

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
        memberAffiliationType: affiliation ?? MemberAffiliationType.STUDENT,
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