import { validate as isUuid } from 'uuid';
import type {
  ListTaughtLessonIdsForClassroomSubjectInput,
  ListTaughtLessonIdsForClassroomSubjectOutput,
  LessonsContract,
  ValidateLessonForAttendanceInput,
  ValidateLessonForAttendanceOutput,
} from '../modules/lessons/facades/lessons-contract';
import type {
  HasScheduledLessonsForEnrollmentInput,
  HasScheduledLessonsForEnrollmentOutput,
  LessonsEnrollmentContract,
} from '../modules/lessons/facades/enrollment-lessons-contract';
import type {
  AreAllScheduledLessonsCompletedForClassroomInput,
  AreAllScheduledLessonsCompletedForClassroomOutput,
  HasLessonsForSubjectInCourseInput,
  HasLessonsForSubjectInCourseOutput,
  LessonsSubjectClassroomContract,
} from '../modules/lessons/facades/subject-classroom-lessons-contract';
import { StubLessonsTeacherSchedule } from './stub-lessons-teacher-schedule';

interface LessonFixture {
  lessonId: string;
  classroomGroupId: string;
  subjectId: string;
  status: 'SCHEDULED' | 'TAUGHT' | 'CANCELED';
  teacherId?: string | null;
  scheduledFor?: Date | null;
  courseId?: string;
}

