import type { MemberAffiliationType } from '../domain/member-affiliation-type';
import type { MemberStatus } from '../domain/member-status';
import type { MemberPage, MemberRepository } from '../repositories/member-repository';

export interface ListMembersInput {
  page: number;
  limit: number;
  memberAffiliationType?: MemberAffiliationType;
  status?: MemberStatus;
  search?: string;
  correlationId: string;
}
export interface ListMembersOutput extends MemberPage { page: number; limit: number }
export interface ListMembersUseCase { execute(input: ListMembersInput): Promise<ListMembersOutput> }

export class ListMembersService implements ListMembersUseCase {
  constructor(private readonly memberRepository: MemberRepository) {}

  async execute(input: ListMembersInput): Promise<ListMembersOutput> {
    const page = await this.memberRepository.findPage({
      page: input.page,
      limit: input.limit,
      ...(input.memberAffiliationType && { memberAffiliationType: input.memberAffiliationType }),
      ...(input.status && { status: input.status }),
      ...(input.search && { search: input.search }),
    });
    return { ...page, page: input.page, limit: input.limit };
  }
}
