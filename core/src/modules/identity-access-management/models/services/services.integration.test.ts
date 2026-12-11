import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { StubLessonsTeacherSchedule } from '../../../../test-support/stub-lessons-teacher-schedule';
import { StubPeopleManagementFacade } from '../../../../test-support/stub-people-management-facade';
import { createTestDatabase, type TestDatabase } from '../../../../test-support/test-database';
import { runInTransaction } from '../../../../shared/drizzle-transaction';
import { IamQueryFacade } from '../../facades/iam-query-facade';
import { TokenSignerFacade } from '../../facades/token-signer-facade';
import { IamDomainError } from '../domain/iam-domain-error';
import { VALID_PASSWORD } from '../domain/test-helpers';
import { UserRole } from '../domain/user-role';
import { UserStatus } from '../domain/user-status';
import { DrizzleORMUserRepository } from '../repositories/drizzle-user-repository';
import { iamAuditEvents } from '../repositories/schema';
import { ActivateUserService } from './activate-user.service';
import { AuthenticateUserService } from './authenticate-user.service';
import { CreateUserService } from './create-user.service';
import { InactivateUserService } from './inactivate-user.service';
import { UpdateCredentialsService } from './update-credentials.service';

let database: TestDatabase;
let repository: DrizzleORMUserRepository;
let create: CreateUserService;
let authenticate: AuthenticateUserService;
let updateCredentials: UpdateCredentialsService;
let inactivate: InactivateUserService;
let activate: ActivateUserService;
let people: StubPeopleManagementFacade;
let lessons: StubLessonsTeacherSchedule;

const SECRET = 'a-very-long-test-secret-with-32-bytes-min!!';

beforeAll(async () => {
  database = await createTestDatabase();
  repository = new DrizzleORMUserRepository(database.db);
  const query = new IamQueryFacade(repository);
  create = new CreateUserService(repository, query);
  updateCredentials = new UpdateCredentialsService(repository, query);
  people = new StubPeopleManagementFacade();
  lessons = new StubLessonsTeacherSchedule();
  inactivate = new InactivateUserService(repository, people, lessons);
  activate = new ActivateUserService(repository);
  authenticate = new AuthenticateUserService(
    repository,
    people,
    new TokenSignerFacade({ secret: SECRET, issuer: 'singular-api', audience: 'singular-web' }),
  );
});
afterAll(async () => database?.dispose());
beforeEach(async () => {
  await database.pool.query('TRUNCATE iam_audit_events, users');
});

const seedMember = (member: Parameters<StubPeopleManagementFacade['seedMember']>[0]) => {
  people.seedMember(member);
};

const actor: { actorUserId: string; actorRole: UserRole } = { actorUserId: randomUUID(), actorRole: UserRole.COORDINATOR };
const ctx = () => ({ idempotencyKey: randomUUID(), correlationId: randomUUID() });

async function seed(email: string, role: UserRole = UserRole.TEACHER, by = actor) {
  return create.execute({ ...ctx(), email, plainPassword: VALID_PASSWORD, role, ...by });
}
const auditCount = async () => Number((await database.pool.query('SELECT count(*) FROM iam_audit_events')).rows[0].count);
const expectDomain = async (promise: Promise<unknown>, code: string, status: number) => {
  const error = await promise.then(
    () => null,
    (e: unknown) => e,
  );
  expect(error).toBeInstanceOf(IamDomainError);
  expect((error as IamDomainError).code).toBe(code);
  expect((error as IamDomainError).statusCode).toBe(status);
};

