import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { DependencyBadResponseError, DependencyTimeoutError, DependencyUnavailableError } from '../../../shared/errors';
import { createHttpHarness, PASSWORD, testConfig, TEST_SECRET, type HttpHarness } from '../../../test-support/http-harness';
import { createTestDatabase, type TestDatabase } from '../../../test-support/test-database';
import { TokenSignerFacade } from '../facades/token-signer-facade';
import { UserRole } from '../models/domain/user-role';

let database: TestDatabase;
let h: HttpHarness;

beforeAll(async () => {
  database = await createTestDatabase();
  h = await createHttpHarness(database);
});
afterAll(async () => {
  await h?.close();
  await database?.dispose();
});
beforeEach(async () => {
  await database.pool.query('TRUNCATE iam_audit_events, users');
});

const count = async (table: 'users' | 'iam_audit_events') =>
  Number((await database.pool.query(`SELECT count(*) FROM ${table}`)).rows[0].count);
const json = (response: { body: string }) => JSON.parse(response.body) as Record<string, unknown>;

async function asRole(role: UserRole, email = `${role.toLowerCase()}@sanquim.edu.br`) {
  const user = await h.seedUser(email, role);
  return { ...user, cookie: await h.login(email) };
}

function expectProblem(response: { statusCode: number; body: string; headers: Record<string, unknown> }, status: number, code: string) {
  expect(response.statusCode).toBe(status);
  expect(String(response.headers['content-type'])).toContain('application/problem+json');
  const body = json(response);
  expect(body).toMatchObject({ code, status });
  expect(typeof body['title']).toBe('string');
  expect(typeof body['details']).toBe('string');
  expect(body['correlationId']).toBe(response.headers['x-correlation-id']);
  return body;
}

