import type { HasScheduledLessonsForTeacherInput, HasScheduledLessonsForTeacherOutput, LessonsPeopleContract } from '../modules/lessons/facades/lessons-contract';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export class StubLessonsFacade implements LessonsPeopleContract {
  readonly calls: HasScheduledLessonsForTeacherInput[] = [];

  async hasScheduledLessonsForTeacher(input: HasScheduledLessonsForTeacherInput): Promise<HasScheduledLessonsForTeacherOutput> {
    if (!UUID.test(input.teacherId) || !UUID.test(input.correlationId)) throw new Error('Invalid LessonsFacade input');
    this.calls.push({ ...input });
    return { hasBlockingLessons: false, lessonIds: [] };
  }
}
