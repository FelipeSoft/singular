import { SignJWT, decodeJwt, decodeProtectedHeader } from 'jose';
import { describe, expect, it } from 'vitest';
import { AccessTokenVerificationError, AccessTokenVerifier } from './access-token-verifier';
import {
  DEFAULT_TOKEN_TTL_SECONDS,
  loadTokenSignerConfigFromEnv,
  type TokenSignerConfig,
} from './token-config';
import { TokenSignerFacade } from './token-signer-facade';
import { UserRole } from '../models/domain/user-role';
import { makeClock } from '../models/domain/test-helpers';

const SECRET = 'segredo-de-teste-com-pelo-menos-32-bytes!!';
const OTHER_SECRET = 'outro-segredo-de-teste-com-32-bytes-ou-mais';
const USER_ID = '0195a1b2-c3d4-7000-8000-000000000001';
const MEMBER_ID = '0195a1b2-c3d4-7000-8000-000000000002';
const CORRELATION_ID = '0195a1b2-c3d4-7000-8000-000000000003';

function setup(overrides: Partial<TokenSignerConfig> = {}) {
  const clock = makeClock('2026-12-06T12:00:00.000Z');
  const config: TokenSignerConfig = {
    secret: SECRET,
    issuer: 'singular-api',
    audience: 'singular-web',
    now: clock.now,
    ...overrides,
  };
  return { clock, config, signer: new TokenSignerFacade(config), verifier: new AccessTokenVerifier(config) };
}

const signInput = (over: Partial<Parameters<TokenSignerFacade['signAccessToken']>[0]> = {}) => ({
  userId: USER_ID,
  memberId: MEMBER_ID as string | null,
  role: UserRole.TEACHER as UserRole,
  correlationId: CORRELATION_ID,
  ...over,
});

const b64url = (value: unknown) => Buffer.from(JSON.stringify(value)).toString('base64url');
const key = (secret: string) => new TextEncoder().encode(secret);

describe('TokenSignerFacade.signAccessToken', () => {
  it('emite JWT HS256 com os claims da sessão e TTL padrão de 28800 s', async () => {
    const { signer } = setup();
    const out = await signer.signAccessToken(signInput());

    expect(out.expiresInSeconds).toBe(DEFAULT_TOKEN_TTL_SECONDS);
    expect(DEFAULT_TOKEN_TTL_SECONDS).toBe(28_800);
    expect(decodeProtectedHeader(out.accessToken)).toEqual({ alg: 'HS256', typ: 'JWT' });

    const claims = decodeJwt(out.accessToken);
    const iat = Math.floor(new Date('2026-12-06T12:00:00.000Z').getTime() / 1000);
    expect(claims).toMatchObject({
      userId: USER_ID,
      sub: USER_ID,
      memberId: MEMBER_ID,
      role: 'TEACHER',
      correlationId: CORRELATION_ID,
      iss: 'singular-api',
      aud: 'singular-web',
      iat,
      exp: iat + 28_800,
    });
  });

  it('memberId null é preservado como null no claim (usuário sem vínculo)', async () => {
    const { signer } = setup();
    const { accessToken } = await signer.signAccessToken(signInput({ memberId: null }));
    expect(decodeJwt(accessToken)['memberId']).toBeNull();
  });

  it('respeita TTL customizado', async () => {
    const { signer } = setup({ ttlSeconds: 600 });
    const out = await signer.signAccessToken(signInput());
    const claims = decodeJwt(out.accessToken);
    expect(out.expiresInSeconds).toBe(600);
    expect(claims.exp! - claims.iat!).toBe(600);
  });

  it('não coloca a senha, hash nem e-mail no token', async () => {
    const { signer } = setup();
    const { accessToken } = await signer.signAccessToken(signInput());
    expect(Object.keys(decodeJwt(accessToken)).sort()).toEqual(
      ['aud', 'correlationId', 'exp', 'iat', 'iss', 'memberId', 'role', 'sub', 'userId'],
    );
  });

  it.each([
    ['userId vazio', { userId: '' }],
    ['role inválido', { role: 'ADMIN' as unknown as UserRole }],
    ['memberId vazio', { memberId: '' }],
    ['correlationId vazio', { correlationId: '' }],
  ])('rejeita entrada inválida (erro de programação): %s', async (_label, over) => {
    const { signer } = setup();
    await expect(signer.signAccessToken(signInput(over))).rejects.toThrow(/invalid/i);
  });
});

