import { randomUUID } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import {
  issueRefreshToken,
  revokeRefreshToken,
  rotateRefreshToken,
  type RefreshTokenRecord,
  type RefreshTokenStore,
} from './refreshTokens';

function memoryStore() {
  const rows = new Map<string, RefreshTokenRecord & { tokenHash: string }>();
  const store: RefreshTokenStore = {
    async create(rec) {
      const id = randomUUID();
      rows.set(id, { id, revokedAt: null, ...rec });
    },
    async findByHash(hash) {
      return [...rows.values()].find((r) => r.tokenHash === hash) ?? null;
    },
    async revoke(id) {
      const row = rows.get(id);
      if (!row || row.revokedAt) return false;
      row.revokedAt = new Date();
      return true;
    },
    async revokeFamily(familyId) {
      for (const r of rows.values()) if (r.familyId === familyId && !r.revokedAt) r.revokedAt = new Date();
    },
    async revokeAllForUser(userId) {
      for (const r of rows.values()) if (r.userId === userId && !r.revokedAt) r.revokedAt = new Date();
    },
  };
  return { store, rows };
}

describe('refresh token rotation', () => {
  it('issues a new token and revokes the old one on each refresh', async () => {
    const { store } = memoryStore();
    const t1 = await issueRefreshToken(store, 'user-1');
    const r1 = await rotateRefreshToken(store, t1);
    expect(r1.ok).toBe(true);
    if (!r1.ok) return;
    expect(r1.userId).toBe('user-1');
    expect(r1.token).not.toBe(t1);
    const r2 = await rotateRefreshToken(store, r1.token);
    expect(r2.ok).toBe(true);
  });

  it('detects reuse of a rotated token and revokes the whole family', async () => {
    const { store } = memoryStore();
    const t1 = await issueRefreshToken(store, 'user-1');
    const r1 = await rotateRefreshToken(store, t1);
    if (!r1.ok) throw new Error('expected rotation');
    // An attacker replays the old token:
    expect(await rotateRefreshToken(store, t1)).toEqual({ ok: false, reason: 'reused' });
    // …and now the legitimate newest token is dead too.
    expect(await rotateRefreshToken(store, r1.token)).toEqual({ ok: false, reason: 'reused' });
  });

  it('does not touch other families of the same user', async () => {
    const { store } = memoryStore();
    const laptop = await issueRefreshToken(store, 'user-1');
    const phone = await issueRefreshToken(store, 'user-1');
    const r = await rotateRefreshToken(store, laptop);
    if (!r.ok) throw new Error('expected rotation');
    await rotateRefreshToken(store, laptop); // reuse → kills the laptop family
    expect((await rotateRefreshToken(store, phone)).ok).toBe(true);
  });

  it('rejects unknown and expired tokens', async () => {
    const { store } = memoryStore();
    expect(await rotateRefreshToken(store, 'nope')).toEqual({ ok: false, reason: 'invalid' });
    const old = await issueRefreshToken(store, 'user-1', { now: new Date('2020-01-01') });
    expect(await rotateRefreshToken(store, old)).toEqual({ ok: false, reason: 'expired' });
  });

  it('logout revokes the presented token', async () => {
    const { store } = memoryStore();
    const t = await issueRefreshToken(store, 'user-1');
    await revokeRefreshToken(store, t);
    expect((await rotateRefreshToken(store, t)).ok).toBe(false);
  });
});
