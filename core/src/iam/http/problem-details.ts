import { randomUUID } from 'node:crypto';
import type { FastifyError, FastifyInstance } from 'fastify';
import { IamDomainError } from '../domain/iam-domain-error';
import { IdempotencyKeyConflictError } from '../domain/user-repository';
import { InvalidAccessTokenError } from '../infrastructure/facades/token-signer-facade';
import { ForbiddenOperationError, InvalidCredentialsError, InvalidCurrentPasswordError, PeopleManagementUnavailableError } from '../application/services/errors';

export interface ProblemDetails {
  title: string; details: string; code: string; status: number; correlationId: string;
  validation?: readonly { field: string; message: string }[];
}
export function registerProblemDetails(app: FastifyInstance): void {
  app.setErrorHandler((error: FastifyError | Error, request, reply) => {
    const suppliedCorrelationId = request.headers['x-correlation-id'];
    const correlationId = typeof suppliedCorrelationId === 'string' && /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(suppliedCorrelationId) ? suppliedCorrelationId : randomUUID();
    let status = 500;
    let body: ProblemDetails = { title: 'Internal server error', details: 'An unexpected error occurred while processing the request.', code: 'INTERNAL_SERVER_ERROR', status, correlationId };
    if (error instanceof IamDomainError) {
      status = error.statusCode;
      body = { title: error.title, details: error.details, code: error.code, status, correlationId, ...(error.validation.length ? { validation: error.validation } : {}) };
    } else if (error instanceof IdempotencyKeyConflictError) {
      status = 409; body = { title: 'Idempotency conflict', details: 'The idempotency key was already used by a different operation.', code: 'IDEMPOTENCY_KEY_CONFLICT', status, correlationId };
    } else if (error instanceof InvalidAccessTokenError) {
      status = 401; body = { title: 'Unauthorized', details: 'Authentication cookie is missing, invalid, or expired.', code: 'UNAUTHORIZED', status, correlationId };
    } else if (error instanceof InvalidCredentialsError) {
      status = 401; body = { title: 'Invalid credentials', details: 'The provided email or password is incorrect, or the account is inactive.', code: 'INVALID_CREDENTIALS', status, correlationId };
    } else if (error instanceof InvalidCurrentPasswordError) {
      status = 401; body = { title: 'Invalid credentials', details: 'Current password is incorrect or session is invalid.', code: 'INVALID_CREDENTIALS', status, correlationId };
    } else if (error instanceof ForbiddenOperationError) {
      status = 403; body = { title: 'Forbidden', details: error.message, code: 'FORBIDDEN', status, correlationId };
    } else if (error instanceof PeopleManagementUnavailableError) {
      status = 503; body = { title: 'Service unavailable', details: 'A required identity dependency is temporarily unavailable.', code: error.code, status, correlationId };
    } else if ('statusCode' in error && typeof (error as { statusCode?: unknown }).statusCode === 'number' && (error as { statusCode: number }).statusCode >= 400 && (error as { statusCode: number }).statusCode < 500) {
      status = (error as { statusCode: number }).statusCode;
      body = { title: status === 401 ? 'Unauthorized' : status === 403 ? 'Forbidden' : 'Request failed', details: error.message, code: String((error as { code?: unknown }).code ?? 'REQUEST_ERROR'), status, correlationId };
    } else if ('validation' in error && Array.isArray((error as FastifyError).validation)) {
      status = 400; body = { title: 'Validation failed', details: 'The payload has one or more validation errors, please fix them and try again.', code: 'VALIDATION_ERROR', status, correlationId, validation: (error as FastifyError).validation!.map((v) => ({ field: String(v.instancePath || v.schemaPath), message: v.message ?? 'Invalid value' })) };
    }
    request.log.error({ err: error, correlationId }, 'Request failed');
    void reply.code(status).type('application/problem+json').send(body);
  });
}