export class StubLessonsFacade
  extends StubLessonsTeacherSchedule
  implements LessonsContract, LessonsEnrollmentContract, LessonsSubjectClassroomContract
{
  readonly enrollmentCalls: HasScheduledLessonsForEnrollmentInput[] = [];
  readonly subjectLessonCalls: HasLessonsForSubjectInCourseInput[] = [];
  readonly classroomCompletionCalls: AreAllScheduledLessonsCompletedForClassroomInput[] = [];

  private readonly lessons = new Map<string, LessonFixture>();
  private readonly subjectLessonIds = new Map<string, string[]>();
  private readonly remainingScheduledLessonIds = new Map<string, string[]>();
  private enrollmentFailure: Error | undefined;
  private nextContractFailure: Error | null = null;

  seedLesson(lesson: LessonFixture): this {
    const fixture = { ...lesson };
    if (lesson.scheduledFor instanceof Date) {
      fixture.scheduledFor = new Date(lesson.scheduledFor);
    }
    this.lessons.set(lesson.lessonId.toLowerCase(), fixture);
    return this;
  }

  seedSubjectLessons(courseId: string, subjectId: string, lessonIds: string[]): this {
    this.subjectLessonIds.set(
      `${courseId.toLowerCase()}:${subjectId.toLowerCase()}`,
      [...lessonIds],
    );
    return this;
  }

  seedRemainingScheduledLessons(classroomGroupId: string, lessonIds: string[]): this {
    this.remainingScheduledLessonIds.set(
      classroomGroupId.toLowerCase(),
      [...lessonIds],
    );
    return this;
  }

  failNextCallWith(error: Error): this {
    this.nextContractFailure = error;
    return this;
  }

  failNextEnrollmentCallWith(error: Error): this {
    this.enrollmentFailure = error;
    return this;
  }

  clear(): void {
    super.clear();
    this.enrollmentCalls.length = 0;
    this.subjectLessonCalls.length = 0;
    this.classroomCompletionCalls.length = 0;
    this.lessons.clear();
    this.subjectLessonIds.clear();
    this.remainingScheduledLessonIds.clear();
    this.enrollmentFailure = undefined;
    this.nextContractFailure = null;
  }

  async validateLessonForAttendance(
    input: ValidateLessonForAttendanceInput,
  ): Promise<ValidateLessonForAttendanceOutput> {
    this.validateIds(input.lessonId, input.correlationId);
    const lesson = this.lessons.get(input.lessonId.toLowerCase());
    return {
      exists: Boolean(lesson),
      isTaught: lesson?.status === 'TAUGHT',
      status: lesson?.status ?? null,
      classroomGroupId: lesson?.classroomGroupId ?? null,
      subjectId: lesson?.subjectId ?? null,
      teacherId: lesson?.teacherId ?? null,
      scheduledFor: lesson?.scheduledFor
        ? new Date(lesson.scheduledFor)
        : null,
    };
  }

  async listTaughtLessonIdsForClassroomSubject(
    input: ListTaughtLessonIdsForClassroomSubjectInput,
  ): Promise<ListTaughtLessonIdsForClassroomSubjectOutput> {
    this.validateIds(
      input.classroomGroupId,
      input.subjectId,
      input.correlationId,
    );
    return {
      lessonIds: [...this.lessons.values()]
        .filter(
          (lesson) =>
            lesson.status === 'TAUGHT' &&
            lesson.classroomGroupId.toLowerCase() ===
              input.classroomGroupId.toLowerCase() &&
            lesson.subjectId.toLowerCase() === input.subjectId.toLowerCase(),
        )
        .map((lesson) => lesson.lessonId),
    };
  }

  async hasScheduledLessonsForEnrollment(
    input: HasScheduledLessonsForEnrollmentInput,
  ): Promise<HasScheduledLessonsForEnrollmentOutput> {
    if (input.subjectIds.length === 0) {
      throw new Error('Invalid enrollment lesson query');
    }
    this.validateIds(
      input.enrollmentId,
      input.classroomGroupId,
      input.correlationId,
      ...input.subjectIds,
    );
    this.enrollmentCalls.push(structuredClone(input));
    if (this.enrollmentFailure) {
      const failure = this.enrollmentFailure;
      this.enrollmentFailure = undefined;
      throw failure;
    }

    const scheduledLessonIds = [...this.lessons.values()]
      .filter(
        (lesson) =>
          lesson.status === 'SCHEDULED' &&
          lesson.classroomGroupId.toLowerCase() ===
            input.classroomGroupId.toLowerCase() &&
          input.subjectIds.some(
            (subjectId) =>
              subjectId.toLowerCase() === lesson.subjectId.toLowerCase(),
          ),
      )
      .map((lesson) => lesson.lessonId);
    return {
      scheduledLessonIds,
      scheduledLessonCount: scheduledLessonIds.length,
      hasScheduledLessons: scheduledLessonIds.length > 0,
    };
  }

  async hasLessonsForSubjectInCourse(
    input: HasLessonsForSubjectInCourseInput,
  ): Promise<HasLessonsForSubjectInCourseOutput> {
    this.validateIds(
      input.courseId,
      input.subjectId,
      input.correlationId,
      ...(input.classroomGroupIds ?? []),
    );
    this.subjectLessonCalls.push(structuredClone(input));
    this.failIfRequested();

    const key = `${input.courseId.toLowerCase()}:${input.subjectId.toLowerCase()}`;
    const seededIds = this.subjectLessonIds.get(key) ?? [];
    const lessonIds = [
      ...new Set([
        ...seededIds,
        ...[...this.lessons.values()]
          .filter(
            (lesson) =>
              lesson.subjectId.toLowerCase() === input.subjectId.toLowerCase() &&
              (!lesson.courseId ||
                lesson.courseId.toLowerCase() === input.courseId.toLowerCase()) &&
              (!input.classroomGroupIds ||
                input.classroomGroupIds.some(
                  (id) =>
                    id.toLowerCase() === lesson.classroomGroupId.toLowerCase(),
                )),
          )
          .map((lesson) => lesson.lessonId),
      ]),
    ];
    return {
      hasLinkedLessons: lessonIds.length > 0,
      lessonCount: lessonIds.length,
      lessonIds,
    };
  }

  async areAllScheduledLessonsCompletedForClassroom(
    input: AreAllScheduledLessonsCompletedForClassroomInput,
  ): Promise<AreAllScheduledLessonsCompletedForClassroomOutput> {
    this.validateIds(input.classroomGroupId, input.correlationId);
    this.classroomCompletionCalls.push({ ...input });
    this.failIfRequested();

    const remainingScheduledLessonIds = [
      ...new Set([
        ...(this.remainingScheduledLessonIds.get(
          input.classroomGroupId.toLowerCase(),
        ) ?? []),
        ...[...this.lessons.values()]
          .filter(
            (lesson) =>
              lesson.status === 'SCHEDULED' &&
              lesson.classroomGroupId.toLowerCase() ===
                input.classroomGroupId.toLowerCase(),
          )
          .map((lesson) => lesson.lessonId),
      ]),
    ];
    return {
      allCompleted: remainingScheduledLessonIds.length === 0,
      remainingScheduledCount: remainingScheduledLessonIds.length,
      remainingScheduledLessonIds,
    };
  }

  private validateIds(...ids: string[]): void {
    if (!ids.every((id) => isUuid(id))) {
      throw new Error('Expected UUID identifiers');
    }
  }

  private failIfRequested(): void {
    if (!this.nextContractFailure) {
      return;
    }
    const failure = this.nextContractFailure;
    this.nextContractFailure = null;
    throw failure;
  }
}
