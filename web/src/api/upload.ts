import { z } from 'zod'
import { ApiError, http, parseResponse, withIdempotency } from './client'

/** Finalidades da reserva (01 §4.8.2). */
export const filePurposeSchema = z.enum(['LESSON_MATERIAL', 'ABSENCE_JUSTIFICATION'])
export type FilePurpose = z.infer<typeof filePurposeSchema>

export const uploadReservationSchema = z.object({
  fileId: z.string(),
  upload: z.object({
    url: z.string().url(),
    fields: z.record(z.string(), z.string()),
    expiresAt: z.string(),
  }),
  expiresAt: z.string(),
})
export type UploadReservation = z.infer<typeof uploadReservationSchema>

export interface RequestUploadInput {
  purpose: FilePurpose
  fileName: string
  contentType: string
  sizeBytes: number
}

/** O navegador às vezes não informa o tipo (comum com .docx no Windows): deduz pela extensão. */
const TYPES_BY_EXTENSION: Record<string, string> = {
  pdf: 'application/pdf',
  docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  pptx: 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
  xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  png: 'image/png',
}

export function contentTypeOf(file: File): string {
  const extension = file.name.split('.').pop()?.toLowerCase() ?? ''
  return TYPES_BY_EXTENSION[extension] ?? (file.type || 'application/octet-stream')
}

/** `POST /api/v1/files/upload-requests` (03, "Infraestrutura: Upload de Arquivos"). */
export async function requestUpload(input: RequestUploadInput, idempotencyKey: string): Promise<UploadReservation> {
  const { data } = await http.post('/files/upload-requests', input, withIdempotency(idempotencyKey))
  return parseResponse(uploadReservationSchema, data)
}

/** Envia o arquivo direto ao storage: todos os campos do formulário assinado e, por último, `file`. */
async function sendToStorage(file: File, reservation: UploadReservation, signal?: AbortSignal): Promise<void> {
  const form = new FormData()
  for (const [name, value] of Object.entries(reservation.upload.fields)) form.append(name, value)
  form.append('file', file)
  let response: Response
  try {
    response = await fetch(reservation.upload.url, { method: 'POST', body: form, signal })
  } catch (error) {
    if (signal?.aborted) throw error
    throw new Error('Não foi possível enviar o arquivo ao armazenamento. Confira sua conexão e tente de novo.', {
      cause: error,
    })
  }
  if (!response.ok) {
    throw new Error('O armazenamento recusou o arquivo. Confira o tipo e o tamanho e tente de novo.')
  }
}

/** Reserva o upload, envia o arquivo direto ao storage e devolve o `fileId` para a rota de negócio. */
export async function uploadFileForPurpose(
  file: File,
  purpose: FilePurpose,
  idempotencyKey: string,
  signal?: AbortSignal,
): Promise<string> {
  const reservation = await requestUpload(
    { purpose, fileName: file.name, contentType: contentTypeOf(file), sizeBytes: file.size },
    idempotencyKey,
  )
  await sendToStorage(file, reservation, signal)
  return reservation.fileId
}

/**
 * Executa a rota que consome o arquivo (anexar material, enviar justificativa). Se a reserva venceu
 * antes de o arquivo chegar (`410 FILE_UPLOAD_EXPIRED`), reenvia com a reserva nova do `newUpload`
 * e tenta de novo uma vez.
 */
export async function consumeUploadedFile<T>(
  file: File,
  fileId: string,
  consume: (fileId: string) => Promise<T>,
  signal?: AbortSignal,
): Promise<T> {
  try {
    return await consume(fileId)
  } catch (error) {
    if (!(error instanceof ApiError) || error.code !== 'FILE_UPLOAD_EXPIRED') throw error
    const renewed = uploadReservationSchema.safeParse(error.extensions.newUpload)
    if (!renewed.success) throw error
    await sendToStorage(file, renewed.data, signal)
    return consume(renewed.data.fileId)
  }
}
