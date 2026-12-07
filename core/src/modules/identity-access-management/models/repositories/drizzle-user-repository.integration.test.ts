import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { createTestDatabase, type TestDatabase } from '../../../../test-support/test-database';
import { IamDomainError } from '../domain/iam-domain-error';
import { User } from '../domain/user';
import { UserRole } from '../domain/user-role';
import { UserStatus } from '../domain/user-status';
import { UserAuditEventType, type UserAuditMetadata } from './user-repository';
import { defaultInput, VALID_PASSWORD } from '../domain/test-helpers';
import { DrizzleORMUserRepository } from './drizzle-user-repository';
import { iamAuditEvents, users } from './schema';

let database: TestDatabase;
let repository: DrizzleORMUserRepository;

beforeAll(async () => {
  database = await createTestDatabase();
  repository = new DrizzleORMUserRepository(database.db);
});

afterAll(async () => {
  await database?.dispose();
});

beforeEach(async () => {
  await database.pool.query('TRUNCATE iam_audit_events, users');
});

// --- helpers ---------------------------------------------------------------
const newUser = (email: string, role: UserRole = UserRole.TEACHER) =>
  User.create(defaultInput({ email, role }));

const createdAudit = (user: User, idempotencyKey: string): UserAuditMetadata => ({
  eventType: UserAuditEventType.USER_CREATED,
  previousStatus: null,
  newStatus: UserStatus.ACTIVE,
  actorId: randomUUID(),
  correlationId: randomUUID(),
  idempotencyKey,
  details: { role: user.role },
});

async function persist(email: string, role: UserRole = UserRole.TEACHER) {
  const user = await newUser(email, role);
  const key = randomUUID();
  await repository.create(user, key, createdAudit(user, key));
  return { user, key };
}

const countRows = async (table: 'users' | 'iam_audit_events') =>
  Number((await database.pool.query(`SELECT count(*)::int AS n FROM ${table}`)).rows[0].n);

const auditRows = async () => (await database.pool.query('SELECT * FROM iam_audit_events ORDER BY occurred_at, event_id')).rows;

// ---------------------------------------------------------------------------
describe('IT-DB-01 — Round-trip do agregado User via Drizzle + .with()', () => {
  it.each(Object.values(UserRole))('persiste e reidrata com snapshot idêntico (role %s)', async (role) => {
    const { user, key } = await persist(`${role.toLowerCase()}@sanquim.edu.br`, role);

    const byId = await repository.findById(user.userId);
    const byEmail = await repository.findByEmail(user.email);
    const byKey = await repository.findByIdempotencyKey(key);

    for (const found of [byId, byEmail, byKey]) {
      expect(found).not.toBeNull();
      expect(found!.toSnapshot()).toEqual(user.toSnapshot());
    }
  });

  it('o usuário reidratado verifica a senha original (hash preservado)', async () => {
    const { user } = await persist('hash@sanquim.edu.br');
    const found = await repository.findById(user.userId);
    expect(await found!.verifyPassword(VALID_PASSWORD)).toBe(true);
  });

  it('findByEmail normaliza a entrada (trim + lowercase)', async () => {
    const { user } = await persist('maiuscula@sanquim.edu.br');
    expect((await repository.findByEmail('  MAIUSCULA@Sanquim.EDU.br '))?.userId).toBe(user.userId);
  });

  it('retorna null para usuário/e-mail/chave inexistentes e para UUID malformado (sem lançar)', async () => {
    expect(await repository.findById(randomUUID())).toBeNull();
    expect(await repository.findByEmail('ninguem@sanquim.edu.br')).toBeNull();
    expect(await repository.findByIdempotencyKey(randomUUID())).toBeNull();
    expect(await repository.findById('nao-e-uuid')).toBeNull();
    expect(await repository.findByIdempotencyKey('nao-e-uuid')).toBeNull();
  });

  it('create grava o evento UserCreated (previous_status NULL, new_status ACTIVE, details.role)', async () => {
    const { user, key } = await persist('audit@sanquim.edu.br', UserRole.COORDINATOR);
    const [event] = await auditRows();
    expect(event).toMatchObject({
      user_id: user.userId,
      event_type: 'UserCreated',
      previous_status: null,
      new_status: 'ACTIVE',
      idempotency_key: key,
      details: { role: 'COORDINATOR' },
    });
    expect(JSON.stringify(event)).not.toContain(VALID_PASSWORD);
    expect(JSON.stringify(event)).not.toContain(user.toSnapshot().passwordHash);
  });
});

