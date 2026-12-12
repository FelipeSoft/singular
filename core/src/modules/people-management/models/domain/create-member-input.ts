import type { MemberAffiliationType } from './member-affiliation-type';

export interface CreateMemberInput {
  /** Conta opcional ligada já no cadastro, para o vínculo principal (o primeiro da lista). */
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
  memberAffiliationTypes: MemberAffiliationType[];
}
