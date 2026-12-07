export interface PgUniqueViolation {
  constraint: string | undefined;
}

/**
 * Localiza uma violação `23505` na cadeia de erros (o Drizzle encapsula o erro do `pg`
 * em `DrizzleQueryError.cause`).
 */
export function findPgUniqueViolation(error: unknown): PgUniqueViolation | null {
  let current: unknown = error;
  for (let depth = 0; depth < 6 && current && typeof current === 'object'; depth++) {
    const candidate = current as { code?: unknown; constraint?: unknown; cause?: unknown };
    if (candidate.code === '23505') {
      return { constraint: typeof candidate.constraint === 'string' ? candidate.constraint : undefined };
    }
    current = candidate.cause;
  }
  return null;
}
