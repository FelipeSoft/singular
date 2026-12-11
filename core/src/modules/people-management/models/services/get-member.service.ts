import type { UserRole } from '../../../identity-access-management/facades/iam-contract';
import { PeopleManagementDomainError } from '../domain/member-domain-error';
import type { MemberProps } from '../domain/member-props';
import type { PeopleQueryFacade } from '../../facades/people-query-facade';

export interface GetMemberInput {
  memberId: string;
  actorUserId: string;
  actorRole: UserRole;
  actorMemberId: string | null;
  correlationId: string;
}
export interface GetMemberOutput { member: MemberProps }
export interface GetMemberUseCase { execute(input: GetMemberInput): Promise<GetMemberOutput> }

export class GetMemberService implements GetMemberUseCase {
  constructor(private readonly peopleQueryFacade: PeopleQueryFacade) {}

  async execute(input: GetMemberInput): Promise<GetMemberOutput> {
    const member = await this.peopleQueryFacade.getMemberForAccess({
      memberId: input.memberId,
      actorUserId: input.actorUserId,
      actorRole: input.actorRole,
      actorMemberId: input.actorMemberId,
      correlationId: input.correlationId,
    });
    return member;
  }
}
