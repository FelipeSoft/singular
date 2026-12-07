import '../types';
import { randomUUID } from 'node:crypto';
import type { FastifyInstance, FastifyRequest } from 'fastify';
import { z } from 'zod';
import { UserRole } from '../../domain/user-role';
import type { CreateUserService } from '../../application/services/create-user-service';
import type { AuthenticateUserService } from '../../application/services/authenticate-user-service';
import type { UpdateCredentialsService } from '../../application/services/update-credentials-service';
import type { ActivateUserService, InactivateUserService } from '../../application/services/change-user-status-service';
import type { TokenSignerFacadeContract } from '../../application/facades/token-signer-facade';

const UUID_V4 = z.string().uuid().refine((value) => value[14] === '4', 'Expected UUIDv4');
const UUID = z.string().uuid();
const loginSchema = z.object({ email: z.string().email().max(255), password: z.string().min(1).max(128) }).strict();
const createSchema = z.object({ email: z.string().email().max(255), plainPassword: z.string().min(1).max(128), role: z.enum(['STUDENT', 'TEACHER', 'COORDINATOR', 'ADMINISTRATIVE_STAFF']) }).strict();
const credentialsSchema = z.object({ currentPassword: z.string().min(1).max(128).optional(), email: z.string().email().max(255).optional(), newPassword: z.string().min(1).max(128).optional() }).strict().refine((body) => Boolean(body.email || body.newPassword), 'At least one credential must be provided');

export interface IamRouteServices {
  authenticate: AuthenticateUserService; createUser: CreateUserService; updateCredentials: UpdateCredentialsService;
  inactivateUser: InactivateUserService; activateUser: ActivateUserService; tokens: TokenSignerFacadeContract;
}
export interface CookieConfig { name: string; sameSite: 'lax' | 'none'; secure: boolean; domain?: string; path: string; ttlSeconds: number; }

function correlationId(request: FastifyRequest): string {
  const header = request.headers['x-correlation-id'];
  if (typeof header === 'string' && UUID_V4.safeParse(header).success) return header;
  return randomUUID();
}
function requirePrincipal(request: FastifyRequest): NonNullable<FastifyRequest['iamPrincipal']> {
  if (!request.iamPrincipal) throw Object.assign(new Error('Authentication cookie is missing, invalid, or expired.'), { statusCode: 401, code: 'UNAUTHORIZED' });
  return request.iamPrincipal;
}
function cookieOptions(config: CookieConfig) {
  return { httpOnly: true, secure: config.secure, sameSite: config.sameSite, path: config.path, maxAge: config.ttlSeconds, ...(config.domain ? { domain: config.domain } : {}) } as const;
}

