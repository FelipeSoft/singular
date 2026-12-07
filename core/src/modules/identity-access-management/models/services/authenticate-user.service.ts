import type { SignAccessTokenInput, SignAccessTokenOutput } from '../../facades/token-signer-facade';
import type { PeopleManagementMemberLookup } from '../../../people-management/facades/member-lookup-contract';
import { hashPassword, verifyPasswordHash } from '../domain/password-hasher';
import { IamDomainError } from '../domain/iam-domain-error';
import type { UserRole } from '../domain/user-role';
import { UserStatus } from '../domain/user-status';
import type { UserRepository } from '../repositories/user-repository';

/** Spec §4.5.7 (+ `expiresInSeconds` e `email`, A8). */
export interface AuthenticateUserInput {
  email: string;
  plainPassword: string;
  correlationId: string;
}

export interface AuthenticateUserOutput {
  accessToken: string;
  expiresInSeconds: number;
  userId: string;
  memberId: string | null;
  email: string;
  role: UserRole;
}

export interface AuthenticateUserUseCase {
  execute(input: AuthenticateUserInput): Promise<AuthenticateUserOutput>;
}

export interface AccessTokenSigner {
  signAccessToken(input: SignAccessTokenInput): Promise<SignAccessTokenOutput>;
}

const MSG = 'The provided email or password is incorrect, or the account is inactive.';

export class AuthenticateUserService implements AuthenticateUserUseCase {
  private dummyHash: Promise<string> | null = null;

  constructor(
    private readonly userRepository: UserRepository,
    private readonly peopleManagementFacade: PeopleManagementMemberLookup,
    private readonly tokenSignerFacade: AccessTokenSigner,
  ) {}

  async execute(input: AuthenticateUserInput): Promise<AuthenticateUserOutput> {
    const user = await this.userRepository.findByEmail(input.email);

    if (!user) {
      // Equaliza o custo de tempo para não revelar se o e-mail existe.
      this.dummyHash ??= hashPassword('dummy-password-for-timing');
      await verifyPasswordHash(await this.dummyHash, input.plainPassword);
      throw IamDomainError.invalidCredentials(MSG);
    }

    const passwordMatches = await user.verifyPassword(input.plainPassword);
    if (!passwordMatches || user.status !== UserStatus.ACTIVE) throw IamDomainError.invalidCredentials(MSG);

    const member = await this.peopleManagementFacade.findMemberByUserId(user.userId, input.correlationId);
    const memberId = member?.memberId ?? null;

    const signed = await this.tokenSignerFacade.signAccessToken({
      userId: user.userId,
      memberId,
      role: user.role,
      correlationId: input.correlationId,
    });
    return {
      accessToken: signed.accessToken,
      expiresInSeconds: signed.expiresInSeconds,
      userId: user.userId,
      memberId,
      email: user.email,
      role: user.role,
    };
  }
}
