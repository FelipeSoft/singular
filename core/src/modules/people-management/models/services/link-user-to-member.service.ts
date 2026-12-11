import type { IamMemberContract } from '../../../identity-access-management/facades/iam-contract';
import type { TransactionContext } from '../../../../shared/transaction-context';
import type { MemberAffiliationType } from '../domain/member-affiliation-type';
import { PeopleManagementDomainError } from '../domain/member-domain-error';
import { MemberAuditEventType, type MemberRepository } from '../repositories/member-repository';

export interface LinkUserToMemberInput {
  idempotencyKey: string;
  memberId: string;
  userId: string;
  actorUserId: string;
  actorRole: MemberAffiliationType;
  correlationId: string;
  transaction?: TransactionContext;
}
export interface LinkUserToMemberOutput { memberId: string; userId: string; updatedAt: Date }
export interface LinkUserToMemberUseCase { execute(input: LinkUserToMemberInput): Promise<LinkUserToMemberOutput> }

export class LinkUserToMemberService implements LinkUserToMemberUseCase {
  constructor(private readonly memberRepository: MemberRepository, private readonly iamFacade: IamMemberContract) {}

  async execute(input: LinkUserToMemberInput): Promise<LinkUserToMemberOutput> {
    const processed = await this.memberRepository.findProcessedOperation(input.idempotencyKey);
    if (processed) {
      if (processed.memberId !== input.memberId || processed.eventType !== MemberAuditEventType.MEMBER_USER_LINKED) {
        throw PeopleManagementDomainError.idempotencyKeyConflict(input.idempotencyKey);
      }
      const replay = await this.memberRepository.findById(input.memberId);
      if (replay) return { memberId: replay.memberId, userId: replay.userId ?? input.userId, updatedAt: replay.updatedAt };
    }

    const member = await this.memberRepository.findById(input.memberId);
    if (!member) throw PeopleManagementDomainError.notFound(input.memberId);
    if (member.status === 'INACTIVE') throw PeopleManagementDomainError.forbidden('The member account is inactive.');
    if (input.actorRole === 'ADMINISTRATIVE_STAFF' && member.memberAffiliationType === 'COORDINATOR') {
      throw PeopleManagementDomainError.forbidden('Administrative staff cannot manage coordinator accounts.');
    }

    const linked = await this.memberRepository.findByUserId(input.userId);
    if (linked) throw PeopleManagementDomainError.userAlreadyLinked(linked.memberId, input.userId);

    const validation = await this.iamFacade.validateUserForMemberLink({
      userId: input.userId,
      expectedRole: member.memberAffiliationType,
      correlationId: input.correlationId,
    });
    if (!validation.exists || !validation.isActive || !validation.hasCompatibleRole) {
      throw PeopleManagementDomainError.incompatibleUserRole(validation.role ?? 'UNKNOWN', member.memberAffiliationType);
    }

    member.linkUser(input.userId);
    const repository = input.transaction ? this.memberRepository.withTransaction(input.transaction) : this.memberRepository;
    await repository.save(member, {
      eventType: MemberAuditEventType.MEMBER_USER_LINKED,
      previousStatus: member.status,
      newStatus: member.status,
      actorId: input.actorUserId,
      correlationId: input.correlationId,
      idempotencyKey: input.idempotencyKey,
    });
    return { memberId: member.memberId, userId: input.userId, updatedAt: member.updatedAt };
  }
}
