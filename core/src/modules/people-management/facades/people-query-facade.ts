import { onlyDigits } from '../models/domain/documents';
import { normalizeEmail } from '../models/domain/email';
import type { MemberProps } from '../models/domain/member-props';
import type { MemberRepository } from '../models/repositories/member-repository';

export interface FindMemberByIdempotencyKeyInput {
  idempotencyKey: string;
  correlationId: string;
}

export interface CheckMemberUniquenessInput {
  cpf?: string | null;
  cnpj?: string | null;
  email?: string | null;
  excludeMemberId?: string | null;
  correlationId: string;
}

export type UniqueMemberField = 'cpf' | 'cnpj' | 'email';

export interface CheckMemberUniquenessOutput {
  isUnique: boolean;
  conflictingFields: UniqueMemberField[];
  conflictingMemberId: string | null;
}

/** Facade interna de leitura do People Management (spec §4.4.15). */
export class PeopleQueryFacade {
  constructor(private readonly memberRepository: MemberRepository) {}

  async findMemberByIdempotencyKey(input: FindMemberByIdempotencyKeyInput): Promise<MemberProps | null> {
    const member = await this.memberRepository.findByIdempotencyKey(input.idempotencyKey);
    return member ? member.toSnapshot() : null;
  }

  async checkMemberUniqueness(input: CheckMemberUniquenessInput): Promise<CheckMemberUniquenessOutput> {
    const checks: [UniqueMemberField, Promise<{ memberId: string } | null>][] = [];
    if (input.cpf) checks.push(['cpf', this.memberRepository.findByCpf(onlyDigits(input.cpf))]);
    if (input.cnpj) checks.push(['cnpj', this.memberRepository.findByCnpj(onlyDigits(input.cnpj))]);
    if (input.email) checks.push(['email', this.memberRepository.findByEmail(normalizeEmail(input.email))]);

    const conflictingFields: UniqueMemberField[] = [];
    let conflictingMemberId: string | null = null;
    for (const [field, pending] of checks) {
      const found = await pending;
      if (found && found.memberId !== input.excludeMemberId) {
        conflictingFields.push(field);
        conflictingMemberId ??= found.memberId;
      }
    }
    return { isUnique: conflictingFields.length === 0, conflictingFields, conflictingMemberId };
  }
}
