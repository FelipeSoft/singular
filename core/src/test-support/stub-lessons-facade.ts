import type {
  AreAllScheduledLessonsCompletedForClassroomInput,
  AreAllScheduledLessonsCompletedForClassroomOutput,
  HasLessonsForSubjectInCourseInput,
  HasLessonsForSubjectInCourseOutput,
  LessonsSubjectClassroomContract,
} from '../modules/lessons/facades/subject-classroom-lessons-contract';

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * TODO(step5): substituir pela `LessonsFacade` real quando o slice Lessons existir.
 *
 * Stub estrito das costuras `LessonsFacade.hasLessonsForSubjectInCourse` e
 * `LessonsFacade.areAllScheduledLessonsCompletedForClassroom` (ADR-023, spec §4.2.15).
 */
export class StubLessonsFacade implements LessonsSubjectClassroomContract {
  readonly subjectLessonCalls: HasLessonsForSubjectInCourseInput[] = [];
  readonly classroomCompletionCalls: AreAllScheduledLessonsCompletedForClassroomInput[] = [];

  private readonly subjectLessonIds = new Map<string, string[]>();
  private readonly remainingScheduledLessonIds = new Map<string, string[]>();
  private nextFailure: Error | null = null;

  seedSubjectLessons(courseId: string, subjectId: string, lessonIds: string[]): this {
    this.subjectLessonIds.set(`${courseId.toLowerCase()}:${subjectId.toLowerCase()}`, [...lessonIds]);
    return this;
  }

  seedRemainingScheduledLessons(classroomGroupId: string, lessonIds: string[]): this {
    this.remainingScheduledLessonIds.set(classroomGroupId.toLowerCase(), [...lessonIds]);
    return this;
  }

  failNextCallWith(error: Error): this {
    this.nextFailure = error;
    return this;
  }

  async hasLessonsForSubjectInCourse(
    input: HasLessonsForSubjectInCourseInput,
  ): Promise<HasLessonsForSubjectInCourseOutput> {
    if (typeof input.courseId !== 'string' || !UUID_PATTERN.test(input.courseId)) {
      throw new Error('Invalid courseId: expected a UUID');
    }
    if (typeof input.subjectId !== 'string' || !UUID_PATTERN.test(input.subjectId)) {
      throw new Error('Invalid subjectId: expected a UUID');
    }
    if (typeof input.correlationId !== 'string' || !UUID_PATTERN.test(input.correlationId)) {
      throw new Error('Invalid correlationId: expected a UUID');
    }

    this.subjectLessonCalls.push({
      ...input,
      classroomGroupIds: input.classroomGroupIds ? [...input.classroomGroupIds] : undefined,
    });

    if (this.nextFailure) {
      const failure = this.nextFailure;
      this.nextFailure = null;
      throw failure;
    }

    const key = `${input.courseId.toLowerCase()}:${input.subjectId.toLowerCase()}`;
    const lessonIds = [...(this.subjectLessonIds.get(key) ?? [])];

    return {
      hasLinkedLessons: lessonIds.length > 0,
      lessonCount: lessonIds.length,
      lessonIds,
    };
  }

  async areAllScheduledLessonsCompletedForClassroom(
    input: AreAllScheduledLessonsCompletedForClassroomInput,
  ): Promise<AreAllScheduledLessonsCompletedForClassroomOutput> {
    if (typeof input.classroomGroupId !== 'string' || !UUID_PATTERN.test(input.classroomGroupId)) {
      throw new Error('Invalid classroomGroupId: expected a UUID');
    }
    if (typeof input.correlationId !== 'string' || !UUID_PATTERN.test(input.correlationId)) {
      throw new Error('Invalid correlationId: expected a UUID');
    }

    this.classroomCompletionCalls.push({ ...input });

    if (this.nextFailure) {
      const failure = this.nextFailure;
      this.nextFailure = null;
      throw failure;
    }

    const remainingScheduledLessonIds = [
      ...(this.remainingScheduledLessonIds.get(input.classroomGroupId.toLowerCase()) ?? []),
    ];

    return {
      allCompleted: remainingScheduledLessonIds.length === 0,
      remainingScheduledCount: remainingScheduledLessonIds.length,
      remainingScheduledLessonIds,
    };
  }
}