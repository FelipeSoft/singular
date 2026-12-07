import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createTestDatabase, type TestDatabase } from '../../../test-support/test-database';
import { DrizzleORMUserRepository } from '../../infrastructure/drizzle/drizzle-user-repository';
import { CreateUserService } from './create-user-service';
import { AuthenticateUserService } from './authenticate-user-service';
import { UpdateCredentialsService } from './update-credentials-service';
import { InactivateUserService, ActivateUserService } from './change-user-status-service';
import { IamQueryFacade } from '../facades/iam-query-facade';
import { UserRole } from '../../domain/user-role';

describe('IAM application services (PostgreSQL integration)', () => {
  let database: TestDatabase | undefined;
  let repository!: DrizzleORMUserRepository;
  let query!: IamQueryFacade;
  beforeAll(async () => { database = await createTestDatabase(); repository = new DrizzleORMUserRepository(database.db); query = new IamQueryFacade(repository); });
  afterAll(async () => { await database?.dispose(); });

  it('IT-FAC-19 — authenticates through People Management and signs a token with the resolved memberId', async () => {
    const create = new CreateUserService(repository, query);
    const created = await create.execute({ idempotencyKey: '123e4567-e89b-42d3-a456-426614174000', email: 'integration@example.com', plainPassword: 'StrongPass#2026', role: UserRole.STUDENT, actorUserId: '018f0f3a-7b4c-7abc-8def-0123456789ab', actorRole: UserRole.ADMINISTRATIVE_STAFF, correlationId: '018f0f3a-7b4c-7abc-8def-0123456789ac' });
    const tokens = { signAccessToken: async () => ({ accessToken: 'test-jwt', expiresInSeconds: 28800 }) };
    const people = { findMemberByUserId: async (userId: string) => ({ userId, memberId: '018f0f3a-7b4c-7abc-8def-0123456789ad', status: 'ACTIVE', role: UserRole.STUDENT }) };
    const authenticated = await new AuthenticateUserService(repository, people, tokens).execute({ email: created.email, plainPassword: 'StrongPass#2026', correlationId: '018f0f3a-7b4c-7abc-8def-0123456789ae' });
    expect(authenticated.memberId).toBe('018f0f3a-7b4c-7abc-8def-0123456789ad');
    const update = new UpdateCredentialsService(repository, query);
    await update.execute({ targetUserId: created.userId, newPassword: 'AnotherPass#2026', actorUserId: created.userId, actorRole: UserRole.STUDENT, correlationId: '018f0f3a-7b4c-7abc-8def-0123456789af', idempotencyKey: '123e4567-e89b-42d3-a456-426614174001' });
    await expect(new AuthenticateUserService(repository, people, tokens).execute({ email: created.email, plainPassword: 'AnotherPass#2026', correlationId: '018f0f3a-7b4c-7abc-8def-0123456789b0' })).resolves.toMatchObject({ userId: created.userId });
  });

  it('persists only actual status transitions and supports reactivation', async () => {
    const created = await new CreateUserService(repository, query).execute({ idempotencyKey: '123e4567-e89b-42d3-a456-426614174002', email: 'status@example.com', plainPassword: 'StrongPass#2026', role: UserRole.TEACHER, actorUserId: '018f0f3a-7b4c-7abc-8def-0123456789ab', actorRole: UserRole.COORDINATOR, correlationId: '018f0f3a-7b4c-7abc-8def-0123456789ac' });
    const inactivate = new InactivateUserService(repository);
    const actor = { targetUserId: created.userId, actorUserId: '018f0f3a-7b4c-7abc-8def-0123456789ab', actorRole: UserRole.COORDINATOR, correlationId: '018f0f3a-7b4c-7abc-8def-0123456789ac' as string };
    await inactivate.execute({ ...actor, idempotencyKey: '123e4567-e89b-42d3-a456-426614174003' });
    await expect(inactivate.execute({ ...actor, idempotencyKey: '123e4567-e89b-42d3-a456-426614174004' })).resolves.toMatchObject({ changed: false });
    await expect(new ActivateUserService(repository).execute({ ...actor, idempotencyKey: '123e4567-e89b-42d3-a456-426614174005' })).resolves.toMatchObject({ status: 'ACTIVE', changed: true });
  });
});
