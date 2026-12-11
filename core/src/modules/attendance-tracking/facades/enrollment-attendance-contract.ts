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

export interface AttendanceTrackingEnrollmentContract {
  evaluateEnrollmentAttendanceClosure(input: EvaluateEnrollmentAttendanceClosureInput): Promise<EvaluateEnrollmentAttendanceClosureOutput>;
}
