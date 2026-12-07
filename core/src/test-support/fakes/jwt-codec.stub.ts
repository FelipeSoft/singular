import type { JwtCodec } from '../../iam/application/facades/token-signer-facade';

/** Typed JWT double; tests can inspect issued payloads and control verification outcomes. */
export class JwtCodecStub implements JwtCodec {
  readonly signed: Array<{ payload: Record<string, unknown>; options: { expiresIn: number; issuer: string; audience: string } }> = [];
  private readonly tokens = new Map<string, Record<string, unknown>>();
  private nextToken = 'stub.access.token';
  private verificationError: Error | null = null;

  givenToken(token: string, payload: Record<string, unknown>): this {
    this.tokens.set(token, { ...payload });
    this.verificationError = null;
    return this;
  }

  givenVerificationFailure(error = new Error('invalid token')): this {
    this.verificationError = error;
    return this;
  }

  givenNextToken(token: string): this {
    this.nextToken = token;
    return this;
  }

  sign(
    payload: Record<string, unknown>,
    options: { expiresIn: number; issuer: string; audience: string },
  ): string {
    this.signed.push({ payload: { ...payload }, options: { ...options } });
    const now = Math.floor(Date.now() / 1000);
    this.tokens.set(this.nextToken, {
      ...payload,
      iat: now,
      exp: now + options.expiresIn,
      iss: options.issuer,
      aud: options.audience,
    });
    return this.nextToken;
  }

  verify<T extends Record<string, unknown>>(
    token: string,
    _options: { issuer: string; audience: string },
  ): T {
    if (this.verificationError) throw this.verificationError;
    const payload = this.tokens.get(token);
    if (!payload) throw new Error('unknown token');
    return { ...payload } as T;
  }
}
