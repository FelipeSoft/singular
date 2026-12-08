import { MemberAccessPolicy } from '../domain/member-access-policy';
import type { MemberAffiliationType } from '../domain/member-affiliation-type';
import type { MemberStatus } from '../domain/member-status';
import type { MemberRepository } from '../repositories/member-repository';
import { toOutput, type MemberActor, type MemberOutput } from './shared';

/** `GET /api/v1/members` (03, People Management §5; ADR-020). */
export interface ListMembersInput extends MemberActor {
  page: number;
  limit: number;
  memberAffiliationType?: MemberAffiliationType;
  status?: MemberStatus;
  search?: string;
}

export interface ListMembersOutput {
  items: MemberOutput[];
  page: number;
  limit: number;
  total: number;
}

export interface ListMembersUseCase {
  execute(input: ListMembersInput): Promise<ListMembersOutput>;
}

/**
 * Secretaria e coordenação veem todos. `STUDENT` e, por enquanto, `TEACHER` veem só o próprio cadastro:
 * o escopo "alunos das suas turmas" depende de Enrollments e Academic Catalog, que ainda não existem.
 */
export class ListMembersService implements ListMembersUseCase {
  constructor(private readonly memberRepository: MemberRepository) {}

  async execute(input: ListMembersInput): Promise<ListMembersOutput> {
    const scope = MemberAccessPolicy.isManager(input.actorRole) ? undefined : input.actorMemberId ? [input.actorMemberId] : [];
    const search = input.search?.trim();
    const { items, total } = await this.memberRepository.findPage({
      page: input.page,
      limit: input.limit,
      ...(input.memberAffiliationType && { memberAffiliationType: input.memberAffiliationType }),
      ...(input.status && { status: input.status }),
      ...(search && { search }),
      ...(scope && { memberIds: scope }),
    });
    return { items: items.map(toOutput), page: input.page, limit: input.limit, total };
  }
}
