import { describe, expect, it, vi } from 'vitest';
import { User } from '../../domain/user';
import { UserRole } from '../../domain/user-role';
import { UserStatus } from '../../domain/user-status';
import type { UserRepository } from '../../domain/user-repository';
import { IamFacade } from './iam-facade';

const activeStudent = User.with({
  userId: '018f0f3a-7b4c-7abc-8def-0123456789ab', email: 'student@example.com', passwordHash: 'hash',
  role: UserRole.STUDENT, status: UserStatus.ACTIVE, createdAt: new Date(0), updatedAt: new Date(0),
});

const noopSync = { execute: vi.fn() };
const noopRevoke = { execute: vi.fn() };
const noopRestore = { execute: vi.fn() };
function facadeFor(user: User | null) {
  const repo = { findById: vi.fn().mockResolvedValue(user) } as unknown as UserRepository;
  return { facade: new IamFacade(repo, noopSync, noopRevoke, noopRestore), repo };
}

describe('IamFacade', () => {
  it('validates existence, active status and exact role compatibility', async () => {
    const { facade } = facadeFor(activeStudent);
    await expect(facade.validateUserForMemberLink({ userId: activeStudent.userId, expectedRole: UserRole.STUDENT, correlationId: 'c' }))
      .resolves.toEqual({ exists: true, isActive: true, hasCompatibleRole: true, userId: activeStudent.userId, role: UserRole.STUDENT });
    await expect(facade.validateUserForMemberLink({ userId: activeStudent.userId, expectedRole: UserRole.TEACHER, correlationId: 'c' }))
      .resolves.toMatchObject({ exists: true, isActive: true, hasCompatibleRole: false });
  });

  it('returns a negative validation result for an unknown user', async () => {
    const { facade } = facadeFor(null);
    await expect(facade.validateUserForMemberLink({ userId: 'missing', expectedRole: UserRole.STUDENT, correlationId: 'c' }))
      .resolves.toEqual({ exists: false, isActive: false, hasCompatibleRole: false, userId: null, role: null });
  });

  it('delegates mutation operations to the corresponding application use cases', async () => {
    const sync = { execute: vi.fn().mockResolvedValue({ userId: 'u', email: 'new@example.com', updatedAt: new Date(0) }) };
    const revoke = { execute: vi.fn().mockResolvedValue({ userId: 'u', revoked: true, status: UserStatus.INACTIVE }) };
    const restore = { execute: vi.fn().mockResolvedValue({ userId: 'u', restored: true, status: UserStatus.ACTIVE }) };
    const { repo } = facadeFor(activeStudent);
    const wired = new IamFacade(repo, sync, revoke, restore);
    const base = { userId: 'u', actorUserId: 'actor', correlationId: 'corr' };
    await wired.revokeUserAccessForMember(base);
    await wired.restoreUserAccessForMember(base);
    await wired.syncMemberEmail({ ...base, newEmail: 'new@example.com', currentPassword: 'current-password', actorRole: UserRole.COORDINATOR });
    expect(revoke.execute).toHaveBeenCalledWith(base);
    expect(restore.execute).toHaveBeenCalledWith(base);
    expect(sync.execute).toHaveBeenCalledWith({ ...base, newEmail: 'new@example.com', currentPassword: 'current-password', actorRole: UserRole.COORDINATOR });
  });
});
