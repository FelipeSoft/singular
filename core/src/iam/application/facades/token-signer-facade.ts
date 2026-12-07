import type { UserRole } from '../../domain/user-role';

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

export interface AccessTokenClaims extends SignAccessTokenInput {
  iat: number;
  exp: number;
  iss: string;
  aud: string | string[];
}

export interface VerifyAccessTokenInput {
  token: string;
}

/** The JWT implementation is supplied by the HTTP infrastructure (@fastify/jwt). */
export interface JwtCodec {
  sign(payload: Record<string, unknown>, options: { expiresIn: number; issuer: string; audience: string }): Promise<string> | string;
  verify<T extends Record<string, unknown>>(
    token: string,
    options: { issuer: string; audience: string },
  ): Promise<T> | T;
}

/** API contract defines 28,800 seconds (8 hours); override through environment config. */
export const DEFAULT_ACCESS_TOKEN_TTL_SECONDS = 28_800;

export interface TokenSignerConfig {
  ttlSeconds: number;
  issuer: string;
  audience: string;
}

export interface TokenSignerFacadeContract {
  signAccessToken(input: SignAccessTokenInput): Promise<SignAccessTokenOutput>;
  verifyAccessToken(input: VerifyAccessTokenInput): Promise<AccessTokenClaims>;
}
