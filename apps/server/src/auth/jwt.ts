import { SignJWT, errors, jwtVerify } from 'jose';
import { TIMINGS } from '@conote/shared';

export type AccessTokenResult =
  | { ok: true; userId: string }
  | { ok: false; reason: 'expired' | 'invalid' };

export class AccessTokens {
  private readonly key: Uint8Array;
  constructor(secret: string) {
    this.key = new TextEncoder().encode(secret);
  }

  sign(userId: string): Promise<string> {
    return new SignJWT({})
      .setProtectedHeader({ alg: 'HS256' })
      .setSubject(userId)
      .setIssuedAt()
      .setExpirationTime(`${TIMINGS.accessTokenSeconds}s`)
      .sign(this.key);
  }

  async verify(token: string): Promise<AccessTokenResult> {
    try {
      const { payload } = await jwtVerify(token, this.key, { algorithms: ['HS256'] });
      if (!payload.sub) return { ok: false, reason: 'invalid' };
      return { ok: true, userId: payload.sub };
    } catch (err) {
      return { ok: false, reason: err instanceof errors.JWTExpired ? 'expired' : 'invalid' };
    }
  }
}
