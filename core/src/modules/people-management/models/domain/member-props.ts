import type { MemberAffiliationType } from './member-affiliation-type';
import type { MemberStatus } from './member-status';

export interface MemberProps {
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
  status: MemberStatus;
  memberAffiliationType: MemberAffiliationType;
  createdAt: Date;
  updatedAt: Date;
}
