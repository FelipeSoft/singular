import type { TransactionContext } from '../../../../shared/transaction-context';
import type { LessonsTeacherScheduleLookup } from '../../../lessons/facades/teacher-schedule-contract';
import type { PeopleManagementMemberLookup } from '../../../people-management/facades/member-lookup-contract';
import { IamDomainError } from '../domain/iam-domain-error';
import type { User } from '../domain/user';
import { UserRole } from '../domain/user-role';
import { UserStatus } from '../domain/user-status';
import { UserAuditEventType, type UserRepository } from '../repositories/user-repository';
import { changeUserStatus } from './change-user-status';

/** Spec §4.5.9 + `actorRole` (A6) + `idempotencyKey` (A3) + `transaction` opcional (B6). */
export interface InactivateUserInput {
  targetUserId: string;
  actorUserId: string;
  actorRole: UserRole;
  idempotencyKey: string;
  correlationId: string;
  transaction?: TransactionContext;
}

export interface InactivateUserOutput {
  userId: string;
  status: UserStatus;
  updatedAt: Date;
}

export interface InactivateUserUseCase {
  execute(input: InactivateUserInput): Promise<InactivateUserOutput>;
}

/**
 * Conta de professor só é inativada sem aulas `SCHEDULED` futuras (ADR-033): o IAM acha o membro da conta
 * pela `PeopleManagementFacade` e pergunta à `LessonsFacade`. Conta sem membro vinculado não tem aulas.
 */
export class InactivateUserService implements InactivateUserUseCase {
  constructor(
    private readonly userRepository: UserRepository,
    private readonly peopleManagement: PeopleManagementMemberLookup,
    private readonly lessons: LessonsTeacherScheduleLookup,
  ) {}

  execute(input: InactivateUserInput): Promise<InactivateUserOutput> {
    return changeUserStatus(this.userRepository, input, {
      status: UserStatus.INACTIVE,
      eventType: UserAuditEventType.USER_INACTIVATED,
      apply: (user) => user.inactivate(),
      guardSelf: true,
      beforeApply: (user) => this.assertNoBlockingLessons(user, input.correlationId),
    });
  }

  private async assertNoBlockingLessons(user: User, correlationId: string): Promise<void> {
    if (user.role !== UserRole.TEACHER) return;
    const member = await this.peopleManagement.findMemberByUserId(user.userId, correlationId);
    if (!member) return;
    const schedule = await this.lessons.hasScheduledLessonsForTeacher({ memberId: member.memberId, correlationId });
    if (schedule.hasBlockingScheduledLessons) throw IamDomainError.blockingFutureLessons(user.userId);
  }
}
