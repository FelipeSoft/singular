import { describe, expect, it, vi } from 'vitest';
import { User } from '../../domain/user';
import { UserRole } from '../../domain/user-role';
import { UserStatus } from '../../domain/user-status';
import type { UserRepository } from '../../domain/user-repository';
import { ActivateUserService, InactivateUserService } from './change-user-status-service';

const userId = '018f0f3a-7b4c-7abc-8def-0123456789ab';
function makeUser(status: UserStatus) { return User.with({ userId, email: 'user@example.com', passwordHash: 'hash', role: UserRole.STUDENT, status, createdAt: new Date(0), updatedAt: new Date(0) }); }
function repoFor(user: User) {
  const repo = { findById: vi.fn().mockResolvedValue(user), findIdempotencyRecord: vi.fn().mockResolvedValue(null), save: vi.fn().mockResolvedValue(undefined) } as unknown as UserRepository;
  return repo;
}
const base = { targetUserId: userId, actorUserId: 'operator', actorRole: UserRole.COORDINATOR, correlationId: 'corr', idempotencyKey: '123e4567-e89b-42d3-a456-426614174000' };
describe('user status application services', () => {
  it('inactivates once and atomically records the audit event', async () => {
    const repo = repoFor(makeUser(UserStatus.ACTIVE));
    const result = await new InactivateUserService(repo).execute(base);
    expect(result.status).toBe(UserStatus.INACTIVE);
    expect(repo.save).toHaveBeenCalledWith(expect.anything(), expect.objectContaining({ eventType: 'UserInactivated', previousStatus: UserStatus.ACTIVE, newStatus: UserStatus.INACTIVE }));
  });
  it('does not emit a duplicate event for INACTIVE -> INACTIVE', async () => {
    const repo = repoFor(makeUser(UserStatus.INACTIVE));
    const result = await new InactivateUserService(repo).execute(base);
    expect(result.changed).toBe(false);
    expect(repo.save).not.toHaveBeenCalled();
  });
  it('blocks self-inactivation', async () => {
    const repo = repoFor(makeUser(UserStatus.ACTIVE));
    await expect(new InactivateUserService(repo).execute({ ...base, actorUserId: userId })).rejects.toMatchObject({ code: 'IAM_SELF_INACTIVATION_FORBIDDEN' });
  });
  it('reactivates once and treats ACTIVE -> ACTIVE as a no-op', async () => {
    const repo = repoFor(makeUser(UserStatus.INACTIVE));
    await expect(new ActivateUserService(repo).execute(base)).resolves.toMatchObject({ status: UserStatus.ACTIVE, changed: true });
    expect(repo.save).toHaveBeenCalledTimes(1);
    const activeRepo = repoFor(makeUser(UserStatus.ACTIVE));
    await expect(new ActivateUserService(activeRepo).execute(base)).resolves.toMatchObject({ status: UserStatus.ACTIVE, changed: false });
    expect(activeRepo.save).not.toHaveBeenCalled();
  });
});
