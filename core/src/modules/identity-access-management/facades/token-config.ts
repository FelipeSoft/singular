export const DEFAULT_TOKEN_TTL_SECONDS = 28_800; // 8 h (valor do exemplo de `03`)
export const DEFAULT_TOKEN_ISSUER = 'singular-api';
export const DEFAULT_TOKEN_AUDIENCE = 'singular-web';
export const MIN_SECRET_BYTES = 32; // HS256: segredo com pelo menos o tamanho do hash (RFC 7518 §3.2)

/** Configuração criptográfica compartilhada pelo emissor e pelo verificador (spec §4.5.14). Algoritmo fixo: HS256. */
export interface TokenSignerConfig {
  secret: string | Uint8Array;
  issuer: string;
  audience: string;
  ttlSeconds?: number;
  /** Relógio injetável (testes). */
  now?: () => Date;
}

export interface ResolvedTokenConfig {
  key: Uint8Array;
  issuer: string;
  audience: string;
  ttlSeconds: number;
  now: () => Date;
}

export function resolveTokenConfig(config: TokenSignerConfig): ResolvedTokenConfig {
  const key = typeof config.secret === 'string' ? new TextEncoder().encode(config.secret) : config.secret;
  if (key.byteLength < MIN_SECRET_BYTES) {
    throw new Error(`Invalid token config: secret must have at least ${MIN_SECRET_BYTES} bytes`);
  }
  if (!config.issuer) throw new Error('Invalid token config: issuer is required');
  if (!config.audience) throw new Error('Invalid token config: audience is required');
  const ttlSeconds = config.ttlSeconds ?? DEFAULT_TOKEN_TTL_SECONDS;
  if (!Number.isInteger(ttlSeconds) || ttlSeconds <= 0) {
    throw new Error('Invalid token config: ttlSeconds must be a positive integer');
  }
  return { key, issuer: config.issuer, audience: config.audience, ttlSeconds, now: config.now ?? (() => new Date()) };
}

/** Variáveis: `JWT_SECRET` (obrigatória), `JWT_ISSUER`, `JWT_AUDIENCE`, `JWT_EXPIRES_IN_SECONDS` (ou o legado `JWT_TTL_SECONDS`) (opcionais). */
export function loadTokenSignerConfigFromEnv(env: Record<string, string | undefined>): TokenSignerConfig {
  const secret = env['JWT_SECRET'];
  if (!secret) throw new Error('JWT_SECRET is required');

  let ttlSeconds = DEFAULT_TOKEN_TTL_SECONDS;
  const ttlVariable = env['JWT_EXPIRES_IN_SECONDS'] ? 'JWT_EXPIRES_IN_SECONDS' : 'JWT_TTL_SECONDS';
  const rawTtl = env[ttlVariable];
  if (rawTtl !== undefined && rawTtl !== '') {
    if (!/^\d+$/.test(rawTtl)) throw new Error(`${ttlVariable} must be a positive integer`);
    ttlSeconds = Number(rawTtl);
  }
  return {
    secret,
    issuer: env['JWT_ISSUER'] || DEFAULT_TOKEN_ISSUER,
    audience: env['JWT_AUDIENCE'] || DEFAULT_TOKEN_AUDIENCE,
    ttlSeconds,
  };
}
