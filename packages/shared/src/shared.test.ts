import { describe, expect, it } from 'vitest';
import * as Y from 'yjs';
import { intervalDays, nextBox, scheduleReview } from './leitner';
import { hasRole } from './roles';
import { createInviteSchema, createThreadSchema, signupSchema, updatePageSchema } from './schemas';
import { encodeControl, encodeSyncStep1, encodeUpdate, fromBase64, parseMessage, toBase64 } from './protocol';

describe('Leitner scheduling', () => {
  it('moves cards between the 5 boxes', () => {
    expect(nextBox(3, 'again')).toBe(1);
    expect(nextBox(1, 'good')).toBe(2);
    expect(nextBox(1, 'easy')).toBe(3);
    expect(nextBox(4, 'easy')).toBe(5);
    expect(nextBox(5, 'good')).toBe(5);
  });
  it('box n is due after 1, 2, 4, 8, 16 days', () => {
    expect([1, 2, 3, 4, 5].map(intervalDays)).toEqual([1, 2, 4, 8, 16]);
    const now = new Date('2026-12-01T10:00:00Z');
    const r = scheduleReview(2, 'good', now);
    expect(r.box).toBe(3);
    expect(r.dueAt.toISOString()).toBe('2026-12-05T10:00:00.000Z');
  });
});

describe('roles', () => {
  it('compares roles by rank', () => {
    expect(hasRole('owner', 'editor')).toBe(true);
    expect(hasRole('viewer', 'editor')).toBe(false);
    expect(hasRole(null, 'viewer')).toBe(false);
  });
});

describe('zod schemas', () => {
  it('normalises emails and rejects short or common passwords', () => {
    const ok = signupSchema.parse({ name: ' Ada ', email: ' ADA@Example.com ', password: 'long-enough-pw' });
    expect(ok.email).toBe('ada@example.com');
    expect(ok.name).toBe('Ada');
    expect(signupSchema.safeParse({ name: 'A', email: 'a@b.co', password: 'short' }).success).toBe(false);
    expect(signupSchema.safeParse({ name: 'A', email: 'a@b.co', password: 'Password123' }).success).toBe(false);
    expect(signupSchema.safeParse({ name: 'A', email: 'not-an-email', password: 'long-enough-pw' }).success).toBe(false);
  });
  it('validates invites, page updates and comments', () => {
    expect(createInviteSchema.safeParse({ role: 'owner', expiresIn: '1d' }).success).toBe(false);
    expect(createInviteSchema.parse({ role: 'editor', expiresIn: 'never', maxUses: 5 }).maxUses).toBe(5);
    expect(updatePageSchema.parse({ tags: [' Exam '] }).tags).toEqual(['exam']);
    expect(updatePageSchema.safeParse({ paperStyle: 'lined' }).success).toBe(false);
    const thread = createThreadSchema.safeParse({ anchorStart: 'a', anchorEnd: 'b', quote: 'q', body: 'x'.repeat(2001) });
    expect(thread.success).toBe(false);
  });
});

describe('sync protocol codec', () => {
  it('round-trips sync, update and control messages', () => {
    const doc = new Y.Doc();
    doc.getText('t').insert(0, 'hi');
    expect(parseMessage(encodeSyncStep1(doc)).kind).toBe('sync-step1');
    const upd = parseMessage(encodeUpdate(Y.encodeStateAsUpdate(doc)));
    expect(upd.kind).toBe('sync-update');
    const ctl = parseMessage(encodeControl({ type: 'ERROR', error: 'READ_ONLY' }));
    expect(ctl).toEqual({ kind: 'control', message: { type: 'ERROR', error: 'READ_ONLY' } });
    expect(parseMessage(new Uint8Array([9, 9, 9])).kind).toBe('invalid');
  });
  it('base64 helpers round-trip binary data', () => {
    const bytes = new Uint8Array(70_000).map((_, i) => i % 256);
    expect(fromBase64(toBase64(bytes))).toEqual(bytes);
  });
});
