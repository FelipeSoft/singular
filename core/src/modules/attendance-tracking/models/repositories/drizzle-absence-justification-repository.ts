import { and, count, desc, eq, inArray } from 'drizzle-orm';
import { NodePgDatabase } from 'drizzle-orm/node-postgres';
import {
  toTransactionContext,
  unwrapTransactionContext,
} from '../../../../shared/drizzle-transaction.js';
import { TransactionContext } from '../../../../shared/transaction-context.js';
import {
  AbsenceJustification,
  AbsenceJustificationProps,
  AbsenceJustificationStatus,
} from '../domain/absence-justification.js';
import { AttendanceTrackingDomainError } from '../domain/attendance-tracking-domain-error.js';
import {
  AbsenceJustificationRepository,
  AbsenceJustificationSummaryRecord,
  FindAbsenceJustificationsPageFilter,
} from './absence-justification-repository.js';
import { absenceJustifications, attendances } from './schema.js';

type DbClient = NodePgDatabase<Record<string, unknown>>;


export class DrizzleAbsenceJustificationRepository implements AbsenceJustificationRepository {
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

  public async findById(
    absenceJustificationId: string,
    tx?: TransactionContext,
  ): Promise<AbsenceJustification | null> {
    const executor = this.getExecutor(tx);
    const rows = await executor
      .select()
      .from(absenceJustifications)
      .where(eq(absenceJustifications.absenceJustificationId, absenceJustificationId))
      .limit(1);

    const row = rows[0];
    return row ? this.toDomain(row) : null;
  }

  public async findByIdempotencyKey(
    idempotencyKey: string,
    tx?: TransactionContext,
  ): Promise<AbsenceJustificationProps | null> {
    const executor = this.getExecutor(tx);
    const rows = await executor
      .select()
      .from(absenceJustifications)
      .where(eq(absenceJustifications.idempotencyKey, idempotencyKey))
      .limit(1);

    const row = rows[0];
    return row ? this.toDomain(row).toSnapshot() : null;
  }

  public async findByAttendanceAndStatuses(
    attendanceId: string,
    statuses: readonly AbsenceJustificationStatus[],
    tx?: TransactionContext,
  ): Promise<AbsenceJustificationProps | null> {
    if (statuses.length === 0) {
      return null;
    }

    const executor = this.getExecutor(tx);
    const rows = await executor
      .select()
      .from(absenceJustifications)
      .where(
        and(
          eq(absenceJustifications.attendanceId, attendanceId),
          inArray(absenceJustifications.status, [...statuses]),
        ),
      )
      .limit(1);

    const row = rows[0];
    return row ? this.toDomain(row).toSnapshot() : null;
  }

  public async findPage(
    filter: FindAbsenceJustificationsPageFilter,
    tx?: TransactionContext,
  ): Promise<{ items: AbsenceJustificationSummaryRecord[]; total: number }> {
    const executor = this.getExecutor(tx);
    const conditions = [];

    if (filter.status) {
      conditions.push(eq(absenceJustifications.status, filter.status));
    }
    if (filter.memberId) {
      conditions.push(eq(attendances.memberId, filter.memberId));
    }
    if (filter.lessonId) {
      conditions.push(eq(attendances.lessonId, filter.lessonId));
    }

    const whereClause = conditions.length > 0 ? and(...conditions) : undefined;

    const totalResult = await executor
      .select({ value: count() })
      .from(absenceJustifications)
      .innerJoin(attendances, eq(absenceJustifications.attendanceId, attendances.attendanceId))
      .where(whereClause);

    const total = Number(totalResult[0]?.value ?? 0);
    if (total === 0) {
      return { items: [], total: 0 };
    }

    const offset = (filter.page - 1) * filter.limit;

    const rows = await executor
      .select({
        justification: absenceJustifications,
        lessonId: attendances.lessonId,
        memberId: attendances.memberId,
        attendanceStatus: attendances.status,
      })
      .from(absenceJustifications)
      .innerJoin(attendances, eq(absenceJustifications.attendanceId, attendances.attendanceId))
      .where(whereClause)
      .orderBy(
        desc(absenceJustifications.createdAt),
        desc(absenceJustifications.absenceJustificationId),
      )
      .limit(filter.limit)
      .offset(offset);

    return {
      items: rows.map((row) => ({
        absenceJustificationId: row.justification.absenceJustificationId,
        attendanceId: row.justification.attendanceId,
        lessonId: row.lessonId,
        memberId: row.memberId,
        attendanceStatus: row.attendanceStatus,
        status: row.justification.status,
        reason: row.justification.reason,
        response: row.justification.response,
        fileId: row.justification.fileId,
        createdAt: row.justification.createdAt,
        updatedAt: row.justification.updatedAt,
      })),
      total,
    };
  }

  public async save(justification: AbsenceJustification, tx?: TransactionContext): Promise<void> {
    const executor = this.getExecutor(tx);
    const snapshot = justification.toSnapshot();

    try {
      await executor.insert(absenceJustifications).values({
        absenceJustificationId: snapshot.absenceJustificationId,
        attendanceId: snapshot.attendanceId,
        status: snapshot.status,
        fileId: snapshot.fileId,
        reason: snapshot.reason,
        response: snapshot.response,
        idempotencyKey: snapshot.idempotencyKey ?? null,
        createdAt: snapshot.createdAt,
        updatedAt: snapshot.updatedAt,
      });
    } catch (err) {
      this.handleUniqueViolation(err, justification);
      throw err;
    }
  }

  public async update(justification: AbsenceJustification, tx?: TransactionContext): Promise<void> {
    const executor = this.getExecutor(tx);
    const snapshot = justification.toSnapshot();

    await executor
      .update(absenceJustifications)
      .set({
        status: snapshot.status,
        response: snapshot.response,
        updatedAt: snapshot.updatedAt,
      })
      .where(
        eq(
          absenceJustifications.absenceJustificationId,
          snapshot.absenceJustificationId,
        ),
      );
  }

  private toDomain(row: typeof absenceJustifications.$inferSelect): AbsenceJustification {
    return AbsenceJustification.with({
      absenceJustificationId: row.absenceJustificationId,
      attendanceId: row.attendanceId,
      status: row.status,
      fileId: row.fileId,
      reason: row.reason,
      response: row.response,
      idempotencyKey: row.idempotencyKey,
      createdAt: row.createdAt,
      updatedAt: row.updatedAt,
    });
  }

  private handleUniqueViolation(err: unknown, justification: AbsenceJustification): void {
    const uniqueErr = extractPgUniqueViolation(err);
    if (!uniqueErr) {
      return;
    }
    const snapshot = justification.toSnapshot();
    const rawMessage = JSON.stringify(err, Object.getOwnPropertyNames(err));
    const constraint = uniqueErr.constraint ?? '';

    if (
      (constraint === 'uq_absence_justifications_idempotency_key' ||
        rawMessage.includes('uq_absence_justifications_idempotency_key')) &&
      snapshot.idempotencyKey
    ) {
      throw AttendanceTrackingDomainError.idempotencyKeyConflict(snapshot.idempotencyKey);
    }

    if (
      constraint === 'uq_absence_justifications_active_per_attendance' ||
      rawMessage.includes('uq_absence_justifications_active_per_attendance')
    ) {
      throw AttendanceTrackingDomainError.pendingJustificationExists(snapshot.attendanceId);
    }
  }
}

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
        ...(constraint ? { constraint } : {}),
      };
    }
    current = record.cause;
  }
  return null;
}
