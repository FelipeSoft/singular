export class LessonsDomainError extends Error {
  readonly context = 'Lessons';
  readonly code: string;
  readonly title: string;
  readonly statusCode: number;
  readonly details: string;
  readonly validation: [];

  private constructor(params: {
    code: string;
    title: string;
    details: string;
    statusCode: number;
  }) {
    super(params.details);
    this.name = 'LessonsDomainError';
    this.code = params.code;
    this.title = params.title;
    this.statusCode = params.statusCode;
    this.details = params.details;
    this.validation = [];
  }

  static notFound(lessonId: string): LessonsDomainError {

    return new LessonsDomainError({
      code: 'LESSON_NOT_FOUND',
      title: 'Lesson not found',
      details: `Lesson ${lessonId} was not found.`,
      statusCode: 404,
    });
  }

  static materialNotFound(lessonId: string, fileId: string): LessonsDomainError {
    return new LessonsDomainError({
      code: 'LESSON_MATERIAL_NOT_FOUND',
      title: 'Lesson material not found',
      details: `Material ${fileId} was not found on lesson ${lessonId}.`,
      statusCode: 404,
    });
  }

  static invalidStateTransition(
    currentStatus: string,
    targetAction: string,
  ): LessonsDomainError {
    return new LessonsDomainError({
      code: 'LESSON_INVALID_STATE_TRANSITION',
      title: 'Invalid state transition',
      details: `Cannot perform ${targetAction} when lesson status is ${currentStatus}.`,
      statusCode: 409,
    });
  }

  static scheduleConflict(
    scheduledFor: string,
    startTime: string,
    endTime: string,
  ): LessonsDomainError {
    return new LessonsDomainError({
      code: 'LESSON_SCHEDULE_CONFLICT',
      title: 'Schedule conflict',
      details: `Conflicting lesson exists on ${scheduledFor} between ${startTime} and ${endTime}.`,
      statusCode: 409,
    });
  }

  static invalidTimeRange(startTime: string, endTime: string): LessonsDomainError {
    return new LessonsDomainError({
      code: 'LESSON_INVALID_TIME_RANGE',
      title: 'Invalid time range',
      details: `Invalid lesson time range or duration for ${startTime} - ${endTime}.`,
      statusCode: 422,
    });
  }

  static outsideOperatingHours(
    scheduledFor: string,
    startTime: string,
    endTime: string,
  ): LessonsDomainError {
    return new LessonsDomainError({
      code: 'LESSON_OUTSIDE_OPERATING_HOURS',
      title: 'Outside operating hours',
      details: `Lesson schedule ${scheduledFor} (${startTime} - ${endTime}) is outside operating hours.`,
      statusCode: 422,
    });
  }

  static futureLessonCannotBeTaught(
    lessonId: string,
    scheduledFor: string,
  ): LessonsDomainError {
    return new LessonsDomainError({
      code: 'LESSON_FUTURE_LESSON_CANNOT_BE_TAUGHT',
      title: 'Future lesson cannot be taught',
      details: `Lesson ${lessonId} scheduled for ${scheduledFor} cannot be marked as TAUGHT.`,
      statusCode: 422,
    });
  }
}