export interface ProblemViolation {
  field: string;
  message: string;
}

/** RFC 7807 adaptado (spec 03 §Padrões Globais): `title, details, code, status, correlationId, validation[]`. */
export interface ProblemDetails {
  title: string;
  details: string;
  code: string;
  status: number;
  correlationId: string;
  validation?: ProblemViolation[];
}

export const PROBLEM_CONTENT_TYPE = 'application/problem+json; charset=utf-8';

/** Erro HTTP genérico (transversal), para 401/403 produzidos pela infraestrutura e não pelo domínio. */
export class HttpProblemError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    readonly title: string,
    readonly details: string,
    readonly validation: ProblemViolation[] = [],
  ) {
    super(details);
    this.name = 'HttpProblemError';
  }

  static unauthorized(): HttpProblemError {
    return new HttpProblemError(401, 'UNAUTHORIZED', 'Unauthorized', 'Authentication cookie is missing, invalid, or expired.');
  }

  static forbidden(details: string): HttpProblemError {
    return new HttpProblemError(403, 'FORBIDDEN', 'Forbidden', details);
  }

  static validation(violations: ProblemViolation[], details = 'The payload has one or more validation errors, please fix them and try again.') {
    return new HttpProblemError(400, 'VALIDATION_ERROR', 'Validation failed', details, violations);
  }
}

/**
 * Contrato estrutural dos erros de domínio de qualquer Bounded Context (ex.: `IamDomainError`).
 * `shared/` não importa `modules/`; cada BC só precisa expor estes campos.
 */
export interface DomainProblemError extends Error {
  readonly context: string;
  readonly code: string;
  readonly title: string;
  readonly statusCode: number;
  readonly details: string;
  readonly validation: readonly ProblemViolation[];
}

export function isDomainProblemError(error: unknown): error is DomainProblemError {
  if (!(error instanceof Error)) return false;
  const candidate = error as Partial<DomainProblemError>;
  return (
    typeof candidate.context === 'string' &&
    typeof candidate.code === 'string' &&
    typeof candidate.title === 'string' &&
    typeof candidate.statusCode === 'number' &&
    typeof candidate.details === 'string' &&
    Array.isArray(candidate.validation)
  );
}
