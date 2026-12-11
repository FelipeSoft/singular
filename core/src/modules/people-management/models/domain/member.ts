import type { CreateMemberInput } from './create-member-input';
import { isMemberAffiliationType, type MemberAffiliationType } from './member-affiliation-type';
import { MemberDeps, resolveMemberDeps } from './member-deps';
import { PeopleManagementDomainError } from './member-domain-error';
import type { MemberProps } from './member-props';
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
    if (!isMemberAffiliationType(input.memberAffiliationType)) {
      violations.push({ field: 'memberAffiliationType', message: 'Invalid member affiliation type' });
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
      userId: input.userId,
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
      memberAffiliationType: input.memberAffiliationType,
      createdAt: now,
      updatedAt: new Date(now.getTime()),
    }, resolved);
  }

  static with(props: MemberProps, deps: Partial<MemberDeps> = {}): Member {
    return new Member(copyProps(props), resolveMemberDeps(deps));
  }

  linkUser(userId: string): void {
    if (this.props.userId !== null) throw PeopleManagementDomainError.userAlreadyLinked(this.props.memberId, userId);
    this.props.userId = userId;
    this.props.updatedAt = this.deps.now();
  }

  updateDetails(input: UpdateMemberDetailsInput): void {
    if (Object.prototype.hasOwnProperty.call(input, 'cpf') ||
        Object.prototype.hasOwnProperty.call(input, 'memberAffiliationType')) {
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
  get userId(): string | null { return this.props.userId; }
  get cpf(): string { return this.props.cpf; }
  get cnpj(): string | null { return this.props.cnpj; }
  get fullName(): string { return this.props.fullName; }
  get email(): string { return this.props.email; }
  get phoneCountryCode(): string { return this.props.phoneCountryCode; }
  get phoneAreaCode(): string { return this.props.phoneAreaCode; }
  get phoneNumber(): string { return this.props.phoneNumber; }
  get status(): MemberStatus { return this.props.status; }
  get memberAffiliationType(): MemberAffiliationType { return this.props.memberAffiliationType; }
  get createdAt(): Date { return new Date(this.props.createdAt.getTime()); }
  get updatedAt(): Date { return new Date(this.props.updatedAt.getTime()); }
}
