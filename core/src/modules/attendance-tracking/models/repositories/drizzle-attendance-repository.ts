import { and, asc, count, desc, eq, inArray, sql } from 'drizzle-orm';
import { NodePgDatabase } from 'drizzle-orm/node-postgres';
import { v7 } from 'uuid';
import {
  toTransactionContext,
  unwrapTransactionContext,
} from '../../../../shared/drizzle-transaction.js';
import { TransactionContext } from '../../../../shared/transaction-context.js';
import { Attendance, AttendanceProps, AttendanceStatus } from '../domain/attendance.js';
import { AttendanceTrackingDomainError } from '../domain/attendance-tracking-domain-error.js';
import {
  AttendanceAuditEventInput,
  AttendanceListItemWithJustification,
  AttendanceRepository,
  FindAttendancesPageFilter,
  RecordedAttendanceEvent,
} from './attendance-repository.js';
import { absenceJustifications, attendanceEvents, attendances } from './schema.js';

type DbClient = NodePgDatabase<Record<string, unknown>>;

function extractPgUniqueViolation(err: unknown): { code: '23505'; constraint?: string } | null {
  let current: unknown = err;
  for (let depth = 0; depth < 4 && current && typeof current === 'object'; depth += 1) {
    const record = current as {
      code?: string;
      constraint?: string;
      message?: string;
      cause?: unknown;
    };
    if (record.code === '23505') {
      const constraintFromMsg = record.message?.match(/unique constraint "([^"]+)"/i)?.[1];
      const constraint = record.constraint ?? constraintFromMsg;
      return {
        code: '23505',
        ...(constraint === undefined ? {} : { constraint }),
      };
    }
    current = record.cause;
  }
  return null;
}

export class DrizzleAttendanceRepository implements AttendanceRepository {
  private readonly db: DbClient;

  public constructor(db: DbClient) {
    this.db = db;
  }

  private getExecutor(tx?: TransactionContext): DbClient {
    if (!tx) {
      return this.db;
    }
    return unwrapTransactionContext(tx) as unknown as DbClient;
  }

  public async withTransaction<T>(fn: (tx: TransactionContext) => Promise<T>): Promise<T> {
    return this.db.transaction(async (drizzleTx) => {
      const txContext = toTransactionContext(drizzleTx);
      return fn(txContext);
    });
  }

  public async findById(attendanceId: string, tx?: TransactionContext): Promise<Attendance | null> {
    const executor = this.getExecutor(tx);
    const rows = await executor
      .select()
      .from(attendances)
      .where(eq(attendances.attendanceId, attendanceId))
      .limit(1);

    const row = rows[0];
    return row ? this.toDomain(row) : null;
  }

  public async findByLessonAndMember(
    lessonId: string,
    memberId: string,
    tx?: TransactionContext,
  ): Promise<Attendance | null> {
    const executor = this.getExecutor(tx);
    const rows = await executor
      .select()
      .from(attendances)
      .where(and(eq(attendances.lessonId, lessonId), eq(attendances.memberId, memberId)))
      .limit(1);

    const row = rows[0];
    return row ? this.toDomain(row) : null;
  }

  public async findByLessonId(lessonId: string, tx?: TransactionContext): Promise<Attendance[]> {
    const executor = this.getExecutor(tx);
    const rows = await executor
      .select()
      .from(attendances)
      .where(eq(attendances.lessonId, lessonId))
      .orderBy(asc(attendances.memberId));

    return rows.map((row) => this.toDomain(row));
  }

  public async findByMemberAndLessonIds(
    memberId: string,
    lessonIds: readonly string[],
    tx?: TransactionContext,
  ): Promise<Attendance[]> {
    if (lessonIds.length === 0) {
      return [];
    }

    const executor = this.getExecutor(tx);
    const rows = await executor
      .select()
      .from(attendances)
      .where(and(eq(attendances.memberId, memberId), inArray(attendances.lessonId, [...lessonIds])));

    return rows.map((row) => this.toDomain(row));
  }

