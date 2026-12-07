import type { TransactionContext } from '../../../shared/transaction-context';
import type { UserRole } from '../../domain/user-role';

/** Spec §4.5.8 + `idempotencyKey` (A3) + `transaction` opcional (B6). */
export interface UpdateCredentialsInput {
  targetUserId: string;
  email?: string | null;
  currentPassword?: string | null;
  newPassword?: string | null;
  actorUserId: string;
  actorRole: UserRole;
  idempotencyKey: string;
  correlationId: string;
  transaction?: TransactionContext;
}

export interface UpdateCredentialsOutput {
  userId: string;
  email: string;
  updatedAt: Date;
}

export interface UpdateCredentialsUseCase {
  execute(input: UpdateCredentialsInput): Promise<UpdateCredentialsOutput>;
}