describe('POST /api/v1/auth/login (IT-FAC-19)', () => {
  it('200: define cookie HttpOnly, devolve usuário e nunca o token no corpo', async () => {
    const user = await h.seedUser('secretaria@sanquim.edu.br', UserRole.ADMINISTRATIVE_STAFF);
    const memberId = randomUUID();
    h.people.seedMember({ memberId, userId: user.userId, fullName: 'Maria Souza', status: 'ACTIVE', role: 'ADMINISTRATIVE_STAFF' });
    const response = await h.app.inject({ method: 'POST', url: '/api/v1/auth/login', payload: { email: 'Secretaria@sanquim.edu.br', password: PASSWORD } });

    expect(response.statusCode).toBe(200);
    expect(json(response)).toEqual({
      expiresIn: 28800,
      user: { userId: user.userId, memberId, email: 'secretaria@sanquim.edu.br', role: 'ADMINISTRATIVE_STAFF' },
    });
    expect(response.body).not.toMatch(/eyJ/);
    expect(response.headers['cache-control']).toBe('no-store');
    const setCookie = String(response.headers['set-cookie']);
    expect(setCookie).toMatch(/^singular_session=eyJ/);
    expect(setCookie).toContain('HttpOnly');
    expect(setCookie).toContain('Max-Age=28800');
    expect(setCookie).toContain('Path=/');
    expect(setCookie).toContain('SameSite=Lax');
    expect(setCookie).not.toContain('Secure');
  });

  it('memberId = null quando não há membro vinculado', async () => {
    await h.seedUser('semmembro@sanquim.edu.br', UserRole.TEACHER);
    const response = await h.app.inject({ method: 'POST', url: '/api/v1/auth/login', payload: { email: 'semmembro@sanquim.edu.br', password: PASSWORD } });
    expect((json(response)['user'] as { memberId: unknown }).memberId).toBeNull();
  });

  it('cookie leva a flag Secure quando configurado (produção)', async () => {
    const secure = await createHttpHarness(database, testConfig({ nodeEnv: 'production', cookie: { name: 'singular_session', secure: true, sameSite: 'lax' }, logLevel: 'silent' }));
    try {
      await secure.seedUser('sec@sanquim.edu.br', UserRole.TEACHER);
      const response = await secure.app.inject({ method: 'POST', url: '/api/v1/auth/login', payload: { email: 'sec@sanquim.edu.br', password: PASSWORD } });
      expect(String(response.headers['set-cookie'])).toContain('Secure');
    } finally {
      await secure.close();
    }
  });

  it('cookie respeita o domínio configurado e logout o expira com os mesmos atributos', async () => {
    const scoped = await createHttpHarness(database, testConfig({ cookie: { name: 'sess', domain: 'sanquim.edu.br', secure: false, sameSite: 'strict' }, logLevel: 'silent' }));
    try {
      await scoped.seedUser('dom@sanquim.edu.br', UserRole.TEACHER);
      const login = await scoped.app.inject({ method: 'POST', url: '/api/v1/auth/login', payload: { email: 'dom@sanquim.edu.br', password: PASSWORD } });
      const setCookie = String(login.headers['set-cookie']);
      expect(setCookie).toMatch(/^sess=/);
      expect(setCookie).toContain('Domain=sanquim.edu.br');
      expect(setCookie).toContain('SameSite=Strict');
      const cookie = `sess=${login.cookies[0]?.value}`;
      const logout = await scoped.call({ method: 'POST', url: '/api/v1/auth/logout', cookie });
      expect(String(logout.headers['set-cookie'])).toContain('Domain=sanquim.edu.br');
    } finally {
      await scoped.close();
    }
  });

  it('401 genérico idêntico para e-mail inexistente, senha errada e conta INACTIVE', async () => {
    const coord = await asRole(UserRole.COORDINATOR);
    const victim = await h.seedUser('vitima@sanquim.edu.br', UserRole.TEACHER);
    await h.call({ method: 'PATCH', url: `/api/v1/users/${victim.userId}/inactivate`, cookie: coord.cookie });
    await h.seedUser('ativo@sanquim.edu.br', UserRole.TEACHER);

    const bodies: unknown[] = [];
    for (const payload of [
      { email: 'ghost@sanquim.edu.br', password: PASSWORD },
      { email: 'ativo@sanquim.edu.br', password: 'SenhaErrada@1' },
      { email: 'vitima@sanquim.edu.br', password: PASSWORD },
    ]) {
      const response = await h.app.inject({ method: 'POST', url: '/api/v1/auth/login', payload });
      const body = expectProblem(response, 401, 'INVALID_CREDENTIALS');
      expect(response.headers['set-cookie']).toBeUndefined();
      bodies.push({ ...body, correlationId: undefined });
    }
    expect(new Set(bodies.map((b) => JSON.stringify(b))).size).toBe(1);
  });

  it('400: campos ausentes, e-mail mal formatado e propriedades desconhecidas', async () => {
    const missing = await h.app.inject({ method: 'POST', url: '/api/v1/auth/login', payload: { email: 'a@b.co' } });
    expect((expectProblem(missing, 400, 'VALIDATION_ERROR')['validation'] as unknown[])[0]).toMatchObject({ field: 'password' });
    const bad = await h.app.inject({ method: 'POST', url: '/api/v1/auth/login', payload: { email: 'nao-e-email', password: 'x' } });
    expect((expectProblem(bad, 400, 'VALIDATION_ERROR')['validation'] as unknown[])[0]).toEqual({ field: 'email', message: 'Invalid email format' });
    const extra = await h.app.inject({ method: 'POST', url: '/api/v1/auth/login', payload: { email: 'a@b.co', password: 'x', admin: true } });
    expectProblem(extra, 400, 'VALIDATION_ERROR');
    const malformed = await h.app.inject({ method: 'POST', url: '/api/v1/auth/login', headers: { 'content-type': 'application/json' }, payload: '{oops' });
    expectProblem(malformed, 400, 'VALIDATION_ERROR');
  });

  it('login não exige X-Idempotency-Key e respeita X-Correlation-Id válido', async () => {
    await h.seedUser('corr@sanquim.edu.br', UserRole.TEACHER);
    const correlationId = randomUUID();
    const response = await h.app.inject({ method: 'POST', url: '/api/v1/auth/login', headers: { 'x-correlation-id': correlationId }, payload: { email: 'corr@sanquim.edu.br', password: PASSWORD } });
    expect(response.statusCode).toBe(200);
    expect(response.headers['x-correlation-id']).toBe(correlationId);
    const invalid = await h.app.inject({ method: 'POST', url: '/api/v1/auth/login', headers: { 'x-correlation-id': 'lixo' }, payload: { email: 'corr@sanquim.edu.br', password: 'x' } });
    expect(invalid.headers['x-correlation-id']).toMatch(/^[0-9a-f-]{36}$/);
  });

  it('falha inesperada do People Management → 500 genérico; falhas de dependência → code igual ao status (ADR-022)', async () => {
    await h.seedUser('falha@sanquim.edu.br', UserRole.TEACHER);
    h.people.failNextCallWith(new Error('SELECT * FROM secrets -- internal'));
    const failed = await h.app.inject({ method: 'POST', url: '/api/v1/auth/login', payload: { email: 'falha@sanquim.edu.br', password: PASSWORD } });
    const body = expectProblem(failed, 500, 'INTERNAL_SERVER_ERROR');
    expect(JSON.stringify(body)).not.toContain('secrets');
    expect(failed.headers['set-cookie']).toBeUndefined();

    h.people.failNextCallWith(new DependencyUnavailableError('people-management'));
    const unavailable = await h.app.inject({ method: 'POST', url: '/api/v1/auth/login', payload: { email: 'falha@sanquim.edu.br', password: PASSWORD } });
    const unavailableBody = expectProblem(unavailable, 503, 'SERVICE_UNAVAILABLE');
    expect(unavailableBody.title).toBe('Service unavailable');

    h.people.failNextCallWith(new DependencyTimeoutError('people-management'));
    const timedOut = await h.app.inject({ method: 'POST', url: '/api/v1/auth/login', payload: { email: 'falha@sanquim.edu.br', password: PASSWORD } });
    expect(expectProblem(timedOut, 504, 'GATEWAY_TIMEOUT').title).toBe('Gateway timeout');

    h.people.failNextCallWith(new DependencyBadResponseError('people-management'));
    const badGateway = await h.app.inject({ method: 'POST', url: '/api/v1/auth/login', payload: { email: 'falha@sanquim.edu.br', password: PASSWORD } });
    expect(expectProblem(badGateway, 502, 'BAD_GATEWAY').title).toBe('Bad gateway');
  });
});

