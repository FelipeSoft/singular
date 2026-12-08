import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import { createAuthenticator, requireRoles, type AccessTokenVerification } from '../../../shared/http/auth';
import { HttpProblemError } from '../../../shared/http/problem';
import { requireIdempotencyKey } from '../../../shared/http/idempotency';
import { parsePagination } from '../../../shared/http/pagination';
import { isValidEmail, normalizeEmail } from '../models/domain/email';
import { isUserRole, UserRole } from '../models/domain/user-role';
import type { UserStatus } from '../models/domain/user-status';
import type {
  ActivateUserUseCase,
  AuthenticateUserUseCase,
  CreateUserUseCase,
  GetCurrentUserUseCase,
  InactivateUserUseCase,
  ListUsersUseCase,
  UpdateCredentialsUseCase,
} from '../models/services';
import { toCreatedUserResponse, toCurrentUserResponse, toLoginResponse, toUserListResponse } from '../views/iam-views';
import {
  changeStatusSchema,
  createUserSchema,
  listUsersSchema,
  loginSchema,
  updateCredentialsSchema,
  userIdParams,
} from './iam-schemas';

export interface CookieSettings {
  name: string;
  domain?: string;
  secure: boolean;
  sameSite: 'lax' | 'strict' | 'none';
}

export interface IamControllerDeps {
  createUser: CreateUserUseCase;
  authenticateUser: AuthenticateUserUseCase;
  updateCredentials: UpdateCredentialsUseCase;
  inactivateUser: InactivateUserUseCase;
  activateUser: ActivateUserUseCase;
  listUsers: ListUsersUseCase;
  getCurrentUser: GetCurrentUserUseCase;
  tokenVerifier: AccessTokenVerification;
  cookie: CookieSettings;
}

const MSG_CREATE = 'You do not have permission to create user accounts with this role.';
const MSG_STATUS = 'You do not have permission to change user account status.';
const MSG_LIST = 'You do not have permission to view user accounts.';
const MANAGERS = [UserRole.ADMINISTRATIVE_STAFF, UserRole.COORDINATOR] as const;

function actor(request: FastifyRequest): { actorUserId: string; actorRole: UserRole } {
  const principal = request.auth;
  if (!principal || !isUserRole(principal.role)) throw HttpProblemError.unauthorized();
  return { actorUserId: principal.userId, actorRole: principal.role };
}

const idempotencyKeyOf = (request: FastifyRequest): string => {
  if (!request.idempotencyKey) throw new Error('idempotencyKey hook not applied');
  return request.idempotencyKey;
};