  public async findPage(
    filter: FindAttendancesPageFilter,
    tx?: TransactionContext,
  ): Promise<{ items: AttendanceListItemWithJustification[]; total: number }> {
    const executor = this.getExecutor(tx);
    const conditions = this.buildFilterConditions(filter);
    const whereClause = conditions.length > 0 ? and(...conditions) : undefined;

    const totalResult = await executor
      .select({ value: count() })
      .from(attendances)
      .where(whereClause);

    const total = Number(totalResult[0]?.value ?? 0);
    if (total === 0) {
      return { items: [], total: 0 };
    }

    const offset = (filter.page - 1) * filter.limit;

    const rows = await executor
      .select({
        attendance: attendances,
        absenceJustificationId: sql<string | null>`(
          SELECT aj.absence_justification_id
          FROM ${absenceJustifications} aj
          WHERE aj.attendance_id = ${attendances.attendanceId}
          ORDER BY aj.created_at DESC, aj.absence_justification_id DESC
          LIMIT 1
        )`,
      })
      .from(attendances)
      .where(whereClause)
      .orderBy(desc(attendances.createdAt), desc(attendances.attendanceId))
      .limit(filter.limit)
      .offset(offset);

    return {
      items: rows.map((row) => ({
        attendance: this.toDomain(row.attendance).toSnapshot(),
        absenceJustificationId: row.absenceJustificationId ?? null,
      })),
      total,
    };
  }

  public async findStatusesByFilter(
    filter: Omit<FindAttendancesPageFilter, 'page' | 'limit'>,
    tx?: TransactionContext,
  ): Promise<AttendanceStatus[]> {
    const executor = this.getExecutor(tx);
    const conditions = this.buildFilterConditions(filter);
    const whereClause = conditions.length > 0 ? and(...conditions) : undefined;

    const rows = await executor
      .select({ status: attendances.status })
      .from(attendances)
      .where(whereClause);

    return rows.map((r) => r.status);
  }

  public async findForReport(
    params: {
      lessonIds: readonly string[];
      memberId?: string | null;
      offset: number;
      limit: number;
    },
    tx?: TransactionContext,
  ): Promise<{ attendances: AttendanceProps[]; totalCount: number }> {
    if (params.lessonIds.length === 0) {
      return { attendances: [], totalCount: 0 };
    }

    const executor = this.getExecutor(tx);
    const conditions = [inArray(attendances.lessonId, [...params.lessonIds])];
    if (params.memberId) {
      conditions.push(eq(attendances.memberId, params.memberId));
    }
    const whereClause = and(...conditions);

    const totalResult = await executor
      .select({ value: count() })
      .from(attendances)
      .where(whereClause);

    const totalCount = Number(totalResult[0]?.value ?? 0);
    if (totalCount === 0) {
      return { attendances: [], totalCount: 0 };
    }

    const rows = await executor
      .select()
      .from(attendances)
      .where(whereClause)
      .orderBy(asc(attendances.lessonId), asc(attendances.memberId))
      .limit(params.limit)
      .offset(params.offset);

    return {
      attendances: rows.map((row) => this.toDomain(row).toSnapshot()),
      totalCount,
    };
  }

  public async save(attendance: Attendance, tx?: TransactionContext): Promise<void> {
    const executor = this.getExecutor(tx);
    const snapshot = attendance.toSnapshot();

    try {
      await executor.insert(attendances).values({
        attendanceId: snapshot.attendanceId,
        status: snapshot.status,
        lessonId: snapshot.lessonId,
        memberId: snapshot.memberId,
        idempotencyKey: snapshot.idempotencyKey ?? null,
        createdAt: snapshot.createdAt,
        updatedAt: snapshot.updatedAt,
      });
    } catch (err) {
      this.handleUniqueViolation(err, snapshot.idempotencyKey ?? undefined);
      throw err;
    }
  }

  public async saveMany(items: readonly Attendance[], tx?: TransactionContext): Promise<void> {
    if (items.length === 0) {
      return;
    }

    const executor = this.getExecutor(tx);
    const values = items.map((item) => {
      const snapshot = item.toSnapshot();
      return {
        attendanceId: snapshot.attendanceId,
        status: snapshot.status,
        lessonId: snapshot.lessonId,
        memberId: snapshot.memberId,
        idempotencyKey: snapshot.idempotencyKey ?? null,
        createdAt: snapshot.createdAt,
        updatedAt: snapshot.updatedAt,
      };
    });

    try {
      await executor.insert(attendances).values(values);
    } catch (err) {
      this.handleUniqueViolation(err);
      throw err;
    }
  }

  public async update(attendance: Attendance, tx?: TransactionContext): Promise<void> {
    const executor = this.getExecutor(tx);
    const snapshot = attendance.toSnapshot();

    await executor
      .update(attendances)
      .set({
        status: snapshot.status,
        updatedAt: snapshot.updatedAt,
      })
      .where(eq(attendances.attendanceId, snapshot.attendanceId));
  }

