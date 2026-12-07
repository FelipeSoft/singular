import pino, { type DestinationStream, type Logger } from 'pino';
import { getCorrelationId } from './correlation';

const SENSITIVE_KEYS = [
  'password',
  'plainPassword',
  'currentPassword',
  'newPassword',
  'passwordHash',
  'authorization',
  'cookie',
  'set-cookie',
  'cpf',
  'cnpj',
  'presignedUrl',
  'accessToken',
];

/** Caminhos mascarados: raiz, um nível abaixo (`*.x`) e os locais usuais de requisição/resposta HTTP. */
export const REDACT_PATHS: string[] = [
  ...SENSITIVE_KEYS.map((key) => (/^[a-z]+$/i.test(key) ? key : `["${key}"]`)),
  ...SENSITIVE_KEYS.map((key) => `*.${/^[a-z]+$/i.test(key) ? key : `["${key}"]`}`),
  ...['body', 'req.body', 'data', 'input', 'payload'].flatMap((root) =>
    SENSITIVE_KEYS.map((key) => `${root}.${/^[a-z]+$/i.test(key) ? key : `["${key}"]`}`),
  ),
  'incoming.headers.authorization',
  'incoming.headers.cookie',
  'req.headers.authorization',
  'req.headers.cookie',
  'headers.authorization',
  'headers.cookie',
  'res.headers["set-cookie"]',
  'headers["set-cookie"]',
  'res.headers.cookie',
];

export const REDACTED = '[Redacted]';

export interface LoggerOptions {
  level?: string;
  destination?: DestinationStream;
}

/** Logger Pino com redaction de dados sensíveis (LGPD) e `correlationId` do contexto assíncrono em todo log. */
export function createLogger(options: LoggerOptions = {}): Logger {
  const config = {
    level: options.level ?? 'info',
    redact: { paths: REDACT_PATHS, censor: REDACTED },
    mixin: () => {
      const correlationId = getCorrelationId();
      return correlationId ? { correlationId } : {};
    },
  };
  return options.destination ? pino(config, options.destination) : pino(config);
}
