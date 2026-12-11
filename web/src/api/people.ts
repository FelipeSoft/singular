import { z } from 'zod'
import { http, parseResponse, withIdempotency } from './client'
import { paginated } from './pagination'

/** Pessoas (03, People Management). */
export const memberAffiliationTypeSchema = z.enum(['STUDENT', 'TEACHER', 'COORDINATOR', 'ADMINISTRATIVE_STAFF'])
export type MemberAffiliationType = z.infer<typeof memberAffiliationTypeSchema>
export const memberStatusSchema = z.enum(['ACTIVE', 'INACTIVE'])
export type MemberStatus = z.infer<typeof memberStatusSchema>

export const linkableUserSchema = z.object({
  userId: z.string(),
  email: z.string(),
  role: memberAffiliationTypeSchema,
  status: memberStatusSchema,
})
export type LinkableUser = z.infer<typeof linkableUserSchema>

export const memberSchema = z.object({
  memberId: z.string(),
  userId: z.string().nullable(),
  fullName: z.string(),
  cpf: z.string(),
  cnpj: z.string().nullable(),
  phoneCountryCode: z.string(),
  phoneAreaCode: z.string(),
  phoneNumber: z.string(),
  email: z.string(),
  addressStreet: z.string(),
  addressNumber: z.string(),
  addressComplement: z.string().nullable(),
  addressNeighborhood: z.string(),
  addressCity: z.string(),
  addressState: z.string(),
  addressZipCode: z.string(),
  addressCountry: z.string(),
  memberAffiliationType: memberAffiliationTypeSchema,
  status: memberStatusSchema,
  createdAt: z.string(),
  updatedAt: z.string(),
})
export type Member = z.infer<typeof memberSchema>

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
const linkableUserPageSchema = paginated(linkableUserSchema)

export async function listMembers(query: ListMembersQuery, signal?: AbortSignal) {
  const { data } = await http.get('/members', { params: query, signal })
  return parseResponse(memberPageSchema, data)
}

export async function listLinkableUsers(
  memberId: string,
  query: { page?: number; limit?: number; search: string },
  signal?: AbortSignal,
) {
  const { data } = await http.get(`/members/${memberId}/linkable-users`, { params: query, signal })
  return parseResponse(linkableUserPageSchema, data)
}

export type RegisterMemberInput = Pick<
  Member,
  | 'fullName'
  | 'cpf'
  | 'cnpj'
  | 'phoneCountryCode'
  | 'phoneAreaCode'
  | 'phoneNumber'
  | 'email'
  | 'addressStreet'
  | 'addressNumber'
  | 'addressComplement'
  | 'addressNeighborhood'
  | 'addressCity'
  | 'addressState'
  | 'addressZipCode'
  | 'addressCountry'
  | 'memberAffiliationType'
>

export type UpdateMemberInput = Partial<
  Pick<
    Member,
    | 'fullName'
    | 'cnpj'
    | 'phoneCountryCode'
    | 'phoneAreaCode'
    | 'phoneNumber'
    | 'email'
    | 'addressStreet'
    | 'addressNumber'
    | 'addressComplement'
    | 'addressNeighborhood'
    | 'addressCity'
    | 'addressState'
    | 'addressZipCode'
    | 'addressCountry'
  >
>

export async function registerMember(input: RegisterMemberInput, idempotencyKey: string): Promise<Member> {
  const { data } = await http.post('/members', input, withIdempotency(idempotencyKey))
  return parseResponse(memberSchema, data)
}

export async function getMember(memberId: string, signal?: AbortSignal): Promise<Member> {
  const { data } = await http.get(`/members/${memberId}`, { signal })
  return parseResponse(memberSchema, data)
}

export async function updateMember(memberId: string, input: UpdateMemberInput, idempotencyKey: string): Promise<void> {
  await http.put(`/members/${memberId}`, input, withIdempotency(idempotencyKey))
}

export async function inactivateMember(memberId: string, idempotencyKey: string): Promise<void> {
  await http.patch(`/members/${memberId}/inactivate`, undefined, withIdempotency(idempotencyKey))
}

export async function reactivateMember(memberId: string, idempotencyKey: string): Promise<void> {
  await http.patch(`/members/${memberId}/reactivate`, undefined, withIdempotency(idempotencyKey))
}

export async function linkUserToMember(memberId: string, userId: string, idempotencyKey: string): Promise<void> {
  await http.patch(`/members/${memberId}/link-user`, { userId }, withIdempotency(idempotencyKey))
}
