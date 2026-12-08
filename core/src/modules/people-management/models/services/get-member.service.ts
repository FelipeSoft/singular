import { MemberAccessPolicy } from '../domain/member-access-policy';
import { PeopleManagementDomainError } from '../domain/people-management-domain-error';
import type { MemberRepository } from '../repositories/member-repository';
import { findOrFail, toOutput, type MemberActor, type MemberOutput } from './shared';

/** Spec §4.4.11 (`GET /api/v1/members/:memberId`). Secretaria e coordenação veem todos; o titular, o próprio. */
export interface GetMemberInput extends MemberActor {
  memberId: string;
}

export interface GetMemberUseCase {
  execute(input: GetMemberInput): Promise<MemberOutput>;
}

export const MSG_GET = 'You do not have permission to view this member record.';

export class GetMemberService implements GetMemberUseCase {
  constructor(private readonly memberRepository: MemberRepository) {}

  async execute(input: GetMemberInput): Promise<MemberOutput> {
    const isOwner = input.actorMemberId !== null && input.actorMemberId === input.memberId;
    if (!MemberAccessPolicy.isManager(input.actorRole) && !isOwner) throw PeopleManagementDomainError.forbidden(MSG_GET);
    return toOutput(await findOrFail(this.memberRepository, input.memberId));
  }
}
