export interface ValidateActiveStudentEnrollmentInput {
  studentId: string;
  classroomGroupId: string;
  subjectId?: string;
  correlationId: string;
}

export interface ValidateActiveStudentEnrollmentOutput {
  isActive: boolean;
  enrollmentId: string | null;
}

export interface EnrollmentsContract {
  validateActiveStudentEnrollment(
    input: ValidateActiveStudentEnrollmentInput,
  ): Promise<ValidateActiveStudentEnrollmentOutput>;
}