export async function registerIamRoutes(app: FastifyInstance, services: IamRouteServices, cookie: CookieConfig): Promise<void> {
  app.decorateRequest('iamPrincipal', null);
  const authenticate = async (request: FastifyRequest) => {
    const token = request.cookies?.[cookie.name];
    if (!token) throw Object.assign(new Error('Authentication cookie is missing, invalid, or expired.'), { statusCode: 401, code: 'UNAUTHORIZED' });
    const claims = await services.tokens.verifyAccessToken({ token });
    request.iamPrincipal = { userId: claims.userId, memberId: claims.memberId, role: claims.role, correlationId: claims.correlationId };
  };

  app.post('/api/v1/auth/login', async (request, reply) => {
    const parsed = loginSchema.safeParse(request.body);
    if (!parsed.success) return reply.code(400).send({ title: 'Validation failed', details: 'The payload has one or more validation errors, please fix them and try again.', code: 'VALIDATION_ERROR', status: 400, correlationId: correlationId(request), validation: parsed.error.issues.map((issue) => ({ field: issue.path.join('.'), message: issue.message })) });
    const corr = correlationId(request);
    const result = await services.authenticate.execute({ email: parsed.data.email, plainPassword: parsed.data.password, correlationId: corr });
    reply.setCookie(cookie.name, result.accessToken, cookieOptions(cookie));
    return reply.code(200).send({ expiresIn: result.expiresInSeconds, user: { userId: result.userId, memberId: result.memberId, email: result.email, role: result.role } });
  });

  app.post('/api/v1/auth/logout', async (request, reply) => {
    const token = request.cookies?.[cookie.name];
    // Logout is intentionally idempotent at the browser boundary: an already-cleared cookie is a no-op.
    if (!token) { reply.clearCookie(cookie.name, { path: cookie.path, ...(cookie.domain ? { domain: cookie.domain } : {}) }); return reply.code(204).send(); }
    await authenticate(request);
    const key = UUID_V4.safeParse(request.headers['x-idempotency-key']);
    if (!key.success) return reply.code(400).send({ title: 'Validation failed', details: 'A valid UUIDv4 X-Idempotency-Key header is required.', code: 'VALIDATION_ERROR', status: 400, correlationId: correlationId(request), validation: [{ field: 'X-Idempotency-Key', message: 'Expected UUIDv4' }] });
    reply.clearCookie(cookie.name, { path: cookie.path, ...(cookie.domain ? { domain: cookie.domain } : {}) });
    return reply.code(204).send();
  });

  app.post('/api/v1/users', { preHandler: authenticate }, async (request, reply) => {
    const principal = requirePrincipal(request);
    const parsed = createSchema.safeParse(request.body);
    if (!parsed.success) return reply.code(400).send({ title: 'Validation failed', details: 'The payload has one or more validation errors, please fix them and try again.', code: 'VALIDATION_ERROR', status: 400, correlationId: correlationId(request), validation: parsed.error.issues.map((i) => ({ field: i.path.join('.'), message: i.message })) });
    const key = UUID_V4.safeParse(request.headers['x-idempotency-key']);
    if (!key.success) return reply.code(400).send({ title: 'Validation failed', details: 'A valid UUIDv4 X-Idempotency-Key header is required.', code: 'VALIDATION_ERROR', status: 400, correlationId: correlationId(request), validation: [{ field: 'X-Idempotency-Key', message: 'Expected UUIDv4' }] });
    const result = await services.createUser.execute({ ...parsed.data, idempotencyKey: key.data, actorUserId: principal.userId, actorRole: principal.role, correlationId: correlationId(request) });
    return reply.code(201).send(result);
  });

  app.patch('/api/v1/users/:userId/credentials', { preHandler: authenticate }, async (request, reply) => {
    const principal = requirePrincipal(request);
    const params = z.object({ userId: UUID }).safeParse(request.params);
    const body = credentialsSchema.safeParse(request.body);
    const key = UUID_V4.safeParse(request.headers['x-idempotency-key']);
    if (!params.success || !body.success || !key.success) return reply.code(400).send({ title: 'Validation failed', details: 'The path parameters, headers or payload have validation errors.', code: 'VALIDATION_ERROR', status: 400, correlationId: correlationId(request), validation: [...(!params.success ? params.error.issues.map((i) => ({ field: 'userId', message: i.message })) : []), ...(!body.success ? body.error.issues.map((i) => ({ field: i.path.join('.'), message: i.message })) : []), ...(!key.success ? [{ field: 'X-Idempotency-Key', message: 'Expected UUIDv4' }] : [])] });
    if (params.data.userId !== principal.userId && principal.role !== UserRole.ADMINISTRATIVE_STAFF && principal.role !== UserRole.COORDINATOR) return reply.code(403).send({ title: 'Forbidden', details: 'You do not have permission to update these credentials.', code: 'FORBIDDEN', status: 403, correlationId: correlationId(request) });
    await services.updateCredentials.execute({ targetUserId: params.data.userId, ...body.data, idempotencyKey: key.data, actorUserId: principal.userId, actorRole: principal.role, correlationId: correlationId(request) });
    return reply.code(204).send();
  });

  const statusRoute = (path: '/inactivate' | '/activate', service: InactivateUserService | ActivateUserService) => app.patch(`/api/v1/users/:userId${path}`, { preHandler: authenticate }, async (request, reply) => {
    const principal = requirePrincipal(request);
    if (principal.role !== UserRole.ADMINISTRATIVE_STAFF && principal.role !== UserRole.COORDINATOR) return reply.code(403).send({ title: 'Forbidden', details: 'You do not have permission to change user account status.', code: 'FORBIDDEN', status: 403, correlationId: correlationId(request) });
    const params = z.object({ userId: UUID }).safeParse(request.params);
    const key = UUID_V4.safeParse(request.headers['x-idempotency-key']);
    if (!params.success || !key.success) return reply.code(400).send({ title: 'Validation failed', details: 'The path parameters or headers have validation errors.', code: 'VALIDATION_ERROR', status: 400, correlationId: correlationId(request), validation: [{ field: !params.success ? 'userId' : 'X-Idempotency-Key', message: 'Invalid identifier format' }] });
    await service.execute({ targetUserId: params.data.userId, idempotencyKey: key.data, actorUserId: principal.userId, actorRole: principal.role, correlationId: correlationId(request) });
    return reply.code(204).send();
  });
  statusRoute('/inactivate', services.inactivateUser);
  statusRoute('/activate', services.activateUser);
}
