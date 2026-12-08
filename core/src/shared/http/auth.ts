import '@fastify/cookie';
import type { FastifyReply, FastifyRequest } from 'fastify';
import { HttpProblemError } from './problem';

export interface AuthenticatedPrincipal {
  userId: string;
  memberId: string | null;
  role: string;
  /** Claim `exp` do token (usado por `GET /api/v1/auth/me`). */
  expiresAt: Date;
}

/** Contrato do verificador de token (implementado pelo IAM: `AccessTokenVerifier`). */
export interface AccessTokenVerification {
  verify(token: string): Promise<AuthenticatedPrincipal>;
}

declare module 'fastify' {
  interface FastifyRequest {
    auth?: AuthenticatedPrincipal;
    idempotencyKey?: string;
  }
}

/**
 * Autenticação SEM banco (decisão A5): lê o cookie HttpOnly, verifica assinatura/exp/iss/aud/claims
 * em memória e popula `request.auth`. Conta inativada ou senha trocada só têm efeito no próximo login.
 */
export function createAuthenticator(verifier: AccessTokenVerification, cookieName: string) {
  return async function authenticate(request: FastifyRequest): Promise<void> {
    const token = request.cookies?.[cookieName];
    if (!token) throw HttpProblemError.unauthorized();
    try {
      const { userId, memberId, role, expiresAt } = await verifier.verify(token);
      request.auth = { userId, memberId, role, expiresAt };
    } catch {
      throw HttpProblemError.unauthorized();
    }
  };
}

export function requireRoles(roles: readonly string[], forbiddenDetails: string) {
  return async function authorize(request: FastifyRequest, _reply: FastifyReply): Promise<void> {
    const principal = request.auth;
    if (!principal) throw HttpProblemError.unauthorized();
    if (!roles.includes(principal.role)) throw HttpProblemError.forbidden(forbiddenDetails);
  };
}
