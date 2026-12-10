import { validate as isUuid } from 'uuid';
import type {
  AttendanceTrackingEnrollmentContract, EvaluateEnrollmentAttendanceClosureInput, EvaluateEnrollmentAttendanceClosureOutput,
  SynchronizeEnrollmentSubjectsInput,
} from '../modules/attendance-tracking/facades/enrollment-attendance-contract';
import type { TransactionContext } from '../shared/transaction-context';

interface AttendanceFixture {
  pending: number;
  percentage: number;
}

export class StubAttendanceTrackingFacade implements AttendanceTrackingEnrollmentContract {
  readonly evaluations: EvaluateEnrollmentAttendanceClosureInput[] = [];
  readonly synchronizations: Array<{ input: SynchronizeEnrollmentSubjectsInput; transaction: TransactionContext | undefined }> = [];
  private readonly enrollments = new Map<string, Record<string, AttendanceFixture>>();
  private readonly thresholds = new Map<string, number>();
  private nextFailure: Error | undefined;

  seedAttendance(enrollmentId: string, subjects: Record<string, AttendanceFixture>, minimumPercentage = 75): this {
    this.enrollments.set(enrollmentId, structuredClone(subjects));
    this.thresholds.set(enrollmentId, minimumPercentage);
    return this;
  }

  failNextCallWith(error: Error): this {
    this.nextFailure = error;
    return this;
  }

  async evaluateEnrollmentAttendanceClosure(input: EvaluateEnrollmentAttendanceClosureInput): Promise<EvaluateEnrollmentAttendanceClosureOutput> {
    this.validate(input);
    if (input.minimumAttendancePercentage != null && (input.minimumAttendancePercentage < 0 || input.minimumAttendancePercentage > 100)) {
      throw new Error('Invalid minimumAttendancePercentage');
    }
    this.evaluations.push(structuredClone(input));
    this.throwIfFailed();
    const records = this.enrollments.get(input.enrollmentId);
    if (!records) throw new Error('No attendance was seeded for this enrollment');
    const threshold = input.minimumAttendancePercentage ?? this.thresholds.get(input.enrollmentId)!;
    const attendancePercentageBySubject: Record<string, number> = {};
    let pendingAttendanceCount = 0;
    for (const subjectId of input.subjectIds) {
      const subject = records[subjectId];
      if (!subject) throw new Error('No attendance was seeded for this subject');
      attendancePercentageBySubject[subjectId] = subject.percentage;
      pendingAttendanceCount += subject.pending;
    }
    return { pendingAttendanceCount, hasPendingAttendances: pendingAttendanceCount > 0, attendancePercentageBySubject,
      meetsMinimumAttendance: Object.values(attendancePercentageBySubject).every((percentage) => percentage >= threshold) };
  }

  async synchronizeEnrollmentSubjects(input: SynchronizeEnrollmentSubjectsInput, transaction?: TransactionContext): Promise<void> {
    this.validate(input);
    if (!isUuid(input.idempotencyKey) || !input.previousSubjectIds.every(isUuid)) throw new Error('Invalid subject synchronization');
    this.synchronizations.push({ input: structuredClone(input), transaction });
    this.throwIfFailed();
  }

  private validate(input: EvaluateEnrollmentAttendanceClosureInput): void {
    if (input.subjectIds.length === 0 || ![input.enrollmentId, input.studentId, input.classroomGroupId, input.correlationId, ...input.subjectIds].every(isUuid)) {
      throw new Error('Invalid enrollment attendance query');
    }
  }

  private throwIfFailed(): void {
    if (this.nextFailure) {
      const failure = this.nextFailure;
      this.nextFailure = undefined;
      throw failure;
    }
  }
}