// ---------------------------------------------------------------------------
describe('IT-DB-02 — Restrições de unicidade de users', () => {
  it('SQL direto: e-mail duplicado viola a constraint nomeada uq_users_email (23505)', async () => {
    const { user } = await persist('dup@sanquim.edu.br');
    const clone = await newUser('dup@sanquim.edu.br');
    await expect(
      database.db.insert(users).values({ ...clone.toSnapshot(), idempotencyKey: randomUUID() }),
    ).rejects.toMatchObject({ cause: { code: '23505', constraint: 'uq_users_email' } });
    expect(await countRows('users')).toBe(1);
    expect(user).toBeDefined();
  });

  it('create com e-mail já em uso → 409 emailAlreadyInUse, sem criar usuário nem evento de auditoria', async () => {
    await persist('mesmo@sanquim.edu.br');
    const second = await newUser('MESMO@sanquim.edu.br'); // normalizado pelo domínio
    const key = randomUUID();

    const error = await repository.create(second, key, createdAudit(second, key)).catch((e: unknown) => e);

    expect(error).toBeInstanceOf(IamDomainError);
    expect((error as IamDomainError).code).toBe('IAM_EMAIL_ALREADY_IN_USE');
    expect((error as IamDomainError).statusCode).toBe(409);
    expect(await countRows('users')).toBe(1);
    expect(await countRows('iam_audit_events')).toBe(1);
    expect(await repository.findById(second.userId)).toBeNull();
  });

  it('chave de idempotência é única em users e em iam_audit_events (SQL direto)', async () => {
    const { key } = await persist('chave@sanquim.edu.br');
    const other = await newUser('outro@sanquim.edu.br');
    await expect(
      database.db.insert(users).values({ ...other.toSnapshot(), idempotencyKey: key }),
    ).rejects.toMatchObject({ cause: { constraint: 'uq_users_idempotency_key' } });
    await expect(
      database.db.insert(iamAuditEvents).values({
        eventId: randomUUID(), userId: other.userId, eventType: 'X', newStatus: 'ACTIVE',
        actorId: randomUUID(), correlationId: randomUUID(), idempotencyKey: key,
      }),
    ).rejects.toBeDefined();
  });

  it('ON DELETE RESTRICT: não é possível apagar usuário que possui eventos de auditoria', async () => {
    const { user } = await persist('fk@sanquim.edu.br');
    await expect(database.pool.query('DELETE FROM users WHERE user_id = $1', [user.userId])).rejects.toMatchObject({
      code: '23503',
      constraint: 'fk_iam_audit_events_user_id',
    });
    expect(await countRows('users')).toBe(1);
  });
});

