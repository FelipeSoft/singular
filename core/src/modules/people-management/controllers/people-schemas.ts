import { paginationQueryProperties } from '../../../shared/http/pagination';

const UUID_PATTERN = '^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$';
const AFFILIATIONS = ['STUDENT', 'TEACHER', 'COORDINATOR', 'ADMINISTRATIVE_STAFF'] as const;

/** Só tipo e teto de tamanho aqui; formato (CPF, CNPJ, e-mail, telefone, faixas) é regra do domínio (`Member`). */
const text = (maxLength: number) => ({ type: 'string', maxLength }) as const;
const nullableText = (maxLength: number) => ({ type: ['string', 'null'], maxLength }) as const;

const contactProperties = {
  phoneCountryCode: text(10),
  phoneAreaCode: text(10),
  phoneNumber: text(30),
  email: text(512),
  addressStreet: text(255),
  addressNumber: text(50),
  addressComplement: nullableText(255),
  addressNeighborhood: text(255),
  addressCity: text(255),
  addressState: text(100),
  addressZipCode: text(20),
  addressCountry: text(100),
} as const;

export const memberIdParams = {
  type: 'object',
  required: ['memberId'],
  properties: { memberId: { type: 'string', pattern: UUID_PATTERN } },
} as const;

export const registerMemberSchema = {
  body: {
    type: 'object',
    required: [
      'fullName',
      'cpf',
      'memberAffiliationType',
      'phoneCountryCode',
      'phoneAreaCode',
      'phoneNumber',
      'email',
      'addressStreet',
      'addressNumber',
      'addressNeighborhood',
      'addressCity',
      'addressState',
      'addressZipCode',
      'addressCountry',
    ],
    additionalProperties: false,
    properties: {
      userId: { type: ['string', 'null'], pattern: UUID_PATTERN },
      fullName: text(300),
      cpf: text(20),
      cnpj: nullableText(30),
      memberAffiliationType: { type: 'string', enum: AFFILIATIONS },
      ...contactProperties,
    },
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

/** Atualização parcial: só os campos enviados mudam (o `PUT` do 03 aceita o formulário inteiro ou parte dele). */
export const updateMemberSchema = {
  params: memberIdParams,
  body: {
    type: 'object',
    additionalProperties: false,
    properties: { fullName: text(300), cnpj: nullableText(30), ...contactProperties },
  },
} as const;

export const memberByIdSchema = { params: memberIdParams } as const;

/** Parâmetros desconhecidos são ignorados; `page`/`limit` são validados em `parsePagination`. */
export const listMembersSchema = {
  querystring: {
    type: 'object',
    properties: {
      ...paginationQueryProperties,
      memberAffiliationType: { type: 'string', enum: AFFILIATIONS },
      status: { type: 'string', enum: ['ACTIVE', 'INACTIVE'] },
      search: { type: 'string', maxLength: 255 },
    },
  },
} as const;
