import type { LessonsTeacherScheduleLookup } from '../../../lessons/facades/teacher-schedule-contract';
import { MemberAccessPolicy } from '../domain/member-access-policy';
import { MemberAffiliationType } from '../domain/member-affiliation-type';
import { MemberStatus } from '../domain/member-status';
import { PeopleManagementDomainError } from '../domain/people-management-domain-error';
import { MemberAuditEventType, type MemberRepository } from '../repositories/member-repository';
import { findOrFail, isReplay, toOutput, type IamMemberLinkFacade, type MemberActor, type MemberOutput } from './shared';

/** Spec §4.4.9 e §4.4.10. */
export interface ChangeMemberStatusInput extends MemberActor {
  idempotencyKey: string;
  memberId: string;
}

export interface ChangeMemberStatusUseCase {
  execute(input: ChangeMemberStatusInput): Promise<MemberOutput>;
}

export const MSG_STATUS = 'You do not have permission to change member status.';

/**
 * Inativa o membro e revoga a conta vinculada (§4.4.9), ou reativa e reabilita a conta (§4.4.10),
 * na mesma transação (B6). Professor com aulas futuras agendadas não é inativado (422).
 */
export class ChangeMemberStatusService implements ChangeMemberStatusUseCase {
  constructor(
    private readonly memberRepository: MemberRepository,
    private readonly iamFacade: IamMemberLinkFacade,
    private readonly lessonsFacade: LessonsTeacherScheduleLookup,
    private readonly target: MemberStatus,
  ) {}

  async execute(input: ChangeMemberStatusInput): Promise<MemberOutput> {
    MemberAccessPolicy.assertCanManage(input.actorRole, null, MSG_STATUS);
    const member = await findOrFail(this.memberRepository, input.memberId);
    MemberAccessPolicy.assertCanManage(input.actorRole, member.memberAffiliationType, MSG_STATUS);

    const inactivating = this.target === MemberStatus.INACTIVE;
    const eventType = inactivating ? MemberAuditEventType.MEMBER_INACTIVATED : MemberAuditEventType.MEMBER_REACTIVATED;
    if (await isReplay(this.memberRepository, input.idempotencyKey, member.memberId, eventType)) return toOutput(member);

    if (member.status === this.target) {
      throw PeopleManagementDomainError.invalidStatusTransition(member.status, this.target);
    }

    if (inactivating && member.memberAffiliationType === MemberAffiliationType.TEACHER) {
      const lessons = await this.lessonsFacade.hasScheduledLessonsForTeacher({ memberId: member.memberId, correlationId: input.correlationId });
      if (lessons.hasBlockingScheduledLessons) {
        throw PeopleManagementDomainError.blockingFutureLessons(member.memberId, lessons.scheduledLessonIds);
      }
    }

    const previousStatus = member.status;
    if (inactivating) member.inactivate();
    else member.reactivate();

    const userId = member.userId;
    await this.memberRepository.inTransaction(async (repository, transaction) => {
      await repository.save(member, {
        eventType,
        previousStatus,
        newStatus: this.target,
        actorId: input.actorUserId,
        correlationId: input.correlationId,
        idempotencyKey: input.idempotencyKey,
      });
      if (userId === null) return;
      const access = {
        userId,
        actorUserId: input.actorUserId,
        actorRole: input.actorRole,
        idempotencyKey: input.idempotencyKey,
        correlationId: input.correlationId,
        transaction,
      };
      if (inactivating) await this.iamFacade.revokeUserAccessForMember(access);
      else await this.iamFacade.restoreUserAccessForMember(access);
    });
    return toOutput(member);
  }
}
