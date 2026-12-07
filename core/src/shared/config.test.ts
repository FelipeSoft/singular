import { describe, expect, it } from 'vitest';
import { loadConfig, parseDurationSeconds } from './config';

const base = { DATABASE_URL: 'postgres://x', JWT_SECRET: 'a-very-long-test-secret-with-32-bytes-min!!' };

describe('loadConfig', () => {
  it('aplica defaults seguros', () => {
    const config = loadConfig(base);
    expect(config).toMatchObject({
      nodeEnv: 'development',
      port: 3000,
      jwt: { issuer: 'singular-api', audience: 'singular-web', expiresInSeconds: 28_800 },
      cookie: { name: 'singular_session', secure: false, sameSite: 'lax' },
      corsOrigins: [],
    });
  });
  it('cookie Secure por padrão em produção, sobrescrevível', () => {
    expect(loadConfig({ ...base, NODE_ENV: 'production' }).cookie.secure).toBe(true);
    expect(loadConfig({ ...base, NODE_ENV: 'production', COOKIE_SECURE: 'false' }).cookie.secure).toBe(false);
  });
  it('exige DATABASE_URL e JWT_SECRET sem ecoar valores', () => {
    expect(() => loadConfig({ JWT_SECRET: 'x' })).toThrow('DATABASE_URL is required');
    expect(() => loadConfig({ DATABASE_URL: 'x' })).toThrow('JWT_SECRET is required');
  });
  it('JWT_EXPIRES_IN aceita segundos e durações; JWT_TTL_SECONDS é fallback legado', () => {
    expect(loadConfig({ ...base, JWT_EXPIRES_IN: '2h' }).jwt.expiresInSeconds).toBe(7200);
    expect(loadConfig({ ...base, JWT_EXPIRES_IN: '900' }).jwt.expiresInSeconds).toBe(900);
    expect(loadConfig({ ...base, JWT_TTL_SECONDS: '600' }).jwt.expiresInSeconds).toBe(600);
    expect(() => parseDurationSeconds('abc', 'JWT_EXPIRES_IN')).toThrow('JWT_EXPIRES_IN');
    expect(() => parseDurationSeconds('0', 'JWT_EXPIRES_IN')).toThrow();
  });
  it('usa os nomes do .env do projeto: JWT_EXPIRES_IN_SECONDS, AUTH_COOKIE_NAME e AUTH_COOKIE_DOMAIN', () => {
    const config = loadConfig({ ...base, JWT_EXPIRES_IN_SECONDS: '28800', AUTH_COOKIE_NAME: 'sess', AUTH_COOKIE_DOMAIN: '.sanquim.edu.br' });
    expect(config.jwt.expiresInSeconds).toBe(28_800);
    expect(config.cookie).toMatchObject({ name: 'sess', domain: '.sanquim.edu.br' });
    expect(loadConfig({ ...base, AUTH_COOKIE_DOMAIN: '' }).cookie).not.toHaveProperty('domain');
    expect(loadConfig({ ...base, JWT_EXPIRES_IN_SECONDS: '60', JWT_EXPIRES_IN: '2h' }).jwt.expiresInSeconds).toBe(60);
  });
  it('SameSite=None exige Secure; valores inválidos são rejeitados', () => {
    expect(() => loadConfig({ ...base, COOKIE_SAME_SITE: 'none' })).toThrow('requires COOKIE_SECURE=true');
    expect(loadConfig({ ...base, COOKIE_SAME_SITE: 'none', COOKIE_SECURE: 'true' }).cookie.sameSite).toBe('none');
    expect(() => loadConfig({ ...base, COOKIE_SAME_SITE: 'x' })).toThrow();
    expect(() => loadConfig({ ...base, NODE_ENV: 'staging' })).toThrow('NODE_ENV');
    expect(() => loadConfig({ ...base, PORT: 'abc' })).toThrow('PORT');
  });
  it('CORS_ORIGINS vira lista e custos do Argon2 são opcionais', () => {
    const config = loadConfig({ ...base, CORS_ORIGINS: 'http://a.test, http://b.test ,', PASSWORD_HASH_TIME_COST: '3' });
    expect(config.corsOrigins).toEqual(['http://a.test', 'http://b.test']);
    expect(config.passwordHasher).toEqual({ timeCost: 3 });
  });
});
