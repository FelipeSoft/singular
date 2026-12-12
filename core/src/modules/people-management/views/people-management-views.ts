import type { PaginatedResponse } from '../../../shared/http/pagination';
import type { MemberProps } from '../models/domain/member-props';
import type { ListMembersOutput } from '../models/services';

export interface MemberAccountResponse { userId: string; role: string }

export interface MemberResponse {
  memberId: string;
  /** Conta do vínculo principal (compatibilidade); todas as contas estão em `accounts`. */
  userId: string | null;
  /** Uma conta por role (2026-12-12). */
  accounts: MemberAccountResponse[];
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
  memberAffiliationTypes: string[];
  status: string;
  createdAt: string;
  updatedAt: string;
}

export function toMemberResponse(props: MemberProps): MemberResponse {
  return {
    memberId: props.memberId,
    userId: props.accounts.find((account) => account.role === props.memberAffiliationTypes[0])?.userId ?? null,
    accounts: props.accounts.map((account) => ({ ...account })),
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
    memberAffiliationTypes: [...props.memberAffiliationTypes],
    status: props.status,
    createdAt: props.createdAt.toISOString(),
    updatedAt: props.updatedAt.toISOString(),
  };
}

export function toMemberListResponse(output: ListMembersOutput): PaginatedResponse<{
  memberId: string;
  userId: string | null;
  accounts: MemberAccountResponse[];
  fullName: string;
  cpf: string;
  cnpj: string | null;
  phoneCountryCode: string;
  phoneAreaCode: string;
  phoneNumber: string;
  email: string;
  addressCity: string;
  addressState: string;
  memberAffiliationTypes: string[];
  status: string;
  createdAt: string;
  updatedAt: string;
}> {
  return {
    data: output.items.map((item) => ({
      memberId: item.memberId,
      userId: item.accounts.find((account) => account.role === item.memberAffiliationTypes[0])?.userId ?? null,
      accounts: item.accounts.map((account) => ({ ...account })),
      fullName: item.fullName,
      cpf: item.cpf,
      cnpj: item.cnpj,
      phoneCountryCode: item.phoneCountryCode,
      phoneAreaCode: item.phoneAreaCode,
      phoneNumber: item.phoneNumber,
      email: item.email,
      addressCity: item.addressCity,
      addressState: item.addressState,
      memberAffiliationTypes: [...item.memberAffiliationTypes],
      status: item.status,
      createdAt: item.createdAt.toISOString(),
      updatedAt: item.updatedAt.toISOString(),
    })),
    meta: { page: output.page, limit: output.limit, total: output.total },
  };
}
