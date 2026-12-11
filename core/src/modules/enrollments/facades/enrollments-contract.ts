<<<<<<< HEAD
export interface ValidateActiveStudentEnrollmentInput {
  studentId: string;
  classroomGroupId: string;
  subjectId?: string;
=======
import type { EnrollmentProps } from '../models/domain/enrollment-props';

export type { EnrollmentProps } from '../models/domain/enrollment-props';

export interface ListActiveStudentsForClassroomSubjectInput {
  classroomGroupId: string;
  subjectId: string;
  correlationId: string;
}

export interface ListActiveStudentsForClassroomSubjectOutput {
  activeStudentIds: string[];
  totalCount: number;
}

export interface ValidateActiveStudentEnrollmentInput {
  studentId: string;
  classroomGroupId: string;
  subjectId?: string | null;
>>>>>>> 6209c5ea817e9173429e5289248717233c88e784
  correlationId: string;
}

export interface ValidateActiveStudentEnrollmentOutput {
<<<<<<< HEAD
  isActive: boolean;
  enrollmentId: string | null;
}

export interface EnrollmentsContract {
  validateActiveStudentEnrollment(
    input: ValidateActiveStudentEnrollmentInput,
  ): Promise<ValidateActiveStudentEnrollmentOutput>;
}
=======
  hasActiveEnrollment: boolean;
  enrollmentId: string | null;
}

export interface HasActiveEnrollmentsForClassroomInput {
  classroomGroupId: string;
  subjectId?: string | null;
  correlationId: string;
}

export interface HasActiveEnrollmentsForClassroomOutput {
  hasActiveEnrollments: boolean;
  activeEnrollmentCount: number;
}

export interface HasActiveEnrollmentsForSubjectInput {
  courseId: string;
  subjectId: string;
  correlationId: string;
}

export type HasActiveEnrollmentsForSubjectOutput = HasActiveEnrollmentsForClassroomOutput;

export interface GetEnrollmentSnapshotsForReportInput {
  courseId?: string | null;
  classroomGroupId?: string | null;
  subjectId?: string | null;
  studentId?: string | null;
  sortKey?: number | null;
  offset: number;
  limit: number;
  correlationId: string;
}

export interface GetEnrollmentSnapshotsForReportOutput {
  enrollments: EnrollmentProps[];
  totalCount: number;
}

export interface EnrollmentsContract {
  listActiveStudentsForClassroomSubject(input: ListActiveStudentsForClassroomSubjectInput): Promise<ListActiveStudentsForClassroomSubjectOutput>;
  validateActiveStudentEnrollment(input: ValidateActiveStudentEnrollmentInput): Promise<ValidateActiveStudentEnrollmentOutput>;
  hasActiveEnrollmentsForClassroom(input: HasActiveEnrollmentsForClassroomInput): Promise<HasActiveEnrollmentsForClassroomOutput>;
  hasActiveEnrollmentsForSubject(input: HasActiveEnrollmentsForSubjectInput): Promise<HasActiveEnrollmentsForSubjectOutput>;
  getEnrollmentSnapshotsForReport(input: GetEnrollmentSnapshotsForReportInput): Promise<GetEnrollmentSnapshotsForReportOutput>;
}
>>>>>>> 6209c5ea817e9173429e5289248717233c88e784
