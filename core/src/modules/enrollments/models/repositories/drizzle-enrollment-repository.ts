import { and, arrayContains, asc, count, desc, eq, inArray, sql, type SQL } from 'drizzle-orm';
import { v7 as uuidv7 } from 'uuid';
import { runInTransaction, unwrapTransactionContext, type DrizzleDatabase } from '../../../../shared/drizzle-transaction';
import type { TransactionContext } from '../../../../shared/transaction-context';
import { Enrollment } from '../domain/enrollment';
import { EnrollmentsDomainError } from '../domain/enrollments-domain-error';
import type { EnrollmentAuditMetadata, EnrollmentPage, EnrollmentPageCriteria, EnrollmentReportCriteria, EnrollmentRepository,
  ProcessedEnrollmentCommand } from './enrollment-repository';
import { enrollmentUniqueViolation } from './pg-errors';
import { ENROLLMENT_CONSTRAINTS, enrollmentEvents, enrollments, type EnrollmentRow } from './schema';

function toEnrollment(row: EnrollmentRow): Enrollment {
  const lockRequest = row.lockRequestStatus === null ? null : {
    status: row.lockRequestStatus,
    reason: row.lockRequestReason!,
    response: row.lockRequestResponse,
    requestedAt: row.lockRequestedAt!,
    decidedAt: row.lockRequestDecidedAt,
    decidedById: row.lockRequestDecidedById,
  };
  return Enrollment.with({
    enrollmentId: row.enrollmentId, status: row.status, studentId: row.studentId, courseId: row.courseId,
    classroomGroupId: row.classroomGroupId, subjectIds: row.subjectIds, sortKey: row.sortKey,
    statusReason: row.statusReason, lockRequest, createdAt: row.createdAt, updatedAt: row.updatedAt,
  });
}

function toRow(enrollment: Enrollment): Omit<typeof enrollments.$inferInsert, 'idempotencyKey'> {
  const { lockRequest, ...snapshot } = enrollment.toSnapshot();
  return {
    ...snapshot,
    lockRequestStatus: lockRequest?.status ?? null,
    lockRequestReason: lockRequest?.reason ?? null,
    lockRequestResponse: lockRequest?.response ?? null,
    lockRequestedAt: lockRequest?.requestedAt ?? null,
    lockRequestDecidedAt: lockRequest?.decidedAt ?? null,
    lockRequestDecidedById: lockRequest?.decidedById ?? null,
  };
}

const activeOrPending = () => inArray(enrollments.status, ['ACTIVE', 'PENDING']);
const subjectMatches = (subjectId: string | null | undefined) => subjectId == null
  ? undefined : arrayContains(enrollments.subjectIds, [subjectId]);

export class DrizzleORMEnrollmentRepository implements EnrollmentRepository {
  constructor(private readonly db: DrizzleDatabase) {}

  withTransaction<T>(work: (tx: TransactionContext) => Promise<T>, transaction?: TransactionContext): Promise<T> {
    return transaction ? work(transaction) : runInTransaction(this.db, work);
  }

  async lockCommandKey(idempotencyKey: string, transaction: TransactionContext): Promise<void> {
    await this.executor(transaction).execute(sql`select pg_advisory_xact_lock(hashtextextended((${idempotencyKey}::uuid)::text, 0))`);
  }

  async findProcessedCommand(idempotencyKey: string, transaction: TransactionContext): Promise<ProcessedEnrollmentCommand | null> {
    const [row] = await this.executor(transaction).select({
      enrollmentId: enrollmentEvents.enrollmentId,
      commandType: enrollmentEvents.commandType,
      replayResult: enrollmentEvents.replayResult,
    }).from(enrollmentEvents).where(and(eq(enrollmentEvents.idempotencyKey, idempotencyKey), eq(enrollmentEvents.commandEvent, true)));
    return row ?? null;
  }

  async findById(enrollmentId: string, transaction?: TransactionContext): Promise<Enrollment | null> {
    const [row] = await this.executor(transaction).select().from(enrollments).where(eq(enrollments.enrollmentId, enrollmentId));
    return row ? toEnrollment(row) : null;
  }

  async findByIdForUpdate(enrollmentId: string, transaction: TransactionContext): Promise<Enrollment | null> {
    const [row] = await this.executor(transaction).select().from(enrollments).where(eq(enrollments.enrollmentId, enrollmentId)).for('update');
    return row ? toEnrollment(row) : null;
  }

