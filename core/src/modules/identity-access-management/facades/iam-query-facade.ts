import { normalizeEmail } from '../models/domain/email';
import type { UserProps } from '../models/domain/user-props';
import type { UserRepository } from '../models/repositories/user-repository';

/** Spec §4.5.13. */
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

/** Facade de LEITURA interna do IAM (usada pelos próprios services do BC). */
export class IamQueryFacade {
  constructor(private readonly userRepository: UserRepository) {}

  /**
   * ATENÇÃO: devolve `UserProps` completo, incluindo `passwordHash` (conforme a spec).
   * Uso estritamente interno ao IAM; nunca serialize este objeto em respostas ou logs.
   */
  async findUserByIdempotencyKey(input: FindUserByIdempotencyKeyInput): Promise<UserProps | null> {
    const user = await this.userRepository.findByIdempotencyKey(input.idempotencyKey);
    return user ? user.toSnapshot() : null;
  }

  async checkEmailAvailability(input: CheckEmailAvailabilityInput): Promise<CheckEmailAvailabilityOutput> {
    const existing = await this.userRepository.findByEmail(normalizeEmail(input.email));
    const excluded = input.excludeUserId ? input.excludeUserId.toLowerCase() : null;
    if (!existing || existing.userId.toLowerCase() === excluded) {
      return { isAvailable: true, existingUserId: null };
    }
    return { isAvailable: false, existingUserId: existing.userId };
  }
}
