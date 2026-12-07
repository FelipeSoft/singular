import { errors, jwtVerify } from 'jose';
import { isUserRole, type UserRole } from '../models/domain/user-role';
import { resolveTokenConfig, type ResolvedTokenConfig, type TokenSignerConfig } from './token-config';

export type AccessTokenVerificationFailure = 'EXPIRED' | 'INVALID';

export class AccessTokenVerificationError extends Error {
  constructor(readonly reason: AccessTokenVerificationFailure) {
    super(`Access token verification failed: ${reason}`);
    this.name = 'AccessTokenVerificationError';
  }
}

export interface VerifiedAccessToken {
  userId: string;
  memberId: string | null;
  role: UserRole;
  correlationId: string;
  issuedAt: Date;
  expiresAt: Date;
}

/**
 * Verificador do JWT para o pre-handler de autenticação (Step 4). Adição à spec, necessária para a
 * decisão A5: checa SOMENTE assinatura (HS256 fixo), `exp`, `iss`, `aud` e o formato dos claims, em
 * memória, sem tocar no banco. O status do usuário só é checado no login.
 */
export class AccessTokenVerifier {
  private readonly config: ResolvedTokenConfig;

  constructor(config: TokenSignerConfig) {
    this.config = resolveTokenConfig(config);
  }

  async verify(token: string): Promise<VerifiedAccessToken> {
    if (typeof token !== 'string' || token.length === 0) throw new AccessTokenVerificationError('INVALID');

    let payload;
    try {
      ({ payload } = await jwtVerify(token, this.config.key, {
        algorithms: ['HS256'],
        issuer: this.config.issuer,
        audience: this.config.audience,
        currentDate: this.config.now(),
        requiredClaims: ['exp', 'iat'],
      }));
    } catch (error) {
      throw new AccessTokenVerificationError(error instanceof errors.JWTExpired ? 'EXPIRED' : 'INVALID');
    }

    const { userId, memberId, role, correlationId, sub, iat, exp } = payload as Record<string, unknown>;
    const wellFormed =
      typeof userId === 'string' && userId.length > 0 &&
      sub === userId &&
      (memberId === null || (typeof memberId === 'string' && memberId.length > 0)) &&
      isUserRole(role) &&
      typeof correlationId === 'string' &&
      typeof iat === 'number' && typeof exp === 'number';
    if (!wellFormed) throw new AccessTokenVerificationError('INVALID');

    return {
      userId,
      memberId,
      role,
      correlationId,
      issuedAt: new Date(iat * 1000),
      expiresAt: new Date(exp * 1000),
    };
  }
}