// ---------------------------------------------------------------------------
describe('IT-IDEMP-01 (repositório) — Replay de criação com a mesma X-Idempotency-Key (ADR-009)', () => {
  it('replay sequencial com o mesmo payload devolve o usuário original e não duplica linhas', async () => {
    const { user, key } = await persist('replay@sanquim.edu.br');
    const retry = await newUser('replay@sanquim.edu.br'); // outro userId gerado, mesmo e-mail e chave

    const result = await repository.create(retry, key, createdAudit(retry, key));

    expect(result.userId).toBe(user.userId);
    expect(result.userId).not.toBe(retry.userId);
    expect(await countRows('users')).toBe(1);
    expect(await countRows('iam_audit_events')).toBe(1);
  });

  it('replay com e-mail DIFERENTE devolve o original (ADR-009) e não cria nada', async () => {
    const { user, key } = await persist('original@sanquim.edu.br');
    const retry = await newUser('diferente@sanquim.edu.br');

    const result = await repository.create(retry, key, createdAudit(retry, key));

    expect(result.userId).toBe(user.userId);
    expect(result.email).toBe('original@sanquim.edu.br');
    expect(await countRows('users')).toBe(1);
  });

  it('CONC (derivado de CONC-03): 5 criações simultâneas com a mesma chave → 1 usuário, 1 evento, mesmo userId para todos', async () => {
    const key = randomUUID();
    const attempts = await Promise.all(
      Array.from({ length: 5 }, async () => {
        const user = await newUser('rajada@sanquim.edu.br');
        return repository.create(user, key, createdAudit(user, key));
      }),
    );

    expect(new Set(attempts.map((u) => u.userId)).size).toBe(1);
    expect(await countRows('users')).toBe(1);
    expect(await countRows('iam_audit_events')).toBe(1);
  });

  it('CONC: 5 criações simultâneas com o MESMO e-mail e chaves DIFERENTES → 1 sucesso e 4 × 409 IAM_EMAIL_ALREADY_IN_USE', async () => {
    const results = await Promise.allSettled(
      Array.from({ length: 5 }, async () => {
        const user = await newUser('corrida@sanquim.edu.br');
        const key = randomUUID();
        return repository.create(user, key, createdAudit(user, key));
      }),
    );

    const fulfilled = results.filter((r) => r.status === 'fulfilled');
    const rejected = results.filter((r): r is PromiseRejectedResult => r.status === 'rejected');
    expect(fulfilled).toHaveLength(1);
    expect(rejected).toHaveLength(4);
    for (const r of rejected) expect((r.reason as IamDomainError).code).toBe('IAM_EMAIL_ALREADY_IN_USE');
    expect(await countRows('users')).toBe(1);
    expect(await countRows('iam_audit_events')).toBe(1);
  });
});

// ---------------------------------------------------------------------------
describe('Atomicidade usuário + auditoria (rollback)', () => {
  it('create: se o evento de auditoria falha, o usuário NÃO é persistido', async () => {
    const { user: existing } = await persist('existente@sanquim.edu.br');
    const takenAuditKey = randomUUID();
    await database.db.insert(iamAuditEvents).values({
      eventId: randomUUID(), userId: existing.userId, eventType: 'UserInactivated',
      previousStatus: 'ACTIVE', newStatus: 'INACTIVE', actorId: randomUUID(),
      correlationId: randomUUID(), idempotencyKey: takenAuditKey,
    });

    const victim = await newUser('vitima@sanquim.edu.br');
    await expect(
      repository.create(victim, takenAuditKey, createdAudit(victim, takenAuditKey)),
    ).rejects.toMatchObject({ code: 'IAM_IDEMPOTENCY_KEY_CONFLICT', statusCode: 422 });

    expect(await repository.findById(victim.userId)).toBeNull();
    expect(await countRows('users')).toBe(1);
  });

  it('create exige que auditMetadata.idempotencyKey seja a mesma chave da criação (erro de programação)', async () => {
    const user = await newUser('inconsistente@sanquim.edu.br');
    await expect(
      repository.create(user, randomUUID(), createdAudit(user, randomUUID())),
    ).rejects.toThrow(/must match/);
    expect(await countRows('users')).toBe(0);
  });
});

