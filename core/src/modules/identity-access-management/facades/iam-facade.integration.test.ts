import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { createTestDatabase, type TestDatabase } from '../../../test-support/test-database';
import type { TransactionContext } from '../../../shared/transaction-context';
import type { PeopleManagementMemberLookup } from '../../people-management/facades/member-lookup-contract';
import type {
  ActivateUserInput, ActivateUserOutput, ActivateUserUseCase,
  InactivateUserInput, InactivateUserOutput, InactivateUserUseCase,
  UpdateCredentialsInput, UpdateCredentialsOutput, UpdateCredentialsUseCase,
} from '../models/services';
import { IamDomainError } from '../models/domain/iam-domain-error';
import { defaultInput } from '../models/domain/test-helpers';
import { User } from '../models/domain/user';
import { UserRole } from '../models/domain/user-role';
import { UserStatus } from '../models/domain/user-status';
import { UserAuditEventType } from '../models/repositories/user-repository';
import { DrizzleORMUserRepository } from '../models/repositories/drizzle-user-repository';
import { IamFacade } from './iam-facade';

let database: TestDatabase;
let repository: DrizzleORMUserRepository;
const correlationId = randomUUID();

beforeAll(async () => {
  database = await createTestDatabase();
  repository = new DrizzleORMUserRepository(database.db);
});
afterAll(async () => database?.dispose());
beforeEach(async () => {
  await database.pool.query('TRUNCATE iam_audit_events, users');
});

async function persist(email: string, role: UserRole, status: UserStatus = UserStatus.ACTIVE) {
  const user = await User.create(defaultInput({ email, role }));
  const key = randomUUID();
  await repository.create(user, key, {
    eventType: UserAuditEventType.USER_CREATED, previousStatus: null, newStatus: UserStatus.ACTIVE,
    actorId: randomUUID(), correlationId, idempotencyKey: key, details: { role },
  });
  if (status === UserStatus.INACTIVE) {
    user.inactivate();
    await repository.save(user);
  }
  return user;
}

/** Fakes tipados dos use cases (os reais chegam no Step 4). */
function makeFakes(
  linkedUserIdsLookup: Pick<PeopleManagementMemberLookup, 'findLinkedUserIds'> = {
    findLinkedUserIds: async () => [],
  },
) {
  const updateCredentials = { execute: vi.fn<(i: UpdateCredentialsInput) => Promise<UpdateCredentialsOutput>>() };
  const inactivate = { execute: vi.fn<(i: InactivateUserInput) => Promise<InactivateUserOutput>>() };
  const activate = { execute: vi.fn<(i: ActivateUserInput) => Promise<ActivateUserOutput>>() };
  const facade = new IamFacade(
    repository,
    updateCredentials satisfies UpdateCredentialsUseCase,
    inactivate satisfies InactivateUserUseCase,
    activate satisfies ActivateUserUseCase,
    linkedUserIdsLookup,
  );
  return { facade, updateCredentials, inactivate, activate };
}

const tx = { __test: 'tx' } as unknown as TransactionContext;

describe('IT-FAC-17 — IamFacade.validateUserForMemberLink', () => {
  it('usuário ACTIVE com role esperado → tudo true, com userId e role', async () => {
    const { facade } = makeFakes();
    const user = await persist('ok@sanquim.edu.br', UserRole.TEACHER);
    expect(await facade.validateUserForMemberLink({ userId: user.userId, expectedRole: UserRole.TEACHER, correlationId })).toEqual({
      exists: true, isActive: true, hasCompatibleRole: true, userId: user.userId, role: UserRole.TEACHER,
    });
  });

  it('role incompatível → hasCompatibleRole false (role real é informado)', async () => {
    const { facade } = makeFakes();
    const user = await persist('aluno@sanquim.edu.br', UserRole.STUDENT);
    expect(await facade.validateUserForMemberLink({ userId: user.userId, expectedRole: UserRole.TEACHER, correlationId })).toEqual({
      exists: true, isActive: true, hasCompatibleRole: false, userId: user.userId, role: UserRole.STUDENT,
    });
  });

  it('usuário INACTIVE → isActive false, mas exists/role continuam informados', async () => {
    const { facade } = makeFakes();
    const user = await persist('inativo@sanquim.edu.br', UserRole.COORDINATOR, UserStatus.INACTIVE);
    expect(await facade.validateUserForMemberLink({ userId: user.userId, expectedRole: UserRole.COORDINATOR, correlationId })).toEqual({
      exists: true, isActive: false, hasCompatibleRole: true, userId: user.userId, role: UserRole.COORDINATOR,
    });
  });

  it.each([['UUID inexistente', randomUUID()], ['id malformado', 'nao-e-uuid']])(
    'usuário inexistente (%s) → exists false e demais campos neutros',
    async (_label, userId) => {
      const { facade } = makeFakes();
      expect(await facade.validateUserForMemberLink({ userId, expectedRole: UserRole.TEACHER, correlationId })).toEqual({
        exists: false, isActive: false, hasCompatibleRole: false, userId: null, role: null,
      });
    },
  );

  it('expectedRole fora do enum → 400 VALIDATION_ERROR', async () => {
    const { facade } = makeFakes();
    const error = await facade
      .validateUserForMemberLink({ userId: randomUUID(), expectedRole: 'ADMIN' as unknown as UserRole, correlationId })
      .catch((e: unknown) => e);
    expect(error).toBeInstanceOf(IamDomainError);
    expect((error as IamDomainError).statusCode).toBe(400);
  });

  it('é somente leitura: não chama nenhum use case', async () => {
    const fakes = makeFakes();
    const user = await persist('leitura@sanquim.edu.br', UserRole.TEACHER);
    await fakes.facade.validateUserForMemberLink({ userId: user.userId, expectedRole: UserRole.TEACHER, correlationId });
    expect(fakes.updateCredentials.execute).not.toHaveBeenCalled();
    expect(fakes.inactivate.execute).not.toHaveBeenCalled();
    expect(fakes.activate.execute).not.toHaveBeenCalled();
  });
});

