export interface HasScheduledLessonsForEnrollmentInput {
  enrollmentId: string;
  classroomGroupId: string;
  subjectIds: string[];
  correlationId: string;
}

export interface HasScheduledLessonsForEnrollmentOutput {
  hasScheduledLessons: boolean;
  scheduledLessonCount: number;
  scheduledLessonIds: string[];
}

export interface LessonsEnrollmentContract {
  hasScheduledLessonsForEnrollment(input: HasScheduledLessonsForEnrollmentInput): Promise<HasScheduledLessonsForEnrollmentOutput>;
}
