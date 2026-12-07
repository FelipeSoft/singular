import { describe, expect, it, vi } from 'vitest';
import { User } from '../../domain/user';
import { UserRole } from '../../domain/user-role';
import { UserStatus } from '../../domain/user-status';
import type { UserRepository } from '../../domain/user-repository';
import type { IamQueryFacadeContract } from '../facades/iam-query-facade';
import { UpdateCredentialsService } from './update-credentials-service';

async function makeUser(role = UserRole.STUDENT, status = UserStatus.ACTIVE) {
  const user = await User.create({ email: 'person@example.com', plainPassword: 'StrongPass#2026', role });
  if (status === UserStatus.INACTIVE) user.inactivate();
  return user;
}
function setup(target: User, actor = target) {
  const repository = { findById: vi.fn(async (id: string) => id === target.userId ? target : id === actor.userId ? actor : null), findIdempotencyRecord: vi.fn().mockResolvedValue(null), findRootCoordinator: vi.fn().mockResolvedValue(null), save: vi.fn().mockResolvedValue(undefined) } as unknown as UserRepository;
  const query = { checkEmailAvailability: vi.fn().mockResolvedValue({ isAvailable: true, existingUserId: null }) } as unknown as IamQueryFacadeContract;
  return { service: new UpdateCredentialsService(repository, query), repository, query };
}
describe('UpdateCredentialsService', () => {
  it('requires the actor current password for an email change', async () => {
    const user = await makeUser();
    const { service } = setup(user);
    await expect(service.execute({ targetUserId: user.userId, email: 'new@example.com', actorUserId: user.userId, actorRole: UserRole.STUDENT, correlationId: 'c', idempotencyKey: '123e4567-e89b-42d3-a456-426614174000' })).rejects.toMatchObject({ statusCode: 401 });
    await expect(service.execute({ targetUserId: user.userId, email: 'new@example.com', currentPassword: 'StrongPass#2026', actorUserId: user.userId, actorRole: UserRole.STUDENT, correlationId: 'c', idempotencyKey: '123e4567-e89b-42d3-a456-426614174001' })).resolves.toMatchObject({ email: 'new@example.com' });
  });
  it('allows an administrative staff member to reset a password without target current password', async () => {
    const target = await makeUser();
    const actor = await makeUser(UserRole.ADMINISTRATIVE_STAFF);
    const { service, repository } = setup(target, actor);
    await expect(service.execute({ targetUserId: target.userId, newPassword: 'NewStrongPass#2026', actorUserId: actor.userId, actorRole: UserRole.ADMINISTRATIVE_STAFF, correlationId: 'c', idempotencyKey: '123e4567-e89b-42d3-a456-426614174002' })).resolves.toMatchObject({ userId: target.userId });
    expect(repository.save).toHaveBeenCalledWith(expect.anything(), expect.objectContaining({ details: { emailChanged: false, passwordChanged: true } }));
  });
  it('allows password reset by the bootstrap coordinator, but not by another coordinator', async () => {
    const target = await makeUser();
    const root = await makeUser(UserRole.COORDINATOR);
    const otherCoordinator = await makeUser(UserRole.COORDINATOR);
    const { service: rootService, repository: rootRepo } = setup(target, root);
    (rootRepo.findRootCoordinator as ReturnType<typeof vi.fn>).mockResolvedValue(root);
    await expect(rootService.execute({ targetUserId: target.userId, newPassword: 'RootResetPass#2026', actorUserId: root.userId, actorRole: UserRole.COORDINATOR, correlationId: 'c', idempotencyKey: '123e4567-e89b-42d3-a456-426614174004' })).resolves.toMatchObject({ userId: target.userId });
    const { service: otherService, repository: otherRepo } = setup(target, otherCoordinator);
    (otherRepo.findRootCoordinator as ReturnType<typeof vi.fn>).mockResolvedValue(root);
    await expect(otherService.execute({ targetUserId: target.userId, newPassword: 'OtherResetPass#2026', actorUserId: otherCoordinator.userId, actorRole: UserRole.COORDINATOR, correlationId: 'c', idempotencyKey: '123e4567-e89b-42d3-a456-426614174005' })).rejects.toMatchObject({ statusCode: 403 });
  });
  it('rejects credential changes while the target account is inactive', async () => {
    const target = await makeUser(UserRole.STUDENT, UserStatus.INACTIVE);
    const { service, repository } = setup(target);
    await expect(service.execute({ targetUserId: target.userId, newPassword: 'NewStrongPass#2026', actorUserId: target.userId, actorRole: UserRole.STUDENT, correlationId: 'c', idempotencyKey: '123e4567-e89b-42d3-a456-426614174003' })).rejects.toMatchObject({ code: 'IAM_USER_INACTIVE' });
    expect(repository.save).not.toHaveBeenCalled();
  });
});
