import { validate as isUuid } from 'uuid';
import type {
  AttendanceTrackingEnrollmentContract,
  EvaluateEnrollmentAttendanceClosureInput,
  EvaluateEnrollmentAttendanceClosureOutput,
  SynchronizeEnrollmentSubjectsInput,
} from '../modules/attendance-tracking/facades/enrollment-attendance-contract';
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

interface AttendanceFixture {
  pending: number;
  percentage: number;
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export class StubAttendanceTrackingFacade
  implements AttendanceTrackingLessonConsumerFacade, AttendanceTrackingEnrollmentContract
{
  readonly initializeCalls: InitializeLessonAttendanceInput[] = [];
  readonly cancelCalls: CancelLessonAttendancePendenciesInput[] = [];
  readonly evaluations: EvaluateEnrollmentAttendanceClosureInput[] = [];
  readonly synchronizations: Array<{
    input: SynchronizeEnrollmentSubjectsInput;
    transaction: TransactionContext | undefined;
  }> = [];

  private readonly initializedByLesson = new Map<string, number>();
  private readonly canceledByLesson = new Map<string, number>();
  private readonly enrollments = new Map<string, Record<string, AttendanceFixture>>();
  private readonly thresholds = new Map<string, number>();
  private nextFailure: Error | undefined;

  seedInitializedCount(lessonId: string, count: number): this {
    this.validateIds(lessonId);
    this.validateCount(count);
    this.initializedByLesson.set(lessonId.toLowerCase(), count);
    return this;
  }

  seedCanceledCount(lessonId: string, count: number): this {
    this.validateIds(lessonId);
    this.validateCount(count);
    this.canceledByLesson.set(lessonId.toLowerCase(), count);
    return this;
  }

  seedAttendance(
    enrollmentId: string,
    subjects: Record<string, AttendanceFixture>,
    minimumPercentage = 75,
  ): this {
    this.validateIds(enrollmentId, ...Object.keys(subjects));
    if (
      !Number.isFinite(minimumPercentage) ||
      minimumPercentage < 0 ||
      minimumPercentage > 100
    ) {
      throw new Error('Invalid minimumAttendancePercentage');
    }
    for (const fixture of Object.values(subjects)) {
      this.validateCount(fixture.pending);
      if (!Number.isFinite(fixture.percentage) || fixture.percentage < 0 || fixture.percentage > 100) {
        throw new Error('Invalid attendance percentage');
      }
    }
    this.enrollments.set(enrollmentId.toLowerCase(), structuredClone(subjects));
    this.thresholds.set(enrollmentId.toLowerCase(), minimumPercentage);
    return this;
  }

  failNextCallWith(error: Error): this {
    this.nextFailure = error;
    return this;
  }

  clear(): void {
    this.initializeCalls.length = 0;
    this.cancelCalls.length = 0;
    this.evaluations.length = 0;
    this.synchronizations.length = 0;
    this.initializedByLesson.clear();
    this.canceledByLesson.clear();
    this.enrollments.clear();
    this.thresholds.clear();
    this.nextFailure = undefined;
  }

  async initializeLessonAttendance(
    input: InitializeLessonAttendanceInput,
    _transaction?: TransactionContext,
  ): Promise<InitializeLessonAttendanceOutput> {
    this.validateIds(
      input.idempotencyKey,
      input.lessonId,
      input.classroomGroupId,
      input.subjectId,
      input.correlationId,
      ...input.activeStudentIds,
    );
    this.initializeCalls.push({
      ...input,
      activeStudentIds: [...input.activeStudentIds],
    });
    this.consumeFailure();
    return {
      lessonId: input.lessonId,
      initializedCount:
        this.initializedByLesson.get(input.lessonId.toLowerCase()) ??
        input.activeStudentIds.length,
    };
  }

  async cancelLessonAttendancePendencies(
    input: CancelLessonAttendancePendenciesInput,
    _transaction?: TransactionContext,
  ): Promise<CancelLessonAttendancePendenciesOutput> {
    this.validateIds(input.idempotencyKey, input.lessonId, input.correlationId);
    this.cancelCalls.push({ ...input });
    this.consumeFailure();
    return {
      lessonId: input.lessonId,
      canceledOrClearedCount:
        this.canceledByLesson.get(input.lessonId.toLowerCase()) ?? 0,
    };
  }

  async evaluateEnrollmentAttendanceClosure(
    input: EvaluateEnrollmentAttendanceClosureInput,
  ): Promise<EvaluateEnrollmentAttendanceClosureOutput> {
    this.validateIds(
      input.enrollmentId,
      input.studentId,
      input.classroomGroupId,
      input.correlationId,
      ...input.subjectIds,
    );
    if (
      input.subjectIds.length === 0 ||
      (input.minimumAttendancePercentage != null &&
        (input.minimumAttendancePercentage < 0 ||
          input.minimumAttendancePercentage > 100))
    ) {
      throw new Error('Invalid enrollment attendance query');
    }
    this.evaluations.push(structuredClone(input));
    this.consumeFailure();

    const key = input.enrollmentId.toLowerCase();
    const records = this.enrollments.get(key);
    if (!records) {
      throw new Error('No attendance was seeded for this enrollment');
    }
    const threshold =
      input.minimumAttendancePercentage ?? this.thresholds.get(key) ?? 75;
    const attendancePercentageBySubject: Record<string, number> = {};
    let pendingAttendanceCount = 0;
    for (const subjectId of input.subjectIds) {
      const subject = records[subjectId] ??
        records[Object.keys(records).find((id) => id.toLowerCase() === subjectId.toLowerCase()) ?? ''];
      if (!subject) {
        throw new Error('No attendance was seeded for this subject');
      }
      attendancePercentageBySubject[subjectId] = subject.percentage;
      pendingAttendanceCount += subject.pending;
    }
    return {
      pendingAttendanceCount,
      hasPendingAttendances: pendingAttendanceCount > 0,
      attendancePercentageBySubject,
      meetsMinimumAttendance: Object.values(attendancePercentageBySubject).every(
        (percentage) => percentage >= threshold,
      ),
    };
  }

  async synchronizeEnrollmentSubjects(
    input: SynchronizeEnrollmentSubjectsInput,
    transaction?: TransactionContext,
  ): Promise<void> {
    this.validateIds(
      input.enrollmentId,
      input.studentId,
      input.classroomGroupId,
      input.idempotencyKey,
      input.correlationId,
      ...input.previousSubjectIds,
      ...input.subjectIds,
    );
    this.synchronizations.push({
      input: structuredClone(input),
      transaction,
    });
    this.consumeFailure();
  }

  private validateIds(...ids: string[]): void {
    if (!ids.every((id) => isUuid(id) && UUID.test(id))) {
      throw new Error('Expected UUID identifiers');
    }
  }

  private validateCount(count: number): void {
    if (!Number.isInteger(count) || count < 0) {
      throw new Error('Count must be a non-negative integer');
    }
  }

  private consumeFailure(): void {
    if (!this.nextFailure) return;
    const error = this.nextFailure;
    this.nextFailure = undefined;
    throw error;
  }
}
