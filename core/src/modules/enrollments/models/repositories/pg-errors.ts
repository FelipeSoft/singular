export function enrollmentUniqueViolation(error: unknown): string | undefined {
  if (typeof error !== 'object' || error === null) return undefined;
  if ('code' in error && error.code === '23505' && 'constraint' in error && typeof error.constraint === 'string') {
    return error.constraint;
  }
  if ('cause' in error && error.cause !== error) return enrollmentUniqueViolation(error.cause);
  return undefined;
}