/** Rotas REST do BC IAM (spec 03 §Identity & Access Management). Sem lógica de negócio. */
export function registerIamRoutes(app: FastifyInstance, deps: IamControllerDeps): void {
  const authenticate = createAuthenticator(deps.tokenVerifier, deps.cookie.name);
  const cookieOptions = {
    path: '/',
    httpOnly: true,
    secure: deps.cookie.secure,
    sameSite: deps.cookie.sameSite,
    ...(deps.cookie.domain ? { domain: deps.cookie.domain } : {}),
  } as const;

  app.post('/api/v1/auth/login', { schema: loginSchema }, async (request: FastifyRequest, reply: FastifyReply) => {
    const body = request.body as { email: string; password: string };
    if (!isValidEmail(normalizeEmail(body.email))) {
      throw HttpProblemError.validation([{ field: 'email', message: 'Invalid email format' }]);
    }
    const out = await deps.authenticateUser.execute({
      email: body.email,
      plainPassword: body.password,
      correlationId: request.id,
    });
    reply.setCookie(deps.cookie.name, out.accessToken, { ...cookieOptions, maxAge: out.expiresInSeconds });
    return reply.status(200).header('cache-control', 'no-store').send(toLoginResponse(out));
  });

  app.post(
    '/api/v1/auth/logout',
    { onRequest: [authenticate], preValidation: [requireIdempotencyKey] },
    async (_request: FastifyRequest, reply: FastifyReply) => {
      // Sessão stateless (A5): encerrar = expirar o cookie no cliente. Não há estado de servidor a revogar.
      reply.clearCookie(deps.cookie.name, cookieOptions);
      return reply.status(204).send();
    },
  );

  app.get('/api/v1/auth/me', { onRequest: [authenticate] }, async (request: FastifyRequest, reply: FastifyReply) => {
    const principal = request.auth;
    if (!principal || !isUserRole(principal.role)) throw HttpProblemError.unauthorized();
    const out = await deps.getCurrentUser.execute({
      actorUserId: principal.userId,
      actorMemberId: principal.memberId,
      actorRole: principal.role,
      tokenExpiresAt: principal.expiresAt,
      correlationId: request.id,
    });
    // Conta apagada com token ainda válido: mesmo 401 genérico de cookie inválido (spec 01 §4.5.20).
    if (!out) throw HttpProblemError.unauthorized();
    return reply.status(200).header('cache-control', 'no-store').send(toCurrentUserResponse(out));
  });

  app.get(
    '/api/v1/users',
    { schema: listUsersSchema, onRequest: [authenticate, requireRoles(MANAGERS, MSG_LIST)] },
    async (request: FastifyRequest, reply: FastifyReply) => {
      const query = request.query as { page?: string; limit?: string; role?: UserRole; status?: UserStatus; search?: string };
      const { page, limit } = parsePagination(query);
      const out = await deps.listUsers.execute({
        page,
        limit,
        ...(query.role && { role: query.role }),
        ...(query.status && { status: query.status }),
        ...(query.search !== undefined && { search: query.search }),
        ...actor(request),
        correlationId: request.id,
      });
      return reply.status(200).send(toUserListResponse(out));
    },
  );

  app.post(
    '/api/v1/users',
    {
      schema: createUserSchema,
      onRequest: [authenticate, requireRoles(MANAGERS, MSG_CREATE)],
      preValidation: [requireIdempotencyKey],
    },
    async (request: FastifyRequest, reply: FastifyReply) => {
      const body = request.body as { email: string; plainPassword: string; role: UserRole };
      const out = await deps.createUser.execute({
        idempotencyKey: idempotencyKeyOf(request),
        email: body.email,
        plainPassword: body.plainPassword,
        role: body.role,
        ...actor(request),
        correlationId: request.id,
      });
      return reply.status(201).send(toCreatedUserResponse(out));
    },
  );

  app.patch(
    '/api/v1/users/:userId/credentials',
    {
      schema: updateCredentialsSchema,
      onRequest: [authenticate],
      preValidation: [requireIdempotencyKey],
    },
    async (request: FastifyRequest, reply: FastifyReply) => {
      const { userId } = request.params as { userId: string };
      const body = request.body as { email?: string; currentPassword?: string; newPassword?: string };
      await deps.updateCredentials.execute({
        targetUserId: userId.toLowerCase(),
        ...(body.email !== undefined && { email: body.email }),
        ...(body.currentPassword !== undefined && { currentPassword: body.currentPassword }),
        ...(body.newPassword !== undefined && { newPassword: body.newPassword }),
        ...actor(request),
        idempotencyKey: idempotencyKeyOf(request),
        correlationId: request.id,
      });
      return reply.status(204).send();
    },
  );

  const statusRoute = (path: 'inactivate' | 'activate', useCase: InactivateUserUseCase | ActivateUserUseCase) =>
    app.patch(
      `/api/v1/users/:userId/${path}`,
      {
        schema: changeStatusSchema,
        onRequest: [authenticate, requireRoles(MANAGERS, MSG_STATUS)],
        preValidation: [requireIdempotencyKey],
      },
      async (request: FastifyRequest, reply: FastifyReply) => {
        const { userId } = request.params as { userId: string };
        await useCase.execute({
          targetUserId: userId.toLowerCase(),
          ...actor(request),
          idempotencyKey: idempotencyKeyOf(request),
          correlationId: request.id,
        });
        return reply.status(204).send();
      },
    );
  statusRoute('inactivate', deps.inactivateUser);
  statusRoute('activate', deps.activateUser);
}

export { userIdParams };