describe('Autenticação por cookie (IT-SEC-01) e sessão sem banco (A5)', () => {
  const protectedRequests = [
    { method: 'POST', url: '/api/v1/auth/logout', payload: undefined },
    { method: 'GET', url: '/api/v1/auth/me', payload: undefined },
    { method: 'POST', url: '/api/v1/users', payload: { email: 'a@b.co', plainPassword: PASSWORD, role: 'TEACHER' } },
    { method: 'PATCH', url: `/api/v1/users/${randomUUID()}/credentials`, payload: { newPassword: PASSWORD } },
    { method: 'PATCH', url: `/api/v1/users/${randomUUID()}/inactivate`, payload: undefined },
    { method: 'PATCH', url: `/api/v1/users/${randomUUID()}/activate`, payload: undefined },
  ] as const;

  it('401 sem cookie, com cookie lixo, expirado, de outro segredo e de outra audiência — antes de validar o corpo', async () => {
    const signer = (overrides: Record<string, unknown> = {}) =>
      new TokenSignerFacade({ secret: TEST_SECRET, issuer: 'singular-api', audience: 'singular-web', ...overrides });
    const sign = async (s: TokenSignerFacade) =>
      (await s.signAccessToken({ userId: randomUUID(), memberId: null, role: UserRole.COORDINATOR, correlationId: randomUUID() })).accessToken;

    const cookies = [
      undefined,
      'singular_session=lixo',
      `singular_session=${await sign(signer({ now: () => new Date(Date.now() - 10 * 3600_000) }))}`,
      `singular_session=${await sign(signer({ secret: 'outro-segredo-com-mais-de-32-bytes-ok!!' }))}`,
      `singular_session=${await sign(signer({ audience: 'outro-app' }))}`,
    ];
    for (const request of protectedRequests) {
      for (const cookie of cookies) {
        const { payload, ...rest } = request;
        const response = await h.call({ ...rest, ...(cookie !== undefined && { cookie }), ...(payload !== undefined && { payload }) });
        expectProblem(response, 401, 'UNAUTHORIZED');
      }
    }
    expect(await count('users')).toBe(0);
  });

  it('logout: 204, expira o cookie (Max-Age=0) e exige X-Idempotency-Key', async () => {
    const { cookie } = await asRole(UserRole.TEACHER);
    const response = await h.call({ method: 'POST', url: '/api/v1/auth/logout', cookie });
    expect(response.statusCode).toBe(204);
    const setCookie = String(response.headers['set-cookie']);
    expect(setCookie).toMatch(/^singular_session=;/);
    expect(setCookie).toContain('Max-Age=0');
    expect(setCookie).toContain('HttpOnly');
    const noKey = await h.call({ method: 'POST', url: '/api/v1/auth/logout', cookie, key: null });
    expectProblem(noKey, 400, 'VALIDATION_ERROR');
  });

  it('A5: sessão ativa continua válida após inativação da conta e troca de senha (só o login consulta o status)', async () => {
    const coord = await asRole(UserRole.COORDINATOR);
    const teacher = await asRole(UserRole.TEACHER);

    const off = await h.call({ method: 'PATCH', url: `/api/v1/users/${teacher.userId}/inactivate`, cookie: coord.cookie });
    expect(off.statusCode).toBe(204);
    // o cookie antigo ainda autentica (logout só depende do JWT) ...
    expect((await h.call({ method: 'POST', url: '/api/v1/auth/logout', cookie: teacher.cookie })).statusCode).toBe(204);
    // ... mas um novo login é recusado
    const relogin = await h.app.inject({ method: 'POST', url: '/api/v1/auth/login', payload: { email: teacher.email, password: PASSWORD } });
    expect(relogin.statusCode).toBe(401);
  });

  it('rota inexistente → 404 problem+json; /health → 200', async () => {
    expectProblem(await h.app.inject({ method: 'GET', url: '/api/v1/nao-existe' }), 404, 'NOT_FOUND');
    const health = await h.app.inject({ method: 'GET', url: '/health' });
    expect(health.statusCode).toBe(200);
    expect(json(health)).toEqual({ status: 'ok' });
  });
});

describe('GET /api/v1/auth/me (IT-IAM-02, ADR-028)', () => {
  const tokenExp = (cookie: string) => {
    const payload = cookie.split('=')[1]!.split('.')[1]!;
    return (JSON.parse(Buffer.from(payload, 'base64url').toString()) as { exp: number }).exp;
  };

  it('200 com o usuário do login, fullName do membro vinculado e expiresAt igual ao exp do token', async () => {
    const user = await h.seedUser('secretaria@sanquim.edu.br', UserRole.ADMINISTRATIVE_STAFF);
    const memberId = randomUUID();
    h.people.seedMember({ memberId, userId: user.userId, fullName: 'Maria Souza', status: 'ACTIVE', role: 'ADMINISTRATIVE_STAFF' });
    const cookie = await h.login(user.email);
    const auditBefore = await count('iam_audit_events');

    const response = await h.call({ method: 'GET', url: '/api/v1/auth/me', cookie });

    expect(response.statusCode).toBe(200);
    expect(response.headers['cache-control']).toBe('no-store');
    expect(json(response)).toEqual({
      expiresAt: new Date(tokenExp(cookie) * 1000).toISOString(),
      user: { userId: user.userId, memberId, fullName: 'Maria Souza', email: 'secretaria@sanquim.edu.br', role: 'ADMINISTRATIVE_STAFF' },
    });
    expect(response.body).not.toMatch(/eyJ|passwordHash|\$argon2/);
    expect(await count('iam_audit_events')).toBe(auditBefore);
  });

  it('conta sem membro vinculado: memberId e fullName null', async () => {
    const { cookie, userId } = await asRole(UserRole.TEACHER);
    const response = await h.call({ method: 'GET', url: '/api/v1/auth/me', cookie });
    expect(json(response)['user']).toEqual({ userId, memberId: null, fullName: null, email: 'teacher@sanquim.edu.br', role: 'TEACHER' });
  });

  it('conta apagada com token ainda válido → 401 UNAUTHORIZED', async () => {
    const { cookie, userId } = await asRole(UserRole.STUDENT);
    await database.pool.query('TRUNCATE iam_audit_events, users');
    expectProblem(await h.call({ method: 'GET', url: '/api/v1/auth/me', cookie }), 401, 'UNAUTHORIZED');
  });

  it('conta INACTIVE continua 200 até o token expirar (ADR-012) e e-mail novo aparece na resposta seguinte', async () => {
    const coord = await asRole(UserRole.COORDINATOR);
    const teacher = await asRole(UserRole.TEACHER);
    const changed = await h.call({ method: 'PATCH', url: `/api/v1/users/${teacher.userId}/credentials`, cookie: coord.cookie, payload: { email: 'novo@sanquim.edu.br' } });
    expect(changed.statusCode).toBe(204);
    expect((await h.call({ method: 'PATCH', url: `/api/v1/users/${teacher.userId}/inactivate`, cookie: coord.cookie })).statusCode).toBe(204);

    const response = await h.call({ method: 'GET', url: '/api/v1/auth/me', cookie: teacher.cookie });
    expect(response.statusCode).toBe(200);
    expect((json(response)['user'] as { email: string }).email).toBe('novo@sanquim.edu.br');
  });
});