  async findByIdempotencyKey(idempotencyKey: string, transaction?: TransactionContext): Promise<Enrollment | null> {
    const [row] = await this.executor(transaction).select().from(enrollments).where(eq(enrollments.idempotencyKey, idempotencyKey));
    return row ? toEnrollment(row) : null;
  }

  async findActiveOrPendingByStudentAndTerm(studentId: string, classroomGroupId: string, sortKey: number, transaction?: TransactionContext): Promise<Enrollment | null> {
    const [row] = await this.executor(transaction).select().from(enrollments).where(and(
      eq(enrollments.studentId, studentId), eq(enrollments.classroomGroupId, classroomGroupId), eq(enrollments.sortKey, sortKey), activeOrPending(),
    )).limit(1);
    return row ? toEnrollment(row) : null;
  }

  async findCompletedSubjectIdsByStudent(studentId: string, transaction?: TransactionContext): Promise<string[]> {
    const rows = await this.executor(transaction).select({ subjectIds: enrollments.subjectIds }).from(enrollments)
      .where(and(eq(enrollments.studentId, studentId), eq(enrollments.status, 'COMPLETED')));
    return [...new Set(rows.flatMap((row) => row.subjectIds))];
  }

  async findManyByStudentId(studentId: string, page: number, pageSize: number): Promise<{ items: Enrollment[]; totalItems: number }> {
    const result = await this.readPage(eq(enrollments.studentId, studentId),
      [asc(enrollments.sortKey), asc(enrollments.enrollmentId)], (page - 1) * pageSize, pageSize);
    return { items: result.items, totalItems: result.total };
  }

  async findActiveByClassroomAndSubject(classroomGroupId: string, subjectId: string): Promise<Enrollment[]> {
    const rows = await this.db.select().from(enrollments).where(this.activeInClassroom(classroomGroupId, subjectId))
      .orderBy(asc(enrollments.studentId), asc(enrollments.enrollmentId));
    return rows.map(toEnrollment);
  }

  async findActiveEnrollment(studentId: string, classroomGroupId: string, subjectId?: string | null): Promise<Enrollment | null> {
    const [row] = await this.db.select().from(enrollments)
      .where(and(this.activeInClassroom(classroomGroupId, subjectId), eq(enrollments.studentId, studentId)))
      .orderBy(asc(enrollments.enrollmentId)).limit(1);
    return row ? toEnrollment(row) : null;
  }

  countActiveInClassroom(classroomGroupId: string, subjectId?: string | null): Promise<number> {
    return this.count(this.activeInClassroom(classroomGroupId, subjectId));
  }

  countActiveOrPendingForSubject(courseId: string, subjectId: string): Promise<number> {
    return this.count(and(eq(enrollments.courseId, courseId), activeOrPending(), subjectMatches(subjectId)));
  }

  findReportPage(criteria: EnrollmentReportCriteria): Promise<EnrollmentPage> {
    const where = and(
      criteria.courseId == null ? undefined : eq(enrollments.courseId, criteria.courseId),
      criteria.classroomGroupId == null ? undefined : eq(enrollments.classroomGroupId, criteria.classroomGroupId),
      subjectMatches(criteria.subjectId),
      criteria.studentId == null ? undefined : eq(enrollments.studentId, criteria.studentId),
      criteria.sortKey == null ? undefined : eq(enrollments.sortKey, criteria.sortKey),
    );
    return this.readPage(where, [asc(enrollments.createdAt), asc(enrollments.enrollmentId)], criteria.offset, criteria.limit);
  }

  findPage(criteria: EnrollmentPageCriteria): Promise<EnrollmentPage> {
    const where = and(
      criteria.studentId === undefined ? undefined : eq(enrollments.studentId, criteria.studentId),
      criteria.classroomGroupId === undefined ? undefined : eq(enrollments.classroomGroupId, criteria.classroomGroupId),
      criteria.status === undefined ? undefined : eq(enrollments.status, criteria.status),
      criteria.sortKey === undefined ? undefined : eq(enrollments.sortKey, criteria.sortKey),
      criteria.lockRequestStatus === undefined ? undefined : eq(enrollments.lockRequestStatus, criteria.lockRequestStatus),
    );
    const order = [desc(criteria.lockRequestStatus ? enrollments.lockRequestedAt : enrollments.createdAt), desc(enrollments.enrollmentId)];
    return this.readPage(where, order, (criteria.page - 1) * criteria.limit, criteria.limit);
  }

