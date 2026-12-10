import type { MemberProps } from '../models/domain/member-props';
import { PeopleManagementDomainError } from '../models/domain/member-domain-error';
import type { MemberRepository } from '../models/repositories/member-repository';

export interface FindMemberByIdempotencyKeyInput {
  idempotencyKey: string;
  correlationId: string;
}
export interface CheckMemberUniquenessInput {
  cpf?: string | null;
  email?: string | null;
  excludeMemberId?: string | null;
  correlationId: string;
}
export interface CheckMemberUniquenessOutput {
  isUnique: boolean;
  conflictingFields: ('cpf' | 'email')[];
  conflictingMemberId: string | null;
}
export interface GetMemberForAccessInput {
  memberId: string;
  actorUserId: string;
  actorRole: 'STUDENT' | 'TEACHER' | 'COORDINATOR' | 'ADMINISTRATIVE_STAFF';
  actorMemberId: string | null;
  correlationId: string;
}
export interface GetMemberForAccessOutput {
  member: MemberProps;
}

export class PeopleQueryFacade {
  constructor(private readonly memberRepository: MemberRepository) {}

  async findMemberByIdempotencyKey(input: FindMemberByIdempotencyKeyInput): Promise<MemberProps | null> {
    const member = await this.memberRepository.findByIdempotencyKey(input.idempotencyKey);
    return member?.toSnapshot() ?? null;
  }

  async checkMemberUniqueness(input: CheckMemberUniquenessInput): Promise<CheckMemberUniquenessOutput> {
    const conflictingFields: ('cpf' | 'email')[] = [];
    let conflictingMemberId: string | null = null;

    if (input.cpf) {
      const member = await this.memberRepository.findByCpf(input.cpf);
      if (member && member.memberId !== input.excludeMemberId) {
        conflictingFields.push('cpf');
        conflictingMemberId = member.memberId;
      }
    }
    if (input.email) {
      const member = await this.memberRepository.findByEmail(input.email);
      if (member && member.memberId !== input.excludeMemberId) {
        conflictingFields.push('email');
        conflictingMemberId ??= member.memberId;
      }
    }
    return { isUnique: conflictingFields.length === 0, conflictingFields, conflictingMemberId };
  }

  async getMemberForAccess(input: GetMemberForAccessInput): Promise<GetMemberForAccessOutput> {
    const member = await this.memberRepository.findById(input.memberId);
    if (!member) throw PeopleManagementDomainError.notFound(input.memberId);
    if (input.actorRole === 'STUDENT' || input.actorRole === 'TEACHER') {
      if (input.actorMemberId !== member.memberId) {
        throw PeopleManagementDomainError.forbidden('You do not have permission to view this member record.');
      }
    }
    return { member: member.toSnapshot() };
  }
}
