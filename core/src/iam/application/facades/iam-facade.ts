import type { UserRole } from '../../domain/user-role';
import type { UserStatus } from '../../domain/user-status';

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
export interface SyncMemberEmailInput {
  userId: string;
  newEmail: string;
  currentPassword: string;
  actorUserId: string;
  actorRole: UserRole;
  correlationId: string;
}
export interface SyncMemberEmailOutput {
  userId: string;
  email: string;
  updatedAt: Date;
}
export interface RevokeUserAccessForMemberInput {
  userId: string;
  actorUserId: string;
  correlationId: string;
}
export interface RevokeUserAccessForMemberOutput {
  userId: string;
  revoked: boolean;
  status: UserStatus;
}
export interface RestoreUserAccessForMemberInput {
  userId: string;
  actorUserId: string;
  correlationId: string;
}
export interface RestoreUserAccessForMemberOutput {
  userId: string;
  restored: boolean;
  status: UserStatus;
}

/** Narrow application ports avoid coupling the facade to concrete service classes. */
export interface SyncMemberEmailUseCase {
  execute(input: SyncMemberEmailInput): Promise<SyncMemberEmailOutput>;
}
export interface RevokeUserAccessUseCase {
  execute(input: RevokeUserAccessForMemberInput): Promise<RevokeUserAccessForMemberOutput>;
}
export interface RestoreUserAccessUseCase {
  execute(input: RestoreUserAccessForMemberInput): Promise<RestoreUserAccessForMemberOutput>;
}

export interface IamFacadeContract {
  validateUserForMemberLink(input: ValidateUserForMemberLinkInput): Promise<ValidateUserForMemberLinkOutput>;
  syncMemberEmail(input: SyncMemberEmailInput): Promise<SyncMemberEmailOutput>;
  revokeUserAccessForMember(input: RevokeUserAccessForMemberInput): Promise<RevokeUserAccessForMemberOutput>;
  restoreUserAccessForMember(input: RestoreUserAccessForMemberInput): Promise<RestoreUserAccessForMemberOutput>;
}
