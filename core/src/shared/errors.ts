/**
 * Falhas de dependência externa (outro BC, banco, storage). O error handler responde sem vazar
 * detalhes e com o `code` igual ao nome do status HTTP (ADR-022):
 * - `DependencyUnavailableError` → 503 `SERVICE_UNAVAILABLE`
 * - `DependencyTimeoutError` → 504 `GATEWAY_TIMEOUT`
 * - `DependencyBadResponseError` → 502 `BAD_GATEWAY`
 */
export class DependencyUnavailableError extends Error {
  constructor(
    readonly dependency: string,
    options?: { cause?: unknown },
  ) {
    super(`Dependency unavailable: ${dependency}`, options);
    this.name = 'DependencyUnavailableError';
  }
}

/** A dependência não respondeu no tempo limite. */
export class DependencyTimeoutError extends Error {
  constructor(
    readonly dependency: string,
    options?: { cause?: unknown },
  ) {
    super(`Dependency timed out: ${dependency}`, options);
    this.name = 'DependencyTimeoutError';
  }
}

/** A dependência respondeu com algo inválido ou inesperado. */
export class DependencyBadResponseError extends Error {
  constructor(
    readonly dependency: string,
    options?: { cause?: unknown },
  ) {
    super(`Dependency returned an invalid response: ${dependency}`, options);
    this.name = 'DependencyBadResponseError';
  }
}
