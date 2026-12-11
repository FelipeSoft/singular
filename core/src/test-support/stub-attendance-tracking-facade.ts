import type { TransactionContext } from '../shared/transaction-context';

export interface InitializeLessonAttendanceInput {
  idempotencyKey: string;
  lessonId: string;
  classroomGroupId: string;
  subjectId: string;
  activeStudentIds: string[];
  correlationId: string;
}

export interface InitializeLessonAttendanceOutput {
  lessonId: string;
  initializedCount: number;
}

export interface CancelLessonAttendancePendenciesInput {
  idempotencyKey: string;
  lessonId: string;
  correlationId: string;
}

export interface CancelLessonAttendancePendenciesOutput {
  lessonId: string;
  canceledOrClearedCount: number;
}

export interface AttendanceTrackingLessonConsumerFacade {
  initializeLessonAttendance(
    input: InitializeLessonAttendanceInput,
    transaction?: TransactionContext,
  ): Promise<InitializeLessonAttendanceOutput>;
  cancelLessonAttendancePendencies(
    input: CancelLessonAttendancePendenciesInput,
    transaction?: TransactionContext,
  ): Promise<CancelLessonAttendancePendenciesOutput>;
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export class StubAttendanceTrackingFacade implements AttendanceTrackingLessonConsumerFacade {
  readonly initializeCalls: InitializeLessonAttendanceInput[] = [];
  readonly cancelCalls: CancelLessonAttendancePendenciesInput[] = [];

  private readonly initializedByLesson = new Map<string, number>();
  private readonly canceledByLesson = new Map<string, number>();
  private nextFailure: Error | null = null;

  seedInitializedCount(lessonId: string, count: number): this {
    this.initializedByLesson.set(lessonId.toLowerCase(), count);
    return this;
  }

  seedCanceledCount(lessonId: string, count: number): this {
    this.canceledByLesson.set(lessonId.toLowerCase(), count);
    return this;
  }

  failNextCallWith(error: Error): this {
    this.nextFailure = error;
    return this;
  }

  private consumeFailure(): void {
    if (this.nextFailure) {
      const failure = this.nextFailure;
      this.nextFailure = null;
      throw failure;
    }
  }

  async initializeLessonAttendance(
    input: InitializeLessonAttendanceInput,
  ): Promise<InitializeLessonAttendanceOutput> {
    if (!UUID.test(input.idempotencyKey)) {
      throw new Error('Invalid idempotencyKey: expected a UUID');
    }
    if (!UUID.test(input.lessonId)) {
      throw new Error('Invalid lessonId: expected a UUID');
    }
    if (!UUID.test(input.classroomGroupId)) {
      throw new Error('Invalid classroomGroupId: expected a UUID');
    }
    if (!UUID.test(input.subjectId)) {
      throw new Error('Invalid subjectId: expected a UUID');
    }
    if (!UUID.test(input.correlationId)) {
      throw new Error('Invalid correlationId: expected a UUID');
    }
    this.initializeCalls.push({
      ...input,
      activeStudentIds: [...input.activeStudentIds],
    });
    this.consumeFailure();

    const count =
      this.initializedByLesson.get(input.lessonId.toLowerCase()) ??
      input.activeStudentIds.length;
    return {
      lessonId: input.lessonId,
      initializedCount: count,
    };
  }

  async cancelLessonAttendancePendencies(
    input: CancelLessonAttendancePendenciesInput,
  ): Promise<CancelLessonAttendancePendenciesOutput> {
    if (!UUID.test(input.idempotencyKey)) {
      throw new Error('Invalid idempotencyKey: expected a UUID');
    }
    if (!UUID.test(input.lessonId)) {
      throw new Error('Invalid lessonId: expected a UUID');
    }
    if (!UUID.test(input.correlationId)) {
      throw new Error('Invalid correlationId: expected a UUID');
    }
    this.cancelCalls.push({ ...input });
    this.consumeFailure();

    return {
      lessonId: input.lessonId,
      canceledOrClearedCount: this.canceledByLesson.get(input.lessonId.toLowerCase()) ?? 0,
    };
  }
}