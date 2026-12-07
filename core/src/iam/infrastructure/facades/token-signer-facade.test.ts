import { describe, expect, it } from 'vitest';
import { UserRole } from '../../domain/user-role';
import { JwtCodecStub } from '../../../test-support/fakes/jwt-codec.stub';
import { InvalidAccessTokenError, JwtTokenSignerFacade } from './token-signer-facade';

const config = { ttlSeconds: 900, issuer: 'singular-api', audience: 'singular-web' };

describe('JwtTokenSignerFacade', () => {
  it('signs an access token with the agreed identity claims and TTL', async () => {
    const codec = new JwtCodecStub();
    const facade = new JwtTokenSignerFacade(codec, config);
    await expect(facade.signAccessToken({ userId: 'user-1', memberId: null, role: UserRole.STUDENT, correlationId: 'corr-1' }))
      .resolves.toEqual({ accessToken: 'stub.access.token', expiresInSeconds: 900 });
    expect(codec.signed[0]).toMatchObject({
      payload: { userId: 'user-1', memberId: null, role: UserRole.STUDENT, correlationId: 'corr-1' },
      options: { expiresIn: 900, issuer: 'singular-api', audience: 'singular-web' },
    });
  });

  it('verifies token claims without any database dependency', async () => {
    const codec = new JwtCodecStub();
    const now = Math.floor(Date.now() / 1000);
    codec.givenToken('valid', { userId: 'user-1', memberId: 'member-1', role: UserRole.TEACHER, correlationId: 'c', iat: now, exp: now + 300, iss: config.issuer, aud: config.audience });
    const claims = await new JwtTokenSignerFacade(codec, config).verifyAccessToken({ token: 'valid' });
    expect(claims.userId).toBe('user-1');
    expect(claims.memberId).toBe('member-1');
  });

  it('rejects invalid, expired or malformed tokens with one error type', async () => {
    const codec = new JwtCodecStub();
    const facade = new JwtTokenSignerFacade(codec, config);
    codec.givenVerificationFailure();
    await expect(facade.verifyAccessToken({ token: 'bad' })).rejects.toBeInstanceOf(InvalidAccessTokenError);
    const now = Math.floor(Date.now() / 1000);
    codec.givenToken('expired', { userId: 'u', memberId: null, role: UserRole.STUDENT, correlationId: 'c', iat: now - 20, exp: now - 1, iss: config.issuer, aud: config.audience });
    await expect(facade.verifyAccessToken({ token: 'expired' })).rejects.toBeInstanceOf(InvalidAccessTokenError);
  });
});
