import { sql } from 'drizzle-orm';
import { boolean, check, foreignKey, index, integer, jsonb, pgEnum, pgTable, text, timestamp, unique, uniqueIndex, uuid, varchar } from 'drizzle-orm/pg-core';
import { EnrollmentLockRequestStatus } from '../domain/enrollment-lock-request-status';
import { EnrollmentStatus } from '../domain/enrollment-status';
import type { EnrollmentCommand, StoredEnrollmentResult } from './enrollment-repository';
import type { EnrollmentEventType } from '../domain/enrollment-event';

export const enrollmentStatusEnum = pgEnum('enrollment_status', Object.values(EnrollmentStatus) as [EnrollmentStatus, ...EnrollmentStatus[]]);
export const enrollmentLockRequestStatusEnum = pgEnum('enrollment_lock_request_status',
  Object.values(EnrollmentLockRequestStatus) as [EnrollmentLockRequestStatus, ...EnrollmentLockRequestStatus[]]);

export const ENROLLMENT_CONSTRAINTS = {
  creationKey: 'uq_enrollments_idempotency_key',
  duplicate: 'uq_enrollments_active_or_pending_per_term',
  commandKey: 'uq_enrollment_events_idempotency_key',
  eventKey: 'uq_enrollment_events_key_type',
} as const;

export const enrollments = pgTable('enrollments', {
  enrollmentId: uuid('enrollment_id').primaryKey(),
  status: enrollmentStatusEnum('status').notNull().default('PENDING'),
  studentId: uuid('student_id').notNull(),
  courseId: uuid('course_id').notNull(),
  classroomGroupId: uuid('classroom_group_id').notNull(),
  subjectIds: uuid('subject_ids').array().notNull().default(sql`'{}'`),
  sortKey: integer('sort_key').notNull(),
  statusReason: text('status_reason'),
  lockRequestStatus: enrollmentLockRequestStatusEnum('lock_request_status'),
  lockRequestReason: text('lock_request_reason'),
  lockRequestResponse: text('lock_request_response'),
  lockRequestedAt: timestamp('lock_requested_at', { withTimezone: true }),
  lockRequestDecidedAt: timestamp('lock_request_decided_at', { withTimezone: true }),
  lockRequestDecidedById: uuid('lock_request_decided_by_id'),
  idempotencyKey: uuid('idempotency_key'),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
}, (row) => [
  unique(ENROLLMENT_CONSTRAINTS.creationKey).on(row.idempotencyKey),
  check('enrollments_subject_ids_check', sql`cardinality(${row.subjectIds}) > 0`),
  check('enrollments_sort_key_check', sql`${row.sortKey} >= 1`),
  check('chk_enrollments_lock_request_fields', sql`(${row.lockRequestStatus} IS NULL) = (${row.lockRequestedAt} IS NULL)
    AND (${row.lockRequestStatus} IS NULL) = (${row.lockRequestReason} IS NULL)`),
  check('chk_enrollments_lock_request_decision', sql`${row.lockRequestStatus} IS NULL
    OR (${row.lockRequestStatus} = 'PENDING') = (${row.lockRequestDecidedAt} IS NULL)`),
  check('chk_enrollments_lock_request_reject_response', sql`${row.lockRequestStatus} IS DISTINCT FROM 'REJECTED'
    OR ${row.lockRequestResponse} IS NOT NULL`),
  check('chk_enrollments_lock_request_pending_active', sql`${row.lockRequestStatus} IS DISTINCT FROM 'PENDING' OR ${row.status} = 'ACTIVE'`),
  index('idx_enrollments_student_sort_key').on(row.studentId, row.sortKey),
  index('idx_enrollments_classroom_status').on(row.classroomGroupId, row.status),
  index('idx_enrollments_created_at').on(row.createdAt.desc(), row.enrollmentId.desc()),
  index('idx_enrollments_lock_request').on(row.lockRequestStatus, row.lockRequestedAt.desc(), row.enrollmentId.desc())
    .where(sql`${row.lockRequestStatus} IS NOT NULL`),
  uniqueIndex(ENROLLMENT_CONSTRAINTS.duplicate).on(row.studentId, row.classroomGroupId, row.sortKey)
    .where(sql`${row.status} IN ('PENDING', 'ACTIVE')`),
]);

export const enrollmentEvents = pgTable('enrollment_events', {
  eventId: uuid('event_id').primaryKey(),
  enrollmentId: uuid('enrollment_id').notNull(),
  eventType: varchar('event_type', { length: 60 }).$type<EnrollmentEventType>().notNull(),
  previousStatus: enrollmentStatusEnum('previous_status'),
  newStatus: enrollmentStatusEnum('new_status').notNull(),
  statusReason: text('status_reason'),
  actorId: uuid('actor_id').notNull(),
  correlationId: uuid('correlation_id').notNull(),
  idempotencyKey: uuid('idempotency_key').notNull(),
  commandType: varchar('command_type', { length: 60 }).$type<EnrollmentCommand>().notNull(),
  commandEvent: boolean('command_event').notNull().default(true),
  replayResult: jsonb('replay_result').$type<StoredEnrollmentResult>(),
  occurredAt: timestamp('occurred_at', { withTimezone: true }).notNull().defaultNow(),
}, (row) => [
  foreignKey({ columns: [row.enrollmentId], foreignColumns: [enrollments.enrollmentId], name: 'enrollment_events_enrollment_id_fkey' })
    .onDelete('restrict'),
  uniqueIndex(ENROLLMENT_CONSTRAINTS.commandKey).on(row.idempotencyKey).where(sql`${row.commandEvent}`),
  uniqueIndex(ENROLLMENT_CONSTRAINTS.eventKey).on(row.idempotencyKey, row.eventType),
  index('idx_enrollment_events_enrollment_id').on(row.enrollmentId, row.occurredAt),
]);

export type EnrollmentRow = typeof enrollments.$inferSelect;