// ---------------------------------------------------------------------------
describe('save — persistência de credenciais/status + auditoria', () => {
  const auditFor = (user: User, eventType: UserAuditMetadata['eventType'], previous: UserStatus | null, key = randomUUID()): UserAuditMetadata => ({
    eventType,
    previousStatus: previous,
    newStatus: user.status,
    actorId: randomUUID(),
    correlationId: randomUUID(),
    idempotencyKey: key,
  });

  it('inativação: persiste status/updatedAt, grava UserInactivated e preserva role, createdAt, e-mail e hash', async () => {
    const { user } = await persist('inativar@sanquim.edu.br', UserRole.STUDENT);
    const before = (await repository.findById(user.userId))!.toSnapshot();

    const loaded = (await repository.findById(user.userId))!;
    loaded.inactivate();
    const key = randomUUID();
    await repository.save(loaded, auditFor(loaded, UserAuditEventType.USER_INACTIVATED, UserStatus.ACTIVE, key));

    const after = (await repository.findById(user.userId))!.toSnapshot();
    expect(after.status).toBe(UserStatus.INACTIVE);
    expect(after.updatedAt.getTime()).toBeGreaterThanOrEqual(before.updatedAt.getTime());
    expect({ ...after, status: before.status, updatedAt: before.updatedAt }).toEqual(before);

    const events = await auditRows();
    expect(events).toHaveLength(2);
    expect(events[1]).toMatchObject({
      event_type: 'UserInactivated', previous_status: 'ACTIVE', new_status: 'INACTIVE', idempotency_key: key,
    });
  });

  it('credenciais: persiste e-mail e novo hash; auditoria com new_status = status atual e details sem valores sensíveis', async () => {
    const { user } = await persist('credenciais@sanquim.edu.br');
    const loaded = (await repository.findById(user.userId))!;
    await loaded.updateAuthenticationPair('novo.email@sanquim.edu.br', 'NovaSenhaSegura#2026');

    await repository.save(loaded, {
      ...auditFor(loaded, UserAuditEventType.USER_CREDENTIALS_UPDATED, UserStatus.ACTIVE),
      details: { emailChanged: true, passwordChanged: true },
    });

    const reloaded = (await repository.findByEmail('novo.email@sanquim.edu.br'))!;
    expect(reloaded.userId).toBe(user.userId);
    expect(await reloaded.verifyPassword('NovaSenhaSegura#2026')).toBe(true);
    expect(await reloaded.verifyPassword(VALID_PASSWORD)).toBe(false);
    expect(await repository.findByEmail('credenciais@sanquim.edu.br')).toBeNull();

    const events = await auditRows();
    expect(events.at(-1)).toMatchObject({
      event_type: 'UserCredentialsUpdated', previous_status: 'ACTIVE', new_status: 'ACTIVE',
      details: { emailChanged: true, passwordChanged: true },
    });
    expect(JSON.stringify(events)).not.toContain('NovaSenhaSegura');
  });

  it('save sem auditMetadata atualiza o usuário e NÃO grava evento', async () => {
    const { user } = await persist('semaudit@sanquim.edu.br');
    const loaded = (await repository.findById(user.userId))!;
    loaded.inactivate();
    await repository.save(loaded);

    expect((await repository.findById(user.userId))!.status).toBe(UserStatus.INACTIVE);
    expect(await countRows('iam_audit_events')).toBe(1); // apenas o UserCreated
  });

  it('e-mail em uso por outro usuário → 409 e NADA muda (nem usuário, nem auditoria)', async () => {
    await persist('a@sanquim.edu.br');
    const { user: b } = await persist('b@sanquim.edu.br');
    const before = (await repository.findById(b.userId))!.toSnapshot();

    const loaded = (await repository.findById(b.userId))!;
    await loaded.updateAuthenticationPair('A@sanquim.edu.br', null);
    const error = await repository
      .save(loaded, auditFor(loaded, UserAuditEventType.USER_CREDENTIALS_UPDATED, UserStatus.ACTIVE))
      .catch((e: unknown) => e);

    expect((error as IamDomainError).code).toBe('IAM_EMAIL_ALREADY_IN_USE');
    expect((await repository.findById(b.userId))!.toSnapshot()).toEqual(before);
    expect(await countRows('iam_audit_events')).toBe(2);
  });

  it('usuário inexistente → 404 IAM_USER_NOT_FOUND e nenhum evento gravado', async () => {
    const ghost = await newUser('fantasma@sanquim.edu.br');
    const error = await repository
      .save(ghost, auditFor(ghost, UserAuditEventType.USER_CREDENTIALS_UPDATED, UserStatus.ACTIVE))
      .catch((e: unknown) => e);

    expect((error as IamDomainError).code).toBe('IAM_USER_NOT_FOUND');
    expect((error as IamDomainError).statusCode).toBe(404);
    expect(await countRows('iam_audit_events')).toBe(0);
  });

  it('IT-IDEMP-02 (repositório): replay da MESMA transição (mesma chave, usuário e tipo) resolve sem duplicar evento nem alterar estado', async () => {
    const { user } = await persist('replay-transicao@sanquim.edu.br');
    const key = randomUUID();

    const first = (await repository.findById(user.userId))!;
    first.inactivate();
    const audit = auditFor(first, UserAuditEventType.USER_INACTIVATED, UserStatus.ACTIVE, key);
    await repository.save(first, audit);
    const afterFirst = (await repository.findById(user.userId))!.toSnapshot();

    expect(await repository.isIdempotencyKeyProcessed(key)).toBe(true);

    const retry = User.with({ ...afterFirst, status: UserStatus.ACTIVE }); // estado em memória "novo" do retry
    retry.inactivate();
    await expect(repository.save(retry, audit)).resolves.toBeUndefined();

    expect((await repository.findById(user.userId))!.toSnapshot()).toEqual(afterFirst);
    expect(await countRows('iam_audit_events')).toBe(2);
    expect((await auditRows()).filter((e) => e.idempotency_key === key)).toHaveLength(1);
  });

  it('chave já usada por OUTRO tipo de evento ou OUTRO usuário → 422 IAM_IDEMPOTENCY_KEY_CONFLICT e nada muda', async () => {
    const { user: a } = await persist('a1@sanquim.edu.br');
    const { user: b } = await persist('b1@sanquim.edu.br');
    const key = randomUUID();

    const loadedA = (await repository.findById(a.userId))!;
    loadedA.inactivate();
    await repository.save(loadedA, auditFor(loadedA, UserAuditEventType.USER_INACTIVATED, UserStatus.ACTIVE, key));

    // mesma chave, outro usuário
    const loadedB = (await repository.findById(b.userId))!;
    loadedB.inactivate();
    await expect(
      repository.save(loadedB, auditFor(loadedB, UserAuditEventType.USER_INACTIVATED, UserStatus.ACTIVE, key)),
    ).rejects.toMatchObject({ code: 'IAM_IDEMPOTENCY_KEY_CONFLICT', statusCode: 422 });
    expect((await repository.findById(b.userId))!.status).toBe(UserStatus.ACTIVE);

    // mesma chave e usuário, outro tipo de evento
    const againA = (await repository.findById(a.userId))!;
    await againA.updateAuthenticationPair(null, null).catch(() => undefined);
    againA.activate();
    await expect(
      repository.save(againA, auditFor(againA, UserAuditEventType.USER_ACTIVATED, UserStatus.INACTIVE, key)),
    ).rejects.toMatchObject({ code: 'IAM_IDEMPOTENCY_KEY_CONFLICT', statusCode: 422 });
    expect((await repository.findById(a.userId))!.status).toBe(UserStatus.INACTIVE);
    expect(await countRows('iam_audit_events')).toBe(3);
  });

  it('isIdempotencyKeyProcessed: false para chave desconhecida ou malformada', async () => {
    expect(await repository.isIdempotencyKeyProcessed(randomUUID())).toBe(false);
    expect(await repository.isIdempotencyKeyProcessed('nao-e-uuid')).toBe(false);
  });
});

