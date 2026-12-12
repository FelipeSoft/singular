import {
  CreateBucketCommand,
  DeleteObjectCommand,
  GetObjectCommand,
  HeadBucketCommand,
  HeadObjectCommand,
  PutObjectCommand,
  S3Client,
  S3ServiceException,
} from '@aws-sdk/client-s3';
import { createPresignedPost } from '@aws-sdk/s3-presigned-post';
import { getSignedUrl } from '@aws-sdk/s3-request-presigner';
import type { S3Config } from '../config';
import { DependencyTimeoutError, DependencyUnavailableError } from '../errors';

export interface CreateUploadFormInput {
  objectKey: string;
  contentType: string;
  maxSizeBytes: number;
  originalFileName: string;
  expiresInSeconds: number;
  correlationId: string;
}

export interface CreateUploadFormOutput {
  url: string;
  fields: Record<string, string>;
  expiresAt: Date;
}

export interface GetObjectMetadataInput {
  objectKey: string;
  correlationId: string;
}

export interface ObjectMetadata {
  objectKey: string;
  sizeBytes: number;
  contentType: string;
  originalFileName: string | null;
  lastModifiedAt: Date;
}

export interface PutObjectInput {
  objectKey: string;
  content: Uint8Array;
  contentType: string;
  originalFileName?: string | null;
  correlationId: string;
}

export interface PutObjectOutput {
  objectKey: string;
  sizeBytes: number;
}

export interface GetObjectInput {
  objectKey: string;
  correlationId: string;
}

export interface GetObjectOutput {
  content: Uint8Array;
  contentType: string;
}

export interface CreateDownloadUrlInput {
  objectKey: string;
  expiresInSeconds: number;
  downloadFileName?: string | null;
  correlationId: string;
}

export interface CreateDownloadUrlOutput {
  url: string;
  expiresAt: Date;
}

export interface DeleteObjectInput {
  objectKey: string;
  correlationId: string;
}

export interface DeleteObjectOutput {
  deleted: boolean;
}

/** Porta do Object Storage (spec 01 §4.8.1, ADR-024). */
export interface ObjectStorageFacade {
  createUploadForm(input: CreateUploadFormInput): Promise<CreateUploadFormOutput>;
  getObjectMetadata(input: GetObjectMetadataInput): Promise<ObjectMetadata | null>;
  putObject(input: PutObjectInput): Promise<PutObjectOutput>;
  getObject(input: GetObjectInput): Promise<GetObjectOutput | null>;
  createDownloadUrl(input: CreateDownloadUrlInput): Promise<CreateDownloadUrlOutput>;
  deleteObject(input: DeleteObjectInput): Promise<DeleteObjectOutput>;
}

const META_ORIGINAL_NAME = 'original-file-name';
const DEPENDENCY = 'Object Storage';

/** Metadados do S3 só aceitam ASCII: o nome original vai codificado. */
function encodeMeta(value: string): string {
  return encodeURIComponent(value);
}

function decodeMeta(value: string | undefined): string | null {
  if (!value) return null;
  try {
    return decodeURIComponent(value);
  } catch {
    return value;
  }
}

function isNotFound(error: unknown): boolean {
  if (error instanceof S3ServiceException) {
    return error.$metadata.httpStatusCode === 404 || error.name === 'NotFound' || error.name === 'NoSuchKey';
  }
  return false;
}

function toDependencyError(error: unknown): Error {
  const name = (error as { name?: string } | null)?.name;
  if (name === 'TimeoutError' || name === 'RequestTimeout') return new DependencyTimeoutError(DEPENDENCY, { cause: error });
  return new DependencyUnavailableError(DEPENDENCY, { cause: error });
}