describe('IamFacade.listAvailableUsersForMemberLink', () => {
  it('filtra perfil, status e vínculos antes de paginar; não expõe o membro vinculado', async () => {
    const availableA = await persist('candidate-a@sanquim.edu.br', UserRole.TEACHER);
    const availableB = await persist('candidate-b@sanquim.edu.br', UserRole.TEACHER);
    const linked = await persist('candidate-linked@sanquim.edu.br', UserRole.TEACHER);
    await persist('candidate-inactive@sanquim.edu.br', UserRole.TEACHER, UserStatus.INACTIVE);
    await persist('candidate-student@sanquim.edu.br', UserRole.STUDENT);
    const { facade } = makeFakes({
      findLinkedUserIds: async (userIds) => userIds.filter((userId) => userId === linked.userId),
    });

    const first = await facade.listAvailableUsersForMemberLink({
      expectedRole: UserRole.TEACHER,
      search: 'candidate',
      page: 1,
      limit: 1,
      correlationId,
    });
    const second = await facade.listAvailableUsersForMemberLink({
      expectedRole: UserRole.TEACHER,
      search: 'candidate',
      page: 2,
      limit: 1,
      correlationId,
    });

    expect(first.total).toBe(2);
    expect(second.total).toBe(2);
    expect(new Set([...first.items, ...second.items].map((item) => item.userId))).toEqual(
      new Set([availableA.userId, availableB.userId]),
    );
    expect(first.items[0]).not.toHaveProperty('memberId');
  });
});

describe('IamFacade.syncMemberEmail', () => {
  const input = () => ({
    userId: randomUUID(), newEmail: 'novo@sanquim.edu.br', actorUserId: randomUUID(),
    actorRole: UserRole.ADMINISTRATIVE_STAFF as UserRole, idempotencyKey: randomUUID(), correlationId,
  });

  it('delega ao UpdateCredentials apenas com e-mail, repassando ator, chave, correlação e tx', async () => {
    const { facade, updateCredentials } = makeFakes();
    const i = input();
    const updatedAt = new Date('2026-12-06T12:00:00.000Z');
    updateCredentials.execute.mockResolvedValue({ userId: i.userId, email: 'novo@sanquim.edu.br', updatedAt });

    const out = await facade.syncMemberEmail({ ...i, transaction: tx });

    expect(out).toEqual({ userId: i.userId, email: 'novo@sanquim.edu.br', updatedAt });
    expect(updateCredentials.execute).toHaveBeenCalledOnce();
    expect(updateCredentials.execute).toHaveBeenCalledWith({
      targetUserId: i.userId, email: i.newEmail, actorUserId: i.actorUserId, actorRole: i.actorRole,
      idempotencyKey: i.idempotencyKey, correlationId, transaction: tx,
    });
    const passed = updateCredentials.execute.mock.calls[0]![0];
    expect(passed.newPassword ?? null).toBeNull();
    expect(passed.currentPassword ?? null).toBeNull();
  });

  it('sem tx informada, a chave transaction não é enviada ao use case', async () => {
    const { facade, updateCredentials } = makeFakes();
    const i = input();
    updateCredentials.execute.mockResolvedValue({ userId: i.userId, email: i.newEmail, updatedAt: new Date() });
    await facade.syncMemberEmail(i);
    expect('transaction' in updateCredentials.execute.mock.calls[0]![0]).toBe(false);
  });

  it.each([
    ['e-mail em uso (409)', IamDomainError.emailAlreadyInUse('x@y.com')],
    ['usuário inexistente (404)', IamDomainError.userNotFound('u')],
    ['usuário INACTIVE (409)', IamDomainError.userInactive('u')],
    ['conflito de chave (422)', IamDomainError.idempotencyKeyConflict('k')],
  ])('propaga o erro de domínio sem alterá-lo: %s', async (_label, error) => {
    const { facade, updateCredentials } = makeFakes();
    updateCredentials.execute.mockRejectedValue(error);
    await expect(facade.syncMemberEmail(input())).rejects.toBe(error);
  });
});

