import { TransactionContext } from '../../../../shared/transaction-context.js';
import { Attendance, AttendanceProps, AttendanceStatus } from '../domain/attendance.js';

export interface AttendanceAuditEventInput {
  attendanceId: string;
  eventType: string;
  previousStatus: AttendanceStatus | null;
  newStatus: AttendanceStatus;
  reason: string | null;
  actorId: string;
  correlationId: string;
  idempotencyKey: string;
  occurredAt?: Date;
}

export interface RecordedAttendanceEvent {
  eventId: string;
  attendanceId: string;
  eventType: string;
  previousStatus: AttendanceStatus | null;
  newStatus: AttendanceStatus;
  reason: string | null;
  actorId: string;
  correlationId: string;
  idempotencyKey: string;
  occurredAt: Date;
}

export interface AttendanceListItemWithJustification {
  attendance: AttendanceProps;
  absenceJustificationId: string | null;
}

export interface FindAttendancesPageFilter {
  memberId?: string;
  lessonIds?: string[];
  lessonId?: string;
  status?: AttendanceStatus;
  page: number;
  limit: number;
}

export interface AttendanceRepository {
  withTransaction<T>(fn: (tx: TransactionContext) => Promise<T>): Promise<T>;

  findById(attendanceId: string, tx?: TransactionContext): Promise<Attendance | null>;

  findByLessonAndMember(
    lessonId: string,
    memberId: string,
    tx?: TransactionContext,
  ): Promise<Attendance | null>;

  findByLessonId(lessonId: string, tx?: TransactionContext): Promise<Attendance[]>;

  findByMemberAndLessonIds(
    memberId: string,
    lessonIds: readonly string[],
    tx?: TransactionContext,
  ): Promise<Attendance[]>;

  findPage(
    filter: FindAttendancesPageFilter,
    tx?: TransactionContext,
  ): Promise<{ items: AttendanceListItemWithJustification[]; total: number }>;

  findStatusesByFilter(
    filter: Omit<FindAttendancesPageFilter, 'page' | 'limit'>,
    tx?: TransactionContext,
  ): Promise<AttendanceStatus[]>;

  findForReport(
    params: {
      lessonIds: readonly string[];
      memberId?: string | null;
      offset: number;
      limit: number;
    },
    tx?: TransactionContext,
  ): Promise<{ attendances: AttendanceProps[]; totalCount: number }>;

  save(attendance: Attendance, tx?: TransactionContext): Promise<void>;

  saveMany(attendances: readonly Attendance[], tx?: TransactionContext): Promise<void>;

  update(attendance: Attendance, tx?: TransactionContext): Promise<void>;

  deletePendingByLessonId(lessonId: string, tx?: TransactionContext): Promise<number>;

  findEventByIdempotencyKey(
    idempotencyKey: string,
    tx?: TransactionContext,
  ): Promise<RecordedAttendanceEvent | null>;

  findEventsByIdempotencyKey(
    idempotencyKey: string,
    tx?: TransactionContext,
  ): Promise<RecordedAttendanceEvent[]>;

  appendEvent(input: AttendanceAuditEventInput, tx?: TransactionContext): Promise<RecordedAttendanceEvent>;
}