export interface CreateLessonDownloadUrlInput {
  objectKey: string;
  expiresInSeconds: number;
  downloadFileName?: string | null;
  correlationId: string;
}

export interface CreateLessonDownloadUrlOutput {
  url: string;
  expiresAt: Date;
}

export interface ObjectStorageLessonConsumerContract {
  createDownloadUrl(input: CreateLessonDownloadUrlInput): Promise<CreateLessonDownloadUrlOutput>;
}
