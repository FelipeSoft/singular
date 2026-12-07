import { Writable } from 'node:stream';
import Fastify from 'fastify';
import { describe, expect, it } from 'vitest';
import { IAM_LOG_REDACTION_PATHS } from './server';

describe('IT-SEC-03 — Pino redaction of sensitive IAM data', () => {
  it('censors passwords, hashes, cookie headers and access tokens in structured logs', async () => {
    const chunks: string[] = [];
    const stream = new Writable({ write(chunk, _encoding, callback) { chunks.push(String(chunk)); callback(); } });
    const app = Fastify({ logger: { stream, redact: { paths: [...IAM_LOG_REDACTION_PATHS], censor: '[Redacted]' } } });
    app.log.info({
      password: 'secret-password', plainPassword: 'plain-secret', currentPassword: 'current-secret',
      newPassword: 'new-secret', passwordHash: 'argon-hash', accessToken: 'jwt-secret',
      req: { headers: { cookie: 'session=secret', authorization: 'Bearer secret' }, body: { password: 'body-secret', plainPassword: 'body-plain' } },
      res: { headers: { 'set-cookie': 'session=secret' } },
    }, 'sensitive payload');
    await app.close();
    const output = chunks.join('');
    for (const secret of ['secret-password', 'plain-secret', 'current-secret', 'new-secret', 'argon-hash', 'jwt-secret', 'session=secret', 'Bearer secret', 'body-secret', 'body-plain']) {
      expect(output).not.toContain(secret);
    }
    expect(output).toContain('[Redacted]');
  });
});
