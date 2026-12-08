/**
 * Subconjunto da `LessonsFacade` (spec §4.2) consumido pelo People Management: apenas
 * `hasScheduledLessonsForTeacher`, usado no `InactivateMemberService` (§4.4.9, IT-FAC-05).
 * Quando o slice Lessons existir, a Facade real satisfaz este contrato estruturalmente (ADR-023).
 */
export interface HasScheduledLessonsForTeacherInput {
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
  hasScheduledLessonsForTeacher(input: HasScheduledLessonsForTeacherInput): Promise<HasScheduledLessonsForTeacherOutput>;
}
