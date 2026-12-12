import { sql } from 'drizzle-orm';
import { bigint, check, index, pgEnum, pgTable, timestamp, unique, uuid, varchar } from 'drizzle-orm/pg-core';

/** Reservas de upload (spec 02 §9, ADR-025). A chave do objeto no S3 é `files/<file_id>`. */
export const fileUploadPurposeEnum = pgEnum('file_upload_purpose', ['LESSON_MATERIAL', 'ABSENCE_JUSTIFICATION']);
export const fileUploadStatusEnum = pgEnum('file_upload_status', ['PENDING', 'ATTACHED', 'RELEASED']);

export const fileUploads = pgTable(
  'file_uploads',
  {
    fileId: uuid('file_id').primaryKey(),
    purpose: fileUploadPurposeEnum('purpose').notNull(),
    status: fileUploadStatusEnum('status').notNull().default('PENDING'),
    ownerUserId: uuid('owner_user_id').notNull(),
    originalFileName: varchar('original_file_name', { length: 255 }).notNull(),
    contentType: varchar('content_type', { length: 150 }).notNull(),
    declaredSizeBytes: bigint('declared_size_bytes', { mode: 'number' }).notNull(),
    sizeBytes: bigint('size_bytes', { mode: 'number' }),
    idempotencyKey: uuid('idempotency_key').notNull(),
    expiresAt: timestamp('expires_at', { withTimezone: true, mode: 'date' }),
    attachedAt: timestamp('attached_at', { withTimezone: true, mode: 'date' }),
    releasedAt: timestamp('released_at', { withTimezone: true, mode: 'date' }),
    createdAt: timestamp('created_at', { withTimezone: true, mode: 'date' }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true, mode: 'date' }).notNull().defaultNow(),
  },
  (t) => [
    unique('uq_file_uploads_idempotency_key').on(t.idempotencyKey),
    check('chk_file_uploads_declared_size', sql`${t.declaredSizeBytes} > 0`),
    check('chk_file_uploads_size', sql`${t.sizeBytes} IS NULL OR ${t.sizeBytes} > 0`),
    check('chk_file_uploads_expiry', sql`(${t.status} = 'PENDING') = (${t.expiresAt} IS NOT NULL)`),
    index('idx_file_uploads_purge')
      .on(t.status, t.expiresAt, t.createdAt)
      .where(sql`${t.status} IN ('PENDING', 'RELEASED')`),
  ],
);

export type FileUploadRow = typeof fileUploads.$inferSelect;
