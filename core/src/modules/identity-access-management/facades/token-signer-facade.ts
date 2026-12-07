import { SignJWT } from 'jose';
import { isUserRole, type UserRole } from '../models/domain/user-role';
import { resolveTokenConfig, type ResolvedTokenConfig, type TokenSignerConfig } from './token-config';

/** Spec §4.5.14. */
export interface SignAccessTokenInput {
  userId: string;
  memberId: string | null;
  role: UserRole;
  correlationId: string;
}

export interface SignAccessTokenOutput {
  accessToken: string;
  expiresInSeconds: number;
}

/**
 * Emite o JWT de sessão (HS256). Claims: `userId`, `memberId` (ou null), `role`, `correlationId`
 * (informativo, não é usado para decisão), mais `sub`, `iss`, `aud`, `iat`, `exp`.
 * Nada de e-mail, senha ou hash no token. A validade é só a expiração natural (decisão A5).
 */
export class TokenSignerFacade {
  private readonly config: ResolvedTokenConfig;

  constructor(config: TokenSignerConfig) {
    this.config = resolveTokenConfig(config);
  }

  async signAccessToken(input: SignAccessTokenInput): Promise<SignAccessTokenOutput> {
    if (typeof input.userId !== 'string' || input.userId.length === 0) throw new Error('Invalid sign input: userId');
    if (!isUserRole(input.role)) throw new Error('Invalid sign input: role');
    if (input.memberId !== null && (typeof input.memberId !== 'string' || input.memberId.length === 0)) {
      throw new Error('Invalid sign input: memberId');
    }
    if (typeof input.correlationId !== 'string' || input.correlationId.length === 0) {
      throw new Error('Invalid sign input: correlationId');
    }

    const issuedAt = Math.floor(this.config.now().getTime() / 1000);
    const accessToken = await new SignJWT({
      userId: input.userId,
      memberId: input.memberId,
      role: input.role,
      correlationId: input.correlationId,
    })
      .setProtectedHeader({ alg: 'HS256', typ: 'JWT' })
      .setSubject(input.userId)
      .setIssuer(this.config.issuer)
      .setAudience(this.config.audience)
      .setIssuedAt(issuedAt)
      .setExpirationTime(issuedAt + this.config.ttlSeconds)
      .sign(this.config.key);

    return { accessToken, expiresInSeconds: this.config.ttlSeconds };
  }
}
