export type NodeEnv = 'development' | 'test' | 'production';
export type SameSite = 'lax' | 'strict' | 'none';

export interface AppConfig {
  nodeEnv: NodeEnv;
  port: number;
  host: string;
  logLevel: 'fatal' | 'error' | 'warn' | 'info' | 'debug' | 'trace' | 'silent';
  databaseUrl: string;
  jwt: { secret: string; issuer: string; audience: string; expiresInSeconds: number };
  cookie: { name: string; domain?: string; secure: boolean; sameSite: SameSite };
  corsOrigins: string[];
  passwordHasher: { memoryCostKiB?: number; timeCost?: number; parallelism?: number };
  /** Object Storage (ADR-026). Ausente quando `S3_BUCKET` não está definido: o upload responde 503. */
  s3?: S3Config;
}

export interface S3Config {
  /** Vazio no Amazon S3; `http://localhost:9000` no MinIO de desenvolvimento. */
  endpoint?: string;
  region: string;
  bucket: string;
  accessKeyId?: string;
  secretAccessKey?: string;
  forcePathStyle: boolean;
}

const DEFAULT_EXPIRES_IN_SECONDS = 28_800; // 8 h (exemplo de `03`)
const UNITS: Record<string, number> = { s: 1, m: 60, h: 3600, d: 86_400 };

/** Aceita segundos (`28800`) ou duração (`30m`, `8h`, `1d`). */
export function parseDurationSeconds(raw: string, variable: string): number {
  const match = /^(\d+)([smhd])?$/.exec(raw.trim());
  const seconds = match ? Number(match[1]) * (UNITS[match[2] ?? 's'] ?? 1) : NaN;
  if (!Number.isInteger(seconds) || seconds <= 0) {
    throw new Error(`${variable} must be a positive duration in seconds or like 30m, 8h, 1d`);
  }
  return seconds;
}

function optionalPositiveInt(env: Record<string, string | undefined>, name: string): number | undefined {
  const raw = env[name];
  if (raw === undefined || raw === '') return undefined;
  if (!/^\d+$/.test(raw) || Number(raw) <= 0) throw new Error(`${name} must be a positive integer`);
  return Number(raw);
}

/** Lê e valida o ambiente uma única vez, na raiz de composição (falha rápido e sem vazar valores). */
export function loadConfig(env: Record<string, string | undefined>): AppConfig {
  const nodeEnv = (env['NODE_ENV'] ?? 'development') as NodeEnv;
  if (!['development', 'test', 'production'].includes(nodeEnv)) {
    throw new Error('NODE_ENV must be development, test or production');
  }
  const databaseUrl = env['DATABASE_URL'];
  if (!databaseUrl) throw new Error('DATABASE_URL is required');
  const secret = env['JWT_SECRET'];
  if (!secret) throw new Error('JWT_SECRET is required');

  // Nome canônico: JWT_EXPIRES_IN_SECONDS (.env do projeto). Aceita também JWT_EXPIRES_IN (ex.: 8h) e o legado JWT_TTL_SECONDS.
  const expiresVariable = ['JWT_EXPIRES_IN_SECONDS', 'JWT_EXPIRES_IN', 'JWT_TTL_SECONDS'].find((name) => !!env[name]);
  const expiresInSeconds = expiresVariable
    ? parseDurationSeconds(env[expiresVariable] as string, expiresVariable)
    : DEFAULT_EXPIRES_IN_SECONDS;

  const sameSite = (env['COOKIE_SAME_SITE'] ?? 'lax').toLowerCase() as SameSite;
  if (!['lax', 'strict', 'none'].includes(sameSite)) throw new Error('COOKIE_SAME_SITE must be lax, strict or none');
  const secure = env['COOKIE_SECURE'] !== undefined ? env['COOKIE_SECURE'] === 'true' : nodeEnv === 'production';
  if (sameSite === 'none' && !secure) throw new Error('COOKIE_SAME_SITE=none requires COOKIE_SECURE=true');

  const port = optionalPositiveInt(env, 'PORT') ?? 3000;
  const memoryCostKiB = optionalPositiveInt(env, 'PASSWORD_HASH_MEMORY_KIB');
  const timeCost = optionalPositiveInt(env, 'PASSWORD_HASH_TIME_COST');
  const parallelism = optionalPositiveInt(env, 'PASSWORD_HASH_PARALLELISM');

  const bucket = env['S3_BUCKET']?.trim();
  const s3: S3Config | undefined = bucket
    ? {
        ...(env['S3_ENDPOINT']?.trim() ? { endpoint: env['S3_ENDPOINT'].trim() } : {}),
        region: env['S3_REGION']?.trim() || 'us-east-1',
        bucket,
        ...(env['S3_ACCESS_KEY_ID'] ? { accessKeyId: env['S3_ACCESS_KEY_ID'] } : {}),
        ...(env['S3_SECRET_ACCESS_KEY'] ? { secretAccessKey: env['S3_SECRET_ACCESS_KEY'] } : {}),
        forcePathStyle: env['S3_FORCE_PATH_STYLE'] === 'true',
      }
    : undefined;

  return {
    nodeEnv,
    port,
    host: env['HOST'] || '0.0.0.0',
    logLevel: (env['LOG_LEVEL'] || 'info') as AppConfig['logLevel'],
    databaseUrl,
    jwt: {
      secret,
      issuer: env['JWT_ISSUER'] || 'singular-api',
      audience: env['JWT_AUDIENCE'] || 'singular-web',
      expiresInSeconds,
    },
    cookie: {
      name: env['AUTH_COOKIE_NAME'] || env['COOKIE_NAME'] || 'singular_session',
      ...(env['AUTH_COOKIE_DOMAIN'] ? { domain: env['AUTH_COOKIE_DOMAIN'] } : {}),
      secure,
      sameSite,
    },
    corsOrigins: (env['CORS_ORIGINS'] ?? '')
      .split(',')
      .map((origin) => origin.trim())
      .filter((origin) => origin.length > 0),
    passwordHasher: {
      ...(memoryCostKiB !== undefined && { memoryCostKiB }),
      ...(timeCost !== undefined && { timeCost }),
      ...(parallelism !== undefined && { parallelism }),
    },
    ...(s3 ? { s3 } : {}),
  };
}
