import { foreignKey, index, pgEnum, pgTable, text, timestamp, unique, uuid, varchar } from 'drizzle-orm/pg-core';
import { MemberAffiliationType } from '../domain/member-affiliation-type';
import { MemberStatus } from '../domain/member-status';

/**
 * Schema Drizzle do BC People Management, espelhando `specs/02-database-schema.md` §1 (enums) e §3.
 * Constraints UNIQUE com nome explícito, como no IAM (A7), para o repositório classificar o `23505`.
 */
export const memberStatusEnum = pgEnum('member_status', Object.values(MemberStatus) as [MemberStatus, ...MemberStatus[]]);
export const memberAffiliationTypeEnum = pgEnum(
  'member_affiliation_type',
  Object.values(MemberAffiliationType) as [MemberAffiliationType, ...MemberAffiliationType[]],
);

export const members = pgTable(
  'members',
  {
    memberId: uuid('member_id').primaryKey(), // UUIDv7
    userId: uuid('user_id'), // referência lógica ao IAM (sem FK cruzada)
    fullName: varchar('full_name', { length: 150 }).notNull(),
    cpf: varchar('cpf', { length: 11 }).notNull(),
    cnpj: varchar('cnpj', { length: 14 }),
    phoneCountryCode: varchar('phone_country_code', { length: 5 }).notNull(),
    phoneAreaCode: varchar('phone_area_code', { length: 5 }).notNull(),
    phoneNumber: varchar('phone_number', { length: 15 }).notNull(),
    email: varchar('email', { length: 255 }).notNull(),
    addressStreet: varchar('address_street', { length: 255 }).notNull(),
    addressNumber: varchar('address_number', { length: 20 }).notNull(),
    addressComplement: varchar('address_complement', { length: 120 }),
    addressNeighborhood: varchar('address_neighborhood', { length: 120 }).notNull(),
    addressCity: varchar('address_city', { length: 120 }).notNull(),
    addressState: varchar('address_state', { length: 50 }).notNull(),
    addressZipCode: varchar('address_zip_code', { length: 15 }).notNull(),
    addressCountry: varchar('address_country', { length: 60 }).notNull(),
    status: memberStatusEnum('status').notNull().default('ACTIVE'),
    memberAffiliationType: memberAffiliationTypeEnum('member_affiliation_type').notNull(),
    idempotencyKey: uuid('idempotency_key'), // ADR-009
    createdAt: timestamp('created_at', { withTimezone: true, mode: 'date' }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true, mode: 'date' }).notNull().defaultNow(),
  },
  (t) => [
    unique('uq_members_user_id').on(t.userId),
    unique('uq_members_cpf').on(t.cpf),
    unique('uq_members_cnpj').on(t.cnpj),
    unique('uq_members_email').on(t.email),
    unique('uq_members_idempotency_key').on(t.idempotencyKey),
    index('idx_members_affiliation_status').on(t.memberAffiliationType, t.status),
  ],
);

export const memberAuditEvents = pgTable(
  'member_audit_events',
  {
    eventId: uuid('event_id').primaryKey(), // UUIDv7
    memberId: uuid('member_id').notNull(),
    eventType: varchar('event_type', { length: 60 }).notNull(),
    previousStatus: memberStatusEnum('previous_status'),
    newStatus: memberStatusEnum('new_status').notNull(),
    reason: text('reason'),
    actorId: uuid('actor_id').notNull(),
    correlationId: uuid('correlation_id').notNull(),
    idempotencyKey: uuid('idempotency_key').notNull(), // ADR-009
    occurredAt: timestamp('occurred_at', { withTimezone: true, mode: 'date' }).notNull().defaultNow(),
  },
  (t) => [
    foreignKey({ name: 'fk_member_audit_events_member_id', columns: [t.memberId], foreignColumns: [members.memberId] }).onDelete('restrict'),
    unique('uq_member_audit_events_idempotency_key').on(t.idempotencyKey),
    index('idx_member_audit_events_member_id').on(t.memberId, t.occurredAt),
  ],
);

export const MEMBER_CONSTRAINTS = {
  userId: 'uq_members_user_id',
  cpf: 'uq_members_cpf',
  cnpj: 'uq_members_cnpj',
  email: 'uq_members_email',
  idempotencyKey: 'uq_members_idempotency_key',
  auditIdempotencyKey: 'uq_member_audit_events_idempotency_key',
} as const;

export type MemberRow = typeof members.$inferSelect;
