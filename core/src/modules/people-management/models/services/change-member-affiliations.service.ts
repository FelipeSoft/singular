import type { IamMemberContract, UserRole } from '../../../identity-access-management/facades/iam-contract';
import type { LessonsTeacherScheduleLookup } from '../../../lessons/facades/teacher-schedule-contract';
import type { TransactionContext, TransactionRunner } from '../../../../shared/transaction-context';
import { normalizeMemberAffiliationTypes, type MemberAffiliationType } from '../domain/member-affiliation-type';
import { PeopleManagementDomainError } from '../domain/member-domain-error';
import { accountOperationKey } from './account-operation-key';
import { MemberAuditEventType, type MemberRepository } from '../repositories/member-repository';

/**
 * Multi-vínculo (2026-12-12): define os vínculos de uma pessoa (ex.: professor que também é aluno),
 * sem duplicar o cadastro. Cada vínculo pode ter a sua própria conta (uma conta por role, e-mail próprio).
 * Retirar um vínculo desliga a conta dele e revoga o acesso dela no IAM, na mesma transação.
 */
export interface ChangeMemberAffiliationsInput {
  idempotencyKey: string;
  memberId: string;
  memberAffiliationTypes: MemberAffiliationType[];
  actorUserId: string;
  actorRole: UserRole;
  correlationId: string;
  transaction?: TransactionContext;
}
export interface ChangeMemberAffiliationsOutput {
  memberId: string;
  memberAffiliationTypes: MemberAffiliationType[];
  /** Contas desligadas (e com acesso revogado) porque o vínculo delas saiu. */
  revokedUserIds: string[];
  updatedAt: Date;
}
export interface ChangeMemberAffiliationsUseCase {
  execute(input: ChangeMemberAffiliationsInput): Promise<ChangeMemberAffiliationsOutput>;
}

export class ChangeMemberAffiliationsService implements ChangeMemberAffiliationsUseCase {
  constructor(
    private readonly memberRepository: MemberRepository,
    private readonly iamFacade: Pick<IamMemberContract, 'revokeUserAccessForMember'>,
    private readonly lessonsFacade: LessonsTeacherScheduleLookup,
    private readonly runInTransaction?: TransactionRunner,
  ) {}

  async execute(input: ChangeMemberAffiliationsInput): Promise<ChangeMemberAffiliationsOutput> {
    const next = normalizeMemberAffiliationTypes(input.memberAffiliationTypes);
    if (!next) {
      throw PeopleManagementDomainError.validation([
        { field: 'memberAffiliationTypes', message: 'At least one valid affiliation type is required' },
      ]);
    }

    const processed = await this.memberRepository.findProcessedOperation(input.idempotencyKey);
    if (processed) {
      if (processed.memberId !== input.memberId || processed.eventType !== MemberAuditEventType.MEMBER_AFFILIATIONS_CHANGED) {
        throw PeopleManagementDomainError.idempotencyKeyConflict(input.idempotencyKey);
      }
      const replay = await this.memberRepository.findById(input.memberId);
      if (replay) {
        return {
          memberId: replay.memberId,
          memberAffiliationTypes: replay.memberAffiliationTypes,
          revokedUserIds: [],
          updatedAt: replay.updatedAt,
        };
      }
    }

    const member = await this.memberRepository.findById(input.memberId);
    if (!member) throw PeopleManagementDomainError.notFound(input.memberId);

    // Mesma hierarquia das contas (A6): a secretaria não mexe em coordenador nem cria um.
    if (input.actorRole === 'ADMINISTRATIVE_STAFF' &&
        (member.hasAffiliation('COORDINATOR') || next.includes('COORDINATOR'))) {
      throw PeopleManagementDomainError.forbidden('Administrative staff cannot manage coordinator accounts.');
    }

    // Tirar o vínculo de professor segue a mesma regra de inativar professor (aulas futuras sem substituto).
    if (member.hasAffiliation('TEACHER') && !next.includes('TEACHER')) {
      const lessons = await this.lessonsFacade.hasScheduledLessonsForTeacher({
        memberId: member.memberId,
        correlationId: input.correlationId,
      });
      if (lessons.hasBlockingScheduledLessons) {
        throw PeopleManagementDomainError.blockingFutureLessons(member.memberId, lessons.scheduledLessonIds);
      }
    }

    const previous = member.memberAffiliationTypes;
    const { changed, unlinkedAccounts } = member.replaceAffiliationTypes(next);
    if (!changed) {
      return { memberId: member.memberId, memberAffiliationTypes: previous, revokedUserIds: [], updatedAt: member.updatedAt };
    }

    const persist = async (transaction: TransactionContext | undefined): Promise<void> => {
      const repository = transaction ? this.memberRepository.withTransaction(transaction) : this.memberRepository;
      await repository.save(member, {
        eventType: MemberAuditEventType.MEMBER_AFFILIATIONS_CHANGED,
        previousStatus: member.status,
        newStatus: member.status,
        reason: `${previous.join(',')} -> ${member.memberAffiliationTypes.join(',')}`,
        actorId: input.actorUserId,
        correlationId: input.correlationId,
        idempotencyKey: input.idempotencyKey,
      });
      for (const [index, account] of unlinkedAccounts.entries()) {
        await this.iamFacade.revokeUserAccessForMember({
          userId: account.userId,
          actorUserId: input.actorUserId,
          actorRole: input.actorRole,
          idempotencyKey: accountOperationKey(input.idempotencyKey, account.userId, index),
          correlationId: input.correlationId,
          ...(transaction && { transaction }),
        });
      }
    };
    await (input.transaction || !this.runInTransaction
      ? await persist(input.transaction)
      : this.runInTransaction((transaction) => persist(transaction)));

    return {
      memberId: member.memberId,
      memberAffiliationTypes: member.memberAffiliationTypes,
      revokedUserIds: unlinkedAccounts.map((account) => account.userId),
      updatedAt: member.updatedAt,
    };
  }
}