function contentDisposition(fileName: string): string {
  const ascii = fileName.replace(/[^\x20-\x7e]/g, '_').replace(/["\\]/g, '_');
  return `attachment; filename="${ascii}"; filename*=UTF-8''${encodeURIComponent(fileName)}`;
}

/** Implementação com o AWS SDK v3: Amazon S3 em produção, MinIO em desenvolvimento (ADR-026). */
export class S3ObjectStorageFacade implements ObjectStorageFacade {
  private readonly client: S3Client;

  constructor(private readonly config: S3Config) {
    this.client = new S3Client({
      region: config.region,
      forcePathStyle: config.forcePathStyle,
      ...(config.endpoint ? { endpoint: config.endpoint } : {}),
      ...(config.accessKeyId && config.secretAccessKey
        ? { credentials: { accessKeyId: config.accessKeyId, secretAccessKey: config.secretAccessKey } }
        : {}),
    });
  }

  /** Desenvolvimento: cria o bucket do MinIO se ainda não existir (em produção o bucket é provisionado à parte). */
  async ensureBucket(): Promise<void> {
    try {
      await this.client.send(new HeadBucketCommand({ Bucket: this.config.bucket }));
    } catch (error) {
      if (!isNotFound(error)) throw toDependencyError(error);
      await this.client.send(new CreateBucketCommand({ Bucket: this.config.bucket }));
    }
  }

  async createUploadForm(input: CreateUploadFormInput): Promise<CreateUploadFormOutput> {
    try {
      const { url, fields } = await createPresignedPost(this.client, {
        Bucket: this.config.bucket,
        Key: input.objectKey,
        Conditions: [['content-length-range', 1, input.maxSizeBytes]],
        Fields: {
          'Content-Type': input.contentType,
          [`x-amz-meta-${META_ORIGINAL_NAME}`]: encodeMeta(input.originalFileName),
        },
        Expires: input.expiresInSeconds,
      });
      return { url, fields, expiresAt: new Date(Date.now() + input.expiresInSeconds * 1000) };
    } catch (error) {
      throw toDependencyError(error);
    }
  }

  async getObjectMetadata(input: GetObjectMetadataInput): Promise<ObjectMetadata | null> {
    try {
      const head = await this.client.send(new HeadObjectCommand({ Bucket: this.config.bucket, Key: input.objectKey }));
      return {
        objectKey: input.objectKey,
        sizeBytes: head.ContentLength ?? 0,
        contentType: head.ContentType ?? 'application/octet-stream',
        originalFileName: decodeMeta(head.Metadata?.[META_ORIGINAL_NAME]),
        lastModifiedAt: head.LastModified ?? new Date(),
      };
    } catch (error) {
      if (isNotFound(error)) return null;
      throw toDependencyError(error);
    }
  }

  async putObject(input: PutObjectInput): Promise<PutObjectOutput> {
    try {
      await this.client.send(
        new PutObjectCommand({
          Bucket: this.config.bucket,
          Key: input.objectKey,
          Body: input.content,
          ContentType: input.contentType,
          ...(input.originalFileName ? { Metadata: { [META_ORIGINAL_NAME]: encodeMeta(input.originalFileName) } } : {}),
        }),
      );
      return { objectKey: input.objectKey, sizeBytes: input.content.byteLength };
    } catch (error) {
      throw toDependencyError(error);
    }
  }

  async getObject(input: GetObjectInput): Promise<GetObjectOutput | null> {
    try {
      const result = await this.client.send(new GetObjectCommand({ Bucket: this.config.bucket, Key: input.objectKey }));
      const content = result.Body ? await result.Body.transformToByteArray() : new Uint8Array();
      return { content, contentType: result.ContentType ?? 'application/octet-stream' };
    } catch (error) {
      if (isNotFound(error)) return null;
      throw toDependencyError(error);
    }
  }

  async createDownloadUrl(input: CreateDownloadUrlInput): Promise<CreateDownloadUrlOutput> {
    const expiresIn = Math.min(Math.max(Math.trunc(input.expiresInSeconds), 60), 3600);
    try {
      const url = await getSignedUrl(
        this.client,
        new GetObjectCommand({
          Bucket: this.config.bucket,
          Key: input.objectKey,
          ...(input.downloadFileName ? { ResponseContentDisposition: contentDisposition(input.downloadFileName) } : {}),
        }),
        { expiresIn },
      );
      return { url, expiresAt: new Date(Date.now() + expiresIn * 1000) };
    } catch (error) {
      throw toDependencyError(error);
    }
  }

  async deleteObject(input: DeleteObjectInput): Promise<DeleteObjectOutput> {
    const existing = await this.getObjectMetadata(input);
    if (!existing) return { deleted: false };
    try {
      await this.client.send(new DeleteObjectCommand({ Bucket: this.config.bucket, Key: input.objectKey }));
      return { deleted: true };
    } catch (error) {
      throw toDependencyError(error);
    }
  }
}

/** Sem `S3_BUCKET` configurado: toda operação responde `503 SERVICE_UNAVAILABLE`. */
export class UnavailableObjectStorageFacade implements ObjectStorageFacade {
  private fail(): never {
    throw new DependencyUnavailableError(DEPENDENCY);
  }
  async createUploadForm(): Promise<CreateUploadFormOutput> {
    return this.fail();
  }
  async getObjectMetadata(): Promise<ObjectMetadata | null> {
    return this.fail();
  }
  async putObject(): Promise<PutObjectOutput> {
    return this.fail();
  }
  async getObject(): Promise<GetObjectOutput | null> {
    return this.fail();
  }
  async createDownloadUrl(): Promise<CreateDownloadUrlOutput> {
    return this.fail();
  }
  async deleteObject(): Promise<DeleteObjectOutput> {
    return this.fail();
  }
}