describe('IamFacade.revokeUserAccessForMember', () => {
  const input = () => ({
    userId: randomUUID(), actorUserId: randomUUID(), actorRole: UserRole.COORDINATOR as UserRole,
    idempotencyKey: randomUUID(), correlationId,
  });

  it('inativa via InactivateUser e devolve revoked=true com o status resultante', async () => {
    const { facade, inactivate } = makeFakes();
    const i = input();
    inactivate.execute.mockResolvedValue({ userId: i.userId, status: UserStatus.INACTIVE, updatedAt: new Date() });

    expect(await facade.revokeUserAccessForMember({ ...i, transaction: tx })).toEqual({
      userId: i.userId, revoked: true, status: UserStatus.INACTIVE,
    });
    expect(inactivate.execute).toHaveBeenCalledWith({
      targetUserId: i.userId, actorUserId: i.actorUserId, actorRole: i.actorRole,
      idempotencyKey: i.idempotencyKey, correlationId, transaction: tx,
    });
  });

  it('B6: usuário já INACTIVE é idempotente — revoked=true, sem erro e sem novo audit (o use case recusou a transição)', async () => {
    const { facade, inactivate } = makeFakes();
    const i = input();
    inactivate.execute.mockRejectedValue(IamDomainError.invalidStatusTransition('INACTIVE', 'INACTIVE'));
    expect(await facade.revokeUserAccessForMember(i)).toEqual({ userId: i.userId, revoked: true, status: UserStatus.INACTIVE });
  });

  it.each([
    ['usuário inexistente (404)', IamDomainError.userNotFound('u')],
    ['auto-inativação do operador (409)', IamDomainError.selfInactivationForbidden('u')],
    ['conflito de chave (422)', IamDomainError.idempotencyKeyConflict('k')],
  ])('propaga erros que NÃO são "já inativo": %s', async (_label, error) => {
    const { facade, inactivate } = makeFakes();
    inactivate.execute.mockRejectedValue(error);
    await expect(facade.revokeUserAccessForMember(input())).rejects.toBe(error);
  });

  it('propaga erros inesperados (infraestrutura) sem convertê-los em sucesso', async () => {
    const { facade, inactivate } = makeFakes();
    const boom = new Error('connection lost');
    inactivate.execute.mockRejectedValue(boom);
    await expect(facade.revokeUserAccessForMember(input())).rejects.toBe(boom);
  });
});

describe('IamFacade.restoreUserAccessForMember', () => {
  const input = () => ({
    userId: randomUUID(), actorUserId: randomUUID(), actorRole: UserRole.ADMINISTRATIVE_STAFF as UserRole,
    idempotencyKey: randomUUID(), correlationId,
  });

  it('reativa via ActivateUser e devolve restored=true com o status resultante', async () => {
    const { facade, activate } = makeFakes();
    const i = input();
    activate.execute.mockResolvedValue({ userId: i.userId, status: UserStatus.ACTIVE, updatedAt: new Date() });

    expect(await facade.restoreUserAccessForMember({ ...i, transaction: tx })).toEqual({
      userId: i.userId, restored: true, status: UserStatus.ACTIVE,
    });
    expect(activate.execute).toHaveBeenCalledWith({
      targetUserId: i.userId, actorUserId: i.actorUserId, actorRole: i.actorRole,
      idempotencyKey: i.idempotencyKey, correlationId, transaction: tx,
    });
  });

  it('B6: usuário já ACTIVE é idempotente — restored=true, sem erro', async () => {
    const { facade, activate } = makeFakes();
    const i = input();
    activate.execute.mockRejectedValue(IamDomainError.invalidStatusTransition('ACTIVE', 'ACTIVE'));
    expect(await facade.restoreUserAccessForMember(i)).toEqual({ userId: i.userId, restored: true, status: UserStatus.ACTIVE });
  });

  it('propaga 404 e erros inesperados', async () => {
    const { facade, activate } = makeFakes();
    const notFound = IamDomainError.userNotFound('u');
    activate.execute.mockRejectedValueOnce(notFound);
    await expect(facade.restoreUserAccessForMember(input())).rejects.toBe(notFound);
    const boom = new Error('boom');
    activate.execute.mockRejectedValueOnce(boom);
    await expect(facade.restoreUserAccessForMember(input())).rejects.toBe(boom);
  });
});