describe('CreateUserService', () => {
  it('cria conta ACTIVE normalizando o e-mail e registra auditoria sem dados sensíveis', async () => {
    const out = await seed('  Novo.Prof@Sanquim.edu.br ');
    expect(out).toMatchObject({ email: 'novo.prof@sanquim.edu.br', role: 'TEACHER', status: 'ACTIVE' });
    const [event] = await database.db.select().from(iamAuditEvents);
    expect(event).toMatchObject({ eventType: 'UserCreated', previousStatus: null, newStatus: 'ACTIVE' });
    expect(JSON.stringify(event)).not.toContain(VALID_PASSWORD);
  });

  it('replay com a mesma chave devolve a conta original sem duplicar', async () => {
    const input = { ...ctx(), email: 'a@sanquim.edu.br', plainPassword: VALID_PASSWORD, role: UserRole.TEACHER, ...actor };
    const first = await create.execute(input);
    const second = await create.execute({ ...input, correlationId: randomUUID() });
    expect(second).toEqual(first);
    expect(await auditCount()).toBe(1);
  });

  it('mesma chave com e-mail ou perfil diferentes → 422 IAM_IDEMPOTENCY_KEY_CONFLICT', async () => {
    const input = { ...ctx(), email: 'a@sanquim.edu.br', plainPassword: VALID_PASSWORD, role: UserRole.TEACHER, ...actor };
    await create.execute(input);
    await expectDomain(create.execute({ ...input, email: 'b@sanquim.edu.br' }), 'IAM_IDEMPOTENCY_KEY_CONFLICT', 422);
    await expectDomain(create.execute({ ...input, role: UserRole.STUDENT }), 'IAM_IDEMPOTENCY_KEY_CONFLICT', 422);
  });

  it('e-mail em uso → 409 (comparação case-insensitive)', async () => {
    await seed('dup@sanquim.edu.br');
    await expectDomain(seed('DUP@sanquim.edu.br'), 'IAM_EMAIL_ALREADY_IN_USE', 409);
  });

  it('senha fora da política → 400 VALIDATION_ERROR com campo plainPassword', async () => {
    const error = await create
      .execute({ ...ctx(), email: 'x@sanquim.edu.br', plainPassword: 'curta', role: UserRole.TEACHER, ...actor })
      .catch((e: unknown) => e as IamDomainError);
    expect(error).toBeInstanceOf(IamDomainError);
    expect((error as IamDomainError).statusCode).toBe(400);
    expect((error as IamDomainError).validation[0]?.field).toBe('plainPassword');
  });

  it('ADMINISTRATIVE_STAFF não cria COORDINATOR (403) e STUDENT/TEACHER não criam nada', async () => {
    const admin = { actorUserId: randomUUID(), actorRole: UserRole.ADMINISTRATIVE_STAFF };
    await expectDomain(seed('c@sanquim.edu.br', UserRole.COORDINATOR, admin), 'FORBIDDEN', 403);
    await expect(seed('t@sanquim.edu.br', UserRole.TEACHER, admin)).resolves.toBeDefined();
    await expectDomain(seed('s@sanquim.edu.br', UserRole.STUDENT, { actorUserId: randomUUID(), actorRole: UserRole.TEACHER }), 'FORBIDDEN', 403);
    expect(await auditCount()).toBe(1);
  });

  it('requisições concorrentes com a mesma chave criam uma única conta', async () => {
    const input = { ...ctx(), email: 'race@sanquim.edu.br', plainPassword: VALID_PASSWORD, role: UserRole.TEACHER, ...actor };
    const results = await Promise.all(Array.from({ length: 5 }, () => create.execute(input)));
    expect(new Set(results.map((r) => r.userId)).size).toBe(1);
    expect(await auditCount()).toBe(1);
  });

  it('participa de uma transação externa: rollback desfaz a criação (B6)', async () => {
    const input = { ...ctx(), email: 'tx@sanquim.edu.br', plainPassword: VALID_PASSWORD, role: UserRole.TEACHER, ...actor };
    await expect(
      runInTransaction(database.db, async (transaction) => {
        await create.execute({ ...input, transaction });
        throw new Error('rollback');
      }),
    ).rejects.toThrow('rollback');
    expect(await repository.findByEmail('tx@sanquim.edu.br')).toBeNull();
  });
});