describe('GET /api/v1/users (paginada)', () => {
  type ListBody = { data: Array<Record<string, unknown>>; meta: { page: number; limit: number; total: number } };
  const list = (cookie: string, query = '') => h.call({ method: 'GET', url: `/api/v1/users${query}`, cookie });

  it('200 com padrões page=1/limit=20, meta e itens sem passwordHash, mais novos primeiro', async () => {
    const { cookie } = await asRole(UserRole.COORDINATOR);
    const teacher = await h.seedUser('prof@sanquim.edu.br', UserRole.TEACHER);
    await database.pool.query(`UPDATE users SET created_at = now() + interval '1 minute' WHERE user_id = $1`, [teacher.userId]);

    const response = await list(cookie);
    expect(response.statusCode).toBe(200);
    const body = json(response) as unknown as ListBody;
    expect(body.meta).toEqual({ page: 1, limit: 20, total: 2 });
    expect(body.data[0]).toMatchObject({ userId: teacher.userId, email: 'prof@sanquim.edu.br', role: 'TEACHER', status: 'ACTIVE' });
    for (const item of body.data) {
      expect(Object.keys(item).sort()).toEqual(['createdAt', 'email', 'role', 'status', 'updatedAt', 'userId']);
      expect(item['createdAt']).toMatch(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/);
    }
    expect(response.body).not.toMatch(/passwordHash|argon2/);
  });

  it('pagina com page/limit e devolve data vazia além do total', async () => {
    const { cookie } = await asRole(UserRole.COORDINATOR);
    for (let i = 0; i < 4; i++) await h.seedUser(`u${i}@sanquim.edu.br`, UserRole.STUDENT);

    const page2 = json(await list(cookie, '?page=2&limit=2')) as unknown as ListBody;
    expect(page2.meta).toEqual({ page: 2, limit: 2, total: 5 });
    expect(page2.data).toHaveLength(2);

    const beyond = await list(cookie, '?page=10&limit=2');
    expect(beyond.statusCode).toBe(200);
    expect(json(beyond)).toEqual({ data: [], meta: { page: 10, limit: 2, total: 5 } });
  });

  it('filtra por role, status e search', async () => {
    const { cookie } = await asRole(UserRole.COORDINATOR);
    await h.seedUser('prof.ana@sanquim.edu.br', UserRole.TEACHER);
    const bia = await h.seedUser('prof.bia@sanquim.edu.br', UserRole.TEACHER);
    await database.pool.query(`UPDATE users SET status = 'INACTIVE' WHERE user_id = $1`, [bia.userId]);

    const body = json(await list(cookie, '?role=TEACHER&status=INACTIVE')) as unknown as ListBody;
    expect(body.meta.total).toBe(1);
    expect(body.data[0]).toMatchObject({ userId: bia.userId, status: 'INACTIVE' });

    const search = json(await list(cookie, '?search=%20PROF.ANA%20')) as unknown as ListBody;
    expect(search.data.map((u) => u['email'])).toEqual(['prof.ana@sanquim.edu.br']);
  });

  it('RBAC: ADMINISTRATIVE_STAFF vê inclusive contas COORDINATOR; STUDENT/TEACHER → 403', async () => {
    const admin = await asRole(UserRole.ADMINISTRATIVE_STAFF);
    await h.seedUser('coord@sanquim.edu.br', UserRole.COORDINATOR);
    const body = json(await list(admin.cookie, '?role=COORDINATOR')) as unknown as ListBody;
    expect(body.data.map((u) => u['email'])).toEqual(['coord@sanquim.edu.br']);

    for (const role of [UserRole.STUDENT, UserRole.TEACHER]) {
      const { cookie } = await asRole(role);
      const problem = expectProblem(await list(cookie), 403, 'FORBIDDEN');
      expect(problem['details']).toBe('You do not have permission to view user accounts.');
    }
  });

  it('401 sem cookie', async () => {
    expectProblem(await h.app.inject({ method: 'GET', url: '/api/v1/users' }), 401, 'UNAUTHORIZED');
  });

  it.each([
    ['?limit=101', [{ field: 'limit', message: 'Limit must not exceed 100' }]],
    ['?limit=0', [{ field: 'limit', message: 'Limit must be greater than or equal to 1' }]],
    ['?page=0', [{ field: 'page', message: 'Page must be greater than or equal to 1' }]],
    ['?page=abc&limit=1.5', [
      { field: 'page', message: 'Page must be an integer' },
      { field: 'limit', message: 'Limit must be an integer' },
    ]],
    ['?page=-1', [{ field: 'page', message: 'Page must be an integer' }]],
  ])('400 VALIDATION_ERROR para paginação inválida (%s)', async (query, validation) => {
    const { cookie } = await asRole(UserRole.COORDINATOR);
    const problem = expectProblem(await list(cookie, query), 400, 'VALIDATION_ERROR');
    expect(problem['details']).toBe('One or more query parameters failed validation.');
    expect(problem['validation']).toEqual(validation);
  });

  it('400 VALIDATION_ERROR para role/status fora do enum', async () => {
    const { cookie } = await asRole(UserRole.COORDINATOR);
    const problem = expectProblem(await list(cookie, '?role=ADMIN&status=DELETED'), 400, 'VALIDATION_ERROR');
    expect(problem['details']).toBe('One or more query parameters failed validation.');
    expect((problem['validation'] as Array<{ field: string }>).map((v) => v.field).sort()).toEqual(['role', 'status']);
  });
});

