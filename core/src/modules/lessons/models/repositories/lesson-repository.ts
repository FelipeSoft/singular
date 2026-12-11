import type { TransactionContext } from '../../../../shared/transaction-context.js';
import type { Lesson, LessonStatus } from '../domain/lesson.js';

export const LessonAuditEventType = {
  LESSON_SCHEDULED: 'LessonScheduled',
  LESSON_UPDATED: 'LessonUpdated',
  LESSON_MATERIAL_ATTACHED: 'LessonMaterialAttached',
  LESSON_MATERIAL_REMOVED: 'LessonMaterialRemoved',
  LESSON_TAUGHT: 'LessonTaught',
  LESSON_CANCELED: 'LessonCanceled',
  LESSON_REMOVED: 'LessonRemoved',
} as const;

export type LessonAuditEventType =
  (typeof LessonAuditEventType)[keyof typeof LessonAuditEventType];

export interface LessonAuditMetadata {
  eventType: LessonAuditEventType;
  previousStatus: LessonStatus | null;
  newStatus: LessonStatus;
  reason?: string | null;
  actorId: string;
  correlationId: string;
  idempotencyKey: string;
}

export interface LessonScheduleConflictQuery {
  classroomGroupId: string;
  memberId: string;
  scheduledFor: string;
  startTime: string;
  endTime: string;
  excludeLessonId?: string | null;
}

export interface TaughtLessonsHistoryFilter {
  classroomGroupId?: string;
  subjectId?: string;
  memberId?: string;
  startDate?: string;
  endDate?: string;
  page: number;
  pageSize: number;
}

export interface LessonListFilter {
  classroomGroupId?: string;
  subjectId?: string;
  memberId?: string;
  status?: LessonStatus;
  startDate?: string;
  endDate?: string;
  page: number;
  limit: number;
}

export interface LessonReportQueryFilter {
  classroomGroupId?: string | null;
  subjectId?: string | null;
  memberId?: string | null;
  from?: string | null;
  to?: string | null;
  statuses?: LessonStatus[];
  offset: number;
  limit: number;
}

export interface ProcessedLessonOperation {
  lessonId: string;
  eventType: LessonAuditEventType;
}

export interface LessonRepository {
  findById(lessonId: string): Promise<Lesson | null>;
  findByIdempotencyKey(idempotencyKey: string): Promise<Lesson | null>;
  findConflictingLessons(params: LessonScheduleConflictQuery): Promise<Lesson[]>;
  findTaughtHistory(
    filter: TaughtLessonsHistoryFilter,
  ): Promise<{ items: Lesson[]; totalItems: number; totalWorkloadMinutes: number }>;
  findPage(filter: LessonListFilter): Promise<{ items: Lesson[]; total: number }>;
  findForReport(
    filter: LessonReportQueryFilter,
  ): Promise<{ lessons: Lesson[]; totalCount: number }>;
  listTaughtLessonIdsForClassroomSubject(
    classroomGroupId: string,
    subjectId: string,
  ): Promise<string[]>;
  hasScheduledLessonsByClassroomAndSubject(
    classroomGroupId: string,
    subjectId?: string,
  ): Promise<boolean>;
  hasScheduledLessonsForTeacher(
    memberId: string,
    referenceDate?: Date | null,
  ): Promise<Lesson[]>;
  hasLessonsBySubjectAndClassrooms(
    subjectId: string,
    classroomGroupIds?: string[],
  ): Promise<Lesson[]>;
  hasLessonsBySubject(subjectId: string): Promise<boolean>;
  create(lesson: Lesson, auditMetadata: LessonAuditMetadata): Promise<Lesson>;
  save(lesson: Lesson, auditMetadata?: LessonAuditMetadata): Promise<void>;
  findProcessedOperation(
    idempotencyKey: string,
  ): Promise<ProcessedLessonOperation | null>;
  withTransaction(transaction: TransactionContext): LessonRepository;
}