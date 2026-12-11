export type AcademicCatalogDomainErrorCode =
  | 'ACADEMIC_CATALOG_COURSE_NOT_FOUND'
  | 'ACADEMIC_CATALOG_CLASSROOM_NOT_FOUND'
  | 'ACADEMIC_CATALOG_SUBJECT_NOT_FOUND'
  | 'ACADEMIC_CATALOG_DUPLICATE_COURSE_NAME'
  | 'ACADEMIC_CATALOG_DUPLICATE_SUBJECT_NAME'
  | 'ACADEMIC_CATALOG_SCHEDULE_SLOT_CONFLICT'
  | 'ACADEMIC_CATALOG_INVALID_CLASSROOM_TRANSITION'
  | 'ACADEMIC_CATALOG_OPTIMISTIC_LOCK_CONFLICT'
  | 'ACADEMIC_CATALOG_COURSE_OR_CLASSROOM_INVALID'
  | 'ACADEMIC_CATALOG_INVALID_PREREQUISITES'
  | 'ACADEMIC_CATALOG_CIRCULAR_PREREQUISITE'
  | 'ACADEMIC_CATALOG_SUBJECT_IN_USE'
  | 'ACADEMIC_CATALOG_CLASSROOM_TRANSITION_BLOCKED'
  | 'ACADEMIC_CATALOG_IDEMPOTENCY_KEY_CONFLICT';

export type AcademicCatalogDomainErrorStatusCode = 404 | 409 | 422;

export class AcademicCatalogDomainError extends Error {
  public readonly context = 'AcademicCatalog' as const;
  public readonly code: AcademicCatalogDomainErrorCode;
  public readonly title: string;
  public readonly statusCode: AcademicCatalogDomainErrorStatusCode;
  public readonly details: string;
  public readonly validation: readonly [] = [];

  private constructor(params: {
    code: AcademicCatalogDomainErrorCode;
    title: string;
    statusCode: AcademicCatalogDomainErrorStatusCode;
    details: string;
  }) {
    super(params.details);
    this.name = 'AcademicCatalogDomainError';
    this.code = params.code;
    this.title = params.title;
    this.statusCode = params.statusCode;
    this.details = params.details;
  }

  public static courseNotFound(courseId: string): AcademicCatalogDomainError {
    return new AcademicCatalogDomainError({
      code: 'ACADEMIC_CATALOG_COURSE_NOT_FOUND',
      title: 'Course not found',
      statusCode: 404,
      details: `Course "${courseId}" was not found.`,
    });
  }

  public static classroomNotFound(classroomGroupId: string): AcademicCatalogDomainError {
    return new AcademicCatalogDomainError({
      code: 'ACADEMIC_CATALOG_CLASSROOM_NOT_FOUND',
      title: 'Classroom not found',
      statusCode: 404,
      details: `Classroom group "${classroomGroupId}" was not found.`,
    });
  }

  public static subjectNotFound(courseId: string, subjectId: string): AcademicCatalogDomainError {
    return new AcademicCatalogDomainError({
      code: 'ACADEMIC_CATALOG_SUBJECT_NOT_FOUND',
      title: 'Subject not found',
      statusCode: 404,
      details: `Subject "${subjectId}" was not found in course "${courseId}".`,
    });
  }

  public static duplicateCourseName(name: string): AcademicCatalogDomainError {
    return new AcademicCatalogDomainError({
      code: 'ACADEMIC_CATALOG_DUPLICATE_COURSE_NAME',
      title: 'Duplicate course name',
      statusCode: 409,
      details: `An ACTIVE course with name "${name}" already exists.`,
    });
  }

  public static duplicateSubjectName(courseId: string, name: string): AcademicCatalogDomainError {
    return new AcademicCatalogDomainError({
      code: 'ACADEMIC_CATALOG_DUPLICATE_SUBJECT_NAME',
      title: 'Duplicate subject name',
      statusCode: 409,
      details: `Subject with name "${name}" already exists in course "${courseId}".`,
    });
  }

  public static scheduleSlotConflict(
    classroomGroupId: string,
    scheduleSlot: string,
  ): AcademicCatalogDomainError {
    return new AcademicCatalogDomainError({
      code: 'ACADEMIC_CATALOG_SCHEDULE_SLOT_CONFLICT',
      title: 'Schedule slot conflict',
      statusCode: 409,
      details: `Schedule slot "${scheduleSlot}" conflicts in classroom group "${classroomGroupId}" or teacher schedule.`,
    });
  }

  public static invalidClassroomTransition(
    currentStatus: string,
    targetStatus: string,
  ): AcademicCatalogDomainError {
    return new AcademicCatalogDomainError({
      code: 'ACADEMIC_CATALOG_INVALID_CLASSROOM_TRANSITION',
      title: 'Invalid classroom transition',
      statusCode: 409,
      details: `Cannot transition classroom group from "${currentStatus}" to "${targetStatus}".`,
    });
  }

  public static optimisticLockConflict(classroomGroupId: string): AcademicCatalogDomainError {
    return new AcademicCatalogDomainError({
      code: 'ACADEMIC_CATALOG_OPTIMISTIC_LOCK_CONFLICT',
      title: 'Optimistic lock conflict',
      statusCode: 409,
      details: `Version conflict while updating classroom group "${classroomGroupId}".`,
    });
  }

  public static courseOrClassroomInvalid(reason: string): AcademicCatalogDomainError {
    return new AcademicCatalogDomainError({
      code: 'ACADEMIC_CATALOG_COURSE_OR_CLASSROOM_INVALID',
      title: 'Course or classroom invalid',
      statusCode: 422,
      details: reason,
    });
  }

  public static invalidPrerequisites(reasons: string[]): AcademicCatalogDomainError {
    return new AcademicCatalogDomainError({
      code: 'ACADEMIC_CATALOG_INVALID_PREREQUISITES',
      title: 'Invalid prerequisites',
      statusCode: 422,
      details: reasons.join('; '),
    });
  }

  public static circularPrerequisite(reasons: string[]): AcademicCatalogDomainError {
    return new AcademicCatalogDomainError({
      code: 'ACADEMIC_CATALOG_CIRCULAR_PREREQUISITE',
      title: 'Circular prerequisite',
      statusCode: 422,
      details: reasons.join('; '),
    });
  }

  public static subjectInUse(subjectId: string, reasons: string[]): AcademicCatalogDomainError {
    return new AcademicCatalogDomainError({
      code: 'ACADEMIC_CATALOG_SUBJECT_IN_USE',
      title: 'Subject in use',
      statusCode: 422,
      details: `Subject "${subjectId}" cannot be modified or removed: ${reasons.join('; ')}.`,
    });
  }

  public static classroomTransitionBlocked(reason: string): AcademicCatalogDomainError {
    return new AcademicCatalogDomainError({
      code: 'ACADEMIC_CATALOG_CLASSROOM_TRANSITION_BLOCKED',
      title: 'Classroom transition blocked',
      statusCode: 422,
      details: reason,
    });
  }

  public static idempotencyKeyConflict(idempotencyKey: string): AcademicCatalogDomainError {
    return new AcademicCatalogDomainError({
      code: 'ACADEMIC_CATALOG_IDEMPOTENCY_KEY_CONFLICT',
      title: 'Idempotency key conflict',
      statusCode: 422,
      details: `Idempotency key "${idempotencyKey}" was already used for a different operation.`,
    });
  }
}