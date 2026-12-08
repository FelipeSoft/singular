import { isValidCnpj, isValidCpf, onlyDigits } from './documents';
import { isValidEmail, normalizeEmail } from './email';
import { isMemberAffiliationType, type MemberAffiliationType } from './member-affiliation-type';
import { resolveMemberDeps, type MemberDeps } from './member-deps';
import type { CreateMemberInput, MemberContactProps, MemberDetailsChanges, MemberProps } from './member-props';
import { MemberStatus } from './member-status';
import { PeopleManagementDomainError, type ValidationViolation } from './people-management-domain-error';

export const FULL_NAME_MIN = 3;
export const FULL_NAME_MAX = 150;

/** Limites das colunas do `02` (§3, `members`). */
const TEXT_LIMITS = {
  addressStreet: 255,
  addressNumber: 20,
  addressNeighborhood: 120,
  addressCity: 120,
  addressState: 50,
  addressZipCode: 15,
  addressCountry: 60,
} as const satisfies Partial<Record<keyof MemberContactProps, number>>;
const COMPLEMENT_MAX = 120;

const DIGIT_RULES = {
  phoneCountryCode: { pattern: /^\d{1,3}$/, message: 'Phone country code must have 1 to 3 digits' },
  phoneAreaCode: { pattern: /^\d{2,5}$/, message: 'Phone area code must have 2 to 5 digits' },
  phoneNumber: { pattern: /^\d{8,15}$/, message: 'Phone number must have 8 to 15 digits' },
} as const;

/** `fullName`: trim e espaços internos repetidos viram um (spec §4.4.2). */
export const normalizeFullName = (raw: string): string => raw.trim().replace(/\s+/g, ' ');

const isString = (value: unknown): value is string => typeof value === 'string';

/**
 * Valida e normaliza cada campo informado, acumulando violações (nunca para no primeiro erro).
 * Só os campos presentes em `input` são validados, para reaproveitar a regra na atualização parcial.
 */
function normalizeFields(input: Partial<CreateMemberInput>, violations: ValidationViolation[]): Partial<CreateMemberInput> {
  const out: Partial<CreateMemberInput> = {};
  const has = (key: keyof CreateMemberInput) => Object.prototype.hasOwnProperty.call(input, key) && input[key] !== undefined;

  if (has('fullName')) {
    const name = isString(input.fullName) ? normalizeFullName(input.fullName) : '';
    const length = [...name].length;
    if (length < FULL_NAME_MIN || length > FULL_NAME_MAX) {
      violations.push({ field: 'fullName', message: `Full name must have ${FULL_NAME_MIN} to ${FULL_NAME_MAX} characters` });
    } else out.fullName = name;
  }

  if (has('cpf')) {
    const cpf = isString(input.cpf) ? onlyDigits(input.cpf) : '';
    if (!isValidCpf(cpf)) violations.push({ field: 'cpf', message: 'Invalid CPF' });
    else out.cpf = cpf;
  }

  if (Object.prototype.hasOwnProperty.call(input, 'cnpj') && input.cnpj !== undefined) {
    if (input.cnpj === null || (isString(input.cnpj) && input.cnpj.trim() === '')) out.cnpj = null;
    else {
      const cnpj = isString(input.cnpj) ? onlyDigits(input.cnpj) : '';
      if (!isValidCnpj(cnpj)) violations.push({ field: 'cnpj', message: 'Invalid CNPJ' });
      else out.cnpj = cnpj;
    }
  }

  for (const key of Object.keys(DIGIT_RULES) as (keyof typeof DIGIT_RULES)[]) {
    if (!has(key)) continue;
    const value = isString(input[key]) ? onlyDigits(input[key]) : '';
    if (!DIGIT_RULES[key].pattern.test(value)) violations.push({ field: key, message: DIGIT_RULES[key].message });
    else out[key] = value;
  }

  if (has('email')) {
    const email = isString(input.email) ? normalizeEmail(input.email) : '';
    if (!isValidEmail(email)) violations.push({ field: 'email', message: 'Invalid email format' });
    else out.email = email;
  }

  for (const key of Object.keys(TEXT_LIMITS) as (keyof typeof TEXT_LIMITS)[]) {
    if (!has(key)) continue;
    const value = isString(input[key]) ? input[key].trim() : '';
    if (value.length === 0) violations.push({ field: key, message: `${key} is required` });
    else if (value.length > TEXT_LIMITS[key]) violations.push({ field: key, message: `${key} must have at most ${TEXT_LIMITS[key]} characters` });
    else out[key] = value;
  }

  if (Object.prototype.hasOwnProperty.call(input, 'addressComplement') && input.addressComplement !== undefined) {
    const value = isString(input.addressComplement) ? input.addressComplement.trim() : '';
    if (value.length > COMPLEMENT_MAX) violations.push({ field: 'addressComplement', message: `addressComplement must have at most ${COMPLEMENT_MAX} characters` });
    else out.addressComplement = value.length === 0 ? null : value;
  }

  if (has('memberAffiliationType')) {
    if (!isMemberAffiliationType(input.memberAffiliationType)) violations.push({ field: 'memberAffiliationType', message: 'Invalid member affiliation type' });
    else out.memberAffiliationType = input.memberAffiliationType;
  }

  return out;
}

