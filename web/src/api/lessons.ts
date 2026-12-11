import { z } from 'zod'
import { http, parseResponse } from './client'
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
