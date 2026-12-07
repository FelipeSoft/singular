import type { TransactionContext } from '../../../../shared/transaction-context';
import type { UserRole } from '../domain/user-role';
import { UserStatus } from '../domain/user-status';
import { UserAuditEventType, type UserRepository } from '../repositories/user-repository';
import { changeUserStatus } from './change-user-status';

/** Spec §4.5.9 + `actorRole` (A6) + `idempotencyKey` (A3) + `transaction` opcional (B6). */
export interface InactivateUserInput {
  targetUserId: string;
  actorUserId: string;
  actorRole: UserRole;
  idempotencyKey: string;
  correlationId: string;
  transaction?: TransactionContext;
}

export interface InactivateUserOutput {
  userId: string;
  status: UserStatus;
  updatedAt: Date;
}

export interface InactivateUserUseCase {
  execute(input: InactivateUserInput): Promise<InactivateUserOutput>;
}

export class InactivateUserService implements InactivateUserUseCase {
  constructor(private readonly userRepository: UserRepository) {}

  execute(input: InactivateUserInput): Promise<InactivateUserOutput> {
    return changeUserStatus(this.userRepository, input, {
      status: UserStatus.INACTIVE,
      eventType: UserAuditEventType.USER_INACTIVATED,
      apply: (user) => user.inactivate(),
      guardSelf: true,
    });
  }
}
