import type { UserProps } from '../../domain/user-props';
import type { UserRepository } from '../../domain/user-repository';

export interface FindUserByIdempotencyKeyInput {
  idempotencyKey: string;
  correlationId: string;
}

export interface CheckEmailAvailabilityInput {
  email: string;
  excludeUserId?: string | null;
  correlationId: string;
}

export interface CheckEmailAvailabilityOutput {
  isAvailable: boolean;
  existingUserId: string | null;
}

/** Read-only public contract exposed by IAM to other application services. */
export interface IamQueryFacadeContract {
  findUserByIdempotencyKey(input: FindUserByIdempotencyKeyInput): Promise<UserProps | null>;
  checkEmailAvailability(input: CheckEmailAvailabilityInput): Promise<CheckEmailAvailabilityOutput>;
}

/** IAM-owned facade. Other bounded contexts must consume this contract, never UserRepository. */
export class IamQueryFacade implements IamQueryFacadeContract {
  constructor(private readonly userRepository: UserRepository) {}

  async findUserByIdempotencyKey(
    input: FindUserByIdempotencyKeyInput,
  ): Promise<UserProps | null> {
    const user = await this.userRepository.findByIdempotencyKey(input.idempotencyKey);
    return user?.toSnapshot() ?? null;
  }

  async checkEmailAvailability(
    input: CheckEmailAvailabilityInput,
  ): Promise<CheckEmailAvailabilityOutput> {
    const user = await this.userRepository.findByEmail(input.email);
    const isSameExcludedUser = user !== null && user.userId === (input.excludeUserId ?? null);
    return {
      isAvailable: user === null || isSameExcludedUser,
      existingUserId: user !== null && !isSameExcludedUser ? user.userId : null,
    };
  }
}
