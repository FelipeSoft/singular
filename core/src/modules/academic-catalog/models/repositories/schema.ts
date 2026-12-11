import { sql } from 'drizzle-orm';
import {
  foreignKey,
  check,
  index,
  integer,
  jsonb,
  pgEnum,
  pgTable,
  primaryKey,
  text,
  timestamp,
  unique,
  uniqueIndex,
  uuid,
  varchar,
} from 'drizzle-orm/pg-core';

/**
 * Schema Drizzle do BC Academic Catalog, espelhando `specs/02-database-schema.md` §1 e §4,
 * acrescido das colunas solicitadas na clarificação para requisitos mínimos do período
 * (mínimo COORDINATOR) e auditoria de eventos.
 */

export const courseStatusEnum = pgEnum('course_status', ['ACTIVE', 'INACTIVE']);

export const classroomGroupStatusEnum = pgEnum('classroom_group_status', [
  'OPEN',
  'IN_PROGRESS',
  'CLOSED',
  'CANCELED',
]);

export const courses = pgTable(
  'courses',
  {
    courseId: uuid('course_id').primaryKey(), // UUIDv7
    name: varchar('name', { length: 200 }).notNull(),
    description: text('description'),
    totalWorkloadHours: integer('total_workload_hours').notNull().default(0),
    minSubjectsPerTerm: integer('min_subjects_per_term'),
    minCreditsPerTerm: integer('min_credits_per_term'),
    status: courseStatusEnum('status').notNull().default('ACTIVE'),
    idempotencyKey: uuid('idempotency_key'), // ADR-009
    createdAt: timestamp('created_at', { withTimezone: true, mode: 'date' }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true, mode: 'date' }).notNull().defaultNow(),
  },
  (t) => [
    unique('uq_courses_idempotency_key').on(t.idempotencyKey),
    uniqueIndex('uq_courses_active_name')
      .on(t.name)
      .where(sql`${t.status} = 'ACTIVE'`),
  ],
);

export const subjects = pgTable(
  'subjects',
  {
    subjectId: uuid('subject_id').primaryKey(), // UUIDv7
    courseId: uuid('course_id').notNull(),
    name: varchar('name', { length: 200 }).notNull(),
    workloadHours: integer('workload_hours').notNull(),
    credits: integer('credits'),
    sortKey: integer('sort_key').notNull(),
    prerequisiteSubjectIds: uuid('prerequisite_subject_ids')
      .array()
      .notNull()
      .default(sql`'{}'::uuid[]`),
    createdAt: timestamp('created_at', { withTimezone: true, mode: 'date' }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true, mode: 'date' }).notNull().defaultNow(),
  },
  (t) => [
    foreignKey({
      name: 'fk_subjects_course_id',
      columns: [t.courseId],
      foreignColumns: [courses.courseId],
    }).onDelete('restrict'),
    unique('uq_subjects_course_name').on(t.courseId, t.name),
    check('ck_subjects_credits_nonnegative', sql`${t.credits} IS NULL OR ${t.credits} >= 0`),
    index('idx_subjects_course_sort_key').on(t.courseId, t.sortKey),
  ],
);

export const classroomGroups = pgTable(
  'classroom_groups',
  {
    classroomGroupId: uuid('classroom_group_id').primaryKey(), // UUIDv7
    courseId: uuid('course_id').notNull(),
    academicTerm: varchar('academic_term', { length: 20 }).notNull(),
    sortKey: integer('sort_key').notNull(),
    maxCapacity: integer('max_capacity').notNull(),
    enrolledCount: integer('enrolled_count').notNull().default(0),
    minSubjectsPerTerm: integer('min_subjects_per_term'),
    minCreditsPerTerm: integer('min_credits_per_term'),
    status: classroomGroupStatusEnum('status').notNull().default('OPEN'),
    version: integer('version').notNull().default(1), // ADR-003
    idempotencyKey: uuid('idempotency_key'), // ADR-009
    createdAt: timestamp('created_at', { withTimezone: true, mode: 'date' }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true, mode: 'date' }).notNull().defaultNow(),
  },
  (t) => [
    foreignKey({
      name: 'fk_classroom_groups_course_id',
      columns: [t.courseId],
      foreignColumns: [courses.courseId],
    }).onDelete('restrict'),
    unique('uq_classroom_groups_idempotency_key').on(t.idempotencyKey),
    index('idx_classroom_groups_course_term').on(t.courseId, t.academicTerm, t.status),
  ],
);

