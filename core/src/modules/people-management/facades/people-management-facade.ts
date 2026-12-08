import type { MemberRepository } from '../models/repositories/member-repository';
import type { MemberSummary, PeopleManagementMemberLookup } from './member-lookup-contract';

/**
 * Facade pública do People Management (spec §4.4.14). Por enquanto expõe só a costura que já tem
 * consumidor implementado (`findMemberByUserId`, IAM); os demais métodos chegam com os seus consumidores.
 */
export class PeopleManagementFacade implements PeopleManagementMemberLookup {
  constructor(private readonly memberRepository: MemberRepository) {}

  async findMemberByUserId(userId: string, _correlationId: string): Promise<MemberSummary | null> {
    const member = await this.memberRepository.findByUserId(userId);
    if (!member || member.userId === null) return null;
    return {
      memberId: member.memberId,
      userId: member.userId,
      fullName: member.fullName,
      status: member.status,
      role: member.memberAffiliationType,
    };
  }
}
