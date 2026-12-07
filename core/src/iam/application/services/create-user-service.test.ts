import { describe, expect, it, vi } from 'vitest';
import { CreateUserService } from './create-user-service';
import { UserRole } from '../../domain/user-role';
import { UserStatus } from '../../domain/user-status';
import type { UserRepository } from '../../domain/user-repository';
import type { User } from '../../domain/user';
import type { IamQueryFacadeContract } from '../facades/iam-query-facade';

const input = { idempotencyKey: '123e4567-e89b-42d3-a456-426614174000', email: 'new@example.com', plainPassword: 'StrongPass#2026', role: UserRole.TEACHER, actorUserId: 'actor', actorRole: UserRole.ADMINISTRATIVE_STAFF, correlationId: 'corr' };
function setup() {
  const repo = { create: vi.fn(async (u: User) => u) } as unknown as UserRepository;
  const query = { findUserByIdempotencyKey: vi.fn().mockResolvedValue(null), checkEmailAvailability: vi.fn().mockResolvedValue({ isAvailable: true, existingUserId: null }) } as unknown as IamQueryFacadeContract;
  return { service: new CreateUserService(repo, query), repo, query };
}
describe('CreateUserService', () => {
  it('creates ACTIVE users and persists audit metadata', async () => {
    const { service, repo } = setup();
    const result = await service.execute(input);
    expect(result.status).toBe(UserStatus.ACTIVE);
    expect(repo.create).toHaveBeenCalledWith(expect.anything(), input.idempotencyKey, expect.objectContaining({ actorId: 'actor', eventType: 'UserCreated' }));
  });
  it('blocks ADMINISTRATIVE_STAFF from creating COORDINATOR', async () => {
    const { service } = setup();
    await expect(service.execute({ ...input, role: UserRole.COORDINATOR })).rejects.toMatchObject({ statusCode: 403 });
  });
  it('allows COORDINATOR to create another COORDINATOR account', async () => {
    const { service } = setup();
    await expect(service.execute({ ...input, actorRole: UserRole.COORDINATOR, role: UserRole.COORDINATOR })).resolves.toMatchObject({ role: UserRole.COORDINATOR, status: UserStatus.ACTIVE });
  });
  it('replays an existing idempotency key without creating another user', async () => {
    const { service, repo, query } = setup();
    (query.findUserByIdempotencyKey as ReturnType<typeof vi.fn>).mockResolvedValue({ userId: 'u', email: 'new@example.com', role: UserRole.TEACHER, status: UserStatus.ACTIVE, createdAt: new Date(0), updatedAt: new Date(0) });
    await expect(service.execute(input)).resolves.toMatchObject({ userId: 'u' });
    expect(repo.create).not.toHaveBeenCalled();
  });
});
