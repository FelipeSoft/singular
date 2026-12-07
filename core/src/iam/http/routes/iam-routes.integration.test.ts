import Fastify from 'fastify';
import cookiePlugin from '@fastify/cookie';
import { describe, expect, it, vi } from 'vitest';
import { registerIamRoutes } from './iam-routes';
import { UserRole } from '../../domain/user-role';
import type { IamRouteServices } from './iam-routes';

async function createApp() {
  const app = Fastify();
  await app.register(cookiePlugin);
  const services = {
    authenticate: { execute: vi.fn().mockResolvedValue({ accessToken: 'signed.jwt.token', expiresInSeconds: 28800, userId: '018f0f3a-7b4c-7abc-8def-0123456789ab', memberId: null, email: 'user@example.com', role: UserRole.STUDENT }) },
    createUser: { execute: vi.fn().mockResolvedValue({ userId: '018f0f3a-7b4c-7abc-8def-0123456789ac', email: 'new@example.com', role: UserRole.STUDENT, status: 'ACTIVE', createdAt: new Date(0), updatedAt: new Date(0) }) },
    updateCredentials: { execute: vi.fn().mockResolvedValue(undefined) },
    inactivateUser: { execute: vi.fn().mockResolvedValue(undefined) },
    activateUser: { execute: vi.fn().mockResolvedValue(undefined) },
    tokens: { verifyAccessToken: vi.fn().mockResolvedValue({ userId: '018f0f3a-7b4c-7abc-8def-0123456789ab', memberId: null, role: UserRole.ADMINISTRATIVE_STAFF, correlationId: '018f0f3a-7b4c-7abc-8def-0123456789ad', iat: 1, exp: 9999999999, iss: 'issuer', aud: 'audience' }) },
  } as unknown as IamRouteServices;
  await app.register(async (instance) => { await registerIamRoutes(instance, services, { name: 'session', sameSite: 'lax', secure: false, path: '/', ttlSeconds: 28800 }); });
  await app.ready();
  return { app, services };
}

describe('IAM HTTP routes (Fastify inject)', () => {
  it('IT-FAC-19 — sets an HttpOnly cookie and never returns the JWT in the login body', async () => {
    const { app } = await createApp();
    const response = await app.inject({ method: 'POST', url: '/api/v1/auth/login', payload: { email: 'user@example.com', password: 'StrongPass#2026' } });
    expect(response.statusCode).toBe(200);
    expect(response.headers['set-cookie']).toContain('HttpOnly');
    expect(response.json()).not.toHaveProperty('accessToken');
    expect(response.json()).toHaveProperty('expiresIn', 28800);
    await app.close();
  });
  it('requires a valid cookie for protected routes and accepts a verified principal', async () => {
    const { app, services } = await createApp();
    const payload = { email: 'new@example.com', plainPassword: 'StrongPass#2026', role: 'STUDENT' };
    const missing = await app.inject({ method: 'POST', url: '/api/v1/users', headers: { 'x-idempotency-key': '123e4567-e89b-42d3-a456-426614174000' }, payload });
    expect(missing.statusCode).toBe(401);
    const accepted = await app.inject({ method: 'POST', url: '/api/v1/users', headers: { cookie: 'session=valid-token', 'x-idempotency-key': '123e4567-e89b-42d3-a456-426614174000' }, payload });
    expect(accepted.statusCode).toBe(201);
    expect(services.createUser.execute).toHaveBeenCalled();
    await app.close();
  });
  it('treats logout without a cookie as an idempotent no-op', async () => {
    const { app } = await createApp();
    const response = await app.inject({ method: 'POST', url: '/api/v1/auth/logout' });
    expect(response.statusCode).toBe(204);
    expect(response.headers['set-cookie']).toContain('Max-Age=0');
    await app.close();
  });
});
