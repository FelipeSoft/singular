export interface ValidationViolation {
  field: string;
  message: string;
}

export type IamDomainErrorStatus = 400 | 404 | 409 | 422;

/** Erro de domínio do BC IAM (spec §4.5.16). */
export class IamDomainError extends Error {
  readonly context = 'Iam' as const;

  private constructor(
    readonly code: string,
    readonly title: string,
    readonly statusCode: IamDomainErrorStatus,
    details: string,
    readonly validation: readonly ValidationViolation[] = [],
  ) {
    super(details);
    this.name = 'IamDomainError';
  }

  /** `details` do corpo RFC 7807. */
  get details(): string {
    return this.message;
  }

  static userNotFound(_userId: string): IamDomainError {
    return new IamDomainError(
      'IAM_USER_NOT_FOUND',
      'User not found',
      404,
      'No user account was found with the provided identifier.',
    );
  }

  static emailAlreadyInUse(_email: string): IamDomainError {
    return new IamDomainError(
      'IAM_EMAIL_ALREADY_IN_USE',
      'Email already in use',
      409,
      'Another user account already uses the provided email address.',
    );
  }

  static selfInactivationForbidden(_userId: string): IamDomainError {
    return new IamDomainError(
      'IAM_SELF_INACTIVATION_FORBIDDEN',
      'Self inactivation forbidden',
      409,
      'An authenticated operator cannot inactivate their own active account.',
    );
  }

  static invalidStatusTransition(currentStatus: string, targetStatus: string): IamDomainError {
    return new IamDomainError(
      'IAM_INVALID_STATUS_TRANSITION',
      'Invalid status transition',
      409,
      `Cannot transition user status from ${currentStatus} to ${targetStatus}.`,
    );
  }

  /** Adição decidida na revisão do slice (B3): credenciais de conta INACTIVE não podem ser alteradas. */
  static userInactive(_userId: string): IamDomainError {
    return new IamDomainError(
      'IAM_USER_INACTIVE',
      'User inactive',
      409,
      'The user account is inactive and its credentials cannot be updated.',
    );
  }

  /** Violação de validação detectada no domínio; mapeada para `400 VALIDATION_ERROR`. */
  static validation(violations: readonly ValidationViolation[]): IamDomainError {
    return new IamDomainError(
      'VALIDATION_ERROR',
      'Validation failed',
      400,
      'The payload has one or more validation errors, please fix them and try again.',
      violations,
    );
  }
}
