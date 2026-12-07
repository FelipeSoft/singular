import { describe, expect, it } from 'vitest';
import { IamDomainError } from './iam-domain-error';

describe('UT-IAM-07 — IamDomainError — derivado', () => {
  it.each([
    ['userNotFound', IamDomainError.userNotFound('u-1'), 'IAM_USER_NOT_FOUND', 404],
    ['emailAlreadyInUse', IamDomainError.emailAlreadyInUse('a@b.com'), 'IAM_EMAIL_ALREADY_IN_USE', 409],
    ['selfInactivationForbidden', IamDomainError.selfInactivationForbidden('u-1'), 'IAM_SELF_INACTIVATION_FORBIDDEN', 409],
    ['invalidStatusTransition', IamDomainError.invalidStatusTransition('ACTIVE', 'ACTIVE'), 'IAM_INVALID_STATUS_TRANSITION', 409],
    ['userInactive', IamDomainError.userInactive('u-1'), 'IAM_USER_INACTIVE', 409],
    ['idempotencyKeyConflict', IamDomainError.idempotencyKeyConflict('0195a1b2-c3d4-4000-8000-000000000001'), 'IAM_IDEMPOTENCY_KEY_CONFLICT', 422],
    ['validation', IamDomainError.validation([{ field: 'email', message: 'Invalid email format' }]), 'VALIDATION_ERROR', 400],
  ])('%s expõe contexto, código e status esperados', (_name, error, code, status) => {
    expect(error).toBeInstanceOf(Error);
    expect(error).toBeInstanceOf(IamDomainError);
    expect(error.context).toBe('Iam');
    expect(error.code).toBe(code);
    expect(error.statusCode).toBe(status);
    expect(error.title.length).toBeGreaterThan(0);
  });

  it('validation() carrega validation[] e as demais fábricas têm validation vazio', () => {
    const v = IamDomainError.validation([{ field: 'email', message: 'Invalid email format' }]);
    expect(v.validation).toEqual([{ field: 'email', message: 'Invalid email format' }]);
    expect(IamDomainError.userNotFound('u-1').validation).toEqual([]);
  });

  it('invalidStatusTransition inclui os estados na mensagem', () => {
    const e = IamDomainError.invalidStatusTransition('INACTIVE', 'INACTIVE');
    expect(e.message).toContain('INACTIVE');
  });
});
