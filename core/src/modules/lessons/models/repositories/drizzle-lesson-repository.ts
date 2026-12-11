import { and, asc, count, eq, gte, inArray, isNull, lte, ne, or, sql, type SQL } from 'drizzle-orm';
import { v7 as uuidv7 } from 'uuid';
import { unwrapTransactionContext, type DrizzleDatabase } from '../../../../shared/drizzle-transaction';
import type { TransactionContext } from '../../../../shared/transaction-context';
import { Lesson, type LessonProps } from '../domain/lesson';
import { LessonsDomainError } from '../domain/lessons-domain-error';
import type {
  LessonAuditMetadata,
  LessonRepository,
  LessonReportQueryFilter,
  LessonListFilter,
  LessonScheduleConflictQuery,
  ProcessedLessonOperation,
  TaughtLessonsHistoryFilter,
} from './lesson-repository';
import { lessonEvents, lessons, type LessonRow } from './schema';

function toLessonProps(row: LessonRow): LessonProps {
  return {
    lessonId: row.lessonId,
    classroomGroupId: row.classroomGroupId,
    subjectId: row.subjectId,
    memberId: row.memberId,
    status: row.status,
    content: row.content,
    scheduledFor: row.scheduledFor,
    startTime: row.startTime,
    endTime: row.endTime,
    lessonDurationMinutes: row.lessonDurationMinutes,
    room: row.room,
    fileIds: [...row.fileIds],
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  };
}

function minutes(value: string): number {
  const [hours = '0', mins = '0'] = value.split(':');
  return Number(hours) * 60 + Number(mins);
}

export class DrizzleORMLessonRepository implements LessonRepository {
  constructor(private readonly db: DrizzleDatabase) {}

  async findById(lessonId: string): Promise<Lesson | null> {
    const [row] = await this.db.select().from(lessons)
      .where(and(eq(lessons.lessonId, lessonId), isNull(lessons.deletedAt))).limit(1);
    return row ? Lesson.with(toLessonProps(row)) : null;
  }

  async findByIdempotencyKey(idempotencyKey: string): Promise<Lesson | null> {
    const [row] = await this.db.select().from(lessons)
      .where(and(eq(lessons.idempotencyKey, idempotencyKey), isNull(lessons.deletedAt))).limit(1);
    return row ? Lesson.with(toLessonProps(row)) : null;
  }

  async findConflictingLessons(params: LessonScheduleConflictQuery): Promise<Lesson[]> {
    const filters: SQL[] = [
      isNull(lessons.deletedAt),
      eq(lessons.scheduledFor, params.scheduledFor),
      eq(lessons.status, 'SCHEDULED'),
      or(eq(lessons.classroomGroupId, params.classroomGroupId), eq(lessons.memberId, params.memberId))!,
    ];
    if (params.excludeLessonId) filters.push(ne(lessons.lessonId, params.excludeLessonId));
    const rows = await this.db.select().from(lessons).where(and(...filters));
    const start = minutes(params.startTime);
    const end = minutes(params.endTime);
    return rows
      .filter((row) => minutes(row.startTime) < end && minutes(row.endTime) > start)
      .map((row) => Lesson.with(toLessonProps(row)));
  }

  async findTaughtHistory(filter: TaughtLessonsHistoryFilter): Promise<{
    items: Lesson[];
    totalItems: number;
    totalWorkloadMinutes: number;
  }> {
    const filters: SQL[] = [isNull(lessons.deletedAt), eq(lessons.status, 'TAUGHT')];
    if (filter.classroomGroupId) filters.push(eq(lessons.classroomGroupId, filter.classroomGroupId));
    if (filter.subjectId) filters.push(eq(lessons.subjectId, filter.subjectId));
    if (filter.memberId) filters.push(eq(lessons.memberId, filter.memberId));
    if (filter.startDate) filters.push(gte(lessons.scheduledFor, filter.startDate));
    if (filter.endDate) filters.push(lte(lessons.scheduledFor, filter.endDate));
    const where = and(...filters);
    const offset = (filter.page - 1) * filter.pageSize;
    const [rows, totals] = await Promise.all([
      this.db.select().from(lessons).where(where)
        .orderBy(asc(lessons.scheduledFor), asc(lessons.startTime), asc(lessons.lessonId))
        .limit(filter.pageSize).offset(offset),
      this.db.select({
        total: count(),
        totalWorkloadMinutes: sql<number>`coalesce(sum(${lessons.lessonDurationMinutes}), 0)::int`,
      }).from(lessons).where(where),
    ]);
    return {
      items: rows.map((row) => Lesson.with(toLessonProps(row))),
      totalItems: totals[0]?.total ?? 0,
      totalWorkloadMinutes: totals[0]?.totalWorkloadMinutes ?? 0,
    };
  }

