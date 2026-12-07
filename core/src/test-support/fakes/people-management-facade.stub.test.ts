import { describe, expect, it } from 'vitest';
import { PeopleManagementFacadeStub } from './people-management-facade.stub';

describe('PeopleManagementFacadeStub', () => {
  it('returns configured member summaries and records correlation metadata', async () => {
    const stub = new PeopleManagementFacadeStub().givenMember({
      memberId: 'member-1', userId: 'user-1', status: 'ACTIVE', role: 'STUDENT',
    });
    await expect(stub.findMemberByUserId('user-1', 'corr-1')).resolves.toEqual({
      memberId: 'member-1', userId: 'user-1', status: 'ACTIVE', role: 'STUDENT',
    });
    expect(stub.calls).toEqual([{ userId: 'user-1', correlationId: 'corr-1' }]);
  });

  it('distinguishes no member from an unavailable external bounded context', async () => {
    const stub = new PeopleManagementFacadeStub().givenNoMember('user-1');
    await expect(stub.findMemberByUserId('user-1', 'corr')).resolves.toBeNull();
    stub.givenFailure('user-1', new Error('People Management unavailable'));
    await expect(stub.findMemberByUserId('user-1', 'corr')).rejects.toThrow('People Management unavailable');
  });
});
