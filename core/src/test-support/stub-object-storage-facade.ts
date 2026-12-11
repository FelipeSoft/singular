import type {
  CreateLessonDownloadUrlInput,
  CreateLessonDownloadUrlOutput,
  ObjectStorageLessonConsumerContract,
} from '../modules/lessons/facades/object-storage-contract';

export type CreateDownloadUrlInput = CreateLessonDownloadUrlInput;
export type CreateDownloadUrlOutput = CreateLessonDownloadUrlOutput;
export type ObjectStorageLessonConsumerFacade = ObjectStorageLessonConsumerContract;

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export class StubObjectStorageFacade implements ObjectStorageLessonConsumerFacade {
  readonly downloadUrlCalls: CreateDownloadUrlInput[] = [];
  private readonly urlsByKey = new Map<string, { url: string; expiresAt: Date }>();
  private nextFailure: Error | null = null;

  seedDownloadUrl(objectKey: string, url: string, expiresAt: Date): this {
    this.urlsByKey.set(objectKey, { url, expiresAt: new Date(expiresAt) });
    return this;
  }

  failNextCallWith(error: Error): this {
    this.nextFailure = error;
    return this;
  }

  async createDownloadUrl(
    input: CreateDownloadUrlInput,
  ): Promise<CreateDownloadUrlOutput> {
    if (typeof input.objectKey !== 'string' || input.objectKey.trim().length === 0) {
      throw new Error('Invalid objectKey');
    }
    if (input.expiresInSeconds < 60 || input.expiresInSeconds > 3600) {
      throw new Error('expiresInSeconds must be between 60 and 3600');
    }
    if (!UUID.test(input.correlationId)) {
      throw new Error('Invalid correlationId: expected a UUID');
    }
    this.downloadUrlCalls.push({ ...input });

    if (this.nextFailure) {
      const failure = this.nextFailure;
      this.nextFailure = null;
      throw failure;
    }

    const seeded = this.urlsByKey.get(input.objectKey);
    if (seeded) {
      return { url: seeded.url, expiresAt: new Date(seeded.expiresAt) };
    }

    const expiresAt = new Date(Date.now() + input.expiresInSeconds * 1000);
    return {
      url: `https://storage.local/${input.objectKey}`,
      expiresAt,
    };
  }
}