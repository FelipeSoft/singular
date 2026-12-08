export interface ValidationViolation {
  field: string;
  message: string;
}

export type PeopleManagementDomainErrorStatus = 400 | 403 | 404 | 409 | 422;

/** Erro de domínio do BC People Management (spec §4.4.16). */
export class PeopleManagementDomainError extends Error {
  readonly context = 'PeopleManagement' as const;

  private constructor(
    readonly code: string,
    readonly title: string,
    readonly statusCode: PeopleManagementDomainErrorStatus,
    details: string,
    readonly validation: readonly ValidationViolation[] = [],
  ) {
    super(details);
    this.name = 'PeopleManagementDomainError';
  }

  get details(): string {
    return this.message;
  }

  static notFound(_memberId: string): PeopleManagementDomainError {
    return new PeopleManagementDomainError('MEMBER_NOT_FOUND', 'Member not found', 404, 'No member was found with the provided identifier.');
  }

  static duplicateMember(fields: readonly string[]): PeopleManagementDomainError {
    return new PeopleManagementDomainError(
      'MEMBER_DUPLICATE_RECORD',
      'Duplicate member',
      409,
      `A member with the same ${fields.join(', ') || 'identification'} already exists.`,
    );
  }

  static userAlreadyLinked(_memberId: string, _userId: string): PeopleManagementDomainError {
    return new PeopleManagementDomainError(
      'MEMBER_USER_ALREADY_LINKED',
      'User already linked',
      409,
      'The member already has a linked user account or the user is already linked to another member.',
    );
  }

  static invalidStatusTransition(currentStatus: string, targetStatus: string): PeopleManagementDomainError {
    return new PeopleManagementDomainError(
      'MEMBER_INVALID_STATUS_TRANSITION',
      'Invalid status transition',
      409,
      `Cannot transition member status from ${currentStatus} to ${targetStatus}.`,
    );
  }

  static incompatibleUserRole(_role: string, _affiliationType: string): PeopleManagementDomainError {
    return new PeopleManagementDomainError(
      'MEMBER_INCOMPATIBLE_USER_ROLE',
      'Incompatible user role',
      422,
      'The user role is incompatible with the member affiliation type or the user account is inactive.',
    );
  }

  static blockingFutureLessons(_memberId: string, _lessonIds: readonly string[]): PeopleManagementDomainError {
    return new PeopleManagementDomainError(
      'MEMBER_BLOCKING_FUTURE_LESSONS',
      'Blocking future lessons',
      422,
      'The teacher has future SCHEDULED lessons without a replacement assigned.',
    );
  }

  /** A chave já foi consumida por OUTRA operação (outro membro ou outro tipo de evento); replays legítimos não geram este erro. */
  static idempotencyKeyConflict(_idempotencyKey: string): PeopleManagementDomainError {
    return new PeopleManagementDomainError(
      'MEMBER_IDEMPOTENCY_KEY_CONFLICT',
      'Idempotency key conflict',
      422,
      'The provided idempotency key was already used by a different operation.',
    );
  }

  static forbidden(details: string): PeopleManagementDomainError {
    return new PeopleManagementDomainError('FORBIDDEN', 'Forbidden', 403, details);
  }

  static validation(violations: readonly ValidationViolation[]): PeopleManagementDomainError {
    return new PeopleManagementDomainError(
      'VALIDATION_ERROR',
      'Validation failed',
      400,
      'The payload has one or more validation errors, please fix them and try again.',
      violations,
    );
  }
}