  async findPage(filter: LessonListFilter): Promise<{ items: Lesson[]; total: number }> {
    const filters: SQL[] = [isNull(lessons.deletedAt)];
    if (filter.classroomGroupId) filters.push(eq(lessons.classroomGroupId, filter.classroomGroupId));
    if (filter.subjectId) filters.push(eq(lessons.subjectId, filter.subjectId));
    if (filter.memberId) filters.push(eq(lessons.memberId, filter.memberId));
    if (filter.status) filters.push(eq(lessons.status, filter.status));
    if (filter.startDate) filters.push(gte(lessons.scheduledFor, filter.startDate));
    if (filter.endDate) filters.push(lte(lessons.scheduledFor, filter.endDate));
    const where = and(...filters);
    const offset = (filter.page - 1) * filter.limit;
    const [rows, totals] = await Promise.all([
      this.db.select().from(lessons).where(where)
        .orderBy(asc(lessons.scheduledFor), asc(lessons.startTime), asc(lessons.lessonId))
        .limit(filter.limit).offset(offset),
      this.db.select({ total: count() }).from(lessons).where(where),
    ]);
    return { items: rows.map((row) => Lesson.with(toLessonProps(row))), total: totals[0]?.total ?? 0 };
  }

  async findForReport(filter: LessonReportQueryFilter): Promise<{ lessons: Lesson[]; totalCount: number }> {
    const filters: SQL[] = [isNull(lessons.deletedAt)];
    if (filter.classroomGroupId) filters.push(eq(lessons.classroomGroupId, filter.classroomGroupId));
    if (filter.subjectId) filters.push(eq(lessons.subjectId, filter.subjectId));
    if (filter.memberId) filters.push(eq(lessons.memberId, filter.memberId));
    if (filter.from) filters.push(gte(lessons.scheduledFor, filter.from));
    if (filter.to) filters.push(lte(lessons.scheduledFor, filter.to));
    if (filter.statuses?.length) filters.push(inArray(lessons.status, filter.statuses));
    const where = and(...filters);
    const [rows, totals] = await Promise.all([
      this.db.select().from(lessons).where(where)
        .orderBy(asc(lessons.scheduledFor), asc(lessons.startTime), asc(lessons.lessonId))
        .limit(filter.limit).offset(filter.offset),
      this.db.select({ total: count() }).from(lessons).where(where),
    ]);
    return { lessons: rows.map((row) => Lesson.with(toLessonProps(row))), totalCount: totals[0]?.total ?? 0 };
  }

  async listTaughtLessonIdsForClassroomSubject(classroomGroupId: string, subjectId: string): Promise<string[]> {
    const rows = await this.db.select({ lessonId: lessons.lessonId }).from(lessons).where(and(
      isNull(lessons.deletedAt),
      eq(lessons.classroomGroupId, classroomGroupId),
      eq(lessons.subjectId, subjectId),
      eq(lessons.status, 'TAUGHT'),
    ));
    return rows.map((row) => row.lessonId);
  }

  async hasScheduledLessonsByClassroomAndSubject(classroomGroupId: string, subjectId?: string): Promise<boolean> {
    const filters: SQL[] = [
      isNull(lessons.deletedAt),
      eq(lessons.classroomGroupId, classroomGroupId),
      eq(lessons.status, 'SCHEDULED'),
    ];
    if (subjectId) filters.push(eq(lessons.subjectId, subjectId));
    const [row] = await this.db.select({ lessonId: lessons.lessonId }).from(lessons)
      .where(and(...filters)).limit(1);
    return row !== undefined;
  }

  async hasScheduledLessonsForTeacher(memberId: string, referenceDate?: Date | null): Promise<Lesson[]> {
    const filters: SQL[] = [
      isNull(lessons.deletedAt),
      eq(lessons.memberId, memberId),
      eq(lessons.status, 'SCHEDULED'),
    ];
    if (referenceDate) filters.push(gte(lessons.scheduledFor, referenceDate.toISOString().slice(0, 10)));
    const rows = await this.db.select().from(lessons).where(and(...filters))
      .orderBy(asc(lessons.scheduledFor), asc(lessons.startTime));
    return rows.map((row) => Lesson.with(toLessonProps(row)));
  }

