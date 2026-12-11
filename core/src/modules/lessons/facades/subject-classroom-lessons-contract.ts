export interface HasLessonsForSubjectInCourseInput {
  courseId: string;
  subjectId: string;
  classroomGroupIds?: string[];
  correlationId: string;
}

export interface HasLessonsForSubjectInCourseOutput {
  hasLinkedLessons: boolean;
  lessonCount: number;
  lessonIds: string[];
}

export interface AreAllScheduledLessonsCompletedForClassroomInput {
  classroomGroupId: string;
  correlationId: string;
}

export interface AreAllScheduledLessonsCompletedForClassroomOutput {
  allCompleted: boolean;
  remainingScheduledCount: number;
  remainingScheduledLessonIds: string[];
}

export interface LessonsSubjectClassroomContract {
  hasLessonsForSubjectInCourse(
    input: HasLessonsForSubjectInCourseInput,
  ): Promise<HasLessonsForSubjectInCourseOutput>;
  areAllScheduledLessonsCompletedForClassroom(
    input: AreAllScheduledLessonsCompletedForClassroomInput,
  ): Promise<AreAllScheduledLessonsCompletedForClassroomOutput>;
}