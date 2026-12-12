export type AttendanceTrackingDomainErrorCode =
  | 'ATTENDANCE_NOT_FOUND'
  | 'ABSENCE_JUSTIFICATION_NOT_FOUND'
  | 'ABSENCE_JUSTIFICATION_FILE_NOT_FOUND'
  | 'ATTENDANCE_LESSON_NOT_TAUGHT'
  | 'ATTENDANCE_INVALID_TRANSITION'
  | 'ATTENDANCE_PENDING_JUSTIFICATION_EXISTS'
  | 'ABSENCE_JUSTIFICATION_ALREADY_DECIDED'
  | 'ATTENDANCE_INELIGIBLE_STUDENT_ENROLLMENT'
  | 'ATTENDANCE_DEADLINE_EXCEEDED'
  | 'ATTENDANCE_IDEMPOTENCY_KEY_CONFLICT';

export class AttendanceTrackingDomainError extends Error {
  public readonly context = 'AttendanceTracking' as const;
  public readonly code: AttendanceTrackingDomainErrorCode;
  public readonly title: string;
  public readonly details: string;
  public readonly statusCode: 404 | 409 | 422;
  public readonly validation: readonly { field: string; message: string }[] = [];

  private constructor(params: {
    code: AttendanceTrackingDomainErrorCode;
    title: string;
    details: string;
    statusCode: 404 | 409 | 422;
  }) {
    super(params.details);
    this.name = 'AttendanceTrackingDomainError';
    this.code = params.code;
    this.title = params.title;
    this.details = params.details;
    this.statusCode = params.statusCode;
  }

  public static attendanceNotFound(attendanceId: string): AttendanceTrackingDomainError {
    return new AttendanceTrackingDomainError({
      code: 'ATTENDANCE_NOT_FOUND',
      title: 'Attendance not found',
      details: `Attendance record '${attendanceId}' was not found.`,
      statusCode: 404,
    });
  }

  public static justificationNotFound(
    absenceJustificationId: string,
  ): AttendanceTrackingDomainError {
    return new AttendanceTrackingDomainError({
      code: 'ABSENCE_JUSTIFICATION_NOT_FOUND',
      title: 'Absence justification not found',
      details: `Absence justification '${absenceJustificationId}' was not found.`,
      statusCode: 404,
    });
  }

  public static justificationFileNotFound(absenceJustificationId: string): AttendanceTrackingDomainError {
    return new AttendanceTrackingDomainError({
      code: 'ABSENCE_JUSTIFICATION_FILE_NOT_FOUND',
      title: 'Justification file not found',
      details: `Absence justification '${absenceJustificationId}' has no attached file.`,
      statusCode: 404,
    });
  }

  public static lessonNotTaught(lessonId: string): AttendanceTrackingDomainError {
    return new AttendanceTrackingDomainError({
      code: 'ATTENDANCE_LESSON_NOT_TAUGHT',
      title: 'Lesson not taught',
      details: `Lesson '${lessonId}' is not in TAUGHT status or is incompatible with attendance operations.`,
      statusCode: 409,
    });
  }

  public static invalidAttendanceTransition(
    currentStatus: string,
    targetStatus: string,
  ): AttendanceTrackingDomainError {
    return new AttendanceTrackingDomainError({
      code: 'ATTENDANCE_INVALID_TRANSITION',
      title: 'Invalid attendance transition',
      details: `Cannot transition attendance status from '${currentStatus}' to '${targetStatus}'.`,
      statusCode: 409,
    });
  }

  public static pendingJustificationExists(attendanceId: string): AttendanceTrackingDomainError {
    return new AttendanceTrackingDomainError({
      code: 'ATTENDANCE_PENDING_JUSTIFICATION_EXISTS',
      title: 'Pending justification exists',
      details: `Attendance '${attendanceId}' already has a PENDING or APPROVED justification or is blocked by an active justification review.`,
      statusCode: 409,
    });
  }

  public static justificationAlreadyDecided(
    absenceJustificationId: string,
    currentStatus: string,
  ): AttendanceTrackingDomainError {
    return new AttendanceTrackingDomainError({
      code: 'ABSENCE_JUSTIFICATION_ALREADY_DECIDED',
      title: 'Absence justification already decided',
      details: `Absence justification '${absenceJustificationId}' has already been decided with status '${currentStatus}'.`,
      statusCode: 409,
    });
  }

  public static ineligibleStudentEnrollment(
    memberId: string,
    lessonId: string,
  ): AttendanceTrackingDomainError {
    return new AttendanceTrackingDomainError({
      code: 'ATTENDANCE_INELIGIBLE_STUDENT_ENROLLMENT',
      title: 'Ineligible student enrollment',
      details: `Student '${memberId}' does not have an ACTIVE enrollment for lesson '${lessonId}'.`,
      statusCode: 422,
    });
  }

  public static deadlineExceeded(operation: string): AttendanceTrackingDomainError {
    return new AttendanceTrackingDomainError({
      code: 'ATTENDANCE_DEADLINE_EXCEEDED',
      title: 'Attendance deadline exceeded',
      details: `The regimental deadline for operation '${operation}' has expired.`,
      statusCode: 422,
    });
  }

  public static idempotencyKeyConflict(idempotencyKey: string): AttendanceTrackingDomainError {
    return new AttendanceTrackingDomainError({
      code: 'ATTENDANCE_IDEMPOTENCY_KEY_CONFLICT',
      title: 'Idempotency key conflict',
      details: `Idempotency key '${idempotencyKey}' was already used with a different operation or payload.`,
      statusCode: 422,
    });
  }
}