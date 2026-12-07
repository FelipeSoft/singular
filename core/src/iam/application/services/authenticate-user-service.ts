import type { UserRepository } from '../../domain/user-repository';
import { UserStatus } from '../../domain/user-status';
import type { PeopleManagementFacadeContract } from '../facades/people-management-facade';
import type { TokenSignerFacadeContract } from '../facades/token-signer-facade';
import { InvalidCredentialsError, PeopleManagementUnavailableError } from './errors';

export interface AuthenticateUserInput { email: string; plainPassword: string; correlationId: string; }
export interface AuthenticateUserOutput { accessToken: string; expiresInSeconds: number; userId: string; memberId: string | null; email: string; role: string; }
export class AuthenticateUserService {
  constructor(private readonly repository: UserRepository, private readonly people: PeopleManagementFacadeContract, private readonly tokens: TokenSignerFacadeContract) {}
  async execute(input: AuthenticateUserInput): Promise<AuthenticateUserOutput> {
    const user = await this.repository.findByEmail(input.email);
    // Deliberately reject inactive/missing accounts before Argon2 verification (decision B6).
    if (!user || user.status !== UserStatus.ACTIVE) throw new InvalidCredentialsError();
    if (!(await user.verifyPassword(input.plainPassword))) throw new InvalidCredentialsError();
    let memberId: string | null;
    try {
      const member = await this.people.findMemberByUserId(user.userId, input.correlationId);
      if (member && member.status.toUpperCase() !== 'ACTIVE') throw new InvalidCredentialsError();
      if (member) {
        const linkedRoles = member.roles ?? (member.role ? [member.role] : []);
        if (linkedRoles.length === 0 || !linkedRoles.includes(user.role)) throw new PeopleManagementUnavailableError();
      }
      memberId = member?.memberId ?? null;
    } catch (error) {
      if (error instanceof InvalidCredentialsError) throw error;
      throw new PeopleManagementUnavailableError();
    }
    const token = await this.tokens.signAccessToken({ userId: user.userId, memberId, role: user.role, correlationId: input.correlationId });
    return { accessToken: token.accessToken, expiresInSeconds: token.expiresInSeconds, userId: user.userId, memberId, email: user.email, role: user.role };
  }
}
