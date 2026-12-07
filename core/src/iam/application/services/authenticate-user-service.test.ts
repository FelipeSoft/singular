import { describe, expect, it, vi } from 'vitest';
import { AuthenticateUserService } from './authenticate-user-service';
import { User } from '../../domain/user';
import { UserRole } from '../../domain/user-role';
import { UserStatus } from '../../domain/user-status';
import type { UserRepository } from '../../domain/user-repository';
import type { PeopleManagementFacadeContract } from '../facades/people-management-facade';
import type { TokenSignerFacadeContract } from '../facades/token-signer-facade';

async function activeUser() { return User.create({ email: 'active@example.com', plainPassword: 'StrongPass#2026', role: UserRole.STUDENT }); }
describe('AuthenticateUserService', () => {
  it('resolves member and signs token on successful authentication', async () => {
    const user = await activeUser();
    const repo = { findByEmail: vi.fn().mockResolvedValue(user) } as unknown as UserRepository;
    const people = { findMemberByUserId: vi.fn().mockResolvedValue({ userId: user.userId, memberId: 'member-1', status: 'ACTIVE', role: UserRole.STUDENT }) } as unknown as PeopleManagementFacadeContract;
    const tokens = { signAccessToken: vi.fn().mockResolvedValue({ accessToken: 'jwt', expiresInSeconds: 28800 }) } as unknown as TokenSignerFacadeContract;
    const service = new AuthenticateUserService(repo, people, tokens);
    await expect(service.execute({ email: user.email, plainPassword: 'StrongPass#2026', correlationId: 'corr' })).resolves.toMatchObject({ accessToken: 'jwt', memberId: 'member-1' });
  });
  it('rejects inactive users before verifying the password', async () => {
    const user = User.with({ ...((await activeUser()).toSnapshot()), status: UserStatus.INACTIVE });
    const repo = { findByEmail: vi.fn().mockResolvedValue(user) } as unknown as UserRepository;
    const people = { findMemberByUserId: vi.fn() } as unknown as PeopleManagementFacadeContract;
    const tokens = { signAccessToken: vi.fn() } as unknown as TokenSignerFacadeContract;
    await expect(new AuthenticateUserService(repo, people, tokens).execute({ email: user.email, plainPassword: 'bad', correlationId: 'c' })).rejects.toMatchObject({ statusCode: 401 });
    expect(people.findMemberByUserId).not.toHaveBeenCalled();
  });
  it('fails closed with 503 when People Management is unavailable', async () => {
    const user = await activeUser();
    const repo = { findByEmail: vi.fn().mockResolvedValue(user) } as unknown as UserRepository;
    const people = { findMemberByUserId: vi.fn().mockRejectedValue(new Error('down')) } as unknown as PeopleManagementFacadeContract;
    const tokens = { signAccessToken: vi.fn() } as unknown as TokenSignerFacadeContract;
    await expect(new AuthenticateUserService(repo, people, tokens).execute({ email: user.email, plainPassword: 'StrongPass#2026', correlationId: 'c' })).rejects.toMatchObject({ statusCode: 503 });
  });
});
