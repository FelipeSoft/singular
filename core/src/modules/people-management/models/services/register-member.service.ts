import type { IamMemberContract } from '../../../identity-access-management/facades/iam-contract';
import type { TransactionContext } from '../../../../shared/transaction-context';
import type { MemberAffiliationType } from '../domain/member-affiliation-type';
import { Member } from '../domain/member';
import { PeopleManagementDomainError } from '../domain/member-domain-error';
import type { PeopleQueryFacade } from '../../facades/people-query-facade';
import { MemberAuditEventType, type MemberRepository } from '../repositories/member-repository';

export interface RegisterMemberInput {
  idempotencyKey: string;
  userId: string | null;
  fullName: string;
  cpf: string;
  cnpj: string | null;
  phoneCountryCode: string;
  phoneAreaCode: string;
  phoneNumber: string;
  email: string;
  addressStreet: string;
  addressNumber: string;
  addressComplement: string | null;
  addressNeighborhood: string;
  addressCity: string;
  addressState: string;
  addressZipCode: string;
  addressCountry: string;
  memberAffiliationType: MemberAffiliationType;
  actorUserId: string;
  correlationId: string;
  transaction?: TransactionContext;
}
export interface RegisterMemberOutput {
  memberId: string;
  status: 'ACTIVE';
  fullName: string;
  cpf: string;
  cnpj: string | null;
  phoneCountryCode: string;
  phoneAreaCode: string;
  phoneNumber: string;
  email: string;
  addressStreet: string;
  addressNumber: string;
  addressComplement: string | null;
  addressNeighborhood: string;
  addressCity: string;
  addressState: string;
  addressZipCode: string;
  addressCountry: string;
  memberAffiliationType: MemberAffiliationType;
  createdAt: Date;
  updatedAt: Date;
}

export interface RegisterMemberUseCase {
  execute(input: RegisterMemberInput): Promise<RegisterMemberOutput>;
}

export class RegisterMemberService implements RegisterMemberUseCase {
  constructor(
    private readonly memberRepository: MemberRepository,
    private readonly peopleQueryFacade: PeopleQueryFacade,
    private readonly iamFacade: IamMemberContract,
  ) {}

  async execute(input: RegisterMemberInput): Promise<RegisterMemberOutput> {
    const replay = await this.peopleQueryFacade.findMemberByIdempotencyKey({
      idempotencyKey: input.idempotencyKey,
      correlationId: input.correlationId,
    });
    if (replay) {
      if (replay.cpf !== input.cpf.replace(/\D/g, '') ||
          replay.email !== input.email.trim().toLowerCase() ||
          replay.memberAffiliationType !== input.memberAffiliationType) {
        throw PeopleManagementDomainError.idempotencyKeyConflict(input.idempotencyKey);
      }
      return this.output(replay);
    }

    const member = Member.create({
      userId: input.userId,
      fullName: input.fullName,
      cpf: input.cpf,
      cnpj: input.cnpj,
      phoneCountryCode: input.phoneCountryCode,
      phoneAreaCode: input.phoneAreaCode,
      phoneNumber: input.phoneNumber,
      email: input.email,
      addressStreet: input.addressStreet,
      addressNumber: input.addressNumber,
      addressComplement: input.addressComplement,
      addressNeighborhood: input.addressNeighborhood,
      addressCity: input.addressCity,
      addressState: input.addressState,
      addressZipCode: input.addressZipCode,
      addressCountry: input.addressCountry,
      memberAffiliationType: input.memberAffiliationType,
    });

    if (input.userId) {
      const validation = await this.iamFacade.validateUserForMemberLink({
        userId: input.userId,
        expectedRole: input.memberAffiliationType,
        correlationId: input.correlationId,
      });
      if (!validation.exists || !validation.isActive || !validation.hasCompatibleRole) {
        throw PeopleManagementDomainError.incompatibleUserRole(
          validation.role ?? 'UNKNOWN',
          input.memberAffiliationType,
        );
      }
      const alreadyLinked = await this.memberRepository.findByUserId(input.userId);
      if (alreadyLinked) throw PeopleManagementDomainError.userAlreadyLinked(alreadyLinked.memberId, input.userId);
    }

    const uniqueness = await this.peopleQueryFacade.checkMemberUniqueness({
      cpf: member.cpf,
      email: member.email,
      correlationId: input.correlationId,
    });
    if (!uniqueness.isUnique) throw PeopleManagementDomainError.duplicateMember(uniqueness.conflictingFields);

    const repository = input.transaction ? this.memberRepository.withTransaction(input.transaction) : this.memberRepository;
    const persisted = await repository.create(member, input.idempotencyKey, {
      eventType: MemberAuditEventType.MEMBER_CREATED,
      previousStatus: null,
      newStatus: 'ACTIVE',
      actorId: input.actorUserId,
      correlationId: input.correlationId,
      idempotencyKey: input.idempotencyKey,
    });
    return this.output(persisted.toSnapshot());
  }

  private output(props: ReturnType<Member['toSnapshot']>): RegisterMemberOutput {
    return {
      memberId: props.memberId,
      status: 'ACTIVE',
      fullName: props.fullName,
      cpf: props.cpf,
      cnpj: props.cnpj,
      phoneCountryCode: props.phoneCountryCode,
      phoneAreaCode: props.phoneAreaCode,
      phoneNumber: props.phoneNumber,
      email: props.email,
      addressStreet: props.addressStreet,
      addressNumber: props.addressNumber,
      addressComplement: props.addressComplement,
      addressNeighborhood: props.addressNeighborhood,
      addressCity: props.addressCity,
      addressState: props.addressState,
      addressZipCode: props.addressZipCode,
      addressCountry: props.addressCountry,
      memberAffiliationType: props.memberAffiliationType,
      createdAt: props.createdAt,
      updatedAt: props.updatedAt,
    };
  }
}
