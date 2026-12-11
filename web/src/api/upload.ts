import { z } from 'zod'
import { http, parseResponse, withIdempotency } from './client'

export const filePurposeSchema = z.enum(['LESSON_MATERIAL', 'JUSTIFICATION_ATTACHMENT'])
export type FilePurpose = z.infer<typeof filePurposeSchema>

export const uploadUrlResponseSchema = z.object({
  fileId: z.string(),
  uploadUrl: z.string().url(),
  requiredHeaders: z.record(z.string(), z.string()),
  expiresAt: z.string(),
})
export type UploadUrlResponse = z.infer<typeof uploadUrlResponseSchema>

export interface RequestUploadUrlInput {
  purpose: FilePurpose
  originalName: string
  mimeType: string
  sizeBytes: number
}

/** `POST /api/v1/files/upload-url` (03, File Upload §1; ADR-012, ADR-015). */
export async function requestUploadUrl(input: RequestUploadUrlInput, idempotencyKey: string): Promise<UploadUrlResponse> {
  const { data } = await http.post('/files/upload-url', input, withIdempotency(idempotencyKey))
  return parseResponse(uploadUrlResponseSchema, data)
}

/** Envia os bytes diretamente ao storage pela URL pré-assinada e retorna o `fileId` confirmado. */
export async function uploadFileForPurpose(
  file: File,
  purpose: FilePurpose,
  idempotencyKey: string,
  signal?: AbortSignal,
): Promise<string> {
  const mimeType = file.type || 'application/octet-stream'
  const presigned = await requestUploadUrl(
    {
      purpose,
      originalName: file.name,
      mimeType,
      sizeBytes: file.size,
    },
    idempotencyKey,
  )

  const response = await fetch(presigned.uploadUrl, {
    method: 'PUT',
    headers: {
      'Content-Type': mimeType,
      ...presigned.requiredHeaders,
    },
    body: file,
    signal,
  })

  if (!response.ok) {
    throw new Error('Não foi possível enviar o arquivo anexo. Tente novamente.')
  }

  return presigned.fileId
}