// ---------------------------------------------------------------------------
describe('findPage — listagem paginada (GET /api/v1/users)', () => {
  const setCreatedAt = (userId: string, iso: string) =>
    database.pool.query('UPDATE users SET created_at = $2 WHERE user_id = $1', [userId, iso]);

  it('ordena por createdAt decrescente, pagina com limit/offset e devolve o total', async () => {
    const created = [];
    for (let i = 0; i < 5; i++) {
      const { user } = await persist(`user${i}@sanquim.edu.br`);
      await setCreatedAt(user.userId, `2026-12-0${i + 1}T10:00:00.000Z`);
      created.push(user.userId);
    }
    const newestFirst = [...created].reverse();

    const first = await repository.findPage({ page: 1, limit: 2 });
    const second = await repository.findPage({ page: 2, limit: 2 });
    const third = await repository.findPage({ page: 3, limit: 2 });

    expect(first.total).toBe(5);
    expect(first.items.map((u) => u.userId)).toEqual(newestFirst.slice(0, 2));
    expect(second.items.map((u) => u.userId)).toEqual(newestFirst.slice(2, 4));
    expect(third.items.map((u) => u.userId)).toEqual(newestFirst.slice(4));
  });

  it('desempata pelo userId decrescente quando createdAt é igual', async () => {
    const ids = [];
    for (const email of ['a@sanquim.edu.br', 'b@sanquim.edu.br', 'c@sanquim.edu.br']) {
      const { user } = await persist(email);
      await setCreatedAt(user.userId, '2026-12-01T10:00:00.000Z');
      ids.push(user.userId);
    }
    const page = await repository.findPage({ page: 1, limit: 10 });
    expect(page.items.map((u) => u.userId)).toEqual([...ids].sort().reverse());
  });

  it('página além do total devolve lista vazia com o total preservado', async () => {
    await persist('only@sanquim.edu.br');
    expect(await repository.findPage({ page: 5, limit: 20 })).toEqual({ items: [], total: 1 });
  });

  it('filtra por role, status e trecho do e-mail (sem diferenciar maiúsculas), e o total respeita os filtros', async () => {
    await persist('prof.ana@sanquim.edu.br', UserRole.TEACHER);
    const { user: inactive } = await persist('prof.bia@sanquim.edu.br', UserRole.TEACHER);
    await persist('aluno.ana@sanquim.edu.br', UserRole.STUDENT);
    await database.pool.query(`UPDATE users SET status = 'INACTIVE' WHERE user_id = $1`, [inactive.userId]);

    const teachers = await repository.findPage({ page: 1, limit: 20, role: UserRole.TEACHER });
    expect(teachers.total).toBe(2);
    expect(teachers.items.every((u) => u.role === UserRole.TEACHER)).toBe(true);

    const activeTeachers = await repository.findPage({ page: 1, limit: 20, role: UserRole.TEACHER, status: UserStatus.ACTIVE });
    expect(activeTeachers.items.map((u) => u.email)).toEqual(['prof.ana@sanquim.edu.br']);

    const anas = await repository.findPage({ page: 1, limit: 20, search: 'ANA' });
    expect(anas.total).toBe(2);
    expect(anas.items.map((u) => u.email).sort()).toEqual(['aluno.ana@sanquim.edu.br', 'prof.ana@sanquim.edu.br']);
  });

  it('trata % e _ da busca literalmente', async () => {
    await persist('a_b@sanquim.edu.br');
    await persist('axb@sanquim.edu.br');
    const literal = await repository.findPage({ page: 1, limit: 20, search: 'a_b' });
    expect(literal.items.map((u) => u.email)).toEqual(['a_b@sanquim.edu.br']);
    expect((await repository.findPage({ page: 1, limit: 20, search: '%' })).total).toBe(0);
  });

  it('nunca devolve passwordHash', async () => {
    await persist('hash@sanquim.edu.br');
    const { items } = await repository.findPage({ page: 1, limit: 20 });
    expect(Object.keys(items[0]!).sort()).toEqual(['createdAt', 'email', 'role', 'status', 'updatedAt', 'userId']);
  });
});

