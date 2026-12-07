import { describe, expect, it } from 'vitest';
import { IamDomainError } from './iam-domain-error';
import { USER_ROLES, UserRole } from './user-role';
import { UserAccessPolicy } from './user-access-policy';

const { COORDINATOR, ADMINISTRATIVE_STAFF, TEACHER, STUDENT } = UserRole;

function forbidden(fn: () => void): IamDomainError {
  try {
    fn();
  } catch (error) {
    expect(error).toBeInstanceOf(IamDomainError);
    return error as IamDomainError;
  }
  throw new Error('expected FORBIDDEN');
}

describe('UserAccessPolicy.assertCanCreate', () => {
  it('COORDINATOR cria conta de qualquer perfil', () => {
    for (const target of USER_ROLES) expect(() => UserAccessPolicy.assertCanCreate(COORDINATOR, target)).not.toThrow();
  });
  it('ADMINISTRATIVE_STAFF cria qualquer perfil exceto COORDINATOR', () => {
    for (const target of USER_ROLES.filter((r) => r !== COORDINATOR)) {
      expect(() => UserAccessPolicy.assertCanCreate(ADMINISTRATIVE_STAFF, target)).not.toThrow();
    }
    const error = forbidden(() => UserAccessPolicy.assertCanCreate(ADMINISTRATIVE_STAFF, COORDINATOR));
    expect(error.code).toBe('FORBIDDEN');
    expect(error.statusCode).toBe(403);
    expect(error.details).toBe('You do not have permission to create user accounts with this role.');
  });
  it('TEACHER e STUDENT nunca criam contas', () => {
    for (const actor of [TEACHER, STUDENT]) {
      for (const target of USER_ROLES) {
        expect(forbidden(() => UserAccessPolicy.assertCanCreate(actor, target)).statusCode).toBe(403);
      }
    }
  });
});

describe('UserAccessPolicy.assertCanChangeStatus', () => {
  it('COORDINATOR altera o status de qualquer conta', () => {
    for (const target of USER_ROLES) expect(() => UserAccessPolicy.assertCanChangeStatus(COORDINATOR, target)).not.toThrow();
  });
  it('ADMINISTRATIVE_STAFF não altera o status de COORDINATOR, mas altera os demais', () => {
    for (const target of USER_ROLES.filter((r) => r !== COORDINATOR)) {
      expect(() => UserAccessPolicy.assertCanChangeStatus(ADMINISTRATIVE_STAFF, target)).not.toThrow();
    }
    const error = forbidden(() => UserAccessPolicy.assertCanChangeStatus(ADMINISTRATIVE_STAFF, COORDINATOR));
    expect(error.details).toBe('You do not have permission to change user account status.');
  });
  it('TEACHER e STUDENT nunca alteram status', () => {
    for (const actor of [TEACHER, STUDENT]) {
      for (const target of USER_ROLES) {
        expect(() => UserAccessPolicy.assertCanChangeStatus(actor, target)).toThrowError(IamDomainError);
      }
    }
  });
});

describe('UserAccessPolicy.assertCanUpdateCredentials', () => {
  const base = { actorUserId: 'actor', targetUserId: 'target' };

  it('o próprio titular altera suas credenciais, qualquer que seja o perfil', () => {
    for (const role of USER_ROLES) {
      expect(() =>
        UserAccessPolicy.assertCanUpdateCredentials({ actorUserId: 'same', actorRole: role, targetUserId: 'same', targetRole: role }),
      ).not.toThrow();
    }
  });
  it('COORDINATOR altera credenciais de qualquer conta', () => {
    for (const target of USER_ROLES) {
      expect(() =>
        UserAccessPolicy.assertCanUpdateCredentials({ ...base, actorRole: COORDINATOR, targetRole: target }),
      ).not.toThrow();
    }
  });
  it('ADMINISTRATIVE_STAFF altera credenciais de terceiros, exceto de COORDINATOR', () => {
    for (const target of USER_ROLES.filter((r) => r !== COORDINATOR)) {
      expect(() =>
        UserAccessPolicy.assertCanUpdateCredentials({ ...base, actorRole: ADMINISTRATIVE_STAFF, targetRole: target }),
      ).not.toThrow();
    }
    const error = forbidden(() =>
      UserAccessPolicy.assertCanUpdateCredentials({ ...base, actorRole: ADMINISTRATIVE_STAFF, targetRole: COORDINATOR }),
    );
    expect(error.details).toBe('You do not have permission to update these credentials.');
  });
  it('TEACHER e STUDENT não alteram credenciais de terceiros', () => {
    for (const actor of [TEACHER, STUDENT]) {
      for (const target of USER_ROLES) {
        expect(() =>
          UserAccessPolicy.assertCanUpdateCredentials({ ...base, actorRole: actor, targetRole: target }),
        ).toThrowError(IamDomainError);
      }
    }
  });
});
