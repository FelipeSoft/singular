import { HttpProblemError, type ProblemViolation } from './problem';

/** Padrão de paginação das listagens da spec 03: `page` (padrão 1) e `limit` (padrão 20, máximo 100). */
export const PAGINATION = { defaultPage: 1, defaultLimit: 20, maxLimit: 100, maxPage: 999_999_999 } as const;

export const QUERY_DETAILS = 'One or more query parameters failed validation.';

export interface Pagination {
  page: number;
  limit: number;
}

export interface PaginationMeta extends Pagination {
  total: number;
}

/** Corpo das listagens paginadas: `{ data, meta: { page, limit, total } }`. */
export interface PaginatedResponse<T> {
  data: T[];
  meta: PaginationMeta;
}

/** Propriedades de `page`/`limit` para o schema de querystring (chegam como texto; a faixa é checada em `parsePagination`). */
export const paginationQueryProperties = {
  page: { type: 'string' },
  limit: { type: 'string' },
} as const;

const INTEGER = /^[0-9]+$/;

function parseInteger(
  raw: string | undefined,
  label: 'Page' | 'Limit',
  fallback: number,
  max: number,
  violations: ProblemViolation[],
): number {
  if (raw === undefined) return fallback;
  const field = label.toLowerCase();
  if (!INTEGER.test(raw)) {
    violations.push({ field, message: `${label} must be an integer` });
    return fallback;
  }
  const value = Number(raw);
  if (value < 1) {
    violations.push({ field, message: `${label} must be greater than or equal to 1` });
  } else if (value > max) {
    violations.push({ field, message: `${label} must not exceed ${max}` });
  }
  return value;
}

/** Lê e valida `page`/`limit`; lança 400 `VALIDATION_ERROR` com todas as violações encontradas. */
export function parsePagination(query: { page?: string; limit?: string }): Pagination {
  const violations: ProblemViolation[] = [];
  const page = parseInteger(query.page, 'Page', PAGINATION.defaultPage, PAGINATION.maxPage, violations);
  const limit = parseInteger(query.limit, 'Limit', PAGINATION.defaultLimit, PAGINATION.maxLimit, violations);
  if (violations.length > 0) throw HttpProblemError.validation(violations, QUERY_DETAILS);
  return { page, limit };
}