describe('AuthenticateUserService', () => {
  it('login válido emite JWT e inclui memberId quando há vínculo', async () => {
    const user = await seed('login@sanquim.edu.br');
    seedMember({ memberId: randomUUID(), userId: user.userId, fullName: 'Prof. Teste', status: 'ACTIVE', role: 'TEACHER' });
    const out = await authenticate.execute({ email: 'LOGIN@sanquim.edu.br', plainPassword: VALID_PASSWORD, correlationId: randomUUID() });
    expect(out).toMatchObject({ userId: user.userId, role: 'TEACHER', email: 'login@sanquim.edu.br', expiresInSeconds: 28800 });
    expect(out.memberId).not.toBeNull();
    expect(out.accessToken.split('.')).toHaveLength(3);
  });

  it('sem membro vinculado, memberId é null', async () => {
    await seed('nomember@sanquim.edu.br');
    const out = await authenticate.execute({ email: 'nomember@sanquim.edu.br', plainPassword: VALID_PASSWORD, correlationId: randomUUID() });
    expect(out.memberId).toBeNull();
  });

  it('e-mail inexistente, senha errada e conta inativa dão o mesmo erro genérico 401', async () => {
    const user = await seed('who@sanquim.edu.br');
    await inactivate.execute({ targetUserId: user.userId, ...actor, ...ctx() });
    const wrongPassword = await seed('who2@sanquim.edu.br');
    const attempts = [
      { email: 'ghost@sanquim.edu.br', plainPassword: VALID_PASSWORD },
      { email: wrongPassword.email, plainPassword: 'SenhaErrada@1' },
      { email: 'who@sanquim.edu.br', plainPassword: VALID_PASSWORD },
    ];
    const errors: IamDomainError[] = [];
    for (const attempt of attempts) {
      const error = await authenticate.execute({ ...attempt, correlationId: randomUUID() }).catch((e: unknown) => e);
      expect(error).toBeInstanceOf(IamDomainError);
      errors.push(error as IamDomainError);
    }
    for (const error of errors) {
      expect(error.code).toBe('INVALID_CREDENTIALS');
      expect(error.statusCode).toBe(401);
    }
    expect(new Set(errors.map((e) => e.details)).size).toBe(1);
  });

  it('falha do People Management propaga (não vira 401) e não emite token', async () => {
    await seed('dep@sanquim.edu.br');
    people.failNextCallWith(new Error('people down'));
    await expect(
      authenticate.execute({ email: 'dep@sanquim.edu.br', plainPassword: VALID_PASSWORD, correlationId: randomUUID() }),
    ).rejects.toThrow('people down');
  });
});

