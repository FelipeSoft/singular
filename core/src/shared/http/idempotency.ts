import type { FastifyRequest } from 'fastify';
import { HttpProblemError } from './problem';

export const IDEMPOTENCY_HEADER = 'x-idempotency-key';
const UUID_V4 = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

/** ADR-009 / IT-IDEMP-03: exige `X-Idempotency-Key` UUIDv4 antes de qualquer mutação. */
export async function requireIdempotencyKey(request: FastifyRequest): Promise<void> {
  const raw = request.headers[IDEMPOTENCY_HEADER];
  const value = Array.isArray(raw) ? undefined : raw;
  if (value === undefined || value.length === 0) {
    throw HttpProblemError.validation(
      [{ field: 'X-Idempotency-Key', message: 'X-Idempotency-Key header is required' }],
      'The request headers have one or more validation errors.',
    );
  }
  if (!UUID_V4.test(value)) {
    throw HttpProblemError.validation(
      [{ field: 'X-Idempotency-Key', message: 'X-Idempotency-Key must be a valid UUIDv4' }],
      'The request headers have one or more validation errors.',
    );
  }
  request.idempotencyKey = value.toLowerCase();
}
