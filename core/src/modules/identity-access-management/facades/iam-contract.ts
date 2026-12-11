import type { TransactionContext } from '../../../shared/transaction-context';
import type { UserRole } from '../models/domain/user-role';
import type { UserStatus } from '../models/domain/user-status';

export { isUserRole, UserRole } from '../models/domain/user-role';

export interface ValidateUserForMemberLinkInput {
  userId: string;
  expectedRole: UserRole;
  correlationId: string;
}
export interface ValidateUserForMemberLinkOutput {
  exists: boolean;
  isActive: boolean;
  hasCompatibleRole: boolean;
  userId: string | null;
  role: UserRole | null;
}

export interface ListAvailableUsersForMemberLinkInput {
  expectedRole: UserRole;
  search: string;
  page: number;
  limit: number;
  correlationId: string;
}
export interface AvailableUserForMemberLink {
  userId: string;
  email: string;
  role: UserRole;
  status: UserStatus;
}
export interface ListAvailableUsersForMemberLinkOutput {
  items: AvailableUserForMemberLink[];
  page: number;
  limit: number;
  total: number;
}
export interface SyncMemberEmailInput {
  userId: string;
  newEmail: string;
  actorUserId: string;
  actorRole: UserRole;
  idempotencyKey: string;
  correlationId: string;
  transaction?: TransactionContext;
}

export interface RevokeUserAccessForMemberInput {
  userId: string;
  actorUserId: string;
  actorRole: UserRole;
  idempotencyKey: string;
  correlationId: string;
  transaction?: TransactionContext;
}
export interface RevokeUserAccessForMemberOutput {
  userId: string;
  revoked: boolean;
  status: UserStatus;
}

export interface RestoreUserAccessForMemberInput {
  userId: string;
  actorUserId: string;
  actorRole: UserRole;
  idempotencyKey: string;
  correlationId: string;
  transaction?: TransactionContext;
}
export interface RestoreUserAccessForMemberOutput {
  userId: string;
  restored: boolean;
  status: UserStatus;
}

export interface IamMemberContract {
  validateUserForMemberLink(input: ValidateUserForMemberLinkInput): Promise<ValidateUserForMemberLinkOutput>;
  listAvailableUsersForMemberLink(
    input: ListAvailableUsersForMemberLinkInput,
  ): Promise<ListAvailableUsersForMemberLinkOutput>;
  syncMemberEmail(input: SyncMemberEmailInput): Promise<{ userId: string; email: string; updatedAt: Date }>;
  revokeUserAccessForMember(input: RevokeUserAccessForMemberInput): Promise<RevokeUserAccessForMemberOutput>;
  restoreUserAccessForMember(input: RestoreUserAccessForMemberInput): Promise<RestoreUserAccessForMemberOutput>;
}