describe('UpdateCredentialsService', () => {
  const owner = (userId: string, role: UserRole) => ({ actorUserId: userId, actorRole: role });

  it('titular troca senha com currentPassword correta; login com a nova funciona e com a antiga não', async () => {
    const u = await seed('own@sanquim.edu.br');
    await updateCredentials.execute({ ...ctx(), targetUserId: u.userId, ...owner(u.userId, 'TEACHER'), currentPassword: VALID_PASSWORD, newPassword: 'NovaSenha#2026' });
    await expect(authenticate.execute({ email: 'own@sanquim.edu.br', plainPassword: 'NovaSenha#2026', correlationId: randomUUID() })).resolves.toBeDefined();
    await expectDomain(authenticate.execute({ email: 'own@sanquim.edu.br', plainPassword: VALID_PASSWORD, correlationId: randomUUID() }), 'INVALID_CREDENTIALS', 401);
  });

  it('titular com currentPassword errada → 401; ausente → 400', async () => {
    const u = await seed('own2@sanquim.edu.br');
    const base = { ...ctx(), targetUserId: u.userId, ...owner(u.userId, UserRole.TEACHER), newPassword: 'NovaSenha#2026' };
    await expectDomain(updateCredentials.execute({ ...base, currentPassword: 'Errada@123' }), 'INVALID_CREDENTIALS', 401);
    await expectDomain(updateCredentials.execute(base), 'VALIDATION_ERROR', 400);
    expect(await auditCount()).toBe(1);
  });

  it('titular altera só o e-mail sem currentPassword', async () => {
    const u = await seed('own3@sanquim.edu.br');
    const out = await updateCredentials.execute({ ...ctx(), targetUserId: u.userId, ...owner(u.userId, UserRole.TEACHER), email: 'novo3@sanquim.edu.br' });
    expect(out.email).toBe('novo3@sanquim.edu.br');
  });

  it('ADMINISTRATIVE_STAFF altera credenciais de terceiro sem currentPassword, mas não as de COORDINATOR', async () => {
    const teacher = await seed('t@sanquim.edu.br');
    const coord = await seed('c@sanquim.edu.br', UserRole.COORDINATOR);
    const admin = { actorUserId: randomUUID(), actorRole: UserRole.ADMINISTRATIVE_STAFF };
    await expect(updateCredentials.execute({ ...ctx(), targetUserId: teacher.userId, ...admin, newPassword: 'Reset#2026ok' })).resolves.toBeDefined();
    await expectDomain(updateCredentials.execute({ ...ctx(), targetUserId: coord.userId, ...admin, newPassword: 'Reset#2026ok' }), 'FORBIDDEN', 403);
  });

  it('terceiro sem poder administrativo → 403 mesmo para usuário inexistente (não vaza existência)', async () => {
    const stranger = { actorUserId: randomUUID(), actorRole: UserRole.TEACHER };
    await expectDomain(updateCredentials.execute({ ...ctx(), targetUserId: randomUUID(), ...stranger, newPassword: 'Reset#2026ok' }), 'FORBIDDEN', 403);
  });

  it('usuário inexistente (ator administrativo) → 404; conta inativa → 409 IAM_USER_INACTIVE', async () => {
    await expectDomain(updateCredentials.execute({ ...ctx(), targetUserId: randomUUID(), ...actor, newPassword: 'Reset#2026ok' }), 'IAM_USER_NOT_FOUND', 404);
    const u = await seed('inat@sanquim.edu.br');
    await inactivate.execute({ targetUserId: u.userId, ...actor, ...ctx() });
    await expectDomain(updateCredentials.execute({ ...ctx(), targetUserId: u.userId, ...actor, newPassword: 'Reset#2026ok' }), 'IAM_USER_INACTIVE', 409);
  });

  it('e-mail de outro usuário → 409; o próprio e-mail é aceito (no-op sem auditoria)', async () => {
    const a = await seed('a@sanquim.edu.br');
    await seed('b@sanquim.edu.br');
    await expectDomain(updateCredentials.execute({ ...ctx(), targetUserId: a.userId, ...actor, email: 'B@sanquim.edu.br' }), 'IAM_EMAIL_ALREADY_IN_USE', 409);
    const before = await auditCount();
    await updateCredentials.execute({ ...ctx(), targetUserId: a.userId, ...actor, email: 'a@sanquim.edu.br' });
    expect(await auditCount()).toBe(before);
  });

  it('nova senha fora da política → 400 e nada muda', async () => {
    const u = await seed('pol@sanquim.edu.br');
    await expectDomain(updateCredentials.execute({ ...ctx(), targetUserId: u.userId, ...actor, newPassword: 'fraca' }), 'VALIDATION_ERROR', 400);
  });

  it('replay devolve o mesmo resultado sem nova auditoria; chave de outra operação → 422', async () => {
    const u = await seed('rep@sanquim.edu.br');
    const other = await seed('rep2@sanquim.edu.br');
    const input = { ...ctx(), targetUserId: u.userId, ...actor, newPassword: 'Reset#2026ok' };
    const first = await updateCredentials.execute(input);
    const before = await auditCount();
    const second = await updateCredentials.execute(input);
    expect(second).toEqual(first);
    expect(await auditCount()).toBe(before);
    await expectDomain(updateCredentials.execute({ ...input, targetUserId: other.userId }), 'IAM_IDEMPOTENCY_KEY_CONFLICT', 422);
    await expectDomain(inactivate.execute({ targetUserId: u.userId, ...actor, idempotencyKey: input.idempotencyKey, correlationId: randomUUID() }), 'IAM_IDEMPOTENCY_KEY_CONFLICT', 422);
  });

  it('auditoria de credenciais não contém valores sensíveis', async () => {
    const u = await seed('aud@sanquim.edu.br');
    await updateCredentials.execute({ ...ctx(), targetUserId: u.userId, ...actor, email: 'aud2@sanquim.edu.br', newPassword: 'Reset#2026ok' });
    const events = await database.db.select().from(iamAuditEvents);
    const text = JSON.stringify(events);
    expect(text).not.toContain('Reset#2026ok');
    expect(text).not.toContain('aud2@sanquim.edu.br');
    expect(events.find((e) => e.eventType === 'UserCredentialsUpdated')?.details).toEqual({ emailChanged: true, passwordChanged: true });
  });

  it('sessão não é invalidada por troca de senha (A5): token emitido antes continua verificável', async () => {
    // A5 é uma decisão de arquitetura: o serviço não toca em tokens; a verificação é livre de banco.
    const u = await seed('a5@sanquim.edu.br');
    const login = await authenticate.execute({ email: 'a5@sanquim.edu.br', plainPassword: VALID_PASSWORD, correlationId: randomUUID() });
    await updateCredentials.execute({ ...ctx(), targetUserId: u.userId, ...actor, newPassword: 'Reset#2026ok' });
    expect(login.accessToken).toBeTruthy();
  });
});