describe('POST /api/v1/users', () => {
  const payload = (overrides: Record<string, unknown> = {}) => ({ email: 'novo.professor@sanquim.edu.br', plainPassword: PASSWORD, role: 'TEACHER', ...overrides });

  it('201 devolve a conta sem passwordHash e persiste com auditoria', async () => {
    const { cookie, userId: actorId } = await asRole(UserRole.ADMINISTRATIVE_STAFF);
    const response = await h.call({ method: 'POST', url: '/api/v1/users', cookie, payload: payload() });
    expect(response.statusCode).toBe(201);
    const body = json(response);
    expect(Object.keys(body).sort()).toEqual(['createdAt', 'email', 'role', 'status', 'updatedAt', 'userId']);
    expect(body).toMatchObject({ email: 'novo.professor@sanquim.edu.br', role: 'TEACHER', status: 'ACTIVE' });
    const audit = await database.pool.query("SELECT actor_id FROM iam_audit_events WHERE event_type = 'UserCreated' AND user_id = $1", [body['userId']]);
    expect(audit.rows[0].actor_id).toBe(actorId);
  });

  it('RBAC: STUDENT/TEACHER → 403; ADMINISTRATIVE_STAFF não cria COORDINATOR; COORDINATOR cria', async () => {
    const student = await asRole(UserRole.STUDENT);
    const teacher = await asRole(UserRole.TEACHER);
    const admin = await asRole(UserRole.ADMINISTRATIVE_STAFF);
    const coord = await asRole(UserRole.COORDINATOR);
    const before = await count('users');
    expectProblem(await h.call({ method: 'POST', url: '/api/v1/users', cookie: student.cookie, payload: payload() }), 403, 'FORBIDDEN');
    expectProblem(await h.call({ method: 'POST', url: '/api/v1/users', cookie: teacher.cookie, payload: payload() }), 403, 'FORBIDDEN');
    const forbidden = await h.call({ method: 'POST', url: '/api/v1/users', cookie: admin.cookie, payload: payload({ role: 'COORDINATOR' }) });
    expect(expectProblem(forbidden, 403, 'FORBIDDEN')['details']).toBe('You do not have permission to create user accounts with this role.');
    expect(await count('users')).toBe(before);
    const ok = await h.call({ method: 'POST', url: '/api/v1/users', cookie: coord.cookie, payload: payload({ role: 'COORDINATOR' }) });
    expect(ok.statusCode).toBe(201);
  });

  it('400: senha fora da política, e-mail inválido, perfil inválido e campo extra', async () => {
    const { cookie } = await asRole(UserRole.COORDINATOR);
    const weak = await h.call({ method: 'POST', url: '/api/v1/users', cookie, payload: payload({ plainPassword: 'curta' }) });
    expect((expectProblem(weak, 400, 'VALIDATION_ERROR')['validation'] as unknown[])[0]).toMatchObject({ field: 'plainPassword' });
    const email = await h.call({ method: 'POST', url: '/api/v1/users', cookie, payload: payload({ email: 'invalido' }) });
    expect((expectProblem(email, 400, 'VALIDATION_ERROR')['validation'] as unknown[])[0]).toMatchObject({ field: 'email' });
    expectProblem(await h.call({ method: 'POST', url: '/api/v1/users', cookie, payload: payload({ role: 'ROOT' }) }), 400, 'VALIDATION_ERROR');
    expectProblem(await h.call({ method: 'POST', url: '/api/v1/users', cookie, payload: payload({ status: 'INACTIVE' }) }), 400, 'VALIDATION_ERROR');
    expect(await count('users')).toBe(1);
  });

  it('409 e-mail já cadastrado (case-insensitive)', async () => {
    const { cookie } = await asRole(UserRole.COORDINATOR);
    await h.call({ method: 'POST', url: '/api/v1/users', cookie, payload: payload() });
    expectProblem(await h.call({ method: 'POST', url: '/api/v1/users', cookie, payload: payload({ email: 'NOVO.professor@sanquim.edu.br' }) }), 409, 'IAM_EMAIL_ALREADY_IN_USE');
  });

  it('IT-IDEMP-01: mesma chave duas vezes → 201 com o mesmo userId e uma única linha', async () => {
    const { cookie } = await asRole(UserRole.COORDINATOR);
    const key = randomUUID();
    const first = await h.call({ method: 'POST', url: '/api/v1/users', cookie, key, payload: payload() });
    const second = await h.call({ method: 'POST', url: '/api/v1/users', cookie, key, payload: payload() });
    expect([first.statusCode, second.statusCode]).toEqual([201, 201]);
    expect(json(second)).toEqual(json(first));
    expect(await count('users')).toBe(2); // coordenador + conta criada
    const reused = await h.call({ method: 'POST', url: '/api/v1/users', cookie, key, payload: payload({ email: 'outro@sanquim.edu.br' }) });
    expectProblem(reused, 422, 'IAM_IDEMPOTENCY_KEY_CONFLICT');
  });

  it('IT-IDEMP-03: chave ausente ou fora do formato UUIDv4 → 400 sem tocar no banco', async () => {
    const { cookie } = await asRole(UserRole.COORDINATOR);
    const before = [await count('users'), await count('iam_audit_events')];
    for (const key of [null, 'abc', '6ba7b810-9dad-11d1-80b4-00c04fd430c8', '0195a1b2-c3d4-7000-8000-000000000800', '']) {
      const response = await h.call({ method: 'POST', url: '/api/v1/users', cookie, key, payload: payload() });
      const body = expectProblem(response, 400, 'VALIDATION_ERROR');
      expect((body['validation'] as Array<{ field: string }>)[0]?.field).toBe('X-Idempotency-Key');
    }
    expect([await count('users'), await count('iam_audit_events')]).toEqual(before);
  });
});