  async create(enrollment: Enrollment, audit: EnrollmentAuditMetadata, transaction?: TransactionContext): Promise<Enrollment> {
    if (!transaction) {
      return this.withTransaction(async (tx) => {
        await this.lockCommandKey(audit.idempotencyKey, tx);
        const existing = await this.findByIdempotencyKey(audit.idempotencyKey, tx);
        if (!existing) return this.create(enrollment, audit, tx);
        if (existing.studentId !== enrollment.studentId || existing.classroomGroupId !== enrollment.classroomGroupId
          || existing.sortKey !== enrollment.sortKey) throw EnrollmentsDomainError.idempotencyKeyConflict();
        return existing;
      });
    }
    try {
      await this.executor(transaction).insert(enrollments).values({ ...toRow(enrollment), idempotencyKey: audit.idempotencyKey });
      await this.writeEvents(enrollment, audit, transaction);
      return enrollment;
    } catch (error) {
      throw this.mapWriteError(error, enrollment);
    }
  }

  async save(enrollment: Enrollment, audit?: EnrollmentAuditMetadata, transaction?: TransactionContext): Promise<void> {
    try {
      await this.withTransaction(async (tx) => {
        const [updated] = await this.executor(tx).update(enrollments).set(toRow(enrollment))
          .where(eq(enrollments.enrollmentId, enrollment.enrollmentId)).returning({ id: enrollments.enrollmentId });
        if (!updated) throw EnrollmentsDomainError.notFound(enrollment.enrollmentId);
        if (audit) await this.writeEvents(enrollment, audit, tx);
      }, transaction);
    } catch (error) {
      throw this.mapWriteError(error, enrollment);
    }
  }

  private executor(transaction?: TransactionContext): DrizzleDatabase {
    return transaction ? unwrapTransactionContext(transaction) : this.db;
  }

  private activeInClassroom(classroomGroupId: string, subjectId?: string | null): SQL | undefined {
    return and(eq(enrollments.classroomGroupId, classroomGroupId), eq(enrollments.status, 'ACTIVE'), subjectMatches(subjectId));
  }

  private async count(where: SQL | undefined): Promise<number> {
    const [result] = await this.db.select({ total: count() }).from(enrollments).where(where);
    return result?.total ?? 0;
  }

  private async readPage(where: SQL | undefined, order: SQL[], offset: number, limit: number): Promise<EnrollmentPage> {
    return this.db.transaction(async (tx) => {
      const rows = await tx.select().from(enrollments).where(where).orderBy(...order).limit(limit).offset(offset);
      const [result] = await tx.select({ total: count() }).from(enrollments).where(where);
      return { items: rows.map(toEnrollment), total: result?.total ?? 0 };
    }, { isolationLevel: 'repeatable read', accessMode: 'read only' });
  }

  private async writeEvents(enrollment: Enrollment, audit: EnrollmentAuditMetadata, tx: TransactionContext): Promise<void> {
    const events = enrollment.domainEvents;
    if (!events.some((event) => event.type === audit.primaryEvent)) {
      throw new Error('Missing primary enrollment event for command');
    }
    // UUIDv7 preserves the aggregate event order, including events with the same occurredAt.
    await this.executor(tx).insert(enrollmentEvents).values(events.map((event) => {
      const primary = event.type === audit.primaryEvent;
      return {
        eventId: uuidv7(), enrollmentId: enrollment.enrollmentId, eventType: event.type,
        previousStatus: event.previousStatus, newStatus: event.newStatus, statusReason: event.reason,
        actorId: audit.actorId, correlationId: audit.correlationId, idempotencyKey: audit.idempotencyKey,
        commandType: audit.commandType, commandEvent: primary, replayResult: primary ? audit.replayResult ?? null : null,
      };
    }));
  }

  private mapWriteError(error: unknown, enrollment: Enrollment): unknown {
    switch (enrollmentUniqueViolation(error)) {
      case ENROLLMENT_CONSTRAINTS.duplicate:
        return EnrollmentsDomainError.duplicateEnrollmentInTerm(enrollment.studentId, enrollment.classroomGroupId, enrollment.sortKey);
      case ENROLLMENT_CONSTRAINTS.creationKey:
      case ENROLLMENT_CONSTRAINTS.commandKey:
        return EnrollmentsDomainError.idempotencyKeyConflict();
      default:
        return error;
    }
  }
}
