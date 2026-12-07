import type { TransactionContext } from '../../../shared/transaction-context';
import type { UserRole } from '../../domain/user-role';
import type { UserStatus } from '../../domain/user-status';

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