export const classroomSubjectOfferings = pgTable(
  'classroom_subject_offerings',
  {
    classroomGroupId: uuid('classroom_group_id').notNull(),
    subjectId: uuid('subject_id').notNull(),
    teacherId: uuid('teacher_id').notNull(),
    scheduleSlot: varchar('schedule_slot', { length: 100 }).notNull(),
    createdAt: timestamp('created_at', { withTimezone: true, mode: 'date' }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true, mode: 'date' }).notNull().defaultNow(),
  },
  (t) => [
    primaryKey({
      name: 'pk_classroom_subject_offerings',
      columns: [t.classroomGroupId, t.subjectId],
    }),
    foreignKey({
      name: 'fk_offerings_classroom_group_id',
      columns: [t.classroomGroupId],
      foreignColumns: [classroomGroups.classroomGroupId],
    }).onDelete('cascade'),
    foreignKey({
      name: 'fk_offerings_subject_id',
      columns: [t.subjectId],
      foreignColumns: [subjects.subjectId],
    }).onDelete('restrict'),
    unique('uq_classroom_schedule_slot').on(t.classroomGroupId, t.scheduleSlot),
    index('idx_offerings_teacher_id').on(t.teacherId),
  ],
);

export const catalogAuditEvents = pgTable(
  'catalog_audit_events',
  {
    eventId: uuid('event_id').primaryKey(), // UUIDv7
    aggregateType: varchar('aggregate_type', { length: 40 }).notNull(), // 'COURSE' | 'CLASSROOM_GROUP'
    aggregateId: uuid('aggregate_id').notNull(),
    eventType: varchar('event_type', { length: 60 }).notNull(),
    details: jsonb('details').$type<Record<string, unknown>>().notNull().default(sql`'{}'::jsonb`),
    actorId: uuid('actor_id').notNull(),
    correlationId: uuid('correlation_id').notNull(),
    idempotencyKey: uuid('idempotency_key').notNull(), // ADR-009
    occurredAt: timestamp('occurred_at', { withTimezone: true, mode: 'date' }).notNull().defaultNow(),
  },
  (t) => [
    unique('uq_catalog_audit_events_idempotency_key').on(t.idempotencyKey),
    index('idx_catalog_audit_events_aggregate').on(t.aggregateType, t.aggregateId, t.occurredAt),
  ],
);

export const ACADEMIC_CATALOG_CONSTRAINTS = {
  coursesIdempotencyKey: 'uq_courses_idempotency_key',
  coursesActiveName: 'uq_courses_active_name',
  subjectsCourseName: 'uq_subjects_course_name',
  classroomGroupsIdempotencyKey: 'uq_classroom_groups_idempotency_key',
  classroomScheduleSlot: 'uq_classroom_schedule_slot',
  auditIdempotencyKey: 'uq_catalog_audit_events_idempotency_key',
} as const;

export type CourseRow = typeof courses.$inferSelect;
export type NewCourseRow = typeof courses.$inferInsert;
export type SubjectRow = typeof subjects.$inferSelect;
export type NewSubjectRow = typeof subjects.$inferInsert;
export type ClassroomGroupRow = typeof classroomGroups.$inferSelect;
export type NewClassroomGroupRow = typeof classroomGroups.$inferInsert;
export type ClassroomSubjectOfferingRow = typeof classroomSubjectOfferings.$inferSelect;
export type NewClassroomSubjectOfferingRow = typeof classroomSubjectOfferings.$inferInsert;
export type CatalogAuditEventRow = typeof catalogAuditEvents.$inferSelect;