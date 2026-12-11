export interface HasScheduledLessonsForTeacherInput {
  teacherId: string;
  correlationId: string;
}
export interface HasScheduledLessonsForTeacherOutput {
  hasBlockingLessons: boolean;
  lessonIds: string[];
}

export interface LessonsPeopleContract {
  hasScheduledLessonsForTeacher(input: HasScheduledLessonsForTeacherInput): Promise<HasScheduledLessonsForTeacherOutput>;
}
