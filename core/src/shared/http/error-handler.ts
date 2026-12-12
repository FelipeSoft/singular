import type { FastifyError, FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import { DependencyBadResponseError, DependencyTimeoutError, DependencyUnavailableError } from '../errors';
import { QUERY_DETAILS } from './pagination';
import { HttpProblemError, isDomainProblemError, PROBLEM_CONTENT_TYPE, type ProblemDetails, type ProblemViolation } from './problem';

const PATH_DETAILS = 'The path parameters have one or more validation errors.';
const PAYLOAD_DETAILS = 'The payload has one or more validation errors, please fix them and try again.';
const HEADER_DETAILS = 'The request headers have one or more validation errors.';
const INTERNAL: Omit<ProblemDetails, 'correlationId'> = {
  title: 'Internal server error',
  details: 'An unexpected error occurred while processing the request.',
  code: 'INTERNAL_SERVER_ERROR',
  status: 500,
};

/** Falhas de dependência: o `code` é sempre o nome do status HTTP (ADR-022). */
const DEPENDENCY_PROBLEMS = {
  BAD_GATEWAY: {
    title: 'Bad gateway',
    details: 'A dependency returned an invalid response while processing the request.',
    code: 'BAD_GATEWAY',
    status: 502,
  },
  SERVICE_UNAVAILABLE: {
    title: 'Service unavailable',
    details: 'The service is temporarily unable to process the request.',
    code: 'SERVICE_UNAVAILABLE',
    status: 503,
  },
  GATEWAY_TIMEOUT: {
    title: 'Gateway timeout',
    details: 'A dependency did not respond in time while processing the request.',
    code: 'GATEWAY_TIMEOUT',
    status: 504,
  },
} as const satisfies Record<string, Omit<ProblemDetails, 'correlationId'>>;

interface AjvIssue {
  keyword: string;
  instancePath: string;
  message?: string;
  params: Record<string, unknown>;
}

function fieldOf(issue: AjvIssue, context: string): string {
  const path = issue.instancePath.replace(/^\//, '').replace(/\//g, '.');
  const missing = issue.keyword === 'required' ? String(issue.params['missingProperty']) : null;
  const unknown = issue.keyword === 'additionalProperties' ? String(issue.params['additionalProperty']) : null;
  const leaf = missing ?? unknown;
  const joined = [path, leaf].filter((part): part is string => !!part && part.length > 0).join('.');
  return joined.length > 0 ? joined : context;
}

function messageOf(issue: AjvIssue, field: string): string {
  switch (issue.keyword) {
    case 'required':
      return `${field} is required`;
    case 'additionalProperties':
      return `Unknown property '${field}'`;
    case 'type':
      return `${field} must be a ${String(issue.params['type'])}`;
    case 'enum':
      return `${field} must be one of: ${(issue.params['allowedValues'] as unknown[]).join(', ')}`;
    case 'minLength':
      return `${field} must not be empty`;
    case 'maxLength':
      return `${field} must have at most ${String(issue.params['limit'])} characters`;
    case 'pattern':
    case 'format':
      return field === 'userId' ? 'Invalid user identifier format' : `Invalid ${field} format`;
    default:
      return issue.message ?? `${field} is invalid`;
  }
}

function fromSchemaValidation(error: FastifyError): { details: string; violations: ProblemViolation[] } {
  const context = (error as FastifyError & { validationContext?: string }).validationContext ?? 'body';
  const issues = (error.validation ?? []) as unknown as AjvIssue[];
  const violations = issues.map((issue) => {
    const field = fieldOf(issue, context);
    return { field, message: messageOf(issue, field) };
  });
  const details =
    context === 'params'
      ? PATH_DETAILS
      : context === 'headers'
        ? HEADER_DETAILS
        : context === 'querystring'
          ? QUERY_DETAILS
          : PAYLOAD_DETAILS;
  return { details, violations };
}

const BODY_PARSE_CODES = new Set([
  'FST_ERR_CTP_INVALID_JSON_BODY',
  'FST_ERR_CTP_EMPTY_JSON_BODY',
  'FST_ERR_CTP_INVALID_CONTENT_LENGTH',
  'FST_ERR_CTP_INVALID_MEDIA_TYPE',
  'FST_ERR_CTP_BODY_TOO_LARGE',
]);

const DEPENDENCY_PG_CODES = new Set(['57P01', '57P02', '57P03', '53300', '08000', '08001', '08003', '08004', '08006']);
const DEPENDENCY_NET_CODES = new Set(['ECONNREFUSED', 'ECONNRESET', 'ETIMEDOUT', 'EPIPE', 'ENOTFOUND']);

function dependencyProblem(error: unknown): Omit<ProblemDetails, 'correlationId'> | null {
  if (error instanceof DependencyTimeoutError) return DEPENDENCY_PROBLEMS.GATEWAY_TIMEOUT;
  if (error instanceof DependencyBadResponseError) return DEPENDENCY_PROBLEMS.BAD_GATEWAY;
  if (error instanceof DependencyUnavailableError) return DEPENDENCY_PROBLEMS.SERVICE_UNAVAILABLE;
  const code = (error as { code?: unknown; cause?: { code?: unknown } } | null)?.code ?? (error as { cause?: { code?: unknown } } | null)?.cause?.code;
  const unavailable = typeof code === 'string' && (DEPENDENCY_PG_CODES.has(code) || DEPENDENCY_NET_CODES.has(code));
  return unavailable ? DEPENDENCY_PROBLEMS.SERVICE_UNAVAILABLE : null;
}

function extensionsOf(error: unknown): Record<string, unknown> {
  const extensions = (error as { extensions?: unknown }).extensions;
  if (!extensions || typeof extensions !== 'object') return {};
  const reserved = new Set(['title', 'details', 'code', 'status', 'correlationId', 'validation']);
  return Object.fromEntries(Object.entries(extensions).filter(([key]) => !reserved.has(key)));
}

/** Converte qualquer erro no corpo RFC 7807 (sem stack, SQL ou valores sensíveis). */
export function toProblem(error: unknown, correlationId: string): ProblemDetails {
  if (isDomainProblemError(error)) {
    return {
      title: error.title,
      details: error.details,
      code: error.code,
      status: error.statusCode,
      correlationId,
      ...(error.validation.length > 0 && { validation: error.validation.map((v) => ({ field: v.field, message: v.message })) }),
      // Campos extras previstos no contrato (ex.: `newUpload` do `410 FILE_UPLOAD_EXPIRED`).
      ...extensionsOf(error),
    };
  }
  if (error instanceof HttpProblemError) {
    return {
      title: error.title,
      details: error.details,
      code: error.code,
      status: error.status,
      correlationId,
      ...(error.validation.length > 0 && { validation: error.validation }),
    };
  }
  const fastifyError = error as FastifyError;
  if (fastifyError?.validation) {
    const { details, violations } = fromSchemaValidation(fastifyError);
    return { title: 'Validation failed', details, code: 'VALIDATION_ERROR', status: 400, correlationId, validation: violations };
  }
  if (typeof fastifyError?.code === 'string' && BODY_PARSE_CODES.has(fastifyError.code)) {
    return {
      title: 'Validation failed',
      details: PAYLOAD_DETAILS,
      code: 'VALIDATION_ERROR',
      status: fastifyError.statusCode ?? 400,
      correlationId,
      validation: [{ field: 'body', message: 'Request body is empty, malformed or has an unsupported media type' }],
    };
  }
  const dependency = dependencyProblem(error);
  if (dependency) return { ...dependency, correlationId };
  return { ...INTERNAL, correlationId };
}

function send(reply: FastifyReply, problem: ProblemDetails) {
  return reply.status(problem.status).header('content-type', PROBLEM_CONTENT_TYPE).send(problem);
}

export function installProblemHandlers(app: FastifyInstance): void {
  app.setErrorHandler((error: unknown, request: FastifyRequest, reply: FastifyReply) => {
    const problem = toProblem(error, request.id);
    if (problem.status >= 500) {
      request.log.error({ err: error, code: problem.code }, 'request failed');
    } else {
      request.log.info({ code: problem.code, status: problem.status }, 'request rejected');
    }
    return send(reply, problem);
  });

  app.setNotFoundHandler((request, reply) =>
    send(reply, {
      title: 'Not found',
      details: 'The requested resource was not found.',
      code: 'NOT_FOUND',
      status: 404,
      correlationId: request.id,
    }),
  );
}
