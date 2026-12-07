import { STATUS_CODES } from 'node:http';
import { describe, expect, it } from 'vitest';
import { DependencyBadResponseError, DependencyTimeoutError, DependencyUnavailableError } from '../errors';
import { toProblem } from './error-handler';

const CORRELATION_ID = '0195a1b2-c3d4-7000-8000-000000000001';

/** `Service Unavailable` → `SERVICE_UNAVAILABLE`; `Service Unavailable` → `Service unavailable`. */
const codeOf = (status: number) => String(STATUS_CODES[status]).toUpperCase().replace(/[^A-Z]+/g, '_');
const titleOf = (status: number) => {
  const phrase = String(STATUS_CODES[status]);
  return phrase.charAt(0) + phrase.slice(1).toLowerCase();
};

describe('ADR-022: códigos genéricos seguem o nome real do status HTTP', () => {
  const cases: Array<[string, unknown, number]> = [
    ['erro inesperado', new Error('boom'), 500],
    ['DependencyBadResponseError', new DependencyBadResponseError('storage'), 502],
    ['DependencyUnavailableError', new DependencyUnavailableError('people-management'), 503],
    ['Postgres derrubado (57P01)', Object.assign(new Error('terminating connection'), { code: '57P01' }), 503],
    ['conexão recusada (ECONNREFUSED)', Object.assign(new Error('connect'), { code: 'ECONNREFUSED' }), 503],
    ['DependencyTimeoutError', new DependencyTimeoutError('storage'), 504],
  ];

  it.each(cases)('%s → status, code e title coerentes', (_name, error, status) => {
    const problem = toProblem(error, CORRELATION_ID);
    expect(problem.status).toBe(status);
    expect(problem.code).toBe(codeOf(status));
    expect(problem.title).toBe(titleOf(status));
    expect(problem.correlationId).toBe(CORRELATION_ID);
  });

  it('não vaza a mensagem nem a dependência', () => {
    const problem = toProblem(new DependencyUnavailableError('secret-host:5432'), CORRELATION_ID);
    expect(JSON.stringify(problem)).not.toContain('secret-host');
  });
});
