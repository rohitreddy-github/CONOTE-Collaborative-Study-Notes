import { describe, expect, it } from 'vitest';
import type { Role } from '@conote/shared';
import { HttpError } from '../lib/errors';
import { requireRole, type MembershipLookup } from './requireRole';

const lookup: MembershipLookup = async (userId, groupId) => {
  if (groupId !== 'g1') return { groupExists: false, role: null };
  const roles: Record<string, Role> = { o: 'owner', e: 'editor', v: 'viewer' };
  return { groupExists: true, role: roles[userId] ?? null };
};

async function codeOf(p: Promise<unknown>): Promise<string> {
  try {
    await p;
    return 'OK';
  } catch (err) {
    return err instanceof HttpError ? err.code : 'UNKNOWN';
  }
}

describe('requireRole', () => {
  it.each([
    ['o', 'owner', 'OK'],
    ['o', 'viewer', 'OK'],
    ['e', 'editor', 'OK'],
    ['e', 'owner', 'FORBIDDEN'],
    ['v', 'viewer', 'OK'],
    ['v', 'editor', 'FORBIDDEN'],
    ['stranger', 'viewer', 'FORBIDDEN'],
  ] as const)('user %s needing %s → %s', async (user, min, expected) => {
    expect(await codeOf(requireRole(lookup, user, 'g1', min))).toBe(expected);
  });

  it('returns the actual role', async () => {
    expect(await requireRole(lookup, 'e', 'g1', 'viewer')).toBe('editor');
  });

  it('reports a missing group as NOT_FOUND', async () => {
    expect(await codeOf(requireRole(lookup, 'o', 'nope', 'viewer'))).toBe('NOT_FOUND');
  });
});
