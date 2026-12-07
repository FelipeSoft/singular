import { paginationQueryProperties } from '../../../shared/http/pagination';

const UUID_PATTERN = '^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$';

const text = (maxLength: number) => ({ type: 'string', minLength: 1, maxLength }) as const;

export const loginSchema = {
  body: {
    type: 'object',
    required: ['email', 'password'],
    additionalProperties: false,
    properties: { email: text(512), password: text(1024) },
  },
} as const;

export const createUserSchema = {
  body: {
    type: 'object',
    required: ['email', 'plainPassword', 'role'],
    additionalProperties: false,
    properties: {
      email: text(512),
      plainPassword: text(1024),
      role: { type: 'string', enum: ['STUDENT', 'TEACHER', 'COORDINATOR', 'ADMINISTRATIVE_STAFF'] },
    },
  },
} as const;

export const userIdParams = {
  type: 'object',
  required: ['userId'],
  properties: { userId: { type: 'string', pattern: UUID_PATTERN } },
} as const;

export const updateCredentialsSchema = {
  params: userIdParams,
  body: {
    type: 'object',
    additionalProperties: false,
    properties: { email: text(512), currentPassword: text(1024), newPassword: text(1024) },
  },
} as const;

export const changeStatusSchema = { params: userIdParams } as const;

/** Parâmetros desconhecidos são ignorados; `page`/`limit` são validados em `parsePagination`. */
export const listUsersSchema = {
  querystring: {
    type: 'object',
    properties: {
      ...paginationQueryProperties,
      role: { type: 'string', enum: ['STUDENT', 'TEACHER', 'COORDINATOR', 'ADMINISTRATIVE_STAFF'] },
      status: { type: 'string', enum: ['ACTIVE', 'INACTIVE'] },
      search: { type: 'string', maxLength: 255 },
    },
  },
} as const;
