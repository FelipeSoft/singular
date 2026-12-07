import { describe, expect, it, vi } from 'vitest';
import { User } from '../../domain/user';
import { UserRole } from '../../domain/user-role';
import { UserStatus } from '../../domain/user-status';
import type { UserRepository } from '../../domain/user-repository';
import { IamQueryFacade } from './iam-query-facade';

const user = User.with({
  userId: '018f0f3a-7b4c-7abc-8def-0123456789ab',
  email: 'person@example.com',
  passwordHash: 'argon2-hash',
  role: UserRole.STUDENT,
  status: UserStatus.ACTIVE,
  createdAt: new Date('2026-01-01T00:00:00.000Z'),
  updatedAt: new Date('2026-01-01T00:00:00.000Z'),
});

function repository(overrides: Partial<UserRepository> = {}): UserRepository {
  return {
    findById: vi.fn(), findByIdempotencyKey: vi.fn().mockResolvedValue(null), findByEmail: vi.fn().mockResolvedValue(null),
    create: vi.fn(), save: vi.fn(), isIdempotencyKeyProcessed: vi.fn(), ...overrides,
  } as unknown as UserRepository;
}

describe('IamQueryFacade', () => {
  it('returns a snapshot for an existing idempotency key', async () => {
    const repo = repository({ findByIdempotencyKey: vi.fn().mockResolvedValue(user) });
    const result = await new IamQueryFacade(repo).findUserByIdempotencyKey({ idempotencyKey: 'key', correlationId: 'corr' });
    expect(result).toEqual(user.toSnapshot());
    expect(result).not.toBe(user.toSnapshot());
  });

  it('reports email availability and supports excluding the same user', async () => {
    const repo = repository({ findByEmail: vi.fn().mockResolvedValue(user) });
    const facade = new IamQueryFacade(repo);
    await expect(facade.checkEmailAvailability({ email: user.email, correlationId: 'corr' }))
      .resolves.toEqual({ isAvailable: false, existingUserId: user.userId });
    await expect(facade.checkEmailAvailability({ email: user.email, excludeUserId: user.userId, correlationId: 'corr' }))
      .resolves.toEqual({ isAvailable: true, existingUserId: null });
  });
});