describe('Repositório sobre transação externa (tx) — savepoint (B6)', () => {
  it('falha dentro do repositório desfaz só o seu trabalho; a transação externa segue e comita o restante', async () => {
    await database.db.transaction(async (tx) => {
      const repo = new DrizzleORMUserRepository(tx);
      const a = await newUser('tx-a@sanquim.edu.br');
      const ka = randomUUID();
      await repo.create(a, ka, createdAudit(a, ka));

      const dup = await newUser('tx-a@sanquim.edu.br');
      const kd = randomUUID();
      await expect(repo.create(dup, kd, createdAudit(dup, kd))).rejects.toBeInstanceOf(IamDomainError);

      const c = await newUser('tx-c@sanquim.edu.br');
      const kc = randomUUID();
      await repo.create(c, kc, createdAudit(c, kc)); // a tx externa NÃO foi abortada
    });

    expect(await countRows('users')).toBe(2);
    expect(await countRows('iam_audit_events')).toBe(2);
  });

  it('rollback da transação externa desfaz inclusive criações já concluídas pelo repositório', async () => {
    await expect(
      database.db.transaction(async (tx) => {
        const repo = new DrizzleORMUserRepository(tx);
        const a = await newUser('rollback@sanquim.edu.br');
        const k = randomUUID();
        await repo.create(a, k, createdAudit(a, k));
        throw new Error('falha posterior na operação do chamador');
      }),
    ).rejects.toThrow('falha posterior');

    expect(await countRows('users')).toBe(0);
    expect(await countRows('iam_audit_events')).toBe(0);
  });
});

