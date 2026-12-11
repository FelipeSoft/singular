import {
  date,
  foreignKey,
  index,
  integer,
  pgEnum,
  pgTable,
  text,
  time,
  timestamp,
  unique,
  uuid,
  varchar,
} from 'drizzle-orm/pg-core';
import type { LessonStatus } from '../domain/lesson.js';

export const lessonStatusEnum = pgEnum('lesson_status', [
  'SCHEDULED',
  'TAUGHT',
  'CANCELED',
] as [LessonStatus, ...LessonStatus[]]);

export const lessons = pgTable(
  'lessons',
  {
    lessonId: uuid('lesson_id').primaryKey(),
    status: lessonStatusEnum('status').notNull().default('SCHEDULED'),
    classroomGroupId: uuid('classroom_group_id').notNull(),
    subjectId: uuid('subject_id').notNull(),
    memberId: uuid('member_id').notNull(),
    content: text('content').notNull(),
    scheduledFor: date('scheduled_for').notNull(),
    startTime: time('start_time').notNull(),
    endTime: time('end_time').notNull(),
    lessonDurationMinutes: integer('lesson_duration_minutes').notNull(),
    room: varchar('room', { length: 60 }),
    fileIds: uuid('file_ids').array().notNull().default([]),
    idempotencyKey: uuid('idempotency_key'),
    deletedAt: timestamp('deleted_at', { withTimezone: true, mode: 'date' }),
    createdAt: timestamp('created_at', { withTimezone: true, mode: 'date' }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true, mode: 'date' }).notNull().defaultNow(),
  },
  (table) => [
    unique('uq_lessons_idempotency_key').on(table.idempotencyKey),
    index('idx_lessons_classroom_date').on(
      table.classroomGroupId,
      table.scheduledFor,
      table.status,
    ),
    index('idx_lessons_teacher_date').on(table.memberId, table.scheduledFor),
  ],
);

export const lessonEvents = pgTable(
  'lesson_events',
  {
    eventId: uuid('event_id').primaryKey(),
    lessonId: uuid('lesson_id').notNull(),
    eventType: varchar('event_type', { length: 60 }).notNull(),
    previousStatus: lessonStatusEnum('previous_status'),
    newStatus: lessonStatusEnum('new_status').notNull(),
    reason: text('reason'),
    actorId: uuid('actor_id').notNull(),
    correlationId: uuid('correlation_id').notNull(),
    idempotencyKey: uuid('idempotency_key').notNull(),
    occurredAt: timestamp('occurred_at', { withTimezone: true, mode: 'date' }).notNull().defaultNow(),
  },
  (table) => [
    foreignKey({
      name: 'fk_lesson_events_lesson_id',
      columns: [table.lessonId],
      foreignColumns: [lessons.lessonId],
    }).onDelete('restrict'),
    unique('uq_lesson_events_idempotency_key').on(table.idempotencyKey),
    index('idx_lesson_events_lesson_id').on(table.lessonId, table.occurredAt),
  ],
);

export const LESSONS_CONSTRAINTS = {
  lessonsIdempotencyKey: 'uq_lessons_idempotency_key',
  lessonEventsIdempotencyKey: 'uq_lesson_events_idempotency_key',
} as const;

export type LessonRow = typeof lessons.$inferSelect;
export type NewLessonRow = typeof lessons.$inferInsert;
export type LessonEventRow = typeof lessonEvents.$inferSelect;