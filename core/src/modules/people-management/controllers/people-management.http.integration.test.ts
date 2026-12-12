import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { createHttpHarness, PASSWORD, type HttpHarness } from '../../../test-support/http-harness';
import { createTestDatabase, type TestDatabase } from '../../../test-support/test-database';
import { UserRole } from '../../identity-access-management/facades/iam-contract';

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
  await database.pool.query('TRUNCATE member_accounts, member_audit_events, members, iam_audit_events, users');
});

describe('People Management HTTP (IT-MEM)', () => {
  it('IT-FAC-31 — lista contas elegíveis e aplica as regras de vínculo', async () => {
    await h.seedUser('secretaria@sanquim.edu.br', UserRole.ADMINISTRATIVE_STAFF);
    const cookie = await h.login('secretaria@sanquim.edu.br');
    const targetMember = await h.seedMember({ email: 'aluno-alvo@sanquim.edu.br' });
    const linkedMember = await h.seedMember({
      cpf: '11144477735',
      email: 'aluno-ja-vinculado@sanquim.edu.br',
      affiliation: 'STUDENT',
    });
    const competingMember = await h.seedMember({
      cpf: '39053344705',
      email: 'aluno-concorrente@sanquim.edu.br',
      affiliation: 'STUDENT',
    });
    const coordinatorMember = await h.seedMember({
      cpf: '93541134780',
      email: 'coordenador@sanquim.edu.br',
      affiliation: 'COORDINATOR',
    });
    const eligibleUser = await h.seedUser('aluno-disponivel@sanquim.edu.br', UserRole.STUDENT);
    const linkedUser = await h.seedUser('aluno-vinculado@sanquim.edu.br', UserRole.STUDENT);
    await h.seedUser('aluno-perfil-incompativel@sanquim.edu.br', UserRole.TEACHER);

    const linked = await h.call({
      method: 'PATCH',
      url: `/api/v1/members/${linkedMember.memberId}/link-user`,
      cookie,
      payload: { userId: linkedUser.userId },
    });
    expect(linked.statusCode).toBe(204);

    const response = await h.call({
      method: 'GET',
      url: `/api/v1/members/${targetMember.memberId}/linkable-users?search=aluno&page=1&limit=20`,
      cookie,
    });
    expect(response.statusCode).toBe(200);
    const body = JSON.parse(response.body) as {
      data: Array<{ userId: string; email: string; role: string; status: string }>;
      meta: { total: number };
    };
    expect(body.meta.total).toBe(1);
    expect(body.data).toEqual([
      { userId: eligibleUser.userId, email: eligibleUser.email, role: 'STUDENT', status: 'ACTIVE' },
    ]);

    const competingLink = await h.call({
      method: 'PATCH',
      url: `/api/v1/members/${competingMember.memberId}/link-user`,
      cookie,
      payload: { userId: eligibleUser.userId },
    });
    expect(competingLink.statusCode).toBe(204);

    const staleCandidateLink = await h.call({
      method: 'PATCH',
      url: `/api/v1/members/${targetMember.memberId}/link-user`,
      cookie,
      payload: { userId: eligibleUser.userId },
    });
    expect(staleCandidateLink.statusCode).toBe(409);

    const linkedTarget = await h.call({
      method: 'GET',
      url: `/api/v1/members/${linkedMember.memberId}/linkable-users?search=aluno&page=1&limit=20`,
      cookie,
    });
    expect(linkedTarget.statusCode).toBe(409);

    const coordinatorCandidates = await h.call({
      method: 'GET',
      url: `/api/v1/members/${coordinatorMember.memberId}/linkable-users?search=aluno&page=1&limit=20`,
      cookie,
    });
    expect(coordinatorCandidates.statusCode).toBe(403);
  });

  it('cadastro, listagem, consulta única, CNPJ repetido e CPF imutável', async () => {
    await h.seedUser('secretaria@sanquim.edu.br', UserRole.ADMINISTRATIVE_STAFF);
    const cookie = await h.login('secretaria@sanquim.edu.br');
    const base = {
      userId: null,
      fullName: 'John Doe',
      cpf: '52998224725',
      cnpj: '11222333000181',
      phoneCountryCode: '55',
      phoneAreaCode: '19',
      phoneNumber: '999887744',
      email: 'john.doe@example.com',
      addressStreet: 'Rua Teste',
      addressNumber: '17',
      addressComplement: null,
      addressNeighborhood: 'Centro',
      addressCity: 'Mogi Mirim',
      addressState: 'SP',
      addressZipCode: '13800000',
      addressCountry: 'Brasil',
      memberAffiliationTypes: ['STUDENT'],
    };

    const created = await h.call({
      method: 'POST',
      url: '/api/v1/members',
      cookie,
      payload: base,
    });
    expect(created.statusCode).toBe(201);
    const first = JSON.parse(created.body) as { memberId: string };

    const repeated = await h.call({
      method: 'POST',
      url: '/api/v1/members',
      cookie,
      payload: { ...base, fullName: 'Jane Doe', cpf: '11144477735', email: 'jane.doe@example.com' },
    });
    expect(repeated.statusCode).toBe(201);

    const list = await h.call({ method: 'GET', url: '/api/v1/members?search=John&page=1&limit=20', cookie });
    expect(list.statusCode).toBe(200);
    expect(JSON.parse(list.body).meta.total).toBe(1);

    const single = await h.call({ method: 'GET', url: `/api/v1/members/${first.memberId}`, cookie });
    expect(single.statusCode).toBe(200);
    expect(JSON.parse(single.body).cpf).toBe('52998224725');

    const cnpjUpdate = await h.call({
      method: 'PUT',
      url: `/api/v1/members/${first.memberId}`,
      cookie,
      payload: { cnpj: '11222333000181' },
    });
    expect(cnpjUpdate.statusCode).toBe(204);

    const cpfUpdate = await h.call({
      method: 'PUT',
      url: `/api/v1/members/${first.memberId}`,
      cookie,
      payload: { cpf: '11144477735' },
    });
    expect(cpfUpdate.statusCode).toBe(403);
  });

  it('várias roles: professor vira também aluno sem duplicar o cadastro, com uma conta por role', async () => {
    await h.seedUser('coord@sanquim.edu.br', UserRole.COORDINATOR);
    const coordCookie = await h.login('coord@sanquim.edu.br');
    await h.seedUser('secretaria@sanquim.edu.br', UserRole.ADMINISTRATIVE_STAFF);
    const staffCookie = await h.login('secretaria@sanquim.edu.br');
    const person = await h.seedMember({ email: 'prof@sanquim.edu.br', affiliation: 'TEACHER' });
    const teacherAccount = await h.seedUser('prof@sanquim.edu.br', UserRole.TEACHER);
    const studentAccount = await h.seedUser('prof.aluno@sanquim.edu.br', UserRole.STUDENT);
    const link = (userId: string, cookie = coordCookie) => h.call({
      method: 'PATCH', url: `/api/v1/members/${person.memberId}/link-user`, cookie, payload: { userId },
    });
    const setTypes = (types: string[], cookie = staffCookie) => h.call({
      method: 'PUT', url: `/api/v1/members/${person.memberId}/affiliations`, cookie, payload: { memberAffiliationTypes: types },
    });

    expect((await link(teacherAccount.userId)).statusCode).toBe(204);
    // Conta de aluno ainda não serve: a pessoa não tem o vínculo STUDENT.
    expect((await link(studentAccount.userId)).statusCode).toBe(422);

    const changed = await setTypes(['TEACHER', 'STUDENT']);
    expect(changed.statusCode).toBe(200);
    expect(JSON.parse(changed.body)).toMatchObject({ memberAffiliationTypes: ['TEACHER', 'STUDENT'], revokedUserIds: [] });

    const candidates = await h.call({
      method: 'GET', url: `/api/v1/members/${person.memberId}/linkable-users?search=prof&role=STUDENT`, cookie: staffCookie,
    });
    expect(JSON.parse(candidates.body).data.map((u: { userId: string }) => u.userId)).toEqual([studentAccount.userId]);
    const teacherCandidates = await h.call({
      method: 'GET', url: `/api/v1/members/${person.memberId}/linkable-users?search=prof&role=TEACHER`, cookie: staffCookie,
    });
    expect(teacherCandidates.statusCode).toBe(409);

    expect((await link(studentAccount.userId)).statusCode).toBe(204);
    const { rows: members } = await database.pool.query('SELECT count(*)::int AS n FROM members WHERE cpf = $1', [person.cpf]);
    expect(members[0].n).toBe(1);
    const single = await h.call({ method: 'GET', url: `/api/v1/members/${person.memberId}`, cookie: staffCookie });
    expect(JSON.parse(single.body)).toMatchObject({
      memberAffiliationTypes: ['TEACHER', 'STUDENT'],
      userId: teacherAccount.userId,
      accounts: [
        { userId: teacherAccount.userId, role: 'TEACHER' },
        { userId: studentAccount.userId, role: 'STUDENT' },
      ],
    });

    const students = await h.call({ method: 'GET', url: '/api/v1/members?memberAffiliationType=STUDENT&page=1&limit=20', cookie: staffCookie });
    expect(JSON.parse(students.body).data.map((m: { memberId: string }) => m.memberId)).toContain(person.memberId);

    expect((await setTypes([])).statusCode).toBe(400);
    expect((await setTypes(['TEACHER', 'STUDENT', 'COORDINATOR'])).statusCode).toBe(403);

    // Retirar o vínculo de aluno desliga a conta de aluno e revoga o acesso dela.
    const back = await setTypes(['TEACHER'], coordCookie);
    expect(back.statusCode).toBe(200);
    expect(JSON.parse(back.body).revokedUserIds).toEqual([studentAccount.userId]);
    const { rows: status } = await database.pool.query('SELECT status FROM users WHERE user_id = $1', [studentAccount.userId]);
    expect(status[0].status).toBe('INACTIVE');
    const { rows: accounts } = await database.pool.query('SELECT user_id, role FROM member_accounts WHERE member_id = $1', [person.memberId]);
    expect(accounts).toEqual([{ user_id: teacherAccount.userId, role: 'TEACHER' }]);
  });

  it('várias roles: inativar a pessoa revoga todas as contas dela', async () => {
    await h.seedUser('coord@sanquim.edu.br', UserRole.COORDINATOR);
    const cookie = await h.login('coord@sanquim.edu.br');
    const person = await h.seedMember({ email: 'multi@sanquim.edu.br', affiliation: 'TEACHER' });
    await h.call({ method: 'PUT', url: `/api/v1/members/${person.memberId}/affiliations`, cookie, payload: { memberAffiliationTypes: ['TEACHER', 'STUDENT'] } });
    const teacher = await h.seedUser('multi@sanquim.edu.br', UserRole.TEACHER);
    const student = await h.seedUser('multi.aluno@sanquim.edu.br', UserRole.STUDENT);
    for (const userId of [teacher.userId, student.userId]) {
      const linked = await h.call({ method: 'PATCH', url: `/api/v1/members/${person.memberId}/link-user`, cookie, payload: { userId } });
      expect(linked.statusCode).toBe(204);
    }
    const inactivated = await h.call({ method: 'PATCH', url: `/api/v1/members/${person.memberId}/inactivate`, cookie });
    expect(inactivated.statusCode).toBe(204);
    const { rows } = await database.pool.query('SELECT status FROM users WHERE user_id = ANY($1) ORDER BY status', [[teacher.userId, student.userId]]);
    expect(rows.map((r: { status: string }) => r.status)).toEqual(['INACTIVE', 'INACTIVE']);
  });
});
