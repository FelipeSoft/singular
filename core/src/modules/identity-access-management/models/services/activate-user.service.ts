import type { TransactionContext } from '../../../../shared/transaction-context';
import type { UserRole } from '../domain/user-role';
import { UserStatus } from '../domain/user-status';
import { UserAuditEventType, type UserRepository } from '../repositories/user-repository';
import { changeUserStatus } from './change-user-status';

/** Spec §4.5.10 + `actorRole` (A6) + `idempotencyKey` (A3) + `transaction` opcional (B6). */
export interface ActivateUserInput {
  targetUserId: string;
  actorUserId: string;
  actorRole: UserRole;
  idempotencyKey: string;
  correlationId: string;
  transaction?: TransactionContext;
}

export interface ActivateUserOutput {
  userId: string;
  status: UserStatus;
  updatedAt: Date;
}

export interface ActivateUserUseCase {
  execute(input: ActivateUserInput): Promise<ActivateUserOutput>;
}

export class ActivateUserService implements ActivateUserUseCase {
  constructor(private readonly userRepository: UserRepository) {}

  execute(input: ActivateUserInput): Promise<ActivateUserOutput> {
    return changeUserStatus(this.userRepository, input, {
      status: UserStatus.ACTIVE,
      eventType: UserAuditEventType.USER_ACTIVATED,
      apply: (user) => user.activate(),
      guardSelf: false,
    });
  }
}
