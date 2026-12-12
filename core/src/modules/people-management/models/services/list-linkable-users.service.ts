import type {
  IamMemberContract,
  ListAvailableUsersForMemberLinkOutput,
} from '../../../identity-access-management/facades/iam-contract';
import type { MemberAffiliationType } from '../domain/member-affiliation-type';
import { PeopleManagementDomainError } from '../domain/member-domain-error';
import type { MemberRepository } from '../repositories/member-repository';

export interface ListLinkableUsersInput {
  memberId: string;
  search: string;
  page: number;
  limit: number;
  /** Vínculo para o qual se procura conta (uma conta por role). Padrão: o 1º vínculo ainda sem conta. */
  role?: MemberAffiliationType;
  actorRole: MemberAffiliationType;
  correlationId: string;
}

export interface ListLinkableUsersUseCase {
  execute(input: ListLinkableUsersInput): Promise<ListAvailableUsersForMemberLinkOutput>;
}

export class ListLinkableUsersService implements ListLinkableUsersUseCase {
  constructor(
    private readonly memberRepository: MemberRepository,
    private readonly iamFacade: Pick<IamMemberContract, 'listAvailableUsersForMemberLink'>,
  ) {}

  async execute(input: ListLinkableUsersInput): Promise<ListAvailableUsersForMemberLinkOutput> {
    const member = await this.memberRepository.findById(input.memberId);
    if (!member) throw PeopleManagementDomainError.notFound(input.memberId);

    const snapshot = member.toSnapshot();
    if (snapshot.status !== 'ACTIVE') {
      throw PeopleManagementDomainError.forbidden('Inactive members cannot be linked to user accounts.');
    }
    const role = input.role ?? snapshot.memberAffiliationTypes.find((type) => !member.accountFor(type));
    if (!role) throw PeopleManagementDomainError.userAlreadyLinked(snapshot.memberId, '');
    if (!member.hasAffiliation(role)) {
      throw PeopleManagementDomainError.incompatibleUserRole(role, snapshot.memberAffiliationTypes.join(','));
    }
    const existing = member.accountFor(role);
    if (existing) throw PeopleManagementDomainError.userAlreadyLinked(snapshot.memberId, existing.userId);
    if (input.actorRole === 'ADMINISTRATIVE_STAFF' && snapshot.memberAffiliationTypes.includes('COORDINATOR')) {
      throw PeopleManagementDomainError.forbidden('Administrative staff cannot manage coordinator accounts.');
    }

    return this.iamFacade.listAvailableUsersForMemberLink({
      expectedRole: role,
      search: input.search,
      page: input.page,
      limit: input.limit,
      correlationId: input.correlationId,
    });
  }
}
