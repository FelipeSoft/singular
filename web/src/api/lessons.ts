import { z } from 'zod'
import { http, parseResponse, withIdempotency } from './client'
import { paginated } from './pagination'

export const lessonStatusSchema = z.enum(['SCHEDULED', 'TAUGHT', 'CANCELED'])

export const lessonSchema = z.object({
  lessonId: z.string(),
  classroomGroupId: z.string(),
  subjectId: z.string(),
  memberId: z.string(),
  status: lessonStatusSchema,
  content: z.string(),
  scheduledFor: z.string(),
  startTime: z.string(),
  endTime: z.string(),
  lessonDurationMinutes: z.number(),
  room: z.string().nullable(),
  fileIds: z.array(z.string()),
  createdAt: z.string(),
  updatedAt: z.string(),
})

export const lessonListItemSchema = lessonSchema.extend({
  courseName: z.string().nullable(),
  subjectName: z.string().nullable(),
  academicTerm: z.string().nullable(),
  sortKey: z.number().nullable(),
})

export type Lesson = z.infer<typeof lessonSchema>
export type LessonListItem = z.infer<typeof lessonListItemSchema>

export const lessonPageSchema = paginated(lessonListItemSchema)

export interface ListLessonsQuery {
  page?: number
  limit?: number
  classroomGroupId?: string
  subjectId?: string
  memberId?: string
  status?: z.infer<typeof lessonStatusSchema>
  startDate?: string
  endDate?: string
}

export async function listLessons(query: ListLessonsQuery, signal?: AbortSignal) {
  const { data } = await http.get('/lessons', { params: query, signal })
  return parseResponse(lessonPageSchema, data)
}

export async function getLesson(lessonId: string, signal?: AbortSignal) {
  const { data } = await http.get(`/lessons/${lessonId}`, { signal })
  return parseResponse(lessonSchema, data)
}

export const lessonMaterialSchema = z.object({
  fileId: z.string(),
  fileName: z.string(),
  contentType: z.string(),
  sizeBytes: z.number(),
  downloadUrl: z.string(),
  expiresAt: z.string(),
})

export const lessonDetailsSchema = lessonSchema.extend({ materials: z.array(lessonMaterialSchema) })

export type LessonMaterial = z.infer<typeof lessonMaterialSchema>
export type LessonDetails = z.infer<typeof lessonDetailsSchema>
export type LessonStatus = z.infer<typeof lessonStatusSchema>

/** `GET /lessons/:lessonId` com sala e URLs de download dos materiais (válidas por 15 minutos). */
export async function getLessonDetails(lessonId: string, signal?: AbortSignal) {
  const { data } = await http.get(`/lessons/${lessonId}`, { signal })
  return parseResponse(lessonDetailsSchema, data)
}

/** Todas as páginas de `GET /lessons` (agenda semanal, cronograma do aluno). */
export async function listAllLessons(query: Omit<ListLessonsQuery, 'page' | 'limit'>, signal?: AbortSignal) {
  const items: LessonListItem[] = []
  let page = 1
  for (;;) {
    const result = await listLessons({ ...query, page, limit: 100 }, signal)
    items.push(...result.data)
    if (result.data.length === 0 || page * result.meta.limit >= result.meta.total) return items
    page += 1
  }
}

export interface ScheduleLessonInput {
  classroomGroupId: string
  subjectId: string
  memberId: string
  content: string
  scheduledFor: string
  startTime: string
  endTime: string
  lessonDurationMinutes: number
  room: string | null
}

export type UpdateLessonInput = Partial<Pick<ScheduleLessonInput, 'content' | 'scheduledFor' | 'startTime' | 'endTime' | 'lessonDurationMinutes' | 'room'>>

/** Planejamento: `POST /lessons` (TEACHER titular da oferta ou COORDINATOR). */
export async function scheduleLesson(input: ScheduleLessonInput, idempotencyKey: string): Promise<void> {
  await http.post('/lessons', input, withIdempotency(idempotencyKey))
}

/** Planejamento: `PATCH /lessons/:lessonId`, só enquanto a aula está agendada. */
export async function updateLesson(lessonId: string, input: UpdateLessonInput, idempotencyKey: string): Promise<void> {
  await http.patch(`/lessons/${lessonId}`, input, withIdempotency(idempotencyKey))
}

/** Planejamento: `DELETE /lessons/:lessonId`, só aula agendada. */
export async function removeLesson(lessonId: string, idempotencyKey: string): Promise<void> {
  await http.delete(`/lessons/${lessonId}`, withIdempotency(idempotencyKey))
}

const taughtResponseSchema = z.object({ attendanceSheetCount: z.number().optional() }).loose()

/** Execução (dentro do Cronograma): `POST /lessons/:lessonId/teach`. Abre a lista de chamada. */
export async function markLessonAsTaught(lessonId: string, content: string, idempotencyKey: string) {
  const { data } = await http.post(`/lessons/${lessonId}/teach`, { content }, withIdempotency(idempotencyKey))
  return parseResponse(taughtResponseSchema, data)
}

/** Execução (dentro do Cronograma): `POST /lessons/:lessonId/cancel`. */
export async function cancelLesson(lessonId: string, reason: string | null, idempotencyKey: string): Promise<void> {
  await http.post(`/lessons/${lessonId}/cancel`, { reason }, withIdempotency(idempotencyKey))
}

/** Materiais: anexa um arquivo já enviado (`POST /lessons/:lessonId/materials`). */
export async function attachLessonMaterial(lessonId: string, fileId: string, idempotencyKey: string): Promise<void> {
  await http.post(`/lessons/${lessonId}/materials`, { fileId }, withIdempotency(idempotencyKey))
}

/** Materiais: `DELETE /lessons/:lessonId/materials/:fileId`. */
export async function removeLessonMaterial(lessonId: string, fileId: string, idempotencyKey: string): Promise<void> {
  await http.delete(`/lessons/${lessonId}/materials/${fileId}`, withIdempotency(idempotencyKey))
}
