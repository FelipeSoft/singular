export class EnrollmentsDomainError extends Error {
  readonly context = 'Enrollments';
  readonly validation: ReadonlyArray<{ field: string; message: string }>;

  private constructor(
    readonly code: string,
    readonly title: string,
    readonly statusCode: number,
    details: string,
    validation: ReadonlyArray<{ field: string; message: string }> = [],
  ) {
    super(details);
    this.name = 'EnrollmentsDomainError';
    this.validation = validation;
  }

  get details(): string { return this.message; }

  static validationError(field: string, message: string): EnrollmentsDomainError {
    return new EnrollmentsDomainError('VALIDATION_ERROR', 'Validation failed', 400,
      'The payload has one or more validation errors, please fix them and try again.', [{ field, message }]);
  }

  static notFound(enrollmentId: string): EnrollmentsDomainError {
    return new EnrollmentsDomainError('ENROLLMENT_NOT_FOUND', 'Enrollment not found', 404, `Enrollment ${enrollmentId} was not found.`);
  }

  static duplicateEnrollmentInTerm(studentId: string, classroomGroupId: string, sortKey: number): EnrollmentsDomainError {
    return new EnrollmentsDomainError('ENROLLMENT_DUPLICATE_IN_TERM', 'Enrollment already exists', 409,
      `Student ${studentId} already has an active or pending enrollment in classroom group ${classroomGroupId} for term ${sortKey}.`);
  }

  static invalidStateTransition(currentStatus: string, targetAction: string): EnrollmentsDomainError {
    return new EnrollmentsDomainError('ENROLLMENT_INVALID_STATE_TRANSITION', 'Invalid state transition', 409,
      `Cannot ${targetAction} an enrollment in status ${currentStatus}.`);
  }

  static optimisticLockConflict(classroomGroupId: string): EnrollmentsDomainError {
    return new EnrollmentsDomainError('ENROLLMENT_OPTIMISTIC_LOCK_CONFLICT', 'Concurrent classroom update', 409,
      `The seat count for classroom group ${classroomGroupId} changed concurrently.`);
  }

  static resourceNotFound(resource: 'STUDENT' | 'COURSE' | 'CLASSROOM_GROUP', resourceId: string): EnrollmentsDomainError {
    return new EnrollmentsDomainError('ENROLLMENT_RESOURCE_NOT_FOUND', 'Resource not found', 404, `${resource} ${resourceId} was not found.`);
  }

  static studentNotEligible(studentId: string): EnrollmentsDomainError {
    return new EnrollmentsDomainError('ENROLLMENT_STUDENT_NOT_ELIGIBLE', 'Student not eligible', 422,
      `Member ${studentId} is not an active student.`);
  }

  static classroomOrCourseUnavailable(classroomGroupId: string): EnrollmentsDomainError {
    return new EnrollmentsDomainError('ENROLLMENT_CLASSROOM_OR_COURSE_UNAVAILABLE', 'Classroom or course unavailable', 422,
      `Classroom group ${classroomGroupId} or its course is unavailable for enrollment.`);
  }

  static subjectsValidationFailed(
    reasons: string[],
    validation: ReadonlyArray<{ field: string; message: string }> = [],
  ): EnrollmentsDomainError {
    return new EnrollmentsDomainError('ENROLLMENT_SUBJECTS_VALIDATION_FAILED', 'Subjects validation failed', 422,
      reasons.join(' '), validation);
  }

  static closurePrerequisitesNotMet(reasons: string[]): EnrollmentsDomainError {
    return new EnrollmentsDomainError('ENROLLMENT_CLOSURE_PREREQUISITES_NOT_MET', 'Closure prerequisites not met', 422, reasons.join(' '));
  }

  static idempotencyKeyConflict(): EnrollmentsDomainError {
    return new EnrollmentsDomainError('ENROLLMENT_IDEMPOTENCY_KEY_CONFLICT', 'Idempotency key conflict', 422,
      'This idempotency key was already used for a different enrollment operation.');
  }

  static lockRequestAlreadyPending(enrollmentId: string): EnrollmentsDomainError {
    return new EnrollmentsDomainError('ENROLLMENT_LOCK_REQUEST_ALREADY_PENDING', 'Lock request already pending', 409,
      `Enrollment ${enrollmentId} already has a pending lock request.`);
  }

  static lockRequestNotPending(enrollmentId: string, currentStatus: string | null): EnrollmentsDomainError {
    return new EnrollmentsDomainError('ENROLLMENT_LOCK_REQUEST_NOT_PENDING', 'Lock request not pending', 409,
      `Enrollment ${enrollmentId} has no pending lock request. Current status: ${currentStatus ?? 'none'}.`);
  }
}
