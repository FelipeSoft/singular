import { v7 as uuidv7 } from 'uuid';
import type { UserRole } from '../http/user-role';
import type { TransactionContext } from '../transaction-context';
import { FileUploadError } from './file-upload-error';
import type { FileUploadProps, FileUploadPurpose, FileUploadRepository } from './file-upload-repository';
import type { CreateUploadFormOutput, ObjectStorageFacade } from './object-storage-facade';

/** Limites por finalidade (spec 01 §4.8.2). */
interface PurposeRule {
  roles: ReadonlyArray<UserRole>;
  maxSizeBytes: number;
  contentTypes: Readonly<Record<string, ReadonlyArray<string>>>;
}

const PDF = { 'application/pdf': ['.pdf'] } as const;
const IMAGES = { 'image/jpeg': ['.jpg', '.jpeg'], 'image/png': ['.png'] } as const;

export const FILE_UPLOAD_RULES: Readonly<Record<FileUploadPurpose, PurposeRule>> = {
  LESSON_MATERIAL: {
    roles: ['TEACHER', 'COORDINATOR'],
    maxSizeBytes: 25 * 1024 * 1024,
    contentTypes: {
      ...PDF,
      'application/vnd.openxmlformats-officedocument.wordprocessingml.document': ['.docx'],
      'application/vnd.openxmlformats-officedocument.presentationml.presentation': ['.pptx'],
      'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet': ['.xlsx'],
      ...IMAGES,
    },
  },
  ABSENCE_JUSTIFICATION: {
    roles: ['STUDENT', 'ADMINISTRATIVE_STAFF', 'COORDINATOR'],
    maxSizeBytes: 10 * 1024 * 1024,
    contentTypes: { ...PDF, ...IMAGES },
  },
};

const RESERVATION_TTL_SECONDS = 15 * 60;

export interface ReserveFileUploadInput {
  purpose: FileUploadPurpose;
  fileName: string;
  contentType: string;
  sizeBytes: number;
  idempotencyKey: string;
  actorUserId: string;
  actorRole: UserRole;
  correlationId: string;
}

export interface ReserveFileUploadOutput {
  fileId: string;
  upload: CreateUploadFormOutput;
  expiresAt: Date;
  /** `true` quando a chave de idempotência já tinha esta reserva (o controller responde `200`). */
  replayed?: boolean;
}

export interface ConsumeFileUploadInput {
  fileId: string;
  purpose: FileUploadPurpose;
  actorUserId: string;
  actorRole: UserRole;
  correlationId: string;
  transaction?: TransactionContext;
}

export interface ConsumedFile {
  fileId: string;
  objectKey: string;
  originalFileName: string;
  contentType: string;
  sizeBytes: number;
}

export interface ReleaseFileInput {
  fileId: string;
  correlationId: string;
  transaction?: TransactionContext;
}

export interface FindAttachedFilesInput {
  fileIds: string[];
  correlationId: string;
}

export interface PurgeExpiredUploadsInput {
  now?: Date;
  batchSize?: number;
  correlationId: string;
}

export interface PurgeExpiredUploadsOutput {
  purged: number;
  failed: number;
}

export function objectKeyFor(fileId: string): string {
  return `files/${fileId}`;
}

function extensionOf(fileName: string): string {
  const dot = fileName.lastIndexOf('.');
  return dot < 0 ? '' : fileName.slice(dot).toLowerCase();
}

/** Porta compartilhada de reservas de upload (spec 01 §4.8.5, ADR-025). */
export class FileUploadFacade {
  constructor(
    private readonly fileUploadRepository: FileUploadRepository,
    private readonly objectStorageFacade: ObjectStorageFacade,
    private readonly now: () => Date = () => new Date(),
  ) {}

  async reserveUpload(input: ReserveFileUploadInput): Promise<ReserveFileUploadOutput> {
    const rule = FILE_UPLOAD_RULES[input.purpose];
    if (!rule.roles.includes(input.actorRole)) {
      throw FileUploadError.forbidden(`Role ${input.actorRole} cannot upload files for ${input.purpose}.`);
    }
    const contentType = input.contentType.trim().toLowerCase();
    const extensions = rule.contentTypes[contentType];
    if (!extensions || !extensions.includes(extensionOf(input.fileName))) {
      throw FileUploadError.typeNotAllowed(input.contentType, input.purpose);
    }
    if (input.sizeBytes > rule.maxSizeBytes) {
      throw FileUploadError.tooLarge(input.sizeBytes, rule.maxSizeBytes);
    }

    const existing = await this.fileUploadRepository.findByIdempotencyKey(input.idempotencyKey);
    if (existing) {
      const samePayload =
        existing.ownerUserId === input.actorUserId &&
        existing.purpose === input.purpose &&
        existing.originalFileName === input.fileName &&
        existing.contentType === contentType &&
        existing.declaredSizeBytes === input.sizeBytes;
      if (!samePayload) throw FileUploadError.idempotencyKeyConflict(input.idempotencyKey);
      return { ...(await this.formFor(existing, input.correlationId)), replayed: true };
    }

    const now = this.now();
    const props: FileUploadProps = {
      fileId: uuidv7(),
      purpose: input.purpose,
      status: 'PENDING',
      ownerUserId: input.actorUserId,
      originalFileName: input.fileName,
      contentType,
      declaredSizeBytes: input.sizeBytes,
      sizeBytes: null,
      idempotencyKey: input.idempotencyKey,
      expiresAt: new Date(now.getTime() + RESERVATION_TTL_SECONDS * 1000),
      attachedAt: null,
      releasedAt: null,
      createdAt: now,
      updatedAt: now,
    };
    // O formulário é gerado antes de gravar: se o S3 estiver fora, nada fica pendurado.
    const output = await this.formFor(props, input.correlationId);
    try {
      await this.fileUploadRepository.insert(props);
    } catch (error) {
      // Corrida com a mesma chave: a outra requisição venceu, então vale o replay.
      const winner = await this.fileUploadRepository.findByIdempotencyKey(input.idempotencyKey);
      if (!winner) throw error;
      return this.reserveUpload(input);
    }
    return output;
  }

