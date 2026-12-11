import { z } from 'zod'
import { http, parseResponse, withIdempotency } from './client'
import { roleSchema, type Role } from './auth'
import { paginated } from './pagination'

/** Contas de acesso (03, IAM §3 a §6). */
export const userStatusSchema = z.enum(['ACTIVE', 'INACTIVE'])

export const userSchema = z.object({
  userId: z.string(),
  email: z.string(),
  role: roleSchema,
  status: userStatusSchema,
  createdAt: z.string(),
  updatedAt: z.string(),
})
export type User = z.infer<typeof userSchema>
export type UserStatus = z.infer<typeof userStatusSchema>

export interface ListUsersQuery {
  page?: number
  limit?: number
  role?: Role
  status?: UserStatus
  /** Trecho do e-mail (03, IAM §6). */
  search?: string
}

const userPageSchema = paginated(userSchema)

/** `GET /api/v1/users` (03, IAM §6): só `ADMINISTRATIVE_STAFF` e `COORDINATOR`. */
export async function listUsers(query: ListUsersQuery, signal?: AbortSignal) {
  const { data } = await http.get('/users', { params: query, signal })
  return parseResponse(userPageSchema, data)
}

/** Política de senha do IAM (01 §5.5): 8 a 128 caracteres, ao menos 1 letra e 1 número ou símbolo. */
export const passwordSchema = z
  .string()
  .refine((v) => [...v].length >= 8, 'A senha precisa ter pelo menos 8 caracteres.')
  .refine((v) => [...v].length <= 128, 'A senha pode ter no máximo 128 caracteres.')
  .refine((v) => /\p{L}/u.test(v) && /[\p{N}\p{S}\p{P}]/u.test(v), 'Use ao menos uma letra e um número ou símbolo.')

export async function createUser(input: { email: string; plainPassword: string; role: Role }, idempotencyKey: string) {
  const { data } = await http.post('/users', input, withIdempotency(idempotencyKey))
  return parseResponse(userSchema, data)
}

export interface UpdateCredentialsInput {
  email?: string
  currentPassword?: string
  newPassword?: string
}

export async function updateCredentials(userId: string, input: UpdateCredentialsInput, idempotencyKey: string): Promise<void> {
  await http.patch(`/users/${userId}/credentials`, input, withIdempotency(idempotencyKey))
}

export async function inactivateUser(userId: string, idempotencyKey: string): Promise<void> {
  await http.patch(`/users/${userId}/inactivate`, undefined, withIdempotency(idempotencyKey))
}

export async function activateUser(userId: string, idempotencyKey: string): Promise<void> {
  await http.patch(`/users/${userId}/activate`, undefined, withIdempotency(idempotencyKey))
}
