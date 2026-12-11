/**
 * Subconjunto da `LessonsFacade` (spec 01 §4.2.15 e §7.2.1) consumido pelo IAM e People Management:
 * `hasScheduledLessonsForTeacher`, usado no `InactivateUserService` (ADR-033) e `InactivateMemberService`.
 */
export interface HasScheduledLessonsForTeacherInput {
  /** `memberId` do professor (Lessons referencia o membro, não a conta). */
  memberId: string;
  referenceDate?: Date | null;
  correlationId: string;
}

export interface HasScheduledLessonsForTeacherOutput {
  hasBlockingScheduledLessons: boolean;
  scheduledLessonCount: number;
  scheduledLessonIds: string[];
}

export interface LessonsTeacherScheduleLookup {
  hasScheduledLessonsForTeacher(
    input: HasScheduledLessonsForTeacherInput,
  ): Promise<HasScheduledLessonsForTeacherOutput>;
}