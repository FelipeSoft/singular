import { isUserRole } from '../../domain/user-role';
import type {
  AccessTokenClaims,
  JwtCodec,
  SignAccessTokenInput,
  SignAccessTokenOutput,
  TokenSignerConfig,
  TokenSignerFacadeContract,
  VerifyAccessTokenInput,
} from '../../application/facades/token-signer-facade';

export class InvalidAccessTokenError extends Error {
  constructor() {
    super('The access token is invalid or expired.');
    this.name = 'InvalidAccessTokenError';
  }
}

/**
 * JWT facade adapter. Signature and exp validation are delegated to @fastify/jwt's
 * verify implementation; issuer/audience and IAM claims are checked here.
 * No database access is performed during token verification.
 */
export class JwtTokenSignerFacade implements TokenSignerFacadeContract {
  constructor(
    private readonly jwt: JwtCodec,
    private readonly config: TokenSignerConfig,
    private readonly now: () => number = () => Math.floor(Date.now() / 1000),
  ) {
    if (!Number.isInteger(config.ttlSeconds) || config.ttlSeconds <= 0) {
      throw new Error('Token TTL must be a positive integer.');
    }
    if (!config.issuer.trim() || !config.audience.trim()) {
      throw new Error('Token issuer and audience must be configured.');
    }
  }

  async signAccessToken(input: SignAccessTokenInput): Promise<SignAccessTokenOutput> {
    const accessToken = await this.jwt.sign(
      {
        userId: input.userId,
        memberId: input.memberId,
        role: input.role,
        correlationId: input.correlationId,
      },
      {
        expiresIn: this.config.ttlSeconds,
        issuer: this.config.issuer,
        audience: this.config.audience,
      },
    );
    return { accessToken, expiresInSeconds: this.config.ttlSeconds };
  }

  async verifyAccessToken(input: VerifyAccessTokenInput): Promise<AccessTokenClaims> {
    try {
      const payload = await this.jwt.verify<Record<string, unknown>>(input.token, {
        issuer: this.config.issuer,
        audience: this.config.audience,
      });
      const { userId, memberId, role, correlationId, iat, exp, iss, aud } = payload;
      const now = this.now();
      if (
        typeof userId !== 'string' ||
        (memberId !== null && typeof memberId !== 'string') ||
        !isUserRole(role) ||
        typeof correlationId !== 'string' ||
        typeof iat !== 'number' ||
        typeof exp !== 'number' ||
        exp <= now ||
        typeof iss !== 'string' ||
        iss !== this.config.issuer ||
        !(aud === this.config.audience || (Array.isArray(aud) && aud.includes(this.config.audience)))
      ) {
        throw new InvalidAccessTokenError();
      }
      return {
        userId,
        memberId: memberId as string | null,
        role,
        correlationId,
        iat,
        exp,
        iss,
        aud: aud as string | string[],
      };
    } catch {
      throw new InvalidAccessTokenError();
    }
  }
}

/** Structural subset of the `@fastify/jwt` decorator, kept independent of Fastify's app type. */
export interface FastifyJwtInstanceLike {
  sign(
    payload: Record<string, unknown>,
    options: { expiresIn: number; iss: string; aud: string },
  ): Promise<string> | string;
  verify<T extends Record<string, unknown>>(
    token: string,
    options: { allowedIss: string; allowedAud: string },
  ): Promise<T> | T;
}

/** Adapts the @fastify/jwt API to the application-level JwtCodec port. */
export class FastifyJwtCodec implements JwtCodec {
  constructor(private readonly jwt: FastifyJwtInstanceLike) {}

  sign(
    payload: Record<string, unknown>,
    options: { expiresIn: number; issuer: string; audience: string },
  ): Promise<string> | string {
    return this.jwt.sign(payload, {
      expiresIn: options.expiresIn,
      iss: options.issuer,
      aud: options.audience,
    });
  }

  verify<T extends Record<string, unknown>>(
    token: string,
    options: { issuer: string; audience: string },
  ): Promise<T> | T {
    return this.jwt.verify<T>(token, {
      allowedIss: options.issuer,
      allowedAud: options.audience,
    });
  }
}
