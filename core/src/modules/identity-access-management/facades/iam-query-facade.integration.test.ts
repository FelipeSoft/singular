import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { createTestDatabase, type TestDatabase } from '../../../test-support/test-database';
import { defaultInput } from '../models/domain/test-helpers';
import { User } from '../models/domain/user';
import { UserRole } from '../models/domain/user-role';
import { UserStatus } from '../models/domain/user-status';
import { UserAuditEventType } from '../models/repositories/user-repository';
import { DrizzleORMUserRepository } from '../models/repositories/drizzle-user-repository';
import { IamQueryFacade } from './iam-query-facade';

let database: TestDatabase;
let repository: DrizzleORMUserRepository;
let facade: IamQueryFacade;
const correlationId = randomUUID();

beforeAll(async () => {
  database = await createTestDatabase();
  repository = new DrizzleORMUserRepository(database.db);
  facade = new IamQueryFacade(repository);
});
afterAll(async () => database?.dispose());
beforeEach(async () => {
  await database.pool.query('TRUNCATE iam_audit_events, users');
});

async function persist(email: string) {
  const user = await User.create(defaultInput({ email, role: UserRole.TEACHER }));
  const key = randomUUID();
  await repository.create(user, key, {
    eventType: UserAuditEventType.USER_CREATED, previousStatus: null, newStatus: UserStatus.ACTIVE,
    actorId: randomUUID(), correlationId, idempotencyKey: key, details: { role: user.role },
  });
  return { user, key };
}

describe('IamQueryFacade.findUserByIdempotencyKey (IT-FAC — IAM)', () => {
  it('devolve o snapshot (UserProps) do usuário criado com a chave', async () => {
    const { user, key } = await persist('chave@sanquim.edu.br');
    const found = await facade.findUserByIdempotencyKey({ idempotencyKey: key, correlationId });
    expect(found).toEqual(user.toSnapshot());
  });

  it('devolve null para chave desconhecida ou malformada', async () => {
    expect(await facade.findUserByIdempotencyKey({ idempotencyKey: randomUUID(), correlationId })).toBeNull();
    expect(await facade.findUserByIdempotencyKey({ idempotencyKey: 'lixo', correlationId })).toBeNull();
  });

  it('o snapshot devolvido é uma cópia: mutá-lo não afeta leituras seguintes', async () => {
    const { key } = await persist('copia@sanquim.edu.br');
    const first = (await facade.findUserByIdempotencyKey({ idempotencyKey: key, correlationId }))!;
    first.email = 'mutado@x.com';
    const second = (await facade.findUserByIdempotencyKey({ idempotencyKey: key, correlationId }))!;
    expect(second.email).toBe('copia@sanquim.edu.br');
  });
});

describe('IamQueryFacade.checkEmailAvailability', () => {
  it('e-mail livre → disponível, sem existingUserId', async () => {
    expect(await facade.checkEmailAvailability({ email: 'livre@sanquim.edu.br', correlationId })).toEqual({
      isAvailable: true, existingUserId: null,
    });
  });

  it('e-mail em uso → indisponível com o userId dono', async () => {
    const { user } = await persist('ocupado@sanquim.edu.br');
    expect(await facade.checkEmailAvailability({ email: 'ocupado@sanquim.edu.br', correlationId })).toEqual({
      isAvailable: false, existingUserId: user.userId,
    });
  });

  it('normaliza a entrada (trim + lowercase) igual ao domínio', async () => {
    const { user } = await persist('normalizado@sanquim.edu.br');
    const out = await facade.checkEmailAvailability({ email: '  NORMALIZADO@Sanquim.EDU.br ', correlationId });
    expect(out).toEqual({ isAvailable: false, existingUserId: user.userId });
  });

  it('excludeUserId do próprio dono → disponível (manter o mesmo e-mail na atualização)', async () => {
    const { user } = await persist('proprio@sanquim.edu.br');
    expect(
      await facade.checkEmailAvailability({ email: 'proprio@sanquim.edu.br', excludeUserId: user.userId, correlationId }),
    ).toEqual({ isAvailable: true, existingUserId: null });
  });

  it('excludeUserId de OUTRO usuário continua indisponível; null/undefined não excluem ninguém', async () => {
    const { user } = await persist('terceiro@sanquim.edu.br');
    const expected = { isAvailable: false, existingUserId: user.userId };
    expect(await facade.checkEmailAvailability({ email: 'terceiro@sanquim.edu.br', excludeUserId: randomUUID(), correlationId })).toEqual(expected);
    expect(await facade.checkEmailAvailability({ email: 'terceiro@sanquim.edu.br', excludeUserId: null, correlationId })).toEqual(expected);
    expect(await facade.checkEmailAvailability({ email: 'terceiro@sanquim.edu.br', correlationId })).toEqual(expected);
  });

  it('excludeUserId compara UUID sem diferenciar maiúsculas/minúsculas', async () => {
    const { user } = await persist('caixa@sanquim.edu.br');
    const out = await facade.checkEmailAvailability({
      email: 'caixa@sanquim.edu.br', excludeUserId: user.userId.toUpperCase(), correlationId,
    });
    expect(out.isAvailable).toBe(true);
  });
});
