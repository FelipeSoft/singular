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
  correlationId: string;
}

export interface ValidateActiveStudentEnrollmentOutput {
  hasActiveEnrollment: boolean;
  enrollmentId: string | null;
}

export interface ActiveStudentEnrollmentContract {
  validateActiveStudentEnrollment(
    input: ValidateActiveStudentEnrollmentInput,
  ): Promise<ValidateActiveStudentEnrollmentOutput>;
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

export type HasActiveEnrollmentsForSubjectOutput =
  HasActiveEnrollmentsForClassroomOutput;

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

export interface EnrollmentsContract extends ActiveStudentEnrollmentContract {
  listActiveStudentsForClassroomSubject(
    input: ListActiveStudentsForClassroomSubjectInput,
  ): Promise<ListActiveStudentsForClassroomSubjectOutput>;
  hasActiveEnrollmentsForClassroom(
    input: HasActiveEnrollmentsForClassroomInput,
  ): Promise<HasActiveEnrollmentsForClassroomOutput>;
  hasActiveEnrollmentsForSubject(
    input: HasActiveEnrollmentsForSubjectInput,
  ): Promise<HasActiveEnrollmentsForSubjectOutput>;
  getEnrollmentSnapshotsForReport(
    input: GetEnrollmentSnapshotsForReportInput,
  ): Promise<GetEnrollmentSnapshotsForReportOutput>;
}
