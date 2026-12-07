import { sql } from 'drizzle-orm';
import {
  foreignKey,
  index,
  jsonb,
  pgEnum,
  pgTable,
  text,
  timestamp,
  unique,
  uuid,
  varchar,
} from 'drizzle-orm/pg-core';
import { UserRole } from '../../domain/user-role';
import { UserStatus } from '../../domain/user-status';

/**
 * Schema Drizzle do BC IAM, espelhando `specs/02-database-schema.md` §1 (enums) e §2.
 *
 * Desvios intencionais e aprovados em relação ao DDL do `02`:
 *  1. Constraints UNIQUE com nome explícito (A7), para o repositório distinguir
 *     `23505` de e-mail vs. chave de idempotência sem depender de nomes gerados pelo PG.
 *  2. Coluna `iam_audit_events.details JSONB NOT NULL DEFAULT '{}'` (A4), para registrar
 *     o `role` atribuído na criação e metadados das alterações (sem valores sensíveis).
 */

export const userRoleEnum = pgEnum('user_role', Object.values(UserRole) as [UserRole, ...UserRole[]]);
export const userStatusEnum = pgEnum('user_status', Object.values(UserStatus) as [UserStatus, ...UserStatus[]]);

export const users = pgTable(
  'users',
  {
    userId: uuid('user_id').primaryKey(), // UUIDv7 gerado na aplicação
    email: varchar('email', { length: 255 }).notNull(),
    passwordHash: text('password_hash').notNull(), // Argon2id
    role: userRoleEnum('role').notNull(),
    status: userStatusEnum('status').notNull().default('ACTIVE'),
    idempotencyKey: uuid('idempotency_key'), // ADR-009
    createdAt: timestamp('created_at', { withTimezone: true, mode: 'date' }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true, mode: 'date' }).notNull().defaultNow(),
  },
  (t) => [
    unique('uq_users_email').on(t.email),
    unique('uq_users_idempotency_key').on(t.idempotencyKey),
    index('idx_users_role_status').on(t.role, t.status),
  ],
);

export const iamAuditEvents = pgTable(
  'iam_audit_events',
  {
    eventId: uuid('event_id').primaryKey(), // UUIDv7
    userId: uuid('user_id').notNull(),
    eventType: varchar('event_type', { length: 60 }).notNull(),
    previousStatus: userStatusEnum('previous_status'),
    newStatus: userStatusEnum('new_status').notNull(),
    actorId: uuid('actor_id').notNull(),
    correlationId: uuid('correlation_id').notNull(),
    idempotencyKey: uuid('idempotency_key').notNull(), // ADR-009
    occurredAt: timestamp('occurred_at', { withTimezone: true, mode: 'date' }).notNull().defaultNow(),
    details: jsonb('details').$type<Record<string, unknown>>().notNull().default(sql`'{}'::jsonb`),
  },
  (t) => [
    foreignKey({
      name: 'fk_iam_audit_events_user_id',
      columns: [t.userId],
      foreignColumns: [users.userId],
    }).onDelete('restrict'),
    unique('uq_iam_audit_events_idempotency_key').on(t.idempotencyKey),
    index('idx_iam_audit_events_user_id').on(t.userId, t.occurredAt),
  ],
);

/** Nomes das constraints usadas pelo repositório para classificar violações `23505`. */
export const IAM_CONSTRAINTS = {
  usersEmail: 'uq_users_email',
  usersIdempotencyKey: 'uq_users_idempotency_key',
  auditIdempotencyKey: 'uq_iam_audit_events_idempotency_key',
} as const;

export type UserRow = typeof users.$inferSelect;
export type NewUserRow = typeof users.$inferInsert;
export type IamAuditEventRow = typeof iamAuditEvents.$inferSelect;
