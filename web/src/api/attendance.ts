import { z } from 'zod'
import { http, parseResponse, withIdempotency } from './client'
import { paginated, paginationMetaSchema } from './pagination'

export const attendanceStatusSchema = z.enum([
  'PENDING',
  'PRESENT',
  'ABSENT',
  'PARTIAL_ABSENCE',
  'EXCUSED_ABSENCE',
])
export type AttendanceStatus = z.infer<typeof attendanceStatusSchema>

export const editableAttendanceStatusSchema = z.enum(['PRESENT', 'ABSENT', 'PARTIAL_ABSENCE'])
export type EditableAttendanceStatus = z.infer<typeof editableAttendanceStatusSchema>

export const justificationStatusSchema = z.enum(['PENDING', 'APPROVED', 'REJECTED'])
export type JustificationStatus = z.infer<typeof justificationStatusSchema>

export const studentRefSchema = z.object({
  memberId: z.string(),
  fullName: z.string(),
  email: z.string(),
  phone: z.string().nullable().optional(),
})

/** `GET /api/v1/attendances` (`presentStudentAttendanceSummary`) */
export const attendanceListItemSchema = z.object({
  attendanceId: z.string(),
  lessonId: z.string(),
  memberId: z.string(),
  student: studentRefSchema.nullable(),
  status: attendanceStatusSchema,
  absenceJustificationId: z.string().nullable(),
  recordedAt: z.string(),
})
export type AttendanceListItem = z.infer<typeof attendanceListItemSchema>

export const attendanceSummarySchema = z.object({
  totalLessons: z.number(),
  presentCount: z.number(),
  absentCount: z.number(),
  partialAbsenceCount: z.number(),
  excusedAbsenceCount: z.number(),
  attendancePercentage: z.number(),
  lowAttendanceRisk: z.boolean(),
})
export type AttendanceSummary = z.infer<typeof attendanceSummarySchema>

export const attendancePageSchema = z.object({
  data: z.array(attendanceListItemSchema),
  summary: attendanceSummarySchema,
  meta: paginationMetaSchema,
})

/** `GET /api/v1/absence-justifications` (`presentAbsenceJustificationsPage`) */
export const absenceJustificationItemSchema = z.object({
  absenceJustificationId: z.string(),
  attendanceId: z.string(),
  lessonId: z.string(),
  memberId: z.string(),
  student: studentRefSchema.nullable(),
  attendanceStatus: attendanceStatusSchema,
  status: justificationStatusSchema,
  reason: z.string(),
  response: z.string().nullable(),
  fileId: z.string().nullable(),
  createdAt: z.string(),
  updatedAt: z.string(),
})
export type AbsenceJustificationItem = z.infer<typeof absenceJustificationItemSchema>

export const absenceJustificationPageSchema = paginated(absenceJustificationItemSchema)

/** `POST /api/v1/attendances/:attendanceId/justifications` (`presentCreatedAbsenceJustification`) */
export const createdAbsenceJustificationSchema = z.object({
  absenceJustificationId: z.string(),
  attendanceId: z.string(),
  status: justificationStatusSchema,
  fileId: z.string().nullable(),
  reason: z.string(),
  response: z.string().nullable(),
  createdAt: z.string(),
  updatedAt: z.string(),
})

/** `POST /api/v1/lessons/:lessonId/attendances` */
export async function recordLessonAttendances(
  lessonId: string,
  records: Array<{ memberId: string; status: EditableAttendanceStatus }>,
  idempotencyKey: string,
): Promise<void> {
  await http.post(`/lessons/${lessonId}/attendances`, { records }, withIdempotency(idempotencyKey))
}

export interface ListAttendancesQuery {
  page?: number
  limit?: number
  memberId?: string
  classroomGroupId?: string
  subjectId?: string
  lessonId?: string
  status?: AttendanceStatus
}

export async function listAttendances(query: ListAttendancesQuery, signal?: AbortSignal) {
  const { data } = await http.get('/attendances', { params: query, signal })
  return parseResponse(attendancePageSchema, data)
}

/** `PATCH /api/v1/attendances/:attendanceId` */
export async function rectifyAttendance(
  attendanceId: string,
  input: { status: EditableAttendanceStatus; reason: string; specialAuthorization?: boolean },
  idempotencyKey: string,
): Promise<void> {
  await http.patch(`/attendances/${attendanceId}`, input, withIdempotency(idempotencyKey))
}

export interface ListAbsenceJustificationsQuery {
  page?: number
  limit?: number
  status?: JustificationStatus
  memberId?: string
  lessonId?: string
}

export async function listAbsenceJustifications(query: ListAbsenceJustificationsQuery, signal?: AbortSignal) {
  const { data } = await http.get('/absence-justifications', { params: query, signal })
  return parseResponse(absenceJustificationPageSchema, data)
}

/** `POST /api/v1/attendances/:attendanceId/justifications` */
export async function submitAbsenceJustification(
  attendanceId: string,
  input: { reason: string; fileId?: string | null },
  idempotencyKey: string,
) {
  const { data } = await http.post(`/attendances/${attendanceId}/justifications`, input, withIdempotency(idempotencyKey))
  return parseResponse(createdAbsenceJustificationSchema, data)
}

/** `PATCH /api/v1/absence-justifications/:absenceJustificationId/approve` */
export async function approveAbsenceJustification(
  absenceJustificationId: string,
  input: { response?: string | null },
  idempotencyKey: string,
): Promise<void> {
  await http.patch(`/absence-justifications/${absenceJustificationId}/approve`, input, withIdempotency(idempotencyKey))
}

/** `PATCH /api/v1/absence-justifications/:absenceJustificationId/reject` */
export async function rejectAbsenceJustification(
  absenceJustificationId: string,
  input: { response: string },
  idempotencyKey: string,
): Promise<void> {
  await http.patch(`/absence-justifications/${absenceJustificationId}/reject`, input, withIdempotency(idempotencyKey))
}
const justificationFileSchema = z.object({
  fileId: z.string(),
  originalFileName: z.string(),
  contentType: z.string(),
  sizeBytes: z.number(),
  url: z.string().url(),
  expiresAt: z.string(),
})

/** `GET /api/v1/absence-justifications/:absenceJustificationId/file`: URL assinada do comprovante (5 min). */
export async function getAbsenceJustificationFile(absenceJustificationId: string, signal?: AbortSignal) {
  const { data } = await http.get(`/absence-justifications/${absenceJustificationId}/file`, { signal })
  return parseResponse(justificationFileSchema, data)
}
