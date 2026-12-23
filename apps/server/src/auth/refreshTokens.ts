import { randomUUID } from 'node:crypto';
import { TIMINGS } from '@conote/shared';
import type { Db } from '../lib/db';
import { randomToken, sha256 } from '../lib/crypto';

export interface RefreshTokenRecord {
  id: string;
  userId: string;
  familyId: string;
  expiresAt: Date;
  revokedAt: Date | null;
}

/** Storage for refresh tokens. Prisma in the app, an in-memory version in unit tests. */
export interface RefreshTokenStore {
  create(rec: { userId: string; tokenHash: string; familyId: string; expiresAt: Date; userAgent?: string }): Promise<void>;
  findByHash(tokenHash: string): Promise<RefreshTokenRecord | null>;
  /** Revokes one token. Returns false if it was already revoked (so two racing rotations can't both win). */
  revoke(id: string): Promise<boolean>;
  revokeFamily(familyId: string): Promise<void>;
  revokeAllForUser(userId: string): Promise<void>;
}

export type RotateResult =
  | { ok: true; userId: string; token: string }
  | { ok: false; reason: 'invalid' | 'expired' | 'reused' };

const DAY_MS = 24 * 60 * 60 * 1000;

/** Issues a new refresh token. A new login starts a new family; a rotation continues the old one. */
export async function issueRefreshToken(
  store: RefreshTokenStore,
  userId: string,
  opts: { familyId?: string; userAgent?: string; now?: Date } = {},
): Promise<string> {
  const token = randomToken(32);
  const now = opts.now ?? new Date();
  await store.create({
    userId,
    tokenHash: sha256(token),
    familyId: opts.familyId ?? randomUUID(),
    expiresAt: new Date(now.getTime() + TIMINGS.refreshTokenDays * DAY_MS),
    userAgent: opts.userAgent,
  });
  return token;
}

/**
 * Rotation: each refresh revokes the presented token and issues a new one in the same family.
 * If a token that was already revoked is presented again, someone may have stolen it, so the whole
 * family is revoked and every device in that login chain must sign in again.
 */
export async function rotateRefreshToken(
  store: RefreshTokenStore,
  token: string,
  opts: { userAgent?: string; now?: Date } = {},
): Promise<RotateResult> {
  const now = opts.now ?? new Date();
  const record = await store.findByHash(sha256(token));
  if (!record) return { ok: false, reason: 'invalid' };
  if (record.revokedAt) {
    await store.revokeFamily(record.familyId);
    return { ok: false, reason: 'reused' };
  }
  if (record.expiresAt.getTime() <= now.getTime()) return { ok: false, reason: 'expired' };
  const revoked = await store.revoke(record.id);
  if (!revoked) {
    // Lost a race with another rotation of the same token: treat as reuse.
    await store.revokeFamily(record.familyId);
    return { ok: false, reason: 'reused' };
  }
  const next = await issueRefreshToken(store, record.userId, {
    familyId: record.familyId,
    userAgent: opts.userAgent,
    now,
  });
  return { ok: true, userId: record.userId, token: next };
}

export async function revokeRefreshToken(store: RefreshTokenStore, token: string): Promise<void> {
  const record = await store.findByHash(sha256(token));
  if (record && !record.revokedAt) await store.revoke(record.id);
}

export function prismaRefreshTokenStore(db: Db): RefreshTokenStore {
  return {
    async create(rec) {
      await db.refreshToken.create({ data: rec });
    },
    findByHash(tokenHash) {
      return db.refreshToken.findUnique({
        where: { tokenHash },
        select: { id: true, userId: true, familyId: true, expiresAt: true, revokedAt: true },
      });
    },
    async revoke(id) {
      const res = await db.refreshToken.updateMany({ where: { id, revokedAt: null }, data: { revokedAt: new Date() } });
      return res.count === 1;
    },
    async revokeFamily(familyId) {
      await db.refreshToken.updateMany({ where: { familyId, revokedAt: null }, data: { revokedAt: new Date() } });
    },
    async revokeAllForUser(userId) {
      await db.refreshToken.updateMany({ where: { userId, revokedAt: null }, data: { revokedAt: new Date() } });
    },
  };
}
