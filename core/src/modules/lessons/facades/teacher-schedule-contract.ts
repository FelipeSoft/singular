/**
 * Subconjunto da `LessonsFacade` (spec 01 §4.2) consumido pelo IAM: apenas `hasScheduledLessonsForTeacher`,
 * usado no `InactivateUserService` (§4.5.9) para não deixar professor com aulas futuras sem acesso.
 * Quando o BC Lessons existir, a Facade real satisfaz este contrato estruturalmente (ADR-023);
 * até lá a composição (`server.ts`) usa um stub que responde como a Facade responderia.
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
  hasScheduledLessonsForTeacher(input: HasScheduledLessonsForTeacherInput): Promise<HasScheduledLessonsForTeacherOutput>;
}
