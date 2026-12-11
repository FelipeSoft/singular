export interface ValidateLessonForAttendanceInput {
  lessonId: string;
  correlationId: string;
}

export interface ValidateLessonForAttendanceOutput {
  exists: boolean;
  isTaught: boolean;
  status: 'SCHEDULED' | 'TAUGHT' | 'CANCELED' | null;
  classroomGroupId: string | null;
  subjectId: string | null;
  teacherId: string | null;
  scheduledFor: Date | null;
}

export interface ListTaughtLessonIdsForClassroomSubjectInput {
  classroomGroupId: string;
  subjectId: string;
  correlationId: string;
}

export interface ListTaughtLessonIdsForClassroomSubjectOutput {
  lessonIds: string[];
}

export interface LessonsContract {
  validateLessonForAttendance(
    input: ValidateLessonForAttendanceInput,
  ): Promise<ValidateLessonForAttendanceOutput>;

  listTaughtLessonIdsForClassroomSubject(
    input: ListTaughtLessonIdsForClassroomSubjectInput,
  ): Promise<ListTaughtLessonIdsForClassroomSubjectOutput>;
}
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
