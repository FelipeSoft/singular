import type { PaginatedResponse } from '../../../shared/http/pagination';
import type { ListMembersOutput, MemberOutput } from '../models/services';

/** Cadastro completo (`201` de `POST /members` e `GET /members/:memberId`, spec 03). */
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

/** Item da listagem: sem rua, número, complemento, bairro, CEP e país (spec 03, People Management §5). */
export type MemberListItemResponse = Omit<
  MemberResponse,
  'addressStreet' | 'addressNumber' | 'addressComplement' | 'addressNeighborhood' | 'addressZipCode' | 'addressCountry'
>;

export const toMemberResponse = (out: MemberOutput): MemberResponse => ({
  memberId: out.memberId,
  userId: out.userId,
  fullName: out.fullName,
  cpf: out.cpf,
  cnpj: out.cnpj,
  phoneCountryCode: out.phoneCountryCode,
  phoneAreaCode: out.phoneAreaCode,
  phoneNumber: out.phoneNumber,
  email: out.email,
  addressStreet: out.addressStreet,
  addressNumber: out.addressNumber,
  addressComplement: out.addressComplement,
  addressNeighborhood: out.addressNeighborhood,
  addressCity: out.addressCity,
  addressState: out.addressState,
  addressZipCode: out.addressZipCode,
  addressCountry: out.addressCountry,
  memberAffiliationType: out.memberAffiliationType,
  status: out.status,
  createdAt: out.createdAt.toISOString(),
  updatedAt: out.updatedAt.toISOString(),
});

const toListItem = (out: MemberOutput): MemberListItemResponse => ({
  memberId: out.memberId,
  userId: out.userId,
  fullName: out.fullName,
  cpf: out.cpf,
  cnpj: out.cnpj,
  phoneCountryCode: out.phoneCountryCode,
  phoneAreaCode: out.phoneAreaCode,
  phoneNumber: out.phoneNumber,
  email: out.email,
  addressCity: out.addressCity,
  addressState: out.addressState,
  memberAffiliationType: out.memberAffiliationType,
  status: out.status,
  createdAt: out.createdAt.toISOString(),
  updatedAt: out.updatedAt.toISOString(),
});

export const toMemberListResponse = (out: ListMembersOutput): PaginatedResponse<MemberListItemResponse> => ({
  data: out.items.map(toListItem),
  meta: { page: out.page, limit: out.limit, total: out.total },
});
