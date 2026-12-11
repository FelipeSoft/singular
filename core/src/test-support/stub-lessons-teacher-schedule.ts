import type {
  HasScheduledLessonsForTeacherInput,
  HasScheduledLessonsForTeacherOutput,
  LessonsTeacherScheduleLookup,
} from '../modules/lessons/facades/teacher-schedule-contract';

/**
 * TODO(lessons): substituir pela `LessonsFacade` real quando o BC Lessons existir (ADR-023).
 *
 * Stub ESTRITO (regra 1.2.2 de `04`): valida a entrada como a Facade real faria, só devolve aulas
 * semeadas, devolve cópias, registra chamadas e permite injetar falha. Sem aulas semeadas, não há bloqueio.
 */
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export class StubLessonsTeacherSchedule implements LessonsTeacherScheduleLookup {
  readonly calls: HasScheduledLessonsForTeacherInput[] = [];
  private readonly lessonsByTeacher = new Map<string, string[]>();
  private nextFailure: Error | null = null;

  seedScheduledLessons(memberId: string, lessonIds: string[]): this {
    this.lessonsByTeacher.set(memberId.toLowerCase(), [...lessonIds]);
    return this;
  }

  failNextCallWith(error: Error): this {
    this.nextFailure = error;
    return this;
  }

  clear(): void {
    this.calls.length = 0;
    this.lessonsByTeacher.clear();
    this.nextFailure = null;
  }

  async hasScheduledLessonsForTeacher(input: HasScheduledLessonsForTeacherInput): Promise<HasScheduledLessonsForTeacherOutput> {
    if (typeof input.memberId !== 'string' || !UUID.test(input.memberId)) throw new Error('Invalid memberId: expected a UUID');
    if (typeof input.correlationId !== 'string' || !UUID.test(input.correlationId)) {
      throw new Error('Invalid correlationId: expected a UUID');
    }
    this.calls.push({ ...input });
    if (this.nextFailure) {
      const failure = this.nextFailure;
      this.nextFailure = null;
      throw failure;
    }
    const ids = [...(this.lessonsByTeacher.get(input.memberId.toLowerCase()) ?? [])];
    return { hasBlockingScheduledLessons: ids.length > 0, scheduledLessonCount: ids.length, scheduledLessonIds: ids };
  }
}
