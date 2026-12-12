import type { IamMemberContract } from '../../../identity-access-management/facades/iam-contract';
import type { TransactionContext } from '../../../../shared/transaction-context';
import { isMemberAffiliationType, type MemberAffiliationType } from '../domain/member-affiliation-type';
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
export interface LinkUserToMemberOutput { memberId: string; userId: string; role: MemberAffiliationType; updatedAt: Date }
export interface LinkUserToMemberUseCase { execute(input: LinkUserToMemberInput): Promise<LinkUserToMemberOutput> }

/**
 * Uma conta por role (2026-12-12): liga a conta à pessoa para o vínculo igual ao papel da conta. A pessoa precisa
 * ter esse vínculo e ainda não ter conta para ele; a conta não pode estar ligada a outra pessoa.
 */
export class LinkUserToMemberService implements LinkUserToMemberUseCase {
  constructor(private readonly memberRepository: MemberRepository, private readonly iamFacade: IamMemberContract) {}

  async execute(input: LinkUserToMemberInput): Promise<LinkUserToMemberOutput> {
    const processed = await this.memberRepository.findProcessedOperation(input.idempotencyKey);
    if (processed) {
      if (processed.memberId !== input.memberId || processed.eventType !== MemberAuditEventType.MEMBER_USER_LINKED) {
        throw PeopleManagementDomainError.idempotencyKeyConflict(input.idempotencyKey);
      }
      const replay = await this.memberRepository.findById(input.memberId);
      const account = replay?.accounts.find((item) => item.userId === input.userId);
      if (replay && account) return { memberId: replay.memberId, userId: account.userId, role: account.role, updatedAt: replay.updatedAt };
    }

    const member = await this.memberRepository.findById(input.memberId);
    if (!member) throw PeopleManagementDomainError.notFound(input.memberId);
    if (member.status === 'INACTIVE') throw PeopleManagementDomainError.forbidden('The member account is inactive.');
    if (input.actorRole === 'ADMINISTRATIVE_STAFF' && member.hasAffiliation('COORDINATOR')) {
      throw PeopleManagementDomainError.forbidden('Administrative staff cannot manage coordinator accounts.');
    }

    const linked = await this.memberRepository.findByUserId(input.userId);
    if (linked) throw PeopleManagementDomainError.userAlreadyLinked(linked.memberId, input.userId);

    // O IAM informa o papel real da conta; ele define a qual vínculo da pessoa a conta será ligada.
    const validation = await this.iamFacade.validateUserForMemberLink({
      userId: input.userId,
      expectedRole: member.primaryAffiliationType,
      correlationId: input.correlationId,
    });
    const role = validation.role;
    if (!validation.exists || !validation.isActive || !isMemberAffiliationType(role) || !member.hasAffiliation(role)) {
      throw PeopleManagementDomainError.incompatibleUserRole(role ?? 'UNKNOWN', member.memberAffiliationTypes.join(','));
    }

    member.linkUser(input.userId, role);
    const repository = input.transaction ? this.memberRepository.withTransaction(input.transaction) : this.memberRepository;
    await repository.save(member, {
      eventType: MemberAuditEventType.MEMBER_USER_LINKED,
      previousStatus: member.status,
      newStatus: member.status,
      reason: role,
      actorId: input.actorUserId,
      correlationId: input.correlationId,
      idempotencyKey: input.idempotencyKey,
    });
    return { memberId: member.memberId, userId: input.userId, role, updatedAt: member.updatedAt };
  }
}
