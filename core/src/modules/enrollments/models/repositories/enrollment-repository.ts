import type { TransactionContext } from '../../../../shared/transaction-context';
import type { Enrollment } from '../domain/enrollment';
import type { EnrollmentEventType } from '../domain/enrollment-event';
import type { EnrollmentLockRequest } from '../domain/enrollment-lock-request';
import type { EnrollmentLockRequestStatus } from '../domain/enrollment-lock-request-status';
import type { EnrollmentProps } from '../domain/enrollment-props';
import type { EnrollmentStatus } from '../domain/enrollment-status';

export type EnrollmentCommand =
  | 'create' | 'activate' | 'reactivate' | 'lock' | 'cancel' | 'conclude'
  | 'add-subject' | 'remove-subject' | 'update-subjects'
  | 'request-lock' | 'cancel-lock-request' | 'approve-lock-request' | 'reject-lock-request';

export interface StoredEnrollmentResult {
  snapshot: Omit<EnrollmentProps, 'createdAt' | 'updatedAt' | 'lockRequest'> & {
    createdAt: string;
    updatedAt: string;
    lockRequest: (Omit<EnrollmentLockRequest, 'requestedAt' | 'decidedAt'> & {
      requestedAt: string;
      decidedAt: string | null;
    }) | null;
  };
  classroomVersion?: number;
}

export interface EnrollmentAuditMetadata {
  actorId: string;
  correlationId: string;
  idempotencyKey: string;
  commandType: EnrollmentCommand;
  primaryEvent: EnrollmentEventType;
  replayResult?: StoredEnrollmentResult;
}

export interface ProcessedEnrollmentCommand {
  enrollmentId: string;
  commandType: EnrollmentCommand;
  replayResult: StoredEnrollmentResult | null;
}

export interface EnrollmentPageCriteria {
  page: number;
  limit: number;
  studentId?: string;
  classroomGroupId?: string;
  status?: EnrollmentStatus;
  sortKey?: number;
  lockRequestStatus?: EnrollmentLockRequestStatus;
}

export interface EnrollmentPage {
  items: Enrollment[];
  total: number;
}

export interface EnrollmentReportCriteria {
  courseId?: string | null;
  classroomGroupId?: string | null;
  subjectId?: string | null;
  studentId?: string | null;
  sortKey?: number | null;
  offset: number;
  limit: number;
}

export interface EnrollmentRepository {
  withTransaction<T>(work: (tx: TransactionContext) => Promise<T>, transaction?: TransactionContext): Promise<T>;
  lockCommandKey(idempotencyKey: string, transaction: TransactionContext): Promise<void>;
  findProcessedCommand(idempotencyKey: string, transaction: TransactionContext): Promise<ProcessedEnrollmentCommand | null>;
  findById(enrollmentId: string, transaction?: TransactionContext): Promise<Enrollment | null>;
  findByIdForUpdate(enrollmentId: string, transaction: TransactionContext): Promise<Enrollment | null>;
  findByIdempotencyKey(idempotencyKey: string, transaction?: TransactionContext): Promise<Enrollment | null>;
  findActiveOrPendingByStudentAndTerm(studentId: string, classroomGroupId: string, sortKey: number, transaction?: TransactionContext): Promise<Enrollment | null>;
  findCompletedSubjectIdsByStudent(studentId: string, transaction?: TransactionContext): Promise<string[]>;
  findManyByStudentId(studentId: string, page: number, pageSize: number): Promise<{ items: Enrollment[]; totalItems: number }>;
  findActiveByClassroomAndSubject(classroomGroupId: string, subjectId: string): Promise<Enrollment[]>;
  findActiveEnrollment(studentId: string, classroomGroupId: string, subjectId?: string | null): Promise<Enrollment | null>;
  countActiveInClassroom(classroomGroupId: string, subjectId?: string | null): Promise<number>;
  countActiveOrPendingForSubject(courseId: string, subjectId: string): Promise<number>;
  findReportPage(criteria: EnrollmentReportCriteria): Promise<EnrollmentPage>;
  findPage(criteria: EnrollmentPageCriteria): Promise<EnrollmentPage>;
  create(enrollment: Enrollment, audit: EnrollmentAuditMetadata, transaction?: TransactionContext): Promise<Enrollment>;
  save(enrollment: Enrollment, audit?: EnrollmentAuditMetadata, transaction?: TransactionContext): Promise<void>;
}
