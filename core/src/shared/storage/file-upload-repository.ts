import { and, eq, inArray, isNotNull, lt, or, type SQL } from 'drizzle-orm';
import { unwrapTransactionContext, type DrizzleDatabase } from '../drizzle-transaction';
import type { TransactionContext } from '../transaction-context';
import { fileUploads, type FileUploadRow } from './schema';

export type FileUploadPurpose = 'LESSON_MATERIAL' | 'ABSENCE_JUSTIFICATION';
export type FileUploadStatus = 'PENDING' | 'ATTACHED' | 'RELEASED';

/** Snapshot da reserva (spec 01 §4.8.4). */
export interface FileUploadProps {
  fileId: string;
  purpose: FileUploadPurpose;
  status: FileUploadStatus;
  ownerUserId: string;
  originalFileName: string;
  contentType: string;
  declaredSizeBytes: number;
  sizeBytes: number | null;
  idempotencyKey: string;
  expiresAt: Date | null;
  attachedAt: Date | null;
  releasedAt: Date | null;
  createdAt: Date;
  updatedAt: Date;
}

/** Spec 01 §4.8.6. */
export interface FileUploadRepository {
  insert(props: FileUploadProps, transaction?: TransactionContext): Promise<void>;
  findById(fileId: string, transaction?: TransactionContext): Promise<FileUploadProps | null>;
  findByIdempotencyKey(idempotencyKey: string): Promise<FileUploadProps | null>;
  update(props: FileUploadProps, transaction?: TransactionContext): Promise<void>;
  delete(fileId: string, transaction?: TransactionContext): Promise<void>;
  findManyByIds(fileIds: string[]): Promise<FileUploadProps[]>;
  findPurgeable(now: Date, limit: number): Promise<FileUploadProps[]>;
}

const UNCONSUMED_TTL_MS = 24 * 60 * 60 * 1000;

function toProps(row: FileUploadRow): FileUploadProps {
  return {
    fileId: row.fileId,
    purpose: row.purpose,
    status: row.status,
    ownerUserId: row.ownerUserId,
    originalFileName: row.originalFileName,
    contentType: row.contentType,
    declaredSizeBytes: Number(row.declaredSizeBytes),
    sizeBytes: row.sizeBytes === null ? null : Number(row.sizeBytes),
    idempotencyKey: row.idempotencyKey,
    expiresAt: row.expiresAt,
    attachedAt: row.attachedAt,
    releasedAt: row.releasedAt,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  };
}

export class DrizzleFileUploadRepository implements FileUploadRepository {
  constructor(private readonly db: DrizzleDatabase) {}

  private executor(transaction?: TransactionContext): DrizzleDatabase {
    return transaction ? unwrapTransactionContext(transaction) : this.db;
  }

  async insert(props: FileUploadProps, transaction?: TransactionContext): Promise<void> {
    await this.executor(transaction).insert(fileUploads).values(props);
  }

  async findById(fileId: string, transaction?: TransactionContext): Promise<FileUploadProps | null> {
    const query = this.executor(transaction).select().from(fileUploads).where(eq(fileUploads.fileId, fileId)).limit(1);
    const rows = transaction ? await query.for('update') : await query;
    return rows[0] ? toProps(rows[0]) : null;
  }

  async findByIdempotencyKey(idempotencyKey: string): Promise<FileUploadProps | null> {
    const rows = await this.db.select().from(fileUploads).where(eq(fileUploads.idempotencyKey, idempotencyKey)).limit(1);
    return rows[0] ? toProps(rows[0]) : null;
  }

  async update(props: FileUploadProps, transaction?: TransactionContext): Promise<void> {
    await this.executor(transaction)
      .update(fileUploads)
      .set({
        status: props.status,
        sizeBytes: props.sizeBytes,
        expiresAt: props.expiresAt,
        attachedAt: props.attachedAt,
        releasedAt: props.releasedAt,
        updatedAt: props.updatedAt,
      })
      .where(eq(fileUploads.fileId, props.fileId));
  }

  async delete(fileId: string, transaction?: TransactionContext): Promise<void> {
    await this.executor(transaction).delete(fileUploads).where(eq(fileUploads.fileId, fileId));
  }

  async findManyByIds(fileIds: string[]): Promise<FileUploadProps[]> {
    if (fileIds.length === 0) return [];
    const rows = await this.db.select().from(fileUploads).where(inArray(fileUploads.fileId, fileIds));
    return rows.map(toProps);
  }

  /** Reservas vencidas, envios não consumidos em 24 h e arquivos liberados (spec 01 §4.8.5). */
  async findPurgeable(now: Date, limit: number): Promise<FileUploadProps[]> {
    const conditions: SQL[] = [
      and(eq(fileUploads.status, 'PENDING'), isNotNull(fileUploads.expiresAt), lt(fileUploads.expiresAt, now))!,
      and(eq(fileUploads.status, 'PENDING'), lt(fileUploads.createdAt, new Date(now.getTime() - UNCONSUMED_TTL_MS)))!,
      eq(fileUploads.status, 'RELEASED'),
    ];
    const rows = await this.db.select().from(fileUploads).where(or(...conditions)).limit(limit);
    return rows.map(toProps);
  }
}
