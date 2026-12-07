/** Dependência externa (outro BC, banco, storage) indisponível: vira 503 `INTERNAL_SERVER_ERROR` sem vazar detalhes. */
export class DependencyUnavailableError extends Error {
  constructor(
    readonly dependency: string,
    options?: { cause?: unknown },
  ) {
    super(`Dependency unavailable: ${dependency}`, options);
    this.name = 'DependencyUnavailableError';
  }
}
