import type { MemberAffiliationType } from './member-affiliation-type';

/**
 * Conta de acesso (IAM) ligada à pessoa para UM vínculo (uma conta por role, 2026-12-12).
 * Cada conta tem e-mail próprio e um único papel, igual ao vínculo.
 */
export interface MemberAccount {
  userId: string;
  role: MemberAffiliationType;
}
import type { MemberStatus } from './member-status';

export interface MemberProps {
  memberId: string;
  /** Contas ligadas à pessoa: no máximo uma por vínculo; cada `userId` aparece em uma só pessoa. */
  accounts: MemberAccount[];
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
  /** Vínculos da pessoa (aluno, professor...), sem repetição; o primeiro é o principal. */
  memberAffiliationTypes: MemberAffiliationType[];
  createdAt: Date;
  updatedAt: Date;
}
