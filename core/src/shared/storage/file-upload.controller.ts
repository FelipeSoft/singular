import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import { createAuthenticator, type AccessTokenVerification } from '../http/auth';
import { requireIdempotencyKey } from '../http/idempotency';
import { getRequestContext } from '../http/request-context';
import type { FileUploadFacade } from './file-upload-facade';
import type { FileUploadPurpose } from './file-upload-repository';

export interface FileUploadControllerDeps {
  tokenVerifier: AccessTokenVerification;
  cookieName: string;
  fileUploadFacade: Pick<FileUploadFacade, 'reserveUpload'>;
}

export const reserveFileUploadSchema = {
  body: {
    type: 'object',
    required: ['purpose', 'fileName', 'contentType', 'sizeBytes'],
    additionalProperties: false,
    properties: {
      purpose: { type: 'string', enum: ['LESSON_MATERIAL', 'ABSENCE_JUSTIFICATION'] },
      fileName: { type: 'string', minLength: 1, maxLength: 255 },
      contentType: { type: 'string', minLength: 1, maxLength: 150 },
      sizeBytes: { type: 'integer', minimum: 1 },
    },
  },
} as const;

/** `POST /api/v1/files/upload-requests` (03, "Infraestrutura: Upload de Arquivos"). */
export function registerFileUploadRoutes(app: FastifyInstance, deps: FileUploadControllerDeps): void {
  const verifySession = createAuthenticator(deps.tokenVerifier, deps.cookieName);
  const authenticate = async (request: FastifyRequest): Promise<void> => {
    if (!request.auth) await verifySession(request);
  };

  app.post(
    '/files/upload-requests',
    { schema: reserveFileUploadSchema, onRequest: [authenticate], preHandler: [requireIdempotencyKey] },
    async (request, reply: FastifyReply) => {
      const ctx = getRequestContext(request);
      const body = request.body as { purpose: FileUploadPurpose; fileName: string; contentType: string; sizeBytes: number };
      const result = await deps.fileUploadFacade.reserveUpload({
        purpose: body.purpose,
        fileName: body.fileName.trim(),
        contentType: body.contentType,
        sizeBytes: body.sizeBytes,
        idempotencyKey: request.idempotencyKey!,
        actorUserId: ctx.actor.userId,
        actorRole: ctx.actor.role,
        correlationId: ctx.correlationId,
      });
      return reply.status(result.replayed ? 200 : 201).send({
        fileId: result.fileId,
        upload: { url: result.upload.url, fields: result.upload.fields, expiresAt: result.upload.expiresAt.toISOString() },
        expiresAt: result.expiresAt.toISOString(),
      });
    },
  );
}