describe('PATCH /api/v1/users/:userId/credentials', () => {
  const route = (id: string) => `/api/v1/users/${id}/credentials`;

  it('204 titular troca a senha com a atual; nova senha loga, antiga não', async () => {
    const me = await asRole(UserRole.TEACHER);
    const response = await h.call({ method: 'PATCH', url: route(me.userId), cookie: me.cookie, payload: { currentPassword: PASSWORD, newPassword: 'NovaSenha#2026' } });
    expect(response.statusCode).toBe(204);
    expect(response.body).toBe('');
    await h.login(me.email, 'NovaSenha#2026');
    const old = await h.app.inject({ method: 'POST', url: '/api/v1/auth/login', payload: { email: me.email, password: PASSWORD } });
    expect(old.statusCode).toBe(401);
  });

  it('401 INVALID_CREDENTIALS com currentPassword errada; 400 quando ausente', async () => {
    const me = await asRole(UserRole.TEACHER);
    const wrong = await h.call({ method: 'PATCH', url: route(me.userId), cookie: me.cookie, payload: { currentPassword: 'Errada@2026', newPassword: 'NovaSenha#2026' } });
    expect(expectProblem(wrong, 401, 'INVALID_CREDENTIALS')['details']).toBe('Current password is incorrect or session is invalid.');
    expectProblem(await h.call({ method: 'PATCH', url: route(me.userId), cookie: me.cookie, payload: { newPassword: 'NovaSenha#2026' } }), 400, 'VALIDATION_ERROR');
  });

  it('403 quando terceiro sem poder administrativo; ADMINISTRATIVE_STAFF não altera COORDINATOR; coordenador altera qualquer um', async () => {
    const teacher = await asRole(UserRole.TEACHER);
    const other = await asRole(UserRole.STUDENT);
    const admin = await asRole(UserRole.ADMINISTRATIVE_STAFF);
    const coord = await asRole(UserRole.COORDINATOR);
    const reset = { newPassword: 'Reset#2026ok' };
    const denied = await h.call({ method: 'PATCH', url: route(other.userId), cookie: teacher.cookie, payload: reset });
    expect(expectProblem(denied, 403, 'FORBIDDEN')['details']).toBe('You do not have permission to update these credentials.');
    expectProblem(await h.call({ method: 'PATCH', url: route(coord.userId), cookie: admin.cookie, payload: reset }), 403, 'FORBIDDEN');
    expect((await h.call({ method: 'PATCH', url: route(other.userId), cookie: admin.cookie, payload: reset })).statusCode).toBe(204);
    expect((await h.call({ method: 'PATCH', url: route(admin.userId), cookie: coord.cookie, payload: reset })).statusCode).toBe(204);
  });

  it('404 usuário inexistente (para quem gerencia) e 403 (para quem não gerencia: não vaza existência)', async () => {
    const coord = await asRole(UserRole.COORDINATOR);
    const teacher = await asRole(UserRole.TEACHER);
    expectProblem(await h.call({ method: 'PATCH', url: route(randomUUID()), cookie: coord.cookie, payload: { newPassword: 'Reset#2026ok' } }), 404, 'IAM_USER_NOT_FOUND');
    expectProblem(await h.call({ method: 'PATCH', url: route(randomUUID()), cookie: teacher.cookie, payload: { newPassword: 'Reset#2026ok' } }), 403, 'FORBIDDEN');
  });

  it('titular inativado com sessão antiga: 409 IAM_USER_INACTIVE (antes de checar a senha atual)', async () => {
    const coord = await asRole(UserRole.COORDINATOR);
    const me = await asRole(UserRole.TEACHER);
    await h.call({ method: 'PATCH', url: `/api/v1/users/${me.userId}/inactivate`, cookie: coord.cookie });
    const response = await h.call({ method: 'PATCH', url: route(me.userId), cookie: me.cookie, payload: { currentPassword: 'Errada@2026', newPassword: 'NovaSenha#2026' } });
    expectProblem(response, 409, 'IAM_USER_INACTIVE');
  });

  it('400 userId inválido no path, política de senha e corpo vazio; 409 e-mail em uso', async () => {
    const coord = await asRole(UserRole.COORDINATOR);
    const other = await h.seedUser('outro@sanquim.edu.br', UserRole.TEACHER);
    const path = await h.call({ method: 'PATCH', url: route('nao-uuid'), cookie: coord.cookie, payload: { newPassword: 'Reset#2026ok' } });
    const pathBody = expectProblem(path, 400, 'VALIDATION_ERROR');
    expect(pathBody['details']).toBe('The path parameters have one or more validation errors.');
    expect(pathBody['validation']).toEqual([{ field: 'userId', message: 'Invalid user identifier format' }]);
    const weak = await h.call({ method: 'PATCH', url: route(other.userId), cookie: coord.cookie, payload: { newPassword: 'fraca' } });
    expect((expectProblem(weak, 400, 'VALIDATION_ERROR')['validation'] as unknown[])[0]).toMatchObject({ field: 'newPassword' });
    expectProblem(await h.call({ method: 'PATCH', url: route(other.userId), cookie: coord.cookie, payload: {} }), 400, 'VALIDATION_ERROR');
    expectProblem(await h.call({ method: 'PATCH', url: route(other.userId), cookie: coord.cookie, payload: { email: coord.email } }), 409, 'IAM_EMAIL_ALREADY_IN_USE');
  });

  it('IT-IDEMP-02: replay devolve 204 sem nova auditoria; chave de outra operação → 422', async () => {
    const coord = await asRole(UserRole.COORDINATOR);
    const target = await h.seedUser('t@sanquim.edu.br', UserRole.TEACHER);
    const key = randomUUID();
    const send = (id = target.userId) => h.call({ method: 'PATCH', url: route(id), cookie: coord.cookie, key, payload: { newPassword: 'Reset#2026ok' } });
    expect((await send()).statusCode).toBe(204);
    const events = await count('iam_audit_events');
    expect((await send()).statusCode).toBe(204);
    expect(await count('iam_audit_events')).toBe(events);
    const other = await h.seedUser('t2@sanquim.edu.br', UserRole.TEACHER);
    expectProblem(await send(other.userId), 422, 'IAM_IDEMPOTENCY_KEY_CONFLICT');
  });
});