  async hasLessonsBySubjectAndClassrooms(subjectId: string, classroomGroupIds?: string[]): Promise<Lesson[]> {
    if (classroomGroupIds && classroomGroupIds.length === 0) return [];
    const filters: SQL[] = [isNull(lessons.deletedAt), eq(lessons.subjectId, subjectId)];
    if (classroomGroupIds) filters.push(inArray(lessons.classroomGroupId, classroomGroupIds));
    const rows = await this.db.select().from(lessons).where(and(...filters))
      .orderBy(asc(lessons.scheduledFor), asc(lessons.startTime));
    return rows.map((row) => Lesson.with(toLessonProps(row)));
  }

  async hasLessonsBySubject(subjectId: string): Promise<boolean> {
    const [row] = await this.db.select({ lessonId: lessons.lessonId }).from(lessons)
      .where(and(isNull(lessons.deletedAt), eq(lessons.subjectId, subjectId))).limit(1);
    return row !== undefined;
  }

  async create(lesson: Lesson, auditMetadata: LessonAuditMetadata): Promise<Lesson> {
    await this.save(lesson, auditMetadata);
    return Lesson.with(lesson.toSnapshot());
  }

  async save(lesson: Lesson, auditMetadata?: LessonAuditMetadata): Promise<void> {
    const executor = this.db;
    const run = async (tx: DrizzleDatabase): Promise<void> => {
      const snapshot = lesson.toSnapshot();
      if (auditMetadata) {
        const [existingEvent] = await tx.select().from(lessonEvents)
          .where(eq(lessonEvents.idempotencyKey, auditMetadata.idempotencyKey)).limit(1);
        if (existingEvent) {
          if (existingEvent.lessonId !== lesson.lessonId || existingEvent.eventType !== auditMetadata.eventType) {
            throw LessonsDomainError.invalidStateTransition(lesson.status, 'LESSONS_IDEMPOTENCY_KEY_CONFLICT');
          }
          return;
        }
      }

      const [existing] = await tx.select({ lessonId: lessons.lessonId }).from(lessons)
        .where(eq(lessons.lessonId, lesson.lessonId)).limit(1);
      const values = {
        status: lesson.status,
        classroomGroupId: snapshot.classroomGroupId,
        subjectId: snapshot.subjectId,
        memberId: snapshot.memberId,
        content: snapshot.content,
        scheduledFor: snapshot.scheduledFor,
        startTime: snapshot.startTime,
        endTime: snapshot.endTime,
        lessonDurationMinutes: snapshot.lessonDurationMinutes,
        room: snapshot.room,
        fileIds: snapshot.fileIds,
        updatedAt: snapshot.updatedAt,
      };
      if (existing) {
        await tx.update(lessons).set({
          ...values,
          ...(auditMetadata?.eventType === 'LessonRemoved' ? { deletedAt: new Date() } : {}),
        }).where(eq(lessons.lessonId, lesson.lessonId));
      } else {
        await tx.insert(lessons).values({
          lessonId: lesson.lessonId,
          ...values,
          idempotencyKey: auditMetadata?.eventType === 'LessonScheduled' ? auditMetadata.idempotencyKey : null,
          deletedAt: auditMetadata?.eventType === 'LessonRemoved' ? new Date() : null,
          createdAt: snapshot.createdAt,
        });
      }
      if (auditMetadata) {
        await tx.insert(lessonEvents).values({
          eventId: uuidv7(),
          lessonId: lesson.lessonId,
          eventType: auditMetadata.eventType,
          previousStatus: auditMetadata.previousStatus,
          newStatus: auditMetadata.newStatus,
          reason: auditMetadata.reason ?? null,
          actorId: auditMetadata.actorId,
          correlationId: auditMetadata.correlationId,
          idempotencyKey: auditMetadata.idempotencyKey,
        });
      }
    };
    await executor.transaction(async (drizzleTx) => run(drizzleTx as unknown as DrizzleDatabase));
  }

  async findProcessedOperation(idempotencyKey: string): Promise<ProcessedLessonOperation | null> {
    const [row] = await this.db.select({
      lessonId: lessonEvents.lessonId,
      eventType: lessonEvents.eventType,
    }).from(lessonEvents).where(eq(lessonEvents.idempotencyKey, idempotencyKey)).limit(1);
    return row
      ? { lessonId: row.lessonId, eventType: row.eventType as ProcessedLessonOperation['eventType'] }
      : null;
  }

  withTransaction(transaction: TransactionContext): LessonRepository {
    return new DrizzleORMLessonRepository(unwrapTransactionContext(transaction));
  }
}