describe('TokenSignerFacade — configuração (fail-fast)', () => {
  it.each([
    ['segredo curto (< 32 bytes)', { secret: 'curto' }],
    ['segredo vazio', { secret: '' }],
    ['issuer vazio', { issuer: '' }],
    ['audience vazia', { audience: '' }],
    ['TTL zero', { ttlSeconds: 0 }],
    ['TTL negativo', { ttlSeconds: -1 }],
    ['TTL fracionário', { ttlSeconds: 1.5 }],
  ])('rejeita: %s', (_label, over) => {
    expect(() => new TokenSignerFacade({ secret: SECRET, issuer: 'i', audience: 'a', ...over })).toThrow();
    expect(() => new AccessTokenVerifier({ secret: SECRET, issuer: 'i', audience: 'a', ...over })).toThrow();
  });

  it('aceita segredo como Uint8Array', async () => {
    const config = { secret: key(SECRET), issuer: 'i', audience: 'a' };
    const { accessToken } = await new TokenSignerFacade(config).signAccessToken(signInput());
    await expect(new AccessTokenVerifier(config).verify(accessToken)).resolves.toBeDefined();
  });

  it('loadTokenSignerConfigFromEnv lê JWT_* e aplica defaults de issuer/audience/TTL', () => {
    const config = loadTokenSignerConfigFromEnv({ JWT_SECRET: SECRET });
    expect(config).toMatchObject({ secret: SECRET, issuer: 'singular-api', audience: 'singular-web' });
    expect(config.ttlSeconds).toBe(28_800);

    const custom = loadTokenSignerConfigFromEnv({
      JWT_SECRET: SECRET, JWT_ISSUER: 'x', JWT_AUDIENCE: 'y', JWT_TTL_SECONDS: '900',
    });
    expect(custom).toMatchObject({ issuer: 'x', audience: 'y', ttlSeconds: 900 });
  });

  it('loadTokenSignerConfigFromEnv prefere JWT_EXPIRES_IN_SECONDS ao legado JWT_TTL_SECONDS', () => {
    const config = loadTokenSignerConfigFromEnv({ JWT_SECRET: SECRET, JWT_EXPIRES_IN_SECONDS: '600', JWT_TTL_SECONDS: '900' });
    expect(config.ttlSeconds).toBe(600);
    expect(() => loadTokenSignerConfigFromEnv({ JWT_SECRET: SECRET, JWT_EXPIRES_IN_SECONDS: 'x' })).toThrow(/JWT_EXPIRES_IN_SECONDS/);
  });

  it('loadTokenSignerConfigFromEnv falha sem JWT_SECRET ou com TTL não numérico', () => {
    expect(() => loadTokenSignerConfigFromEnv({})).toThrow(/JWT_SECRET/);
    expect(() => loadTokenSignerConfigFromEnv({ JWT_SECRET: SECRET, JWT_TTL_SECONDS: 'abc' })).toThrow(/JWT_TTL_SECONDS/);
  });
});

