import type { FastifyRequest } from 'fastify';
import { isUserRole, type UserRole } from './user-role';
import { HttpProblemError } from './problem';

export interface RequestContext {
  actor: {
    userId: string;
    role: UserRole;
    memberId: string | null;
  };
  correlationId: string;
}

export function getRequestContext(request: FastifyRequest): RequestContext {
  const principal = request.auth;
  if (!principal || !isUserRole(principal.role)) {
    throw HttpProblemError.unauthorized();
  }
  return {
    actor: {
      userId: principal.userId,
      role: principal.role,
      memberId: principal.memberId,
    },
    correlationId: request.id,
  };
}
