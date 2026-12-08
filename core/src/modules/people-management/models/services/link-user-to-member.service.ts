import { MemberAccessPolicy } from '../domain/member-access-policy';
import { MemberStatus } from '../domain/member-status';
import { PeopleManagementDomainError } from '../domain/people-management-domain-error';
import { MemberAuditEventType, type MemberRepository } from '../repositories/member-repository';
import { findOrFail, isReplay, toOutput, type IamMemberLinkFacade, type MemberActor, type MemberOutput } from './shared';

/** Spec §4.4.7. */
export interface LinkUserToMemberInput extends MemberActor {
  idempotencyKey: string;
  memberId: string;
  userId: string;
}

export interface LinkUserToMemberUseCase {
  execute(input: LinkUserToMemberInput): Promise<MemberOutput>;
}

export const MSG_LINK = 'You do not have permission to link users to members.';

export class LinkUserToMemberService implements LinkUserToMemberUseCase {
  constructor(
    private readonly memberRepository: MemberRepository,
    private readonly iamFacade: IamMemberLinkFacade,
  ) {}

  async execute(input: LinkUserToMemberInput): Promise<MemberOutput> {
    // Quem não gerencia cadastro recebe 403 antes de qualquer consulta (não revela existência).
    MemberAccessPolicy.assertCanManage(input.actorRole, null, MSG_LINK);
    const member = await findOrFail(this.memberRepository, input.memberId);
    MemberAccessPolicy.assertCanManage(input.actorRole, member.memberAffiliationType, MSG_LINK);

    if (await isReplay(this.memberRepository, input.idempotencyKey, member.memberId, MemberAuditEventType.MEMBER_USER_LINKED)) {
      return toOutput(member);
    }
    if (member.userId !== null) throw PeopleManagementDomainError.userAlreadyLinked(member.memberId, input.userId);
    if (member.status !== MemberStatus.ACTIVE) {
      throw PeopleManagementDomainError.invalidStatusTransition(member.status, MemberStatus.ACTIVE);
    }

    const user = await this.iamFacade.validateUserForMemberLink({
      userId: input.userId,
      expectedRole: member.memberAffiliationType,
      correlationId: input.correlationId,
    });
    if (!user.exists) throw PeopleManagementDomainError.notFound(input.userId);
    if (!user.isActive || !user.hasCompatibleRole) {
      throw PeopleManagementDomainError.incompatibleUserRole(user.role ?? 'UNKNOWN', member.memberAffiliationType);
    }
    const holder = await this.memberRepository.findByUserId(input.userId);
    if (holder) throw PeopleManagementDomainError.userAlreadyLinked(member.memberId, input.userId);

    member.linkUser(input.userId);
    await this.memberRepository.save(member, {
      eventType: MemberAuditEventType.MEMBER_USER_LINKED,
      previousStatus: member.status,
      newStatus: member.status,
      actorId: input.actorUserId,
      correlationId: input.correlationId,
      idempotencyKey: input.idempotencyKey,
    });
    return toOutput(member);
  }
}
