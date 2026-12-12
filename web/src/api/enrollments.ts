import { z } from 'zod'
import { http, parseResponse, withIdempotency } from './client'
import { paginated } from './pagination'

export const enrollmentStatusSchema = z.enum(['PENDING', 'ACTIVE', 'LOCKED', 'CANCELED', 'COMPLETED', 'FAILED'])
export type EnrollmentStatus = z.infer<typeof enrollmentStatusSchema>

export const lockRequestStatusSchema = z.enum(['PENDING', 'APPROVED', 'REJECTED', 'CANCELED'])
export type LockRequestStatus = z.infer<typeof lockRequestStatusSchema>

const studentSchema = z.object({
  memberId: z.string(),
  fullName: z.string(),
  email: z.string(),
  phone: z.string(),
})

const lockRequestSchema = z.object({
  status: lockRequestStatusSchema,
  reason: z.string(),
  response: z.string().nullable(),
  requestedAt: z.string(),
  decidedAt: z.string().nullable(),
  decidedById: z.string().nullable(),
})

export const enrollmentSchema = z.object({
  enrollmentId: z.string(),
  status: enrollmentStatusSchema,
  studentId: z.string(),
  student: studentSchema.nullable(),
  courseId: z.string(),
  classroomGroupId: z.string(),
  subjectIds: z.array(z.string()),
  sortKey: z.number(),
  statusReason: z.string().nullable(),
  lockRequest: lockRequestSchema.nullable(),
  createdAt: z.string(),
  updatedAt: z.string(),
})

export type Enrollment = z.infer<typeof enrollmentSchema>

const activeEnrollmentScopeSchema = z.object({
  classroomGroupId: z.string(),
  subjectIds: z.array(z.string()),
})

const enrollmentPageSchema = paginated(enrollmentSchema)
const enrollmentScopePageSchema = paginated(activeEnrollmentScopeSchema)

export interface ListEnrollmentsQuery {
  page?: number
  limit?: number
  studentId?: string
  classroomGroupId?: string
  status?: EnrollmentStatus
  lockRequestStatus?: LockRequestStatus
}

export interface CreateEnrollmentInput {
  studentId: string
  courseId: string
  classroomGroupId: string
  subjectIds: string[]
  sortKey: number
}

const createdEnrollmentSchema = enrollmentSchema.omit({ student: true, lockRequest: true })

export async function listEnrollments(query: ListEnrollmentsQuery, signal?: AbortSignal) {
  const { data } = await http.get('/enrollments', { params: query, signal })
  return parseResponse(enrollmentPageSchema, data)
}

export async function createEnrollment(input: CreateEnrollmentInput, idempotencyKey: string) {
  const { data } = await http.post('/enrollments', input, withIdempotency(idempotencyKey))
  return parseResponse(createdEnrollmentSchema, data)
}

export async function activateEnrollment(enrollmentId: string, idempotencyKey: string) {
  await http.patch(`/enrollments/${enrollmentId}/activate`, undefined, withIdempotency(idempotencyKey))
}

export async function lockEnrollment(enrollmentId: string, reason: string | null, idempotencyKey: string) {
  await http.patch(`/enrollments/${enrollmentId}/lock`, { reason }, withIdempotency(idempotencyKey))
}

export async function reactivateEnrollment(enrollmentId: string, idempotencyKey: string) {
  await http.patch(`/enrollments/${enrollmentId}/reactivate`, undefined, withIdempotency(idempotencyKey))
}

export async function requestEnrollmentLock(enrollmentId: string, reason: string, idempotencyKey: string) {
  await http.post(`/enrollments/${enrollmentId}/lock-request`, { reason }, withIdempotency(idempotencyKey))
}

export async function cancelEnrollmentLockRequest(enrollmentId: string, idempotencyKey: string) {
  await http.patch(`/enrollments/${enrollmentId}/lock-request/cancel`, undefined, withIdempotency(idempotencyKey))
}

export async function listStudentActiveEnrollmentScopes(page: number, signal?: AbortSignal) {
  const { data } = await http.get('/enrollments', {
    params: { page, limit: 100, status: 'ACTIVE' },
    signal,
  })
  return parseResponse(enrollmentScopePageSchema, data)
}

/** Caixa de Entrada: `PATCH /api/v1/enrollments/:enrollmentId/lock-request/approve` (tranca a matrícula). */
export async function approveEnrollmentLockRequest(enrollmentId: string, response: string | null, idempotencyKey: string) {
  await http.patch(`/enrollments/${enrollmentId}/lock-request/approve`, { response }, withIdempotency(idempotencyKey))
}

/** Caixa de Entrada: `PATCH /api/v1/enrollments/:enrollmentId/lock-request/reject` (parecer obrigatório). */
export async function rejectEnrollmentLockRequest(enrollmentId: string, response: string, idempotencyKey: string) {
  await http.patch(`/enrollments/${enrollmentId}/lock-request/reject`, { response }, withIdempotency(idempotencyKey))
}
