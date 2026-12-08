import type { PeopleQueryFacade } from '../../facades/people-query-facade';
import { MemberAccessPolicy } from '../domain/member-access-policy';
import type { MemberDetailsChanges } from '../domain/member-props';
import { PeopleManagementDomainError } from '../domain/people-management-domain-error';
import { MemberAuditEventType, type MemberRepository } from '../repositories/member-repository';
import { findOrFail, isReplay, toOutput, type IamMemberLinkFacade, type MemberActor, type MemberOutput } from './shared';

/** Spec §4.4.8. */
export interface UpdateMemberDetailsInput extends MemberActor {
  idempotencyKey: string;
  memberId: string;
  changes: MemberDetailsChanges;
}

export interface UpdateMemberDetailsUseCase {
  execute(input: UpdateMemberDetailsInput): Promise<MemberOutput>;
}

export const MSG_UPDATE = 'You do not have permission to update this member profile.';

/** Campos que só a secretaria e a coordenação mudam (o titular edita contato e endereço). */
const RESTRICTED: (keyof MemberDetailsChanges)[] = ['fullName', 'cnpj'];

export class UpdateMemberDetailsService implements UpdateMemberDetailsUseCase {
  constructor(
    private readonly memberRepository: MemberRepository,
    private readonly peopleQueryFacade: PeopleQueryFacade,
    private readonly iamFacade: IamMemberLinkFacade,
  ) {}

  async execute(input: UpdateMemberDetailsInput): Promise<MemberOutput> {
    const isManager = MemberAccessPolicy.isManager(input.actorRole);
    const isOwner = input.actorMemberId !== null && input.actorMemberId === input.memberId;
    if (!isManager && !isOwner) throw PeopleManagementDomainError.forbidden(MSG_UPDATE);
    if (!isManager && RESTRICTED.some((field) => input.changes[field] !== undefined)) {
      throw PeopleManagementDomainError.forbidden(MSG_UPDATE);
    }

    const member = await findOrFail(this.memberRepository, input.memberId);
    if (isManager) MemberAccessPolicy.assertCanManage(input.actorRole, member.memberAffiliationType, MSG_UPDATE);

    if (await isReplay(this.memberRepository, input.idempotencyKey, member.memberId, MemberAuditEventType.MEMBER_DETAILS_UPDATED)) {
      return toOutput(member);
    }

    const changed = member.updateDetails(input.changes);
    if (changed.length === 0) return toOutput(member);

    if (changed.includes('email') || changed.includes('cnpj')) {
      const uniqueness = await this.peopleQueryFacade.checkMemberUniqueness({
        ...(changed.includes('email') && { email: member.email }),
        ...(changed.includes('cnpj') && { cnpj: member.cnpj }),
        excludeMemberId: member.memberId,
        correlationId: input.correlationId,
      });
      if (!uniqueness.isUnique) throw PeopleManagementDomainError.duplicateMember(uniqueness.conflictingFields);
    }

    // E-mail do cadastro e de login andam juntos (decisão da rodada de Gestão de Usuários): mesma transação (B6).
    const userId = member.userId;
    await this.memberRepository.inTransaction(async (repository, transaction) => {
      await repository.save(member, {
        eventType: MemberAuditEventType.MEMBER_DETAILS_UPDATED,
        previousStatus: member.status,
        newStatus: member.status,
        actorId: input.actorUserId,
        correlationId: input.correlationId,
        idempotencyKey: input.idempotencyKey,
        reason: `fields: ${changed.join(',')}`,
      });
      if (userId !== null && changed.includes('email')) {
        await this.iamFacade.syncMemberEmail({
          userId,
          newEmail: member.email,
          actorUserId: input.actorUserId,
          actorRole: input.actorRole,
          idempotencyKey: input.idempotencyKey,
          correlationId: input.correlationId,
          transaction,
        });
      }
    });
    return toOutput(member);
  }
}
