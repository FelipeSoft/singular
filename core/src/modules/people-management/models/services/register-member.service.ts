import type { PeopleQueryFacade } from '../../facades/people-query-facade';
import { onlyDigits } from '../domain/documents';
import { Member } from '../domain/member';
import { MemberAccessPolicy } from '../domain/member-access-policy';
import type { CreateMemberInput } from '../domain/member-props';
import { MemberStatus } from '../domain/member-status';
import { PeopleManagementDomainError } from '../domain/people-management-domain-error';
import { MemberAuditEventType, type MemberRepository } from '../repositories/member-repository';
import { toOutput, type IamMemberLinkFacade, type MemberActor, type MemberOutput } from './shared';

/** Spec §4.4.6. */
export interface RegisterMemberInput extends CreateMemberInput, MemberActor {
  idempotencyKey: string;
}

export interface RegisterMemberUseCase {
  execute(input: RegisterMemberInput): Promise<MemberOutput>;
}

export const MSG_REGISTER = 'You do not have permission to register members.';

export class RegisterMemberService implements RegisterMemberUseCase {
  constructor(
    private readonly memberRepository: MemberRepository,
    private readonly peopleQueryFacade: PeopleQueryFacade,
    private readonly iamFacade: IamMemberLinkFacade,
  ) {}

  async execute(input: RegisterMemberInput): Promise<MemberOutput> {
    MemberAccessPolicy.assertCanManage(input.actorRole, input.memberAffiliationType, MSG_REGISTER);

    const replay = await this.findReplay(input);
    if (replay) return replay;

    const member = Member.create(input);

    const uniqueness = await this.peopleQueryFacade.checkMemberUniqueness({
      cpf: member.cpf,
      cnpj: member.cnpj,
      email: member.email,
      correlationId: input.correlationId,
    });
    if (!uniqueness.isUnique) {
      const raced = await this.findReplay(input);
      if (raced) return raced;
      throw PeopleManagementDomainError.duplicateMember(uniqueness.conflictingFields);
    }

    if (member.userId !== null) {
      const user = await this.iamFacade.validateUserForMemberLink({
        userId: member.userId,
        expectedRole: member.memberAffiliationType,
        correlationId: input.correlationId,
      });
      if (!user.exists || !user.isActive || !user.hasCompatibleRole) {
        throw PeopleManagementDomainError.incompatibleUserRole(user.role ?? 'UNKNOWN', member.memberAffiliationType);
      }
      if (await this.memberRepository.findByUserId(member.userId)) {
        throw PeopleManagementDomainError.duplicateMember(['userId']);
      }
    }

    const persisted = await this.memberRepository.create(member, input.idempotencyKey, {
      eventType: MemberAuditEventType.MEMBER_REGISTERED,
      previousStatus: null,
      newStatus: MemberStatus.ACTIVE,
      actorId: input.actorUserId,
      correlationId: input.correlationId,
      idempotencyKey: input.idempotencyKey,
    });
    return toOutput(persisted);
  }

  /** Mesma chave com outro CPF ou outro vínculo é reuso indevido da chave (422). */
  private async findReplay(input: RegisterMemberInput): Promise<MemberOutput | null> {
    const original = await this.peopleQueryFacade.findMemberByIdempotencyKey({
      idempotencyKey: input.idempotencyKey,
      correlationId: input.correlationId,
    });
    if (!original) return null;
    if (original.cpf !== onlyDigits(String(input.cpf ?? '')) || original.memberAffiliationType !== input.memberAffiliationType) {
      throw PeopleManagementDomainError.idempotencyKeyConflict(input.idempotencyKey);
    }
    return original;
  }
}
