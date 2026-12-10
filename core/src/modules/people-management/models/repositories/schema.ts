import { foreignKey, index, pgEnum, pgTable, text, timestamp, unique, uuid, varchar } from 'drizzle-orm/pg-core';
import { MemberAffiliationType } from '../domain/member-affiliation-type';
import { MemberStatus } from '../domain/member-status';

export const memberStatusEnum = pgEnum('member_status', Object.values(MemberStatus) as [MemberStatus, ...MemberStatus[]]);
export const memberAffiliationTypeEnum = pgEnum(
  'member_affiliation_type',
  Object.values(MemberAffiliationType) as [MemberAffiliationType, ...MemberAffiliationType[]],
);

export const members = pgTable(
  'members',
  {
    memberId: uuid('member_id').primaryKey(),
    userId: uuid('user_id'),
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
    idempotencyKey: uuid('idempotency_key'),
    createdAt: timestamp('created_at', { withTimezone: true, mode: 'date' }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true, mode: 'date' }).notNull().defaultNow(),
  },
  (t) => [
    unique('uq_members_user_id').on(t.userId),
    unique('uq_members_cpf').on(t.cpf),
    unique('uq_members_email').on(t.email),
    unique('uq_members_idempotency_key').on(t.idempotencyKey),
    index('idx_members_affiliation_status').on(t.memberAffiliationType, t.status),
  ],
);

export const memberAuditEvents = pgTable(
  'member_audit_events',
  {
    eventId: uuid('event_id').primaryKey(),
    memberId: uuid('member_id').notNull(),
    eventType: varchar('event_type', { length: 60 }).notNull(),
    previousStatus: memberStatusEnum('previous_status'),
    newStatus: memberStatusEnum('new_status').notNull(),
    reason: text('reason'),
    actorId: uuid('actor_id').notNull(),
    correlationId: uuid('correlation_id').notNull(),
    idempotencyKey: uuid('idempotency_key').notNull(),
    occurredAt: timestamp('occurred_at', { withTimezone: true, mode: 'date' }).notNull().defaultNow(),
  },
  (t) => [
    foreignKey({ name: 'fk_member_audit_events_member_id', columns: [t.memberId], foreignColumns: [members.memberId] }).onDelete('restrict'),
    unique('uq_member_audit_events_idempotency_key').on(t.idempotencyKey),
    index('idx_member_audit_events_member_id').on(t.memberId, t.occurredAt),
  ],
);

export const PEOPLE_CONSTRAINTS = {
  membersCpf: 'uq_members_cpf',
  membersEmail: 'uq_members_email',
  membersUserId: 'uq_members_user_id',
  membersIdempotencyKey: 'uq_members_idempotency_key',
  auditIdempotencyKey: 'uq_member_audit_events_idempotency_key',
} as const;

export type MemberRow = typeof members.$inferSelect;
