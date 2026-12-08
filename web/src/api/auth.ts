import { z } from 'zod'
import { http, parseResponse, withIdempotency } from './client'

export const roleSchema = z.enum(['STUDENT', 'TEACHER', 'COORDINATOR', 'ADMINISTRATIVE_STAFF'])
export type Role = z.infer<typeof roleSchema>

/** `GET /api/v1/auth/me` (03, IAM §7; ADR-028). */
export const currentSessionSchema = z.object({
  expiresAt: z.string(),
  user: z.object({
    userId: z.string(),
    memberId: z.string().nullable(),
    fullName: z.string().nullable(),
    email: z.string(),
    role: roleSchema,
  }),
})
export type CurrentSession = z.infer<typeof currentSessionSchema>

/** `POST /api/v1/auth/login` (03, IAM §1). O token vai só no cookie HttpOnly. */
export const loginResponseSchema = z.object({
  expiresIn: z.number(),
  user: z.object({ userId: z.string(), memberId: z.string().nullable(), email: z.string(), role: roleSchema }),
})

export async function login(email: string, password: string) {
  const { data } = await http.post('/auth/login', { email, password })
  return parseResponse(loginResponseSchema, data)
}

export async function getCurrentSession(signal?: AbortSignal) {
  const { data } = await http.get('/auth/me', { signal })
  return parseResponse(currentSessionSchema, data)
}

/** `POST /api/v1/auth/logout` (03, IAM §2): exige `X-Idempotency-Key`. */
export async function logout(idempotencyKey: string): Promise<void> {
  await http.post('/auth/logout', undefined, withIdempotency(idempotencyKey))
}
