import { paginationQueryProperties } from '../../../shared/http/pagination';

const UUID_PATTERN = '^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$';
const text = (maxLength: number) => ({ type: 'string', minLength: 1, maxLength }) as const;
const AFFILIATION_TYPES = { type: 'array', minItems: 1, maxItems: 4, uniqueItems: true, items: { type: 'string', enum: ['STUDENT', 'TEACHER', 'COORDINATOR', 'ADMINISTRATIVE_STAFF'] } } as const;
const nullableText = (maxLength: number) => ({ anyOf: [{ type: 'string', maxLength }, { type: 'null' }] }) as const;

export const memberIdParams = {
  type: 'object',
  required: ['memberId'],
  properties: { memberId: { type: 'string', pattern: UUID_PATTERN } },
} as const;

export const createMemberSchema = {
  body: {
    type: 'object',
    required: ['fullName', 'cpf', 'phoneCountryCode', 'phoneAreaCode', 'phoneNumber', 'email',
      'addressStreet', 'addressNumber', 'addressNeighborhood', 'addressCity', 'addressState',
      'addressZipCode', 'addressCountry', 'memberAffiliationTypes'],
    additionalProperties: false,
    properties: {
      userId: nullableText(36),
      fullName: text(150),
      cpf: text(14),
      cnpj: { anyOf: [{ type: 'string', maxLength: 18 }, { type: 'null' }] },
      phoneCountryCode: text(5),
      phoneAreaCode: text(5),
      phoneNumber: text(15),
      email: text(255),
      addressStreet: text(255),
      addressNumber: text(20),
      addressComplement: nullableText(120),
      addressNeighborhood: text(120),
      addressCity: text(120),
      addressState: text(50),
      addressZipCode: text(15),
      addressCountry: text(60),
      // Multi-vínculo (2026-12-12): o primeiro é o vínculo principal.
      memberAffiliationTypes: AFFILIATION_TYPES,
    },
  },
} as const;

/** Multi-vínculo (2026-12-12): substitui a lista de vínculos da pessoa. */
export const changeAffiliationsSchema = {
  params: memberIdParams,
  body: {
    type: 'object',
    required: ['memberAffiliationTypes'],
    additionalProperties: false,
    properties: { memberAffiliationTypes: AFFILIATION_TYPES },
  },
} as const;

export const linkUserSchema = {
  params: memberIdParams,
  body: {
    type: 'object',
    required: ['userId'],
    additionalProperties: false,
    properties: { userId: { type: 'string', pattern: UUID_PATTERN } },
  },
} as const;

export const updateMemberSchema = {
  params: memberIdParams,
  body: {
    type: 'object',
    additionalProperties: false,
    properties: {
      fullName: text(150),
      cpf: text(14),
      cnpj: { anyOf: [{ type: 'string', maxLength: 18 }, { type: 'null' }] },
      memberAffiliationType: { type: 'string', enum: ['STUDENT', 'TEACHER', 'COORDINATOR', 'ADMINISTRATIVE_STAFF'] },
      phoneCountryCode: text(5),
      phoneAreaCode: text(5),
      phoneNumber: text(15),
      email: text(255),
      addressStreet: text(255),
      addressNumber: text(20),
      addressComplement: nullableText(120),
      addressNeighborhood: text(120),
      addressCity: text(120),
      addressState: text(50),
      addressZipCode: text(15),
      addressCountry: text(60),
      syncEmailWithIam: { type: 'boolean' },
    },
  },
} as const;

export const changeMemberStatusSchema = { params: memberIdParams } as const;
export const getMemberSchema = { params: memberIdParams } as const;

export const listMembersSchema = {
  querystring: {
    type: 'object',
    properties: {
      ...paginationQueryProperties,
      memberAffiliationType: { type: 'string', enum: ['STUDENT', 'TEACHER', 'COORDINATOR', 'ADMINISTRATIVE_STAFF'] },
      status: { type: 'string', enum: ['ACTIVE', 'INACTIVE'] },
      search: { type: 'string', maxLength: 255 },
    },
  },
} as const;

export const listLinkableUsersSchema = {
  params: memberIdParams,
  querystring: {
    type: 'object',
    required: ['search'],
    properties: {
      ...paginationQueryProperties,
      search: { type: 'string', minLength: 2, maxLength: 255 },
      // Uma conta por role (2026-12-12): vínculo para o qual se procura conta.
      role: { type: 'string', enum: ['STUDENT', 'TEACHER', 'COORDINATOR', 'ADMINISTRATIVE_STAFF'] },
    },
  },
} as const;
