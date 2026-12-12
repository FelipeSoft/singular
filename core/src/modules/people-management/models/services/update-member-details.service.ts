import type { IamMemberContract, UserRole } from '../../../identity-access-management/facades/iam-contract';
import type { TransactionContext } from '../../../../shared/transaction-context';
import type { UpdateMemberDetailsInput as DomainUpdateInput } from '../domain/member';
import { PeopleManagementDomainError } from '../domain/member-domain-error';
import { MemberAuditEventType, type MemberRepository } from '../repositories/member-repository';
import type { PeopleQueryFacade } from '../../facades/people-query-facade';

export interface UpdateMemberDetailsInput extends DomainUpdateInput {
  idempotencyKey: string;
  memberId: string;
  actorUserId: string;
  actorRole: UserRole;
  actorMemberId: string | null;
  correlationId: string;
  syncEmailWithIam?: boolean;
  cpf?: string;
  memberAffiliationType?: string;
  transaction?: TransactionContext;
}
export interface UpdateMemberDetailsOutput { memberId: string; updatedAt: Date }
export interface UpdateMemberDetailsUseCase { execute(input: UpdateMemberDetailsInput): Promise<UpdateMemberDetailsOutput> }

export class UpdateMemberDetailsService implements UpdateMemberDetailsUseCase {
  constructor(
    private readonly memberRepository: MemberRepository,
    private readonly peopleQueryFacade: PeopleQueryFacade,
    private readonly iamFacade: IamMemberContract,
  ) {}

  async execute(input: UpdateMemberDetailsInput): Promise<UpdateMemberDetailsOutput> {
    if (input.cpf !== undefined) throw PeopleManagementDomainError.cpfImmutable();
    if (input.memberAffiliationType !== undefined) {
      throw PeopleManagementDomainError.forbidden('Member affiliation type cannot be changed.');
    }

    const member = await this.memberRepository.findById(input.memberId);
    if (!member) throw PeopleManagementDomainError.notFound(input.memberId);

    const isSelf = input.actorRole === 'STUDENT' || input.actorRole === 'TEACHER';
    if (isSelf) {
      if (input.actorMemberId !== member.memberId) {
        throw PeopleManagementDomainError.forbidden('You do not have permission to update this member profile.');
      }
      if (input.fullName !== undefined) {
        throw PeopleManagementDomainError.forbidden('Only administrative staff or coordinators can change fullName.');
      }
    }

    const uniqueness = input.email
      ? await this.peopleQueryFacade.checkMemberUniqueness({
          email: input.email,
          excludeMemberId: member.memberId,
          correlationId: input.correlationId,
        })
      : null;
    if (uniqueness && !uniqueness.isUnique) throw PeopleManagementDomainError.duplicateMember(uniqueness.conflictingFields);

    const previousEmail = member.email;
    const { idempotencyKey, memberId, actorUserId, actorRole, actorMemberId, correlationId,
      syncEmailWithIam, cpf, memberAffiliationType, transaction, ...details } = input;
    member.updateDetails(details);

    const repository = transaction ? this.memberRepository.withTransaction(transaction) : this.memberRepository;
    await repository.save(member, {
      eventType: MemberAuditEventType.MEMBER_UPDATED,
      previousStatus: member.status,
      newStatus: member.status,
      actorId: input.actorUserId,
      correlationId: input.correlationId,
      idempotencyKey: input.idempotencyKey,
    });

    // Uma conta por role (2026-12-12): cada conta tem e-mail próprio; a sincronização vale só para a conta
    // do vínculo principal.
    const primaryAccount = member.accountFor(member.primaryAffiliationType);
    if (syncEmailWithIam && input.email && primaryAccount && member.email !== previousEmail) {
      await this.iamFacade.syncMemberEmail({
        userId: primaryAccount.userId,
        newEmail: member.email,
        actorUserId: input.actorUserId,
        actorRole: input.actorRole,
        idempotencyKey: input.idempotencyKey,
        correlationId: input.correlationId,
        ...(transaction && { transaction }),
      });
    }
    return { memberId: member.memberId, updatedAt: member.updatedAt };
  }
}
