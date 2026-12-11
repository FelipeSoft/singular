import type { PaginatedResponse } from '../../../shared/http/pagination';
import type { MemberProps } from '../models/domain/member-props';
import type { ListMembersOutput } from '../models/services';

export interface MemberResponse {
  memberId: string;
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
  memberAffiliationType: string;
  status: string;
  createdAt: string;
  updatedAt: string;
}

export function toMemberResponse(props: MemberProps): MemberResponse {
  return {
    memberId: props.memberId,
    userId: props.userId,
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
    status: props.status,
    createdAt: props.createdAt.toISOString(),
    updatedAt: props.updatedAt.toISOString(),
  };
}

export function toMemberListResponse(output: ListMembersOutput): PaginatedResponse<{
  memberId: string;
  userId: string | null;
  fullName: string;
  cpf: string;
  cnpj: string | null;
  phoneCountryCode: string;
  phoneAreaCode: string;
  phoneNumber: string;
  email: string;
  addressCity: string;
  addressState: string;
  memberAffiliationType: string;
  status: string;
  createdAt: string;
  updatedAt: string;
}> {
  return {
    data: output.items.map((item) => ({
      memberId: item.memberId,
      userId: item.userId,
      fullName: item.fullName,
      cpf: item.cpf,
      cnpj: item.cnpj,
      phoneCountryCode: item.phoneCountryCode,
      phoneAreaCode: item.phoneAreaCode,
      phoneNumber: item.phoneNumber,
      email: item.email,
      addressCity: item.addressCity,
      addressState: item.addressState,
      memberAffiliationType: item.memberAffiliationType,
      status: item.status,
      createdAt: item.createdAt.toISOString(),
      updatedAt: item.updatedAt.toISOString(),
    })),
    meta: { page: output.page, limit: output.limit, total: output.total },
  };
}
