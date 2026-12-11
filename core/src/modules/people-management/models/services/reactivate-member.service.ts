import type { IamMemberContract, UserRole } from '../../../identity-access-management/facades/iam-contract';
import type { TransactionContext } from '../../../../shared/transaction-context';
import { PeopleManagementDomainError } from '../domain/member-domain-error';
import { MemberAuditEventType, type MemberRepository } from '../repositories/member-repository';

export interface ReactivateMemberInput {
  idempotencyKey: string;
  memberId: string;
  actorUserId: string;
  actorRole: UserRole;
  correlationId: string;
  transaction?: TransactionContext;
}
export interface ReactivateMemberOutput { memberId: string; status: 'ACTIVE' }
export interface ReactivateMemberUseCase { execute(input: ReactivateMemberInput): Promise<ReactivateMemberOutput> }

export class ReactivateMemberService implements ReactivateMemberUseCase {
  constructor(private readonly memberRepository: MemberRepository, private readonly iamFacade: IamMemberContract) {}

  async execute(input: ReactivateMemberInput): Promise<ReactivateMemberOutput> {
    const processed = await this.memberRepository.findProcessedOperation(input.idempotencyKey);
    if (processed) {
      if (processed.memberId !== input.memberId || processed.eventType !== MemberAuditEventType.MEMBER_REACTIVATED) {
        throw PeopleManagementDomainError.idempotencyKeyConflict(input.idempotencyKey);
      }
      const replay = await this.memberRepository.findById(input.memberId);
      if (replay) return { memberId: replay.memberId, status: 'ACTIVE' };
    }

    const member = await this.memberRepository.findById(input.memberId);
    if (!member) throw PeopleManagementDomainError.notFound(input.memberId);
    const previousStatus = member.status;
    member.reactivate();

    const repository = input.transaction ? this.memberRepository.withTransaction(input.transaction) : this.memberRepository;
    if (member.userId) {
      await this.iamFacade.restoreUserAccessForMember({
        userId: member.userId,
        actorUserId: input.actorUserId,
        actorRole: input.actorRole,
        idempotencyKey: input.idempotencyKey,
        correlationId: input.correlationId,
        ...(input.transaction && { transaction: input.transaction }),
      });
    }
    await repository.save(member, {
      eventType: MemberAuditEventType.MEMBER_REACTIVATED,
      previousStatus,
      newStatus: 'ACTIVE',
      actorId: input.actorUserId,
      correlationId: input.correlationId,
      idempotencyKey: input.idempotencyKey,
    });
    return { memberId: member.memberId, status: 'ACTIVE' };
  }
}