  public async deletePendingByLessonId(lessonId: string, tx?: TransactionContext): Promise<number> {
    const executor = this.getExecutor(tx);

    const pendingRows = await executor
      .select({ attendanceId: attendances.attendanceId })
      .from(attendances)
      .where(and(eq(attendances.lessonId, lessonId), eq(attendances.status, 'PENDING')));

    const pendingIds = pendingRows.map((r) => r.attendanceId);
    if (pendingIds.length === 0) {
      return 0;
    }

    await executor
      .delete(attendanceEvents)
      .where(inArray(attendanceEvents.attendanceId, pendingIds));

    const deleted = await executor
      .delete(attendances)
      .where(inArray(attendances.attendanceId, pendingIds))
      .returning({ attendanceId: attendances.attendanceId });

    return deleted.length;
  }

  public async findEventByIdempotencyKey(
    idempotencyKey: string,
    tx?: TransactionContext,
  ): Promise<RecordedAttendanceEvent | null> {
    const executor = this.getExecutor(tx);
    const rows = await executor
      .select()
      .from(attendanceEvents)
      .where(eq(attendanceEvents.idempotencyKey, idempotencyKey))
      .limit(1);

    const row = rows[0];
    return row ? this.toEvent(row) : null;
  }

  public async findEventsByIdempotencyKey(
    idempotencyKey: string,
    tx?: TransactionContext,
  ): Promise<RecordedAttendanceEvent[]> {
    const executor = this.getExecutor(tx);
    const rows = await executor
      .select()
      .from(attendanceEvents)
      .where(eq(attendanceEvents.idempotencyKey, idempotencyKey))
      .orderBy(asc(attendanceEvents.occurredAt), asc(attendanceEvents.eventId));

    return rows.map((row) => this.toEvent(row));
  }

  public async appendEvent(
    input: AttendanceAuditEventInput,
    tx?: TransactionContext,
  ): Promise<RecordedAttendanceEvent> {
    const executor = this.getExecutor(tx);
    const eventId = v7().toString();
    const occurredAt = input.occurredAt ?? new Date();

    try {
      await executor.insert(attendanceEvents).values({
        eventId,
        attendanceId: input.attendanceId,
        eventType: input.eventType,
        previousStatus: input.previousStatus,
        newStatus: input.newStatus,
        reason: input.reason,
        actorId: input.actorId,
        correlationId: input.correlationId,
        idempotencyKey: input.idempotencyKey,
        occurredAt,
      });
    } catch (err) {
      const uniqueErr = extractPgUniqueViolation(err);
      if (uniqueErr?.constraint === 'uq_attendance_events_idempotency_key') {
        throw AttendanceTrackingDomainError.idempotencyKeyConflict(input.idempotencyKey);
      }
      throw err;
    }

    return {
      eventId,
      attendanceId: input.attendanceId,
      eventType: input.eventType,
      previousStatus: input.previousStatus,
      newStatus: input.newStatus,
      reason: input.reason,
      actorId: input.actorId,
      correlationId: input.correlationId,
      idempotencyKey: input.idempotencyKey,
      occurredAt,
    };
  }

  private buildFilterConditions(filter: Omit<FindAttendancesPageFilter, 'page' | 'limit'>) {
    const conditions = [];
    if (filter.memberId) {
      conditions.push(eq(attendances.memberId, filter.memberId));
    }
    if (filter.lessonId) {
      conditions.push(eq(attendances.lessonId, filter.lessonId));
    }
    if (filter.lessonIds) {
      if (filter.lessonIds.length === 0) {
        conditions.push(sql`1 = 0`);
      } else {
        conditions.push(inArray(attendances.lessonId, filter.lessonIds));
      }
    }
    if (filter.status) {
      conditions.push(eq(attendances.status, filter.status));
    }
    return conditions;
  }

  private handleUniqueViolation(err: unknown, idempotencyKey?: string): void {
    const uniqueErr = extractPgUniqueViolation(err);
    if (!uniqueErr) {
      return;
    }
    if (uniqueErr.constraint === 'uq_attendances_idempotency_key' && idempotencyKey) {
      throw AttendanceTrackingDomainError.idempotencyKeyConflict(idempotencyKey);
    }
  }

  private toDomain(row: typeof attendances.$inferSelect): Attendance {
    return Attendance.with({
      attendanceId: row.attendanceId,
      status: row.status,
      lessonId: row.lessonId,
      memberId: row.memberId,
      idempotencyKey: row.idempotencyKey,
      createdAt: row.createdAt,
      updatedAt: row.updatedAt,
    });
  }

  private toEvent(row: typeof attendanceEvents.$inferSelect): RecordedAttendanceEvent {
    return {
      eventId: row.eventId,
      attendanceId: row.attendanceId,
      eventType: row.eventType,
      previousStatus: row.previousStatus,
      newStatus: row.newStatus,
      reason: row.reason,
      actorId: row.actorId,
      correlationId: row.correlationId,
      idempotencyKey: row.idempotencyKey,
      occurredAt: row.occurredAt,
    };
  }
}