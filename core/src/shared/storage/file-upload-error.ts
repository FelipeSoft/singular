import type { ReserveFileUploadOutput } from './file-upload-facade';

/** Erros da reserva de upload (spec 01 §4.8.7). Seguem o contrato estrutural `DomainProblemError`. */
export class FileUploadError extends Error {
  readonly context = 'FileUpload';
  readonly validation: [] = [];
  /** Campos extras do corpo RFC 7807 (ex.: `newUpload` no `410`). */
  readonly extensions: Record<string, unknown>;

  private constructor(
    readonly code: string,
    readonly title: string,
    readonly statusCode: number,
    readonly details: string,
    extensions: Record<string, unknown> = {},
  ) {
    super(details);
    this.name = 'FileUploadError';
    this.extensions = extensions;
  }

  static notFound(fileId: string) {
    return new FileUploadError('FILE_UPLOAD_NOT_FOUND', 'File upload not found', 404, `File upload ${fileId} was not found.`);
  }

  static forbidden(details: string) {
    return new FileUploadError('FORBIDDEN', 'Forbidden', 403, details);
  }

  static typeNotAllowed(contentType: string, purpose: string) {
    return new FileUploadError(
      'FILE_UPLOAD_TYPE_NOT_ALLOWED',
      'File type not allowed',
      422,
      `The file type ${contentType} (or its extension) is not allowed for ${purpose}.`,
    );
  }

  static tooLarge(sizeBytes: number, maxSizeBytes: number) {
    return new FileUploadError(
      'FILE_UPLOAD_TOO_LARGE',
      'File too large',
      422,
      `The file (${sizeBytes} bytes) exceeds the maximum size allowed for this purpose (${maxSizeBytes} bytes).`,
    );
  }

  static purposeMismatch(fileId: string, expected: string) {
    return new FileUploadError('FILE_UPLOAD_PURPOSE_MISMATCH', 'File purpose mismatch', 422, `File upload ${fileId} was not reserved for ${expected}.`);
  }

  static alreadyUsed(fileId: string) {
    return new FileUploadError('FILE_UPLOAD_ALREADY_USED', 'File already used', 409, `File upload ${fileId} was already used.`);
  }

  static notUploaded(fileId: string) {
    return new FileUploadError('FILE_UPLOAD_NOT_UPLOADED', 'File not uploaded', 422, `File ${fileId} was not uploaded to storage yet.`);
  }

  static invalidContent(fileId: string) {
    return new FileUploadError(
      'FILE_UPLOAD_INVALID_CONTENT',
      'Invalid file content',
      422,
      `The stored file ${fileId} does not match the declared type or exceeds the size limit.`,
    );
  }

  static expired(fileId: string, newUpload: ReserveFileUploadOutput) {
    return new FileUploadError('FILE_UPLOAD_EXPIRED', 'File upload expired', 410, `File upload ${fileId} expired before the file was uploaded.`, {
      newUpload: {
        fileId: newUpload.fileId,
        upload: { ...newUpload.upload, expiresAt: newUpload.upload.expiresAt.toISOString() },
        expiresAt: newUpload.expiresAt.toISOString(),
      },
    });
  }

  static idempotencyKeyConflict(idempotencyKey: string) {
    return new FileUploadError(
      'FILE_UPLOAD_IDEMPOTENCY_KEY_CONFLICT',
      'Idempotency key conflict',
      422,
      `The idempotency key ${idempotencyKey} was already used with a different payload.`,
    );
  }
}
