import type { UserRepository } from '../../domain/user-repository';
import { UserStatus } from '../../domain/user-status';
import type {
  IamFacadeContract,
  RevokeUserAccessForMemberInput,
  RevokeUserAccessForMemberOutput,
  RevokeUserAccessUseCase,
  RestoreUserAccessForMemberInput,
  RestoreUserAccessForMemberOutput,
  RestoreUserAccessUseCase,
  SyncMemberEmailInput,
  SyncMemberEmailOutput,
  SyncMemberEmailUseCase,
  ValidateUserForMemberLinkInput,
  ValidateUserForMemberLinkOutput,
} from '../../application/facades/iam-facade';

/** Internal implementation of the IAM boundary. Only this class touches UserRepository. */
export class IamFacade implements IamFacadeContract {
  constructor(
    private readonly userRepository: UserRepository,
    private readonly updateCredentials: SyncMemberEmailUseCase,
    private readonly inactivateUser: RevokeUserAccessUseCase,
    private readonly activateUser: RestoreUserAccessUseCase,
  ) {}

  async validateUserForMemberLink(
    input: ValidateUserForMemberLinkInput,
  ): Promise<ValidateUserForMemberLinkOutput> {
    const user = await this.userRepository.findById(input.userId);
    if (!user) {
      return { exists: false, isActive: false, hasCompatibleRole: false, userId: null, role: null };
    }
    return {
      exists: true,
      isActive: user.status === UserStatus.ACTIVE,
      hasCompatibleRole: user.role === input.expectedRole,
      userId: user.userId,
      role: user.role,
    };
  }

  syncMemberEmail(input: SyncMemberEmailInput): Promise<SyncMemberEmailOutput> {
    return this.updateCredentials.execute(input);
  }

  revokeUserAccessForMember(
    input: RevokeUserAccessForMemberInput,
  ): Promise<RevokeUserAccessForMemberOutput> {
    return this.inactivateUser.execute(input);
  }

  restoreUserAccessForMember(
    input: RestoreUserAccessForMemberInput,
  ): Promise<RestoreUserAccessForMemberOutput> {
    return this.activateUser.execute(input);
  }
}