describe('PATCH /api/v1/users/:userId/(inactivate|activate)', () => {
  it('204 inativa e reativa; novo login só funciona com a conta ativa', async () => {
    const coord = await asRole(UserRole.COORDINATOR);
    const target = await h.seedUser('alvo@sanquim.edu.br', UserRole.TEACHER);
    expect((await h.call({ method: 'PATCH', url: `/api/v1/users/${target.userId}/inactivate`, cookie: coord.cookie })).statusCode).toBe(204);
    expect((await h.app.inject({ method: 'POST', url: '/api/v1/auth/login', payload: { email: target.email, password: PASSWORD } })).statusCode).toBe(401);
    expect((await h.call({ method: 'PATCH', url: `/api/v1/users/${target.userId}/activate`, cookie: coord.cookie })).statusCode).toBe(204);
    expect((await h.app.inject({ method: 'POST', url: '/api/v1/auth/login', payload: { email: target.email, password: PASSWORD } })).statusCode).toBe(200);
  });

  it('422 IAM_USER_BLOCKING_FUTURE_LESSONS: professor com aulas futuras continua com acesso', async () => {
    const coord = await asRole(UserRole.COORDINATOR);
    const target = await h.seedUser('prof.aulas@sanquim.edu.br', UserRole.TEACHER);
    const memberId = randomUUID();
    h.people.seedMember({ memberId, userId: target.userId, fullName: 'Prof. Aulas', status: 'ACTIVE', role: 'TEACHER' });
    h.lessons.seedScheduledLessons(memberId, [randomUUID()]);
    const response = await h.call({ method: 'PATCH', url: `/api/v1/users/${target.userId}/inactivate`, cookie: coord.cookie });
    expect(expectProblem(response, 422, 'IAM_USER_BLOCKING_FUTURE_LESSONS')['details']).toBe(
      'The teacher has future SCHEDULED lessons without a replacement assigned.',
    );
    expect((await h.app.inject({ method: 'POST', url: '/api/v1/auth/login', payload: { email: target.email, password: PASSWORD } })).statusCode).toBe(200);
  });

  it('403 para STUDENT/TEACHER; ADMINISTRATIVE_STAFF não altera COORDINATOR', async () => {
    const student = await asRole(UserRole.STUDENT);
    const teacher = await asRole(UserRole.TEACHER);
    const admin = await asRole(UserRole.ADMINISTRATIVE_STAFF);
    const coord = await asRole(UserRole.COORDINATOR);
    for (const actor of [student, teacher]) {
      const response = await h.call({ method: 'PATCH', url: `/api/v1/users/${coord.userId}/inactivate`, cookie: actor.cookie });
      expect(expectProblem(response, 403, 'FORBIDDEN')['details']).toBe('You do not have permission to change user account status.');
    }
    expectProblem(await h.call({ method: 'PATCH', url: `/api/v1/users/${coord.userId}/inactivate`, cookie: admin.cookie }), 403, 'FORBIDDEN');
  });

  it('409 auto-inativação; 409 transição inválida; 404 inexistente; 400 userId inválido', async () => {
    const coord = await asRole(UserRole.COORDINATOR);
    expectProblem(await h.call({ method: 'PATCH', url: `/api/v1/users/${coord.userId}/inactivate`, cookie: coord.cookie }), 409, 'IAM_SELF_INACTIVATION_FORBIDDEN');
    expectProblem(await h.call({ method: 'PATCH', url: `/api/v1/users/${coord.userId}/activate`, cookie: coord.cookie }), 409, 'IAM_INVALID_STATUS_TRANSITION');
    expectProblem(await h.call({ method: 'PATCH', url: `/api/v1/users/${randomUUID()}/inactivate`, cookie: coord.cookie }), 404, 'IAM_USER_NOT_FOUND');
    const invalid = await h.call({ method: 'PATCH', url: '/api/v1/users/xyz/inactivate', cookie: coord.cookie });
    expect(expectProblem(invalid, 400, 'VALIDATION_ERROR')['validation']).toEqual([{ field: 'userId', message: 'Invalid user identifier format' }]);
  });

  it('IT-IDEMP-02: replay de inativação devolve 204 (não 409) e não duplica o evento', async () => {
    const coord = await asRole(UserRole.COORDINATOR);
    const target = await h.seedUser('rp@sanquim.edu.br', UserRole.TEACHER);
    const key = randomUUID();
    const send = () => h.call({ method: 'PATCH', url: `/api/v1/users/${target.userId}/inactivate`, cookie: coord.cookie, key });
    expect((await send()).statusCode).toBe(204);
    const events = await count('iam_audit_events');
    expect((await send()).statusCode).toBe(204);
    expect(await count('iam_audit_events')).toBe(events);
    const audit = await database.pool.query("SELECT actor_id, correlation_id FROM iam_audit_events WHERE event_type = 'UserInactivated'");
    expect(audit.rows).toHaveLength(1);
    expect(audit.rows[0].actor_id).toBe(coord.userId);
    expect(audit.rows[0].correlation_id).toMatch(/^[0-9a-f-]{36}$/);
  });

  it('chave reutilizada em outro usuário → 422 (não é replay)', async () => {
    const coord = await asRole(UserRole.COORDINATOR);
    const a = await h.seedUser('ka@sanquim.edu.br', UserRole.TEACHER);
    const b = await h.seedUser('kb@sanquim.edu.br', UserRole.TEACHER);
    const key = randomUUID();
    expect((await h.call({ method: 'PATCH', url: `/api/v1/users/${a.userId}/inactivate`, cookie: coord.cookie, key })).statusCode).toBe(204);
    expectProblem(await h.call({ method: 'PATCH', url: `/api/v1/users/${b.userId}/inactivate`, cookie: coord.cookie, key }), 422, 'IAM_IDEMPOTENCY_KEY_CONFLICT');
    expect((await database.pool.query("SELECT status FROM users WHERE user_id = $1", [b.userId])).rows[0].status).toBe('ACTIVE');
  });

  it('chave em maiúsculas é tratada como a mesma chave (replay)', async () => {
    const coord = await asRole(UserRole.COORDINATOR);
    const target = await h.seedUser('up@sanquim.edu.br', UserRole.TEACHER);
    const key = randomUUID();
    const send = (k: string) => h.call({ method: 'PATCH', url: `/api/v1/users/${target.userId}/inactivate`, cookie: coord.cookie, key: k });
    expect((await send(key.toUpperCase())).statusCode).toBe(204);
    expect((await send(key)).statusCode).toBe(204);
  });

  it('IT-IDEMP-03 também nas transições: chave ausente → 400', async () => {
    const coord = await asRole(UserRole.COORDINATOR);
    expectProblem(await h.call({ method: 'PATCH', url: `/api/v1/users/${randomUUID()}/activate`, cookie: coord.cookie, key: null }), 400, 'VALIDATION_ERROR');
  });
});

