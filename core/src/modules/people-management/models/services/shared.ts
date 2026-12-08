import type { IamFacade } from '../../../identity-access-management/facades/iam-facade';
import type { ActorRole } from '../domain/member-access-policy';
import type { Member } from '../domain/member';
import type { MemberProps } from '../domain/member-props';
import { PeopleManagementDomainError } from '../domain/people-management-domain-error';
import type { MemberAuditEventType, MemberRepository } from '../repositories/member-repository';

/** Costura com o IAM usada pelo People Management (matriz 01 §7.2.1). */
export type IamMemberLinkFacade = Pick<
  IamFacade,
  'validateUserForMemberLink' | 'syncMemberEmail' | 'revokeUserAccessForMember' | 'restoreUserAccessForMember'
>;

/** Quem está agindo, vindo do token (`request.auth`). */
export interface MemberActor {
  actorUserId: string;
  actorRole: ActorRole;
  actorMemberId: string | null;
  correlationId: string;
}

/** Saída padrão: o snapshot completo, como nas respostas do 03. */
export type MemberOutput = MemberProps;

export const toOutput = (member: Member): MemberOutput => member.toSnapshot();

export async function findOrFail(repository: MemberRepository, memberId: string): Promise<Member> {
  const member = await repository.findById(memberId);
  if (!member) throw PeopleManagementDomainError.notFound(memberId);
  return member;
}

/**
 * Replay legítimo (ADR-009/A7): mesma chave, mesmo membro e mesmo tipo de operação devolve o estado
 * atual sem refazer nada; a chave usada em outra operação é `MEMBER_IDEMPOTENCY_KEY_CONFLICT` (422).
 */
export async function isReplay(
  repository: MemberRepository,
  idempotencyKey: string,
  memberId: string,
  eventType: MemberAuditEventType,
): Promise<boolean> {
  const processed = await repository.findProcessedOperation(idempotencyKey);
  if (!processed) return false;
  if (processed.memberId !== memberId || processed.eventType !== eventType) {
    throw PeopleManagementDomainError.idempotencyKeyConflict(idempotencyKey);
  }
  return true;
}