const REQUIRED_ON_CREATE: (keyof CreateMemberInput)[] = [
  'fullName', 'cpf', 'phoneCountryCode', 'phoneAreaCode', 'phoneNumber', 'email', 'addressStreet', 'addressNumber',
  'addressNeighborhood', 'addressCity', 'addressState', 'addressZipCode', 'addressCountry', 'memberAffiliationType',
];

function copyProps(props: MemberProps): MemberProps {
  return { ...props, createdAt: new Date(props.createdAt.getTime()), updatedAt: new Date(props.updatedAt.getTime()) };
}

/** Agregado raiz `Member` (spec §4.4.1). */
export class Member {
  private props: MemberProps;

  private constructor(props: MemberProps, private readonly deps: MemberDeps) {
    this.props = copyProps(props);
  }

  /** Cria membro `ACTIVE` com UUIDv7, validando todos os campos de uma vez (UT-MEM-01). */
  static create(input: CreateMemberInput, deps: Partial<MemberDeps> = {}): Member {
    const resolved = resolveMemberDeps(deps);
    const violations: ValidationViolation[] = [];
    for (const key of REQUIRED_ON_CREATE) {
      if (input[key] === undefined || input[key] === null) violations.push({ field: key, message: `${key} is required` });
    }
    const fields = normalizeFields({ ...input, cnpj: input.cnpj ?? null, addressComplement: input.addressComplement ?? null }, violations);
    if (violations.length > 0) throw PeopleManagementDomainError.validation(dedupe(violations));

    const now = resolved.now();
    return new Member(
      {
        ...(fields as Required<Omit<CreateMemberInput, 'userId'>>),
        memberId: resolved.generateId(),
        userId: input.userId ?? null,
        cnpj: fields.cnpj ?? null,
        addressComplement: fields.addressComplement ?? null,
        status: MemberStatus.ACTIVE,
        createdAt: now,
        updatedAt: new Date(now.getTime()),
      },
      resolved,
    );
  }

  /** Reidrata o agregado a partir do banco, sem revalidar. */
  static with(props: MemberProps, deps: Partial<MemberDeps> = {}): Member {
    return new Member(props, resolveMemberDeps(deps));
  }

  /**
   * Aplica uma atualização parcial de cadastro. Valida tudo antes de mudar qualquer campo e devolve
   * os campos que de fato mudaram (lista vazia = nada muda, nem `updatedAt`).
   */
  updateDetails(changes: MemberDetailsChanges): (keyof MemberDetailsChanges)[] {
    const violations: ValidationViolation[] = [];
    const fields = normalizeFields(changes, violations);
    if (violations.length > 0) throw PeopleManagementDomainError.validation(dedupe(violations));

    const changed = (Object.keys(fields) as (keyof MemberDetailsChanges)[]).filter((key) => fields[key] !== this.props[key]);
    if (changed.length === 0) return [];
    this.props = { ...this.props, ...fields, updatedAt: this.deps.now() };
    return changed;
  }

  /** Vínculo único e permanente com a conta do IAM (UT-MEM-02). */
  linkUser(userId: string): void {
    if (this.props.userId !== null) throw PeopleManagementDomainError.userAlreadyLinked(this.props.memberId, userId);
    this.props.userId = userId;
    this.props.updatedAt = this.deps.now();
  }

  inactivate(): void {
    this.transitionTo(MemberStatus.INACTIVE);
  }

  reactivate(): void {
    this.transitionTo(MemberStatus.ACTIVE);
  }

  toSnapshot(): MemberProps {
    return copyProps(this.props);
  }

  get memberId(): string { return this.props.memberId; }
  get userId(): string | null { return this.props.userId; }
  get fullName(): string { return this.props.fullName; }
  get cpf(): string { return this.props.cpf; }
  get cnpj(): string | null { return this.props.cnpj; }
  get phoneCountryCode(): string { return this.props.phoneCountryCode; }
  get phoneAreaCode(): string { return this.props.phoneAreaCode; }
  get phoneNumber(): string { return this.props.phoneNumber; }
  get email(): string { return this.props.email; }
  get addressStreet(): string { return this.props.addressStreet; }
  get addressNumber(): string { return this.props.addressNumber; }
  get addressComplement(): string | null { return this.props.addressComplement; }
  get addressNeighborhood(): string { return this.props.addressNeighborhood; }
  get addressCity(): string { return this.props.addressCity; }
  get addressState(): string { return this.props.addressState; }
  get addressZipCode(): string { return this.props.addressZipCode; }
  get addressCountry(): string { return this.props.addressCountry; }
  get status(): MemberStatus { return this.props.status; }
  get memberAffiliationType(): MemberAffiliationType { return this.props.memberAffiliationType; }
  get createdAt(): Date { return new Date(this.props.createdAt.getTime()); }
  get updatedAt(): Date { return new Date(this.props.updatedAt.getTime()); }

  private transitionTo(target: MemberStatus): void {
    if (this.props.status === target) throw PeopleManagementDomainError.invalidStatusTransition(this.props.status, target);
    this.props.status = target;
    this.props.updatedAt = this.deps.now();
  }
}

/** Um campo ausente gera "is required" e também a regra de formato: fica só a primeira mensagem. */
function dedupe(violations: ValidationViolation[]): ValidationViolation[] {
  const seen = new Set<string>();
  return violations.filter((v) => (seen.has(v.field) ? false : (seen.add(v.field), true)));
}