describe('IT-SEC-03 — redaction de dados sensíveis nos logs (LGPD)', () => {
  it('login, criação de usuário e troca de credenciais não vazam segredos e mascaram os campos', async () => {
    const coord = await asRole(UserRole.COORDINATOR);
    const secrets = ['Segredo#Login2026', 'Inicial#Senha2026', 'Atual#Senha2026', 'Nova#Senha2026'];
    await h.seedUser('logsec@sanquim.edu.br', UserRole.TEACHER, secrets[0]);
    await h.app.inject({ method: 'POST', url: '/api/v1/auth/login', payload: { email: 'logsec@sanquim.edu.br', password: secrets[0] } });
    await h.call({ method: 'POST', url: '/api/v1/users', cookie: coord.cookie, payload: { email: 'logsec2@sanquim.edu.br', plainPassword: secrets[1], role: 'TEACHER' } });
    const me = await h.seedUser('logsec3@sanquim.edu.br', UserRole.TEACHER, secrets[2]);
    const cookie = await h.login('logsec3@sanquim.edu.br', secrets[2]);
    await h.call({ method: 'PATCH', url: `/api/v1/users/${me.userId}/credentials`, cookie, payload: { currentPassword: secrets[2], newPassword: secrets[3] } });

    const logs = h.logs();
    expect(logs.length).toBeGreaterThan(0);
    for (const secret of secrets) expect(logs).not.toContain(secret);
    expect(logs).not.toContain(cookie.split('=')[1]); // JWT da sessão
    expect(logs).not.toMatch(/\$argon2/);
    expect(logs).toContain('[Redacted]');
    for (const field of ['"password":"[Redacted]"', '"plainPassword":"[Redacted]"', '"currentPassword":"[Redacted]"', '"newPassword":"[Redacted]"', '"cookie":"[Redacted]"']) {
      expect(logs).toContain(field);
    }
  });

  it('todo log carrega o correlationId da requisição', async () => {
    const correlationId = randomUUID();
    await h.app.inject({ method: 'POST', url: '/api/v1/auth/login', headers: { 'x-correlation-id': correlationId }, payload: { email: 'x@sanquim.edu.br', password: 'qualquer' } });
    const lines = h.logs().trim().split('\n').filter((line) => line.includes(correlationId));
    expect(lines.length).toBeGreaterThan(0);
  });
});

describe('CORS', () => {
  it('sem CORS_ORIGINS não há cabeçalhos CORS; com lista, só origens permitidas recebem credenciais', async () => {
    const none = await h.app.inject({ method: 'OPTIONS', url: '/api/v1/users', headers: { origin: 'http://app.test', 'access-control-request-method': 'POST' } });
    expect(none.headers['access-control-allow-origin']).toBeUndefined();

    const cors = await createHttpHarness(database, testConfig({ corsOrigins: ['http://app.test'], logLevel: 'silent' }));
    try {
      const allowed = await cors.app.inject({ method: 'OPTIONS', url: '/api/v1/users', headers: { origin: 'http://app.test', 'access-control-request-method': 'POST', 'access-control-request-headers': 'x-idempotency-key' } });
      expect(allowed.headers['access-control-allow-origin']).toBe('http://app.test');
      expect(allowed.headers['access-control-allow-credentials']).toBe('true');
      const denied = await cors.app.inject({ method: 'OPTIONS', url: '/api/v1/users', headers: { origin: 'http://evil.test', 'access-control-request-method': 'POST' } });
      expect(denied.headers['access-control-allow-origin']).toBeUndefined();
    } finally {
      await cors.close();
    }
  });
});
