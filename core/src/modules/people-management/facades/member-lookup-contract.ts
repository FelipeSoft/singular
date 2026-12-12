/**
 * Subconjunto da `PeopleManagementFacade` (spec §4.4.14) consumido pelo IAM: apenas
 * `findMemberByUserId`, usado no `AuthenticateUserService` (§4.5.7) e no `GetCurrentUserService` (§4.5.20). A interface completa
 * pertence ao Bounded Context de People Management; quando ela existir (Step 5), a classe real
 * satisfaz este contrato estruturalmente e este arquivo passa a reexportar os tipos dela.
 *
 * A spec cita `MemberSummary` sem defini-lo e fala em "`role`/`roles`"; decisão B7 (`role` único) revista em 2026-12-12: `roles` (multi-vínculo).
 */
export type MemberStatus = 'ACTIVE' | 'INACTIVE';
export type MemberAffiliationType = 'STUDENT' | 'TEACHER' | 'COORDINATOR' | 'ADMINISTRATIVE_STAFF';

export interface MemberSummary {
  memberId: string;
  userId: string | null;
  /** Nome exibido no cabeçalho do frontend (`GET /api/v1/auth/me`). */
  fullName: string;
  status: MemberStatus;
  /** Vínculos da pessoa (multi-vínculo, 2026-12-12). */
  roles: MemberAffiliationType[];
}

export interface PeopleManagementMemberLookup {
  /** Posicional, como na spec (as demais Facades usam DTO de entrada). */
  findMemberByUserId(userId: string, correlationId: string): Promise<MemberSummary | null>;
  findLinkedUserIds(userIds: string[], correlationId: string): Promise<string[]>;
}
