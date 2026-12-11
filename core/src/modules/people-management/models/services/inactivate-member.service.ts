import type { IamMemberContract } from '../../../identity-access-management/facades/iam-contract';
import type { UserRole } from '../../../identity-access-management/facades/iam-contract';
import type { LessonsPeopleContract } from '../../../lessons/facades/lessons-contract';
import type { TransactionContext } from '../../../../shared/transaction-context';
import { PeopleManagementDomainError } from '../domain/member-domain-error';
import { MemberAuditEventType, type MemberRepository } from '../repositories/member-repository';

export interface InactivateMemberInput {
  idempotencyKey: string;
  memberId: string;
  actorUserId: string;
  actorRole: UserRole;
  correlationId: string;
  transaction?: TransactionContext;
}
export interface InactivateMemberOutput { memberId: string; status: 'INACTIVE'; iamAccessRevoked: boolean }
export interface InactivateMemberUseCase { execute(input: InactivateMemberInput): Promise<InactivateMemberOutput> }

export class InactivateMemberService implements InactivateMemberUseCase {
  constructor(
    private readonly memberRepository: MemberRepository,
    private readonly iamFacade: IamMemberContract,
    private readonly lessonsFacade: LessonsPeopleContract,
  ) {}

  async execute(input: InactivateMemberInput): Promise<InactivateMemberOutput> {
    const processed = await this.memberRepository.findProcessedOperation(input.idempotencyKey);
    if (processed) {
      if (processed.memberId !== input.memberId || processed.eventType !== MemberAuditEventType.MEMBER_INACTIVATED) {
        throw PeopleManagementDomainError.idempotencyKeyConflict(input.idempotencyKey);
      }
      const replay = await this.memberRepository.findById(input.memberId);
      if (replay) return { memberId: replay.memberId, status: 'INACTIVE', iamAccessRevoked: replay.userId !== null };
    }

    const member = await this.memberRepository.findById(input.memberId);
    if (!member) throw PeopleManagementDomainError.notFound(input.memberId);

    if (member.memberAffiliationType === 'TEACHER') {
      const lessons = await this.lessonsFacade.hasScheduledLessonsForTeacher({
        teacherId: member.memberId,
        correlationId: input.correlationId,
      });
      if (lessons.hasBlockingLessons) {
        throw PeopleManagementDomainError.blockingFutureLessons(member.memberId, lessons.lessonIds);
      }
    }

    const previousStatus = member.status;
    member.inactivate();
    const repository = input.transaction ? this.memberRepository.withTransaction(input.transaction) : this.memberRepository;

    let iamAccessRevoked = false;
    if (member.userId) {
      const result = await this.iamFacade.revokeUserAccessForMember({
        userId: member.userId,
        actorUserId: input.actorUserId,
        actorRole: input.actorRole,
        idempotencyKey: input.idempotencyKey,
        correlationId: input.correlationId,
        ...(input.transaction && { transaction: input.transaction }),
      });
      iamAccessRevoked = result.revoked;
    }

    await repository.save(member, {
      eventType: MemberAuditEventType.MEMBER_INACTIVATED,
      previousStatus,
      newStatus: 'INACTIVE',
      actorId: input.actorUserId,
      correlationId: input.correlationId,
      idempotencyKey: input.idempotencyKey,
    });
    return { memberId: member.memberId, status: 'INACTIVE', iamAccessRevoked };
  }
}
