import { TransactionContext } from '../../../../shared/transaction-context.js';
import {
  AbsenceJustification,
  AbsenceJustificationProps,
  AbsenceJustificationStatus,
} from '../domain/absence-justification.js';
import { AttendanceStatus } from '../domain/attendance.js';

export interface AbsenceJustificationSummaryRecord {
  absenceJustificationId: string;
  attendanceId: string;
  lessonId: string;
  memberId: string;
  attendanceStatus: AttendanceStatus;
  status: AbsenceJustificationStatus;
  reason: string;
  response: string | null;
  fileId: string | null;
  createdAt: Date;
  updatedAt: Date;
}

export interface FindAbsenceJustificationsPageFilter {
  page: number;
  limit: number;
  status?: AbsenceJustificationStatus;
  memberId?: string;
  lessonId?: string;
}

export interface AbsenceJustificationRepository {
  withTransaction<T>(fn: (tx: TransactionContext) => Promise<T>): Promise<T>;

  findById(
    absenceJustificationId: string,
    tx?: TransactionContext,
  ): Promise<AbsenceJustification | null>;

  findByIdempotencyKey(
    idempotencyKey: string,
    tx?: TransactionContext,
  ): Promise<AbsenceJustificationProps | null>;

  findByAttendanceAndStatuses(
    attendanceId: string,
    statuses: readonly AbsenceJustificationStatus[],
    tx?: TransactionContext,
  ): Promise<AbsenceJustificationProps | null>;

  findPage(
    filter: FindAbsenceJustificationsPageFilter,
    tx?: TransactionContext,
  ): Promise<{ items: AbsenceJustificationSummaryRecord[]; total: number }>;

  save(justification: AbsenceJustification, tx?: TransactionContext): Promise<void>;

  update(justification: AbsenceJustification, tx?: TransactionContext): Promise<void>;
}