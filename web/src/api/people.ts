import { z } from 'zod'
import { http, parseResponse, withIdempotency } from './client'
import { paginated } from './pagination'

/** Pessoas (03, People Management §2 e §5). Só o que a Gestão de Usuários usa no recorte de IAM. */
export const memberAffiliationTypeSchema = z.enum(['STUDENT', 'TEACHER', 'COORDINATOR', 'ADMINISTRATIVE_STAFF'])
export type MemberAffiliationType = z.infer<typeof memberAffiliationTypeSchema>
export const memberStatusSchema = z.enum(['ACTIVE', 'INACTIVE'])
export type MemberStatus = z.infer<typeof memberStatusSchema>

export const memberListItemSchema = z.object({
  memberId: z.string(),
  userId: z.string().nullable(),
  fullName: z.string(),
  cpf: z.string().nullable(),
  cnpj: z.string().nullable(),
  phoneCountryCode: z.string().nullable(),
  phoneAreaCode: z.string().nullable(),
  phoneNumber: z.string().nullable(),
  email: z.string(),
  addressCity: z.string().nullable(),
  addressState: z.string().nullable(),
  memberAffiliationType: memberAffiliationTypeSchema,
  status: memberStatusSchema,
  createdAt: z.string(),
  updatedAt: z.string(),
})
export type MemberListItem = z.infer<typeof memberListItemSchema>

export interface ListMembersQuery {
  page?: number
  limit?: number
  memberAffiliationType?: MemberAffiliationType
  status?: MemberStatus
  search?: string
}

const memberPageSchema = paginated(memberListItemSchema)

export async function listMembers(query: ListMembersQuery, signal?: AbortSignal) {
  const { data } = await http.get('/members', { params: query, signal })
  return parseResponse(memberPageSchema, data)
}

export async function linkUserToMember(memberId: string, userId: string, idempotencyKey: string): Promise<void> {
  await http.patch(`/members/${memberId}/link-user`, { userId }, withIdempotency(idempotencyKey))
}
