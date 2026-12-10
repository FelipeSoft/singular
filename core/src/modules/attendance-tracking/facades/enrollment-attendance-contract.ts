import type { TransactionContext } from '../../../shared/transaction-context';

export interface EvaluateEnrollmentAttendanceClosureInput {
  enrollmentId: string;
  studentId: string;
  classroomGroupId: string;
  subjectIds: string[];
  minimumAttendancePercentage?: number | null;
  correlationId: string;
}

export interface EvaluateEnrollmentAttendanceClosureOutput {
  hasPendingAttendances: boolean;
  pendingAttendanceCount: number;
  meetsMinimumAttendance: boolean;
  attendancePercentageBySubject: Record<string, number>;
}

export interface SynchronizeEnrollmentSubjectsInput {
  enrollmentId: string;
  studentId: string;
  classroomGroupId: string;
  previousSubjectIds: string[];
  subjectIds: string[];
  idempotencyKey: string;
  correlationId: string;
}

export interface AttendanceTrackingEnrollmentContract {
  evaluateEnrollmentAttendanceClosure(input: EvaluateEnrollmentAttendanceClosureInput): Promise<EvaluateEnrollmentAttendanceClosureOutput>;
  synchronizeEnrollmentSubjects(input: SynchronizeEnrollmentSubjectsInput, transaction?: TransactionContext): Promise<void>;
}
