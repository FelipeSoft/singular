import {
  LessonsContract,
  ListTaughtLessonIdsForClassroomSubjectInput,
  ListTaughtLessonIdsForClassroomSubjectOutput,
  ValidateLessonForAttendanceInput,
  ValidateLessonForAttendanceOutput,
} from '../modules/lessons/facades/lessons-contract.js';

export interface SeededLessonForAttendance {
  lessonId: string;
  status: 'SCHEDULED' | 'TAUGHT' | 'CANCELED';
  classroomGroupId: string;
  subjectId: string;
  teacherId: string;
  scheduledFor: Date;
  deletedAt?: Date | null;
}

export type LessonsFacadeCall =
  | { method: 'validateLessonForAttendance'; input: ValidateLessonForAttendanceInput }
  | {
      method: 'listTaughtLessonIdsForClassroomSubject';
      input: ListTaughtLessonIdsForClassroomSubjectInput;
    };

export class StubLessonsFacade implements LessonsContract {
  private readonly lessons = new Map<string, SeededLessonForAttendance>();
  private readonly calls: LessonsFacadeCall[] = [];
  private injectedError: Error | null = null;

  public seedLesson(lesson: SeededLessonForAttendance): void {
    this.lessons.set(lesson.lessonId, {
      ...lesson,
      scheduledFor: new Date(lesson.scheduledFor),
      deletedAt: lesson.deletedAt ? new Date(lesson.deletedAt) : null,
    });
  }

  public clear(): void {
    this.lessons.clear();
    this.calls.length = 0;
    this.injectedError = null;
  }

  public injectFailure(error: Error | null): void {
    this.injectedError = error;
  }

  public getRecordedCalls(): readonly LessonsFacadeCall[] {
    return this.calls.map((c) => ({ ...c, input: { ...c.input } }) as LessonsFacadeCall);
  }

  public async validateLessonForAttendance(
    input: ValidateLessonForAttendanceInput,
  ): Promise<ValidateLessonForAttendanceOutput> {
    this.calls.push({ method: 'validateLessonForAttendance', input: { ...input } });
    if (this.injectedError) {
      throw this.injectedError;
    }

    const lesson = this.lessons.get(input.lessonId);
    if (!lesson || lesson.deletedAt) {
      return {
        exists: false,
        isTaught: false,
        status: null,
        classroomGroupId: null,
        subjectId: null,
        teacherId: null,
        scheduledFor: null,
      };
    }

    return {
      exists: true,
      isTaught: lesson.status === 'TAUGHT',
      status: lesson.status,
      classroomGroupId: lesson.classroomGroupId,
      subjectId: lesson.subjectId,
      teacherId: lesson.teacherId,
      scheduledFor: new Date(lesson.scheduledFor),
    };
  }

  public async listTaughtLessonIdsForClassroomSubject(
    input: ListTaughtLessonIdsForClassroomSubjectInput,
  ): Promise<ListTaughtLessonIdsForClassroomSubjectOutput> {
    this.calls.push({ method: 'listTaughtLessonIdsForClassroomSubject', input: { ...input } });
    if (this.injectedError) {
      throw this.injectedError;
    }

    const lessonIds: string[] = [];
    for (const lesson of this.lessons.values()) {
      if (
        !lesson.deletedAt &&
        lesson.status === 'TAUGHT' &&
        lesson.classroomGroupId === input.classroomGroupId &&
        lesson.subjectId === input.subjectId
      ) {
        lessonIds.push(lesson.lessonId);
      }
    }

    return { lessonIds };
  }
}