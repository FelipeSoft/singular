import { UserRole } from './user-role';
import type { UserDeps } from './user-deps';

export const VALID_PASSWORD = 'SenhaForte@2026';
export const VALID_EMAIL = 'secretaria@sanquim.edu.br';

export const UUID_V7_REGEX =
  /^[0-9a-f]{8}-[0-9a-f]{4}-7[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;

/** Relógio controlável para testes determinísticos. */
export function makeClock(start = '2026-12-06T12:00:00.000Z') {
  let current = new Date(start);
  return {
    now: (): Date => new Date(current),
    advance(ms: number): void {
      current = new Date(current.getTime() + ms);
    },
    deps(): Pick<UserDeps, 'now'> {
      return { now: () => new Date(current) };
    },
  };
}

export const defaultInput = (overrides: Partial<{ email: string; plainPassword: string; role: UserRole }> = {}) => ({
  email: VALID_EMAIL,
  plainPassword: VALID_PASSWORD,
  role: UserRole.ADMINISTRATIVE_STAFF,
  ...overrides,
});
