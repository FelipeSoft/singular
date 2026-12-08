import type { MemberAffiliationType } from './member-affiliation-type';
import type { MemberStatus } from './member-status';

/** Dados de contato e endereço: a parte do cadastro que o próprio titular pode alterar (spec §4.4.8). */
export interface MemberContactProps {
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
}

/** Snapshot do agregado `Member` (spec §4.4.2). */
export interface MemberProps extends MemberContactProps {
  memberId: string;
  userId: string | null;
  fullName: string;
  cpf: string;
  cnpj: string | null;
  status: MemberStatus;
  memberAffiliationType: MemberAffiliationType;
  createdAt: Date;
  updatedAt: Date;
}

/** Spec §4.4.3. */
export interface CreateMemberInput extends MemberContactProps {
  userId: string | null;
  fullName: string;
  cpf: string;
  cnpj: string | null;
  memberAffiliationType: MemberAffiliationType;
}

/** Campos alteráveis em `PUT /api/v1/members/:memberId` (spec 03, People Management §3). */
export type MemberDetailsChanges = Partial<MemberContactProps> & { fullName?: string; cnpj?: string | null };