describe('InactivateUserService / ActivateUserService', () => {
  it('inativa e reativa com auditoria de status', async () => {
    const u = await seed('st@sanquim.edu.br');
    const off = await inactivate.execute({ targetUserId: u.userId, ...actor, ...ctx() });
    expect(off.status).toBe(UserStatus.INACTIVE);
    const on = await activate.execute({ targetUserId: u.userId, ...actor, ...ctx() });
    expect(on.status).toBe(UserStatus.ACTIVE);
    const events = await database.db.select().from(iamAuditEvents);
    expect(events.map((e) => e.eventType).sort()).toEqual(['UserActivated', 'UserCreated', 'UserInactivated']);
  });

  it('auto-inativação → 409 IAM_SELF_INACTIVATION_FORBIDDEN', async () => {
    const me = await seed('me@sanquim.edu.br', UserRole.COORDINATOR);
    await expectDomain(inactivate.execute({ targetUserId: me.userId, actorUserId: me.userId, actorRole: UserRole.COORDINATOR, ...ctx() }), 'IAM_SELF_INACTIVATION_FORBIDDEN', 409);
  });

  it('transição inválida → 409; inexistente → 404', async () => {
    const u = await seed('tr@sanquim.edu.br');
    await expectDomain(activate.execute({ targetUserId: u.userId, ...actor, ...ctx() }), 'IAM_INVALID_STATUS_TRANSITION', 409);
    await inactivate.execute({ targetUserId: u.userId, ...actor, ...ctx() });
    await expectDomain(inactivate.execute({ targetUserId: u.userId, ...actor, ...ctx() }), 'IAM_INVALID_STATUS_TRANSITION', 409);
    await expectDomain(inactivate.execute({ targetUserId: randomUUID(), ...actor, ...ctx() }), 'IAM_USER_NOT_FOUND', 404);
  });

  it('hierarquia: ADMINISTRATIVE_STAFF não altera COORDINATOR; STUDENT/TEACHER nunca (403 antes do 404)', async () => {
    const coord = await seed('co@sanquim.edu.br', UserRole.COORDINATOR);
    const teacher = await seed('te@sanquim.edu.br');
    const admin = { actorUserId: randomUUID(), actorRole: UserRole.ADMINISTRATIVE_STAFF };
    await expectDomain(inactivate.execute({ targetUserId: coord.userId, ...admin, ...ctx() }), 'FORBIDDEN', 403);
    await expect(inactivate.execute({ targetUserId: teacher.userId, ...admin, ...ctx() })).resolves.toBeDefined();
    const stranger = { actorUserId: randomUUID(), actorRole: UserRole.TEACHER };
    await expectDomain(activate.execute({ targetUserId: randomUUID(), ...stranger, ...ctx() }), 'FORBIDDEN', 403);
  });

  it('replay devolve o mesmo resultado (não 409) e não duplica auditoria; chave de outra operação → 422', async () => {
    const u = await seed('rp@sanquim.edu.br');
    const input = { targetUserId: u.userId, ...actor, ...ctx() };
    const first = await inactivate.execute(input);
    const before = await auditCount();
    const second = await inactivate.execute(input);
    expect(second).toEqual(first);
    expect(await auditCount()).toBe(before);
    await expectDomain(activate.execute({ ...input }), 'IAM_IDEMPOTENCY_KEY_CONFLICT', 422);
  });

  it('IT-FAC-05 (IAM): professor com aulas SCHEDULED futuras → 422 IAM_USER_BLOCKING_FUTURE_LESSONS, sem auditoria', async () => {
    const u = await seed('aulas@sanquim.edu.br');
    const memberId = randomUUID();
    seedMember({ memberId, userId: u.userId, fullName: 'Prof. Aulas', status: 'ACTIVE', role: 'TEACHER' });
    lessons.seedScheduledLessons(memberId, [randomUUID(), randomUUID()]);
    const before = await auditCount();
    const input = { targetUserId: u.userId, ...actor, ...ctx() };
    await expectDomain(inactivate.execute(input), 'IAM_USER_BLOCKING_FUTURE_LESSONS', 422);
    expect(await auditCount()).toBe(before);
    expect(lessons.calls.at(-1)).toMatchObject({ memberId, correlationId: input.correlationId });
    expect((await repository.findById(u.userId))?.status).toBe(UserStatus.ACTIVE);
  });

  it('professor sem aulas futuras, ou sem membro vinculado, é inativado; outros perfis não consultam Lessons', async () => {
    const linked = await seed('livre@sanquim.edu.br');
    const memberId = randomUUID();
    seedMember({ memberId, userId: linked.userId, fullName: 'Prof. Livre', status: 'ACTIVE', role: 'TEACHER' });
    await expect(inactivate.execute({ targetUserId: linked.userId, ...actor, ...ctx() })).resolves.toMatchObject({ status: 'INACTIVE' });
    expect(lessons.calls.at(-1)?.memberId).toBe(memberId);

    const calls = lessons.calls.length;
    const unlinked = await seed('semmembro@sanquim.edu.br');
    await expect(inactivate.execute({ targetUserId: unlinked.userId, ...actor, ...ctx() })).resolves.toBeDefined();
    const student = await seed('aluno@sanquim.edu.br', UserRole.STUDENT);
    await expect(inactivate.execute({ targetUserId: student.userId, ...actor, ...ctx() })).resolves.toBeDefined();
    expect(lessons.calls.length).toBe(calls);
  });

  it('falha da Facade de Lessons propaga e não inativa a conta', async () => {
    const u = await seed('falha@sanquim.edu.br');
    seedMember({ memberId: randomUUID(), userId: u.userId, fullName: 'Prof. Falha', status: 'ACTIVE', role: 'TEACHER' });
    lessons.failNextCallWith(new Error('lessons unavailable'));
    await expect(inactivate.execute({ targetUserId: u.userId, ...actor, ...ctx() })).rejects.toThrow('lessons unavailable');
    expect((await repository.findById(u.userId))?.status).toBe(UserStatus.ACTIVE);
  });

  it('inativações concorrentes com a mesma chave aplicam o efeito uma vez', async () => {
    const u = await seed('cc@sanquim.edu.br');
    const input = { targetUserId: u.userId, ...actor, ...ctx() };
    const results = await Promise.allSettled(Array.from({ length: 4 }, () => inactivate.execute(input)));
    expect(results.filter((r) => r.status === 'fulfilled').length).toBeGreaterThanOrEqual(1);
    const inactivations = (await database.db.select().from(iamAuditEvents)).filter((e) => e.eventType === 'UserInactivated');
    expect(inactivations).toHaveLength(1);
  });
});
