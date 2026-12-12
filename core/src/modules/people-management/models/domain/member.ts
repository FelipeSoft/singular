import type { CreateMemberInput } from './create-member-input';
import { normalizeMemberAffiliationTypes, type MemberAffiliationType } from './member-affiliation-type';
import { MemberDeps, resolveMemberDeps } from './member-deps';
import { PeopleManagementDomainError } from './member-domain-error';
import type { MemberAccount, MemberProps } from './member-props';
import { MemberStatus } from './member-status';

export interface UpdateMemberDetailsInput {
  fullName?: string;
  cnpj?: string | null;
  phoneCountryCode?: string;
  phoneAreaCode?: string;
  phoneNumber?: string;
  email?: string;
  addressStreet?: string;
  addressNumber?: string;
  addressComplement?: string | null;
  addressNeighborhood?: string;
  addressCity?: string;
  addressState?: string;
  addressZipCode?: string;
  addressCountry?: string;
}

const DIGITS = /^\d+$/;
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const UUID_V7 = /^[0-9a-f]{8}-[0-9a-f]{4}-7[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export function normalizeCpf(value: string): string {
  return value.replace(/\D/g, '');
}

export function isValidCpf(value: string): boolean {
  const cpf = normalizeCpf(value);
  if (!/^\d{11}$/.test(cpf) || /^(\d)\1+$/.test(cpf)) return false;
  const check = (digits: string, length: number): number => {
    let sum = 0;
    for (let i = 0; i < length; i++) sum += Number(digits[i]) * (length + 1 - i);
    const remainder = (sum * 10) % 11;
    return remainder === 10 ? 0 : remainder;
  };
  return check(cpf, 9) === Number(cpf[9]) && check(cpf, 10) === Number(cpf[10]);
}

export function normalizeCnpj(value: string): string {
  return value.replace(/\D/g, '');
}

export function isValidCnpj(value: string): boolean {
  const cnpj = normalizeCnpj(value);
  if (!/^\d{14}$/.test(cnpj) || /^(\d)\1+$/.test(cnpj)) return false;
  const calculate = (digits: string, factors: number[]): number => {
    const sum = digits.split('').reduce((acc, digit, index) => acc + Number(digit) * (factors[index] ?? 0), 0);
    const remainder = sum % 11;
    return remainder < 2 ? 0 : 11 - remainder;
  };
  const first = calculate(cnpj.slice(0, 12), [5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2]);
  const second = calculate(cnpj.slice(0, 13), [6, 5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2]);
  return first === Number(cnpj.charAt(12)) && second === Number(cnpj.charAt(13));
}

export function normalizeFullName(value: string): string {
  return value.trim().replace(/\s+/g, ' ');
}

export function normalizeEmail(value: string): string {
  return value.trim().toLowerCase();
}

function copyProps(props: MemberProps): MemberProps {
  return {
    ...props,
    memberAffiliationTypes: [...props.memberAffiliationTypes],
    accounts: props.accounts.map((account) => ({ ...account })),
    createdAt: new Date(props.createdAt.getTime()),
    updatedAt: new Date(props.updatedAt.getTime()),
  };
}

export class Member {
  private constructor(
    private props: MemberProps,
    private readonly deps: MemberDeps,
  ) {}

  static create(input: CreateMemberInput, deps: Partial<MemberDeps> = {}): Member {
    const resolved = resolveMemberDeps(deps);
    const violations: { field: string; message: string }[] = [];
    const fullName = typeof input.fullName === 'string' ? normalizeFullName(input.fullName) : '';
    if (fullName.length < 3 || fullName.length > 150) {
      violations.push({ field: 'fullName', message: 'Full name must contain from 3 to 150 characters' });
    }

    const cpf = typeof input.cpf === 'string' ? normalizeCpf(input.cpf) : '';
    if (!cpf || !isValidCpf(cpf)) violations.push({ field: 'cpf', message: 'Invalid CPF format' });

    let cnpj: string | null = null;
    if (input.cnpj !== null && input.cnpj !== undefined) {
      cnpj = normalizeCnpj(input.cnpj);
      if (!isValidCnpj(cnpj)) violations.push({ field: 'cnpj', message: 'Invalid CNPJ format' });
    }

    const email = typeof input.email === 'string' ? normalizeEmail(input.email) : '';
    if (!EMAIL.test(email)) violations.push({ field: 'email', message: 'Invalid email format' });
    const affiliationTypes = normalizeMemberAffiliationTypes(input.memberAffiliationTypes);
    if (!affiliationTypes) {
      violations.push({ field: 'memberAffiliationTypes', message: 'Invalid member affiliation types' });
    }

    const requiredStrings: Array<[keyof CreateMemberInput, string]> = [
      ['phoneCountryCode', 'Phone country code'],
      ['phoneAreaCode', 'Phone area code'],
      ['phoneNumber', 'Phone number'],
      ['addressStreet', 'Address street'],
      ['addressNumber', 'Address number'],
      ['addressNeighborhood', 'Address neighborhood'],
      ['addressCity', 'Address city'],
      ['addressState', 'Address state'],
      ['addressZipCode', 'Address zip code'],
      ['addressCountry', 'Address country'],
    ];
    for (const [field, label] of requiredStrings) {
      const value = input[field];
      if (typeof value !== 'string' || value.trim().length === 0) {
        violations.push({ field, message: `${label} is required` });
      }
    }

    if (violations.length > 0) throw PeopleManagementDomainError.validation(violations);

    const now = resolved.now();
    return new Member({
      memberId: resolved.generateId(),
      accounts: input.userId && affiliationTypes ? [{ userId: input.userId, role: affiliationTypes[0] as MemberAffiliationType }] : [],
      fullName,
      cpf,
      cnpj,
      phoneCountryCode: input.phoneCountryCode.trim(),
      phoneAreaCode: input.phoneAreaCode.trim(),
      phoneNumber: input.phoneNumber.trim(),
      email,
      addressStreet: input.addressStreet.trim(),
      addressNumber: input.addressNumber.trim(),
      addressComplement: input.addressComplement?.trim() || null,
      addressNeighborhood: input.addressNeighborhood.trim(),
      addressCity: input.addressCity.trim(),
      addressState: input.addressState.trim(),
      addressZipCode: input.addressZipCode.trim(),
      addressCountry: input.addressCountry.trim(),
      status: MemberStatus.ACTIVE,
      memberAffiliationTypes: affiliationTypes as MemberAffiliationType[],
      createdAt: now,
      updatedAt: new Date(now.getTime()),
    }, resolved);
  }

  static with(props: MemberProps, deps: Partial<MemberDeps> = {}): Member {
    return new Member(copyProps(props), resolveMemberDeps(deps));
  }

  /**
   * Liga uma conta à pessoa para o vínculo `role` (uma conta por role, 2026-12-12). O vínculo precisa
   * existir na pessoa, e não pode haver outra conta para ele nem a mesma conta já ligada.
   */
  linkUser(userId: string, role: MemberAffiliationType): void {
    if (!this.props.memberAffiliationTypes.includes(role)) {
      throw PeopleManagementDomainError.incompatibleUserRole(role, this.props.memberAffiliationTypes.join(','));
    }
    if (this.props.accounts.some((account) => account.role === role || account.userId === userId)) {
      throw PeopleManagementDomainError.userAlreadyLinked(this.props.memberId, userId);
    }
    this.props.accounts.push({ userId, role });
    this.props.updatedAt = this.deps.now();
  }

  updateDetails(input: UpdateMemberDetailsInput): void {
    if (Object.prototype.hasOwnProperty.call(input, 'cpf') ||
        Object.prototype.hasOwnProperty.call(input, 'memberAffiliationType') ||
        Object.prototype.hasOwnProperty.call(input, 'memberAffiliationTypes')) {
      throw PeopleManagementDomainError.cpfImmutable();
    }

    const violations: { field: string; message: string }[] = [];
    const nextFullName = input.fullName !== undefined ? normalizeFullName(input.fullName) : this.props.fullName;
    if (input.fullName !== undefined) {
      if (nextFullName.length < 3 || nextFullName.length > 150) {
        violations.push({ field: 'fullName', message: 'Full name must contain from 3 to 150 characters' });
      }
    }

    let nextCnpj = this.props.cnpj;
    if (input.cnpj !== undefined) {
      if (input.cnpj === null) {
        nextCnpj = null;
      } else {
        const cnpj = normalizeCnpj(input.cnpj);
        if (!isValidCnpj(cnpj)) violations.push({ field: 'cnpj', message: 'Invalid CNPJ format' });
        else nextCnpj = cnpj;
      }
    }

    let nextEmail = this.props.email;
    if (input.email !== undefined) {
      const email = normalizeEmail(input.email);
      if (!EMAIL.test(email)) violations.push({ field: 'email', message: 'Invalid email format' });
      else nextEmail = email;
    }

    const nextContact: Partial<MemberProps> = {};
    for (const field of ['phoneCountryCode', 'phoneAreaCode', 'phoneNumber', 'addressStreet', 'addressNumber',
      'addressNeighborhood', 'addressCity', 'addressState', 'addressZipCode', 'addressCountry'] as const) {
      if (input[field] !== undefined) {
        const value = String(input[field]).trim();
        if (!value) violations.push({ field, message: `${field} is required` });
        else nextContact[field] = value;
      }
    }

    if (violations.length > 0) throw PeopleManagementDomainError.validation(violations);

    if (input.fullName !== undefined) this.props.fullName = nextFullName;
    if (input.cnpj !== undefined) this.props.cnpj = nextCnpj;
    if (input.email !== undefined) this.props.email = nextEmail;
    for (const [field, value] of Object.entries(nextContact)) {
      (this.props as unknown as Record<string, unknown>)[field] = value;
    }
    if (input.addressComplement !== undefined) {
      this.props.addressComplement = input.addressComplement?.trim() || null;
    }
    this.props.updatedAt = this.deps.now();
  }

  /**
   * Multi-vínculo (2026-12-12): substitui os vínculos da pessoa. Pelo menos um; pessoa inativa não muda.
   * Devolve `changed: false` (sem tocar em `updatedAt`) quando a lista é a mesma, na mesma ordem; contas de vínculos retirados saem em `unlinkedAccounts`.
   */
  replaceAffiliationTypes(next: readonly MemberAffiliationType[]): { changed: boolean; unlinkedAccounts: MemberAccount[] } {
    const types = normalizeMemberAffiliationTypes(next);
    if (!types) {
      throw PeopleManagementDomainError.validation([
        { field: 'memberAffiliationTypes', message: 'At least one valid affiliation type is required' },
      ]);
    }
    if (this.props.status !== MemberStatus.ACTIVE) {
      throw PeopleManagementDomainError.invalidAffiliationChange('Inactive members cannot have their affiliations changed.');
    }
    const current = this.props.memberAffiliationTypes;
    const same = types.length === current.length && types.every((type, i) => type === current[i]);
    if (same) return { changed: false, unlinkedAccounts: [] };
    // Vínculo retirado leva junto a conta ligada a ele (o service revoga o acesso dela no IAM).
    const unlinkedAccounts = this.props.accounts.filter((account) => !types.includes(account.role));
    this.props.accounts = this.props.accounts.filter((account) => types.includes(account.role));
    this.props.memberAffiliationTypes = types;
    this.props.updatedAt = this.deps.now();
    return { changed: true, unlinkedAccounts: unlinkedAccounts.map((account) => ({ ...account })) };
  }

  /** Conta ligada ao vínculo informado, se houver. */
  accountFor(role: MemberAffiliationType): MemberAccount | null {
    const found = this.props.accounts.find((account) => account.role === role);
    return found ? { ...found } : null;
  }

  hasAffiliation(type: MemberAffiliationType): boolean {
    return this.props.memberAffiliationTypes.includes(type);
  }

  inactivate(): void {
    if (this.props.status === MemberStatus.INACTIVE) {
      throw PeopleManagementDomainError.invalidStatusTransition(this.props.status, MemberStatus.INACTIVE);
    }
    this.props.status = MemberStatus.INACTIVE;
    this.props.updatedAt = this.deps.now();
  }

  reactivate(): void {
    if (this.props.status === MemberStatus.ACTIVE) {
      throw PeopleManagementDomainError.invalidStatusTransition(this.props.status, MemberStatus.ACTIVE);
    }
    this.props.status = MemberStatus.ACTIVE;
    this.props.updatedAt = this.deps.now();
  }

  toSnapshot(): MemberProps { return copyProps(this.props); }
  get memberId(): string { return this.props.memberId; }
  get accounts(): MemberAccount[] { return this.props.accounts.map((account) => ({ ...account })); }
  get cpf(): string { return this.props.cpf; }
  get cnpj(): string | null { return this.props.cnpj; }
  get fullName(): string { return this.props.fullName; }
  get email(): string { return this.props.email; }
  get phoneCountryCode(): string { return this.props.phoneCountryCode; }
  get phoneAreaCode(): string { return this.props.phoneAreaCode; }
  get phoneNumber(): string { return this.props.phoneNumber; }
  get status(): MemberStatus { return this.props.status; }
  get memberAffiliationTypes(): MemberAffiliationType[] { return [...this.props.memberAffiliationTypes]; }
  get primaryAffiliationType(): MemberAffiliationType { return this.props.memberAffiliationTypes[0] as MemberAffiliationType; }
  get createdAt(): Date { return new Date(this.props.createdAt.getTime()); }
  get updatedAt(): Date { return new Date(this.props.updatedAt.getTime()); }
}
