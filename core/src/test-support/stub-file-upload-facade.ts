import type {
  ConsumeLessonFileInput,
  ConsumedLessonFile,
  FileUploadLessonConsumerContract,
  FindAttachedLessonFilesInput,
  FindAttachedLessonFilesOutput,
  LessonFilePurpose,
  ReleaseLessonFileInput,
  ReleaseLessonFileOutput,
} from '../modules/lessons/facades/file-upload-contract';

export type FileUploadPurpose = LessonFilePurpose;
export type ConsumeFileUploadInput = ConsumeLessonFileInput;
export type ConsumedFile = ConsumedLessonFile;
export type ReleaseFileInput = ReleaseLessonFileInput;
export type ReleaseFileOutput = ReleaseLessonFileOutput;
export type FindAttachedFilesInput = FindAttachedLessonFilesInput;
export type FindAttachedFilesOutput = FindAttachedLessonFilesOutput;
export type FileUploadLessonConsumerFacade = FileUploadLessonConsumerContract;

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