  async consumeUpload(input: ConsumeFileUploadInput): Promise<ConsumedFile> {
    const file = await this.fileUploadRepository.findById(input.fileId, input.transaction);
    if (!file) throw FileUploadError.notFound(input.fileId);
    if (file.ownerUserId !== input.actorUserId) {
      throw FileUploadError.forbidden(`File upload ${input.fileId} belongs to another user.`);
    }
    if (file.purpose !== input.purpose) throw FileUploadError.purposeMismatch(input.fileId, input.purpose);
    if (file.status !== 'PENDING') throw FileUploadError.alreadyUsed(input.fileId);

    const objectKey = objectKeyFor(file.fileId);
    const metadata = await this.objectStorageFacade.getObjectMetadata({ objectKey, correlationId: input.correlationId });
    const now = this.now();
    if (!metadata) {
      if (file.expiresAt && file.expiresAt.getTime() <= now.getTime()) {
        await this.fileUploadRepository.delete(file.fileId, input.transaction);
        const newUpload = await this.reserveUpload({
          purpose: file.purpose,
          fileName: file.originalFileName,
          contentType: file.contentType,
          sizeBytes: file.declaredSizeBytes,
          idempotencyKey: randomIdempotencyKey(),
          actorUserId: input.actorUserId,
          actorRole: input.actorRole,
          correlationId: input.correlationId,
        });
        throw FileUploadError.expired(file.fileId, newUpload);
      }
      throw FileUploadError.notUploaded(file.fileId);
    }

    const rule = FILE_UPLOAD_RULES[file.purpose];
    const storedType = metadata.contentType.split(';')[0]!.trim().toLowerCase();
    if (storedType !== file.contentType || metadata.sizeBytes <= 0 || metadata.sizeBytes > rule.maxSizeBytes) {
      throw FileUploadError.invalidContent(file.fileId);
    }

    await this.fileUploadRepository.update(
      { ...file, status: 'ATTACHED', sizeBytes: metadata.sizeBytes, attachedAt: now, expiresAt: null, updatedAt: now },
      input.transaction,
    );
    return {
      fileId: file.fileId,
      objectKey,
      originalFileName: file.originalFileName,
      contentType: file.contentType,
      sizeBytes: metadata.sizeBytes,
    };
  }

  async releaseFile(input: ReleaseFileInput): Promise<{ released: boolean }> {
    const file = await this.fileUploadRepository.findById(input.fileId, input.transaction);
    if (!file || file.status !== 'ATTACHED') return { released: false };
    const now = this.now();
    await this.fileUploadRepository.update({ ...file, status: 'RELEASED', releasedAt: now, updatedAt: now }, input.transaction);
    return { released: true };
  }

  async findAttachedFiles(input: FindAttachedFilesInput): Promise<{ files: ConsumedFile[] }> {
    const ids = [...new Set(input.fileIds)].slice(0, 100);
    const rows = await this.fileUploadRepository.findManyByIds(ids);
    return {
      files: rows
        .filter((row) => row.status === 'ATTACHED')
        .map((row) => ({
          fileId: row.fileId,
          objectKey: objectKeyFor(row.fileId),
          originalFileName: row.originalFileName,
          contentType: row.contentType,
          sizeBytes: row.sizeBytes ?? row.declaredSizeBytes,
        })),
    };
  }

  async purgeExpiredUploads(input: PurgeExpiredUploadsInput): Promise<PurgeExpiredUploadsOutput> {
    const candidates = await this.fileUploadRepository.findPurgeable(input.now ?? this.now(), input.batchSize ?? 100);
    let purged = 0;
    let failed = 0;
    for (const file of candidates) {
      try {
        await this.objectStorageFacade.deleteObject({ objectKey: objectKeyFor(file.fileId), correlationId: input.correlationId });
        await this.fileUploadRepository.delete(file.fileId);
        purged += 1;
      } catch {
        // Falha no S3 mantém o registro para a próxima rodada.
        failed += 1;
      }
    }
    return { purged, failed };
  }

  private async formFor(file: FileUploadProps, correlationId: string): Promise<ReserveFileUploadOutput> {
    const rule = FILE_UPLOAD_RULES[file.purpose];
    const expiresAt = file.expiresAt ?? new Date(this.now().getTime() + RESERVATION_TTL_SECONDS * 1000);
    const remainingSeconds = Math.max(60, Math.floor((expiresAt.getTime() - this.now().getTime()) / 1000));
    const upload = await this.objectStorageFacade.createUploadForm({
      objectKey: objectKeyFor(file.fileId),
      contentType: file.contentType,
      maxSizeBytes: rule.maxSizeBytes,
      originalFileName: file.originalFileName,
      expiresInSeconds: Math.min(remainingSeconds, RESERVATION_TTL_SECONDS),
      correlationId,
    });
    return { fileId: file.fileId, upload, expiresAt };
  }
}

/** A coluna `idempotency_key` é `uuid`; a reserva automática do `410` usa uma chave aleatória (UUIDv4). */
function randomIdempotencyKey(): string {
  return crypto.randomUUID();
}
