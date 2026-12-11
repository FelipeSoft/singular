import type { TransactionContext } from '../../../shared/transaction-context';

export type LessonFilePurpose = 'LESSON_MATERIAL' | 'ABSENCE_JUSTIFICATION';

export interface ConsumeLessonFileInput {
  fileId: string;
  purpose: LessonFilePurpose;
  actorUserId: string;
  actorRole: 'STUDENT' | 'TEACHER' | 'COORDINATOR' | 'ADMINISTRATIVE_STAFF';
  correlationId: string;
  transaction?: TransactionContext;
}

export interface ConsumedLessonFile {
  fileId: string;
  objectKey: string;
  originalFileName: string;
  contentType: string;
  sizeBytes: number;
}

export interface ReleaseLessonFileInput {
  fileId: string;
  correlationId: string;
  transaction?: TransactionContext;
}

export interface ReleaseLessonFileOutput {
  released: boolean;
}

export interface FindAttachedLessonFilesInput {
  fileIds: string[];
  correlationId: string;
}

export interface FindAttachedLessonFilesOutput {
  files: ConsumedLessonFile[];
}

export interface FileUploadLessonConsumerContract {
  consumeUpload(input: ConsumeLessonFileInput): Promise<ConsumedLessonFile>;
  releaseFile(input: ReleaseLessonFileInput): Promise<ReleaseLessonFileOutput>;
  findAttachedFiles(input: FindAttachedLessonFilesInput): Promise<FindAttachedLessonFilesOutput>;
}
