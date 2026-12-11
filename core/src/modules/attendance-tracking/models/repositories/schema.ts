import { sql } from 'drizzle-orm';
import {
  index,
  pgEnum,
  pgTable,
  text,
  timestamp,
  unique,
  uniqueIndex,
  uuid,
  varchar,
} from 'drizzle-orm/pg-core';

export const attendanceStatusEnum = pgEnum('attendance_status', [
  'PENDING',
  'PRESENT',
  'ABSENT',
  'PARTIAL_ABSENCE',
  'EXCUSED_ABSENCE',
]);

export const absenceJustificationStatusEnum = pgEnum('absence_justification_status', [
  'PENDING',
  'APPROVED',
  'REJECTED',
]);

export const attendances = pgTable(
  'attendances',
  {
    attendanceId: uuid('attendance_id').primaryKey(),
    status: attendanceStatusEnum('status').notNull().default('PENDING'),
    lessonId: uuid('lesson_id').notNull(),
    memberId: uuid('member_id').notNull(),
    idempotencyKey: uuid('idempotency_key'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    unique('uq_attendances_lesson_member').on(table.lessonId, table.memberId),
    unique('uq_attendances_idempotency_key').on(table.idempotencyKey),
    index('idx_attendances_member_status').on(table.memberId, table.status),
  ],
);

export const absenceJustifications = pgTable(
  'absence_justifications',
  {
    absenceJustificationId: uuid('absence_justification_id').primaryKey(),
    attendanceId: uuid('attendance_id')
      .notNull()
      .references(() => attendances.attendanceId, { onDelete: 'restrict' }),
    status: absenceJustificationStatusEnum('status').notNull().default('PENDING'),
    fileId: uuid('file_id'),
    reason: text('reason').notNull(),
    response: text('response'),
    idempotencyKey: uuid('idempotency_key'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    unique('uq_absence_justifications_idempotency_key').on(table.idempotencyKey),
    index('idx_absence_justifications_attendance').on(table.attendanceId, table.status),
    index('idx_absence_justifications_status').on(
      table.status,
      table.createdAt.desc(),
      table.absenceJustificationId.desc(),
    ),
    uniqueIndex('uq_absence_justifications_active_per_attendance')
      .on(table.attendanceId)
      .where(sql`${table.status} IN ('PENDING', 'APPROVED')`),
  ],
);

export const attendanceEvents = pgTable(
  'attendance_events',
  {
    eventId: uuid('event_id').primaryKey(),
    attendanceId: uuid('attendance_id')
      .notNull()
      .references(() => attendances.attendanceId, { onDelete: 'restrict' }),
    eventType: varchar('event_type', { length: 60 }).notNull(),
    previousStatus: attendanceStatusEnum('previous_status'),
    newStatus: attendanceStatusEnum('new_status').notNull(),
    reason: text('reason'),
    actorId: uuid('actor_id').notNull(),
    correlationId: uuid('correlation_id').notNull(),
    idempotencyKey: uuid('idempotency_key').notNull(),
    occurredAt: timestamp('occurred_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    unique('uq_attendance_events_idempotency_key').on(table.idempotencyKey),
    index('idx_attendance_events_attendance_id').on(table.attendanceId, table.occurredAt),
  ],
);