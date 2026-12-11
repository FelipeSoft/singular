import type { TransactionContext } from '../shared/transaction-context';

export type FileUploadPurpose = 'LESSON_MATERIAL' | 'ABSENCE_JUSTIFICATION';

export interface ConsumeFileUploadInput {
  fileId: string;
  purpose: FileUploadPurpose;
  actorUserId: string;
  actorRole: 'STUDENT' | 'TEACHER' | 'COORDINATOR' | 'ADMINISTRATIVE_STAFF';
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

export interface ReleaseFileOutput {
  released: boolean;
}

export interface FindAttachedFilesInput {
  fileIds: string[];
  correlationId: string;
}

export interface FindAttachedFilesOutput {
  files: ConsumedFile[];
}

export interface FileUploadLessonConsumerFacade {
  consumeUpload(input: ConsumeFileUploadInput): Promise<ConsumedFile>;
  releaseFile(input: ReleaseFileInput): Promise<ReleaseFileOutput>;
  findAttachedFiles(input: FindAttachedFilesInput): Promise<FindAttachedFilesOutput>;
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export interface SeededUploadRecord extends ConsumedFile {
  purpose: FileUploadPurpose;
  ownerUserId: string;
  status: 'PENDING' | 'ATTACHED' | 'RELEASED';
}

export class StubFileUploadFacade implements FileUploadLessonConsumerFacade {
  readonly consumeCalls: ConsumeFileUploadInput[] = [];
  readonly releaseCalls: ReleaseFileInput[] = [];
  readonly findAttachedCalls: FindAttachedFilesInput[] = [];

  private readonly uploadsById = new Map<string, SeededUploadRecord>();
  private nextFailure: Error | null = null;

  seedUpload(record: SeededUploadRecord): this {
    this.uploadsById.set(record.fileId.toLowerCase(), { ...record });
    return this;
  }

  failNextCallWith(error: Error): this {
    this.nextFailure = error;
    return this;
  }

  private consumeFailure(): void {
    if (this.nextFailure) {
      const failure = this.nextFailure;
      this.nextFailure = null;
      throw failure;
    }
  }

  async consumeUpload(input: ConsumeFileUploadInput): Promise<ConsumedFile> {
    if (!UUID.test(input.fileId)) {
      throw new Error('Invalid fileId: expected a UUID');
    }
    if (!UUID.test(input.actorUserId)) {
      throw new Error('Invalid actorUserId: expected a UUID');
    }
    if (!UUID.test(input.correlationId)) {
      throw new Error('Invalid correlationId: expected a UUID');
    }
    this.consumeCalls.push({ ...input });
    this.consumeFailure();

    const record = this.uploadsById.get(input.fileId.toLowerCase());
    if (!record) {
      throw new Error(`Upload not found: ${input.fileId}`);
    }
    if (record.ownerUserId.toLowerCase() !== input.actorUserId.toLowerCase()) {
      throw new Error('Forbidden upload owner');
    }
    if (record.purpose !== input.purpose) {
      throw new Error(`Upload purpose mismatch: expected ${input.purpose}`);
    }
    if (record.status !== 'PENDING') {
      throw new Error(`Upload already used with status ${record.status}`);
    }

    record.status = 'ATTACHED';
    return {
      fileId: record.fileId,
      objectKey: record.objectKey,
      originalFileName: record.originalFileName,
      contentType: record.contentType,
      sizeBytes: record.sizeBytes,
    };
  }

  async releaseFile(input: ReleaseFileInput): Promise<ReleaseFileOutput> {
    if (!UUID.test(input.fileId)) {
      throw new Error('Invalid fileId: expected a UUID');
    }
    if (!UUID.test(input.correlationId)) {
      throw new Error('Invalid correlationId: expected a UUID');
    }
    this.releaseCalls.push({ ...input });
    this.consumeFailure();

    const record = this.uploadsById.get(input.fileId.toLowerCase());
    if (!record || record.status !== 'ATTACHED') {
      return { released: false };
    }
    record.status = 'RELEASED';
    return { released: true };
  }

  async findAttachedFiles(
    input: FindAttachedFilesInput,
  ): Promise<FindAttachedFilesOutput> {
    if (!Array.isArray(input.fileIds) || input.fileIds.length < 1 || input.fileIds.length > 100) {
      throw new Error('fileIds must contain between 1 and 100 items');
    }
    if (!UUID.test(input.correlationId)) {
      throw new Error('Invalid correlationId: expected a UUID');
    }
    this.findAttachedCalls.push({ ...input, fileIds: [...input.fileIds] });
    this.consumeFailure();

    const files: ConsumedFile[] = [];
    for (const id of input.fileIds) {
      const record = this.uploadsById.get(id.toLowerCase());
      if (record && record.status === 'ATTACHED') {
        files.push({
          fileId: record.fileId,
          objectKey: record.objectKey,
          originalFileName: record.originalFileName,
          contentType: record.contentType,
          sizeBytes: record.sizeBytes,
        });
      }
    }
    return { files };
  }
}