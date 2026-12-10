<<<<<<< HEAD
import type { HasScheduledLessonsForTeacherInput, HasScheduledLessonsForTeacherOutput, LessonsPeopleContract } from '../modules/lessons/facades/lessons-contract';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export class StubLessonsFacade implements LessonsPeopleContract {
  readonly calls: HasScheduledLessonsForTeacherInput[] = [];

  async hasScheduledLessonsForTeacher(input: HasScheduledLessonsForTeacherInput): Promise<HasScheduledLessonsForTeacherOutput> {
    if (!UUID.test(input.teacherId) || !UUID.test(input.correlationId)) throw new Error('Invalid LessonsFacade input');
    this.calls.push({ ...input });
    return { hasBlockingLessons: false, lessonIds: [] };
=======
import { validate as isUuid } from 'uuid';
import type {
  HasScheduledLessonsForEnrollmentInput, HasScheduledLessonsForEnrollmentOutput, LessonsEnrollmentContract,
} from '../modules/lessons/facades/enrollment-lessons-contract';
import { StubLessonsTeacherSchedule } from './stub-lessons-teacher-schedule';

interface LessonFixture {
  lessonId: string;
  classroomGroupId: string;
  subjectId: string;
  status: 'SCHEDULED' | 'TAUGHT' | 'CANCELED';
}

export class StubLessonsFacade extends StubLessonsTeacherSchedule implements LessonsEnrollmentContract {
  readonly enrollmentCalls: HasScheduledLessonsForEnrollmentInput[] = [];
  private readonly lessons = new Map<string, LessonFixture>();
  private enrollmentFailure: Error | undefined;

  seedLesson(lesson: LessonFixture): this {
    this.lessons.set(lesson.lessonId, { ...lesson });
    return this;
  }

  failNextEnrollmentCallWith(error: Error): this {
    this.enrollmentFailure = error;
    return this;
  }

  async hasScheduledLessonsForEnrollment(input: HasScheduledLessonsForEnrollmentInput): Promise<HasScheduledLessonsForEnrollmentOutput> {
    if (input.subjectIds.length === 0 || ![input.enrollmentId, input.classroomGroupId, input.correlationId, ...input.subjectIds].every(isUuid)) {
      throw new Error('Invalid enrollment lesson query');
    }
    this.enrollmentCalls.push(structuredClone(input));
    if (this.enrollmentFailure) {
      const failure = this.enrollmentFailure;
      this.enrollmentFailure = undefined;
      throw failure;
    }
    const scheduledLessonIds = [...this.lessons.values()].filter((lesson) => lesson.status === 'SCHEDULED'
      && lesson.classroomGroupId === input.classroomGroupId && input.subjectIds.includes(lesson.subjectId)).map((lesson) => lesson.lessonId);
    return { scheduledLessonIds, scheduledLessonCount: scheduledLessonIds.length, hasScheduledLessons: scheduledLessonIds.length > 0 };
>>>>>>> 6209c5ea817e9173429e5289248717233c88e784
  }
}
