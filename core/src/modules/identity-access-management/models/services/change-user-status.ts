import type { TransactionContext } from '../../../../shared/transaction-context';
import { IamDomainError } from '../domain/iam-domain-error';
import { UserAccessPolicy } from '../domain/user-access-policy';
import type { User } from '../domain/user';
import { UserRole } from '../domain/user-role';
import { UserStatus } from '../domain/user-status';
import { UserAuditEventType, type UserRepository } from '../repositories/user-repository';

export interface ChangeUserStatusInput {
  targetUserId: string;
  actorUserId: string;
  actorRole: UserRole;
  idempotencyKey: string;
  correlationId: string;
  transaction?: TransactionContext;
}

export interface ChangeUserStatusOutput {
  userId: string;
  status: UserStatus;
  updatedAt: Date;
}

/** Fluxo comum de inativar/ativar (A6/A7): RBAC → existência → replay → regra do domínio → persistência + auditoria. */
export async function changeUserStatus(
  userRepository: UserRepository,
  input: ChangeUserStatusInput,
  target: {
    status: UserStatus;
    eventType: UserAuditEventType;
    apply: (user: User) => void;
    guardSelf: boolean;
    /** Regra extra antes da transição (ex.: aulas futuras do professor). Não roda em replay. */
    beforeApply?: (user: User) => Promise<void>;
  },
): Promise<ChangeUserStatusOutput> {
  // Perfis sem poder de gestão recebem 403 antes de qualquer consulta (não revela existência).
  UserAccessPolicy.assertCanChangeStatus(input.actorRole, UserRole.STUDENT);

  const repository = input.transaction ? userRepository.withTransaction(input.transaction) : userRepository;
  const user = await repository.findById(input.targetUserId);
  if (!user) throw IamDomainError.userNotFound(input.targetUserId);

  UserAccessPolicy.assertCanChangeStatus(input.actorRole, user.role);

  const processed = await repository.findProcessedOperation(input.idempotencyKey);
  if (processed) {
    if (processed.userId !== user.userId || processed.eventType !== target.eventType) {
      throw IamDomainError.idempotencyKeyConflict(input.idempotencyKey);
    }
    return { userId: user.userId, status: user.status, updatedAt: user.updatedAt };
  }

  if (target.guardSelf && input.actorUserId === user.userId && user.status === UserStatus.ACTIVE) {
    throw IamDomainError.selfInactivationForbidden(user.userId);
  }

  if (target.beforeApply && user.status !== target.status) await target.beforeApply(user);

  const previousStatus = user.status;
  target.apply(user); // lança IAM_INVALID_STATUS_TRANSITION se já estiver no estado alvo
  await repository.save(user, {
    eventType: target.eventType,
    previousStatus,
    newStatus: target.status,
    actorId: input.actorUserId,
    correlationId: input.correlationId,
    idempotencyKey: input.idempotencyKey,
  });
  return { userId: user.userId, status: user.status, updatedAt: user.updatedAt };
}
