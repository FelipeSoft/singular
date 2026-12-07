import argon2 from 'argon2';

export interface PasswordHasherOptions {
  /** Memória em KiB. */
  memoryCostKiB: number;
  /** Número de iterações. */
  timeCost: number;
  /** Grau de paralelismo. */
  parallelism: number;
}

/** Mínimo recomendado pela OWASP para Argon2id (19 MiB, t=2, p=1). O salt (16 bytes) é aleatório e embutido no hash. */
export const DEFAULT_PASSWORD_HASHER_OPTIONS: Readonly<PasswordHasherOptions> = Object.freeze({
  memoryCostKiB: 19_456,
  timeCost: 2,
  parallelism: 1,
});

let current: PasswordHasherOptions = { ...DEFAULT_PASSWORD_HASHER_OPTIONS };

/** Chamado na raiz de composição (via env) e nos testes. */
export function configurePasswordHasher(options: Partial<PasswordHasherOptions>): void {
  current = { ...current, ...options };
}

export function resetPasswordHasher(): void {
  current = { ...DEFAULT_PASSWORD_HASHER_OPTIONS };
}

export async function hashPassword(plain: string): Promise<string> {
  return argon2.hash(plain, {
    type: argon2.argon2id,
    memoryCost: current.memoryCostKiB,
    timeCost: current.timeCost,
    parallelism: current.parallelism,
  });
}

/** Nunca lança: hash corrompido ou entrada inválida resultam em `false`. */
export async function verifyPasswordHash(hash: string, plain: string): Promise<boolean> {
  if (typeof plain !== 'string' || plain.length === 0) return false;
  try {
    return await argon2.verify(hash, plain);
  } catch {
    return false;
  }
}
