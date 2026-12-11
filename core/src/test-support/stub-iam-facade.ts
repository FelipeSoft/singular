import type {
  IamMemberContract,
  ListAvailableUsersForMemberLinkInput,
  ListAvailableUsersForMemberLinkOutput,
  ValidateUserForMemberLinkInput,
  ValidateUserForMemberLinkOutput,
  RevokeUserAccessForMemberInput,
  RevokeUserAccessForMemberOutput,
  RestoreUserAccessForMemberInput,
  RestoreUserAccessForMemberOutput,
  SyncMemberEmailInput,
} from '../modules/identity-access-management/facades/iam-contract';
import { UserStatus } from '../modules/identity-access-management/models/domain/user-status';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export class StubIamFacade implements IamMemberContract {
  readonly calls: string[] = [];

  async validateUserForMemberLink(input: ValidateUserForMemberLinkInput): Promise<ValidateUserForMemberLinkOutput> {
    if (!UUID.test(input.userId) || !UUID.test(input.correlationId)) throw new Error('Invalid IamFacade input');
    this.calls.push('validateUserForMemberLink');
    return { exists: true, isActive: true, hasCompatibleRole: true, userId: input.userId, role: input.expectedRole };
  }

  async listAvailableUsersForMemberLink(
    input: ListAvailableUsersForMemberLinkInput,
  ): Promise<ListAvailableUsersForMemberLinkOutput> {
    if (!input.search.trim() || !UUID.test(input.correlationId)) throw new Error('Invalid IamFacade input');
    this.calls.push('listAvailableUsersForMemberLink');
    return { items: [], page: input.page, limit: input.limit, total: 0 };
  }

  async syncMemberEmail(input: SyncMemberEmailInput): Promise<{ userId: string; email: string; updatedAt: Date }> {
    if (!UUID.test(input.userId) || !UUID.test(input.correlationId)) throw new Error('Invalid IamFacade input');
    this.calls.push('syncMemberEmail');
    return { userId: input.userId, email: input.newEmail, updatedAt: new Date() };
  }

  async revokeUserAccessForMember(input: RevokeUserAccessForMemberInput): Promise<RevokeUserAccessForMemberOutput> {
    if (!UUID.test(input.userId) || !UUID.test(input.correlationId)) throw new Error('Invalid IamFacade input');
    this.calls.push('revokeUserAccessForMember');
    return { userId: input.userId, revoked: true, status: UserStatus.INACTIVE };
  }

  async restoreUserAccessForMember(input: RestoreUserAccessForMemberInput): Promise<RestoreUserAccessForMemberOutput> {
    if (!UUID.test(input.userId) || !UUID.test(input.correlationId)) throw new Error('Invalid IamFacade input');
    this.calls.push('restoreUserAccessForMember');
    return { userId: input.userId, restored: true, status: UserStatus.ACTIVE };
  }
}