describe('AccessTokenVerifier — somente criptografia e claims, nunca banco (decisão A5)', () => {
  it('round-trip: devolve os claims verificados', async () => {
    const { signer, verifier } = setup();
    const { accessToken } = await signer.signAccessToken(signInput());
    const verified = await verifier.verify(accessToken);
    expect(verified).toEqual({
      userId: USER_ID,
      memberId: MEMBER_ID,
      role: 'TEACHER',
      correlationId: CORRELATION_ID,
      issuedAt: new Date('2026-12-06T12:00:00.000Z'),
      expiresAt: new Date('2026-12-06T20:00:00.000Z'),
    });
  });

  it('round-trip com memberId null', async () => {
    const { signer, verifier } = setup();
    const { accessToken } = await signer.signAccessToken(signInput({ memberId: null }));
    expect((await verifier.verify(accessToken)).memberId).toBeNull();
  });

  it('expiração natural: válido 1 s antes do exp e EXPIRED exatamente no exp', async () => {
    const { signer, verifier, clock } = setup({ ttlSeconds: 60 });
    const { accessToken } = await signer.signAccessToken(signInput());

    clock.advance(59_000);
    await expect(verifier.verify(accessToken)).resolves.toBeDefined();

    clock.advance(1_000);
    await expect(verifier.verify(accessToken)).rejects.toMatchObject({ name: 'AccessTokenVerificationError', reason: 'EXPIRED' });
  });

  it('assinatura inválida: payload adulterado (role escalado) com a assinatura original', async () => {
    const { signer, verifier } = setup();
    const { accessToken } = await signer.signAccessToken(signInput({ role: UserRole.STUDENT }));
    const [header, payload, signature] = accessToken.split('.') as [string, string, string];
    const forged = { ...JSON.parse(Buffer.from(payload, 'base64url').toString()), role: 'COORDINATOR' };

    await expect(verifier.verify(`${header}.${b64url(forged)}.${signature}`)).rejects.toMatchObject({ reason: 'INVALID' });
  });

  it('segredo diferente → INVALID', async () => {
    const { signer, config } = setup();
    const { accessToken } = await signer.signAccessToken(signInput());
    const other = new AccessTokenVerifier({ ...config, secret: OTHER_SECRET });
    await expect(other.verify(accessToken)).rejects.toMatchObject({ reason: 'INVALID' });
  });

  it('rejeita alg=none (token sem assinatura)', async () => {
    const { verifier } = setup();
    const now = Math.floor(Date.now() / 1000);
    const unsigned = `${b64url({ alg: 'none', typ: 'JWT' })}.${b64url({
      userId: USER_ID, sub: USER_ID, memberId: null, role: 'COORDINATOR', correlationId: CORRELATION_ID,
      iss: 'singular-api', aud: 'singular-web', iat: now, exp: now + 3600,
    })}.`;
    await expect(verifier.verify(unsigned)).rejects.toMatchObject({ reason: 'INVALID' });
  });

  it('rejeita outro algoritmo HMAC mesmo com o segredo correto (HS384)', async () => {
    const { verifier, clock } = setup();
    const iat = Math.floor(clock.now().getTime() / 1000);
    const token = await new SignJWT({ userId: USER_ID, memberId: null, role: 'TEACHER', correlationId: CORRELATION_ID })
      .setProtectedHeader({ alg: 'HS384' }).setSubject(USER_ID).setIssuer('singular-api').setAudience('singular-web')
      .setIssuedAt(iat).setExpirationTime(iat + 600).sign(key(SECRET));
    await expect(verifier.verify(token)).rejects.toMatchObject({ reason: 'INVALID' });
  });

  async function forge(claims: Record<string, unknown>, opts: { exp?: number | null; iss?: string; aud?: string } = {}) {
    const { clock } = setup();
    const iat = Math.floor(clock.now().getTime() / 1000);
    const jwt = new SignJWT({ userId: USER_ID, memberId: null, role: 'TEACHER', correlationId: CORRELATION_ID, ...claims })
      .setProtectedHeader({ alg: 'HS256' }).setSubject(USER_ID).setIssuer(opts.iss ?? 'singular-api')
      .setAudience(opts.aud ?? 'singular-web').setIssuedAt(iat);
    if (opts.exp !== null) jwt.setExpirationTime(opts.exp ?? iat + 600);
    return jwt.sign(key(SECRET));
  }

  it('issuer ou audience incorretos → INVALID', async () => {
    const { verifier } = setup();
    await expect(verifier.verify(await forge({}, { iss: 'outro-emissor' }))).rejects.toMatchObject({ reason: 'INVALID' });
    await expect(verifier.verify(await forge({}, { aud: 'outra-audiencia' }))).rejects.toMatchObject({ reason: 'INVALID' });
  });

  it('token assinado corretamente mas SEM exp (sessão eterna) → INVALID', async () => {
    const { verifier } = setup();
    await expect(verifier.verify(await forge({}, { exp: null }))).rejects.toMatchObject({ reason: 'INVALID' });
  });

  it.each([
    ['role fora do enum', { role: 'ADMIN' }],
    ['role ausente', { role: undefined }],
    ['memberId ausente (undefined)', { memberId: undefined }],
    ['memberId numérico', { memberId: 42 }],
    ['userId ausente', { userId: undefined }],
    ['sub diferente de userId', { userId: '0195a1b2-c3d4-7000-8000-0000000000ff' }],
  ])('claims malformados mesmo com assinatura válida → INVALID: %s', async (_label, claims) => {
    const { verifier } = setup();
    await expect(verifier.verify(await forge(claims))).rejects.toMatchObject({ reason: 'INVALID' });
  });

  it.each(['', 'lixo', 'a.b.c', 'a.b', '....'])('entrada que não é JWT (%j) → INVALID, sem lançar outro tipo de erro', async (garbage) => {
    const { verifier } = setup();
    const error = await verifier.verify(garbage).catch((e: unknown) => e);
    expect(error).toBeInstanceOf(AccessTokenVerificationError);
    expect((error as AccessTokenVerificationError).reason).toBe('INVALID');
  });

  it('entradas não-string → INVALID', async () => {
    const { verifier } = setup();
    for (const bad of [undefined, null, 123, {}]) {
      await expect(verifier.verify(bad as unknown as string)).rejects.toMatchObject({ reason: 'INVALID' });
    }
  });
});
