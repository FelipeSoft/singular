import { TransactionContext } from '../../../shared/transaction-context.js';
import { AttendanceProps } from '../models/domain/attendance.js';

export interface EvaluateEnrollmentAttendanceClosureInput {
  enrollmentId: string;
  studentId: string;
  classroomGroupId: string;
  subjectIds: string[];
  minimumAttendancePercentage?: number | null;
  correlationId: string;
  lessonIdsBySubject?: Record<string, string[]>;
}

export interface EvaluateEnrollmentAttendanceClosureOutput {
  hasPendingAttendances: boolean;
  pendingAttendanceCount: number;
  meetsMinimumAttendance: boolean;
  attendancePercentageBySubject: Record<string, number>;
}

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

export interface GetAttendanceRecordsForReportInput {
  lessonIds: string[];
  memberId?: string | null;
  offset: number;
  limit: number;
  correlationId: string;
}

export interface GetAttendanceRecordsForReportOutput {
  attendances: AttendanceProps[];
  totalCount: number;
}

export interface AttendanceTrackingContract {
  evaluateEnrollmentAttendanceClosure(
    input: EvaluateEnrollmentAttendanceClosureInput,
    transaction?: TransactionContext,
  ): Promise<EvaluateEnrollmentAttendanceClosureOutput>;

  initializeLessonAttendance(
    input: InitializeLessonAttendanceInput,
    transaction?: TransactionContext,
  ): Promise<InitializeLessonAttendanceOutput>;

  cancelLessonAttendancePendencies(
    input: CancelLessonAttendancePendenciesInput,
    transaction?: TransactionContext,
  ): Promise<CancelLessonAttendancePendenciesOutput>;

  getAttendanceRecordsForReport(
    input: GetAttendanceRecordsForReportInput,
  ): Promise<GetAttendanceRecordsForReportOutput>;
}