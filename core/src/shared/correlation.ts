import { AsyncLocalStorage } from 'node:async_hooks';
import { randomUUID } from 'node:crypto';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

interface CorrelationStore {
  correlationId: string;
}

const storage = new AsyncLocalStorage<CorrelationStore>();

export const CORRELATION_HEADER = 'x-correlation-id';

/** Usa o `X-Correlation-Id` recebido se for UUID; senão gera um novo (spec 03: opcional, gerado se omitido). */
export function resolveCorrelationId(header: string | string[] | undefined): string {
  const candidate = Array.isArray(header) ? header[0] : header;
  return candidate !== undefined && UUID.test(candidate) ? candidate.toLowerCase() : randomUUID();
}

export function runWithCorrelationId<T>(correlationId: string, work: () => T): T {
  return storage.run({ correlationId }, work);
}

export function getCorrelationId(): string | undefined {
  return storage.getStore()?.correlationId;
}
