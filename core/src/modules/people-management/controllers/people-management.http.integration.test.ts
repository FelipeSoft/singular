import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { createHttpHarness, type HttpHarness } from '../../../test-support/http-harness';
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
  await database.pool.query('TRUNCATE member_audit_events, members, iam_audit_events, users');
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
      memberAffiliationType: 'STUDENT',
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
});
