import { mkdirSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import * as Y from 'yjs';
import { toBase64 } from '@conote/shared';
import { fixture, resetDb, startServer, testDb, type ApiClient, type TestServer } from './helpers';

type Fx = Awaited<ReturnType<typeof fixture>>;
type RoleName = 'owner' | 'editor' | 'viewer' | 'non-member';
const ROLES: RoleName[] = ['owner', 'editor', 'viewer', 'non-member'];

interface Case {
  area: string;
  method: 'GET' | 'POST' | 'PATCH' | 'DELETE';
  /** Builds the path; may create a fresh resource first (for destructive routes). */
  path: (f: Fx) => string | Promise<string>;
  body?: (f: Fx) => unknown;
  expect: [owner: number, editor: number, viewer: number, nonMember: number];
}

const anchor = () => {
  const d = new Y.Doc();
  const t = d.getText('x');
  t.insert(0, 'abc');
  return toBase64(Y.encodeRelativePosition(Y.createRelativePositionFromTypeIndex(t, 1)));
};

const freshPage = async (f: Fx) =>
  (await f.owner.post<{ id: string }>(`/notebooks/${f.notebookId}/pages`, { template: 'blank' })).body.id;

const CASES: Case[] = [
  { area: 'Groups', method: 'GET', path: (f) => `/groups/${f.groupId}`, expect: [200, 200, 200, 403] },
  { area: 'Groups', method: 'PATCH', path: (f) => `/groups/${f.groupId}`, body: () => ({ name: 'Renamed' }), expect: [200, 403, 403, 403] },
  { area: 'Members', method: 'GET', path: (f) => `/groups/${f.groupId}/members`, expect: [200, 200, 200, 403] },
  {
    area: 'Members',
    method: 'PATCH',
    path: (f) => `/groups/${f.groupId}/members/${f.viewer.userId}`,
    body: () => ({ role: 'viewer' }),
    expect: [204, 403, 403, 403],
  },
  { area: 'Invites', method: 'POST', path: (f) => `/groups/${f.groupId}/invites`, body: () => ({ role: 'viewer', expiresIn: '1d' }), expect: [201, 201, 403, 403] },
  { area: 'Invites', method: 'GET', path: (f) => `/groups/${f.groupId}/invites`, expect: [200, 200, 403, 403] },
  { area: 'Notebooks', method: 'GET', path: (f) => `/groups/${f.groupId}/notebooks`, expect: [200, 200, 200, 403] },
  { area: 'Notebooks', method: 'POST', path: (f) => `/groups/${f.groupId}/notebooks`, body: () => ({ name: 'NB' }), expect: [201, 201, 403, 403] },
  { area: 'Pages', method: 'GET', path: (f) => `/notebooks/${f.notebookId}/pages`, expect: [200, 200, 200, 403] },
  { area: 'Pages', method: 'POST', path: (f) => `/notebooks/${f.notebookId}/pages`, body: () => ({ template: 'lecture' }), expect: [201, 201, 403, 403] },
  { area: 'Pages', method: 'GET', path: (f) => `/pages/${f.pageId}`, expect: [200, 200, 200, 403] },
  { area: 'Pages', method: 'PATCH', path: (f) => `/pages/${f.pageId}`, body: () => ({ pinned: true }), expect: [200, 200, 403, 403] },
  { area: 'Pages', method: 'POST', path: (f) => `/pages/${f.pageId}/duplicate`, expect: [201, 201, 403, 403] },
  { area: 'Pages', method: 'DELETE', path: async (f) => `/pages/${await freshPage(f)}`, expect: [204, 204, 403, 403] },
  {
    area: 'Pages',
    method: 'DELETE',
    path: async (f) => {
      const id = await freshPage(f);
      await f.owner.del(`/pages/${id}`);
      return `/pages/${id}/forever`;
    },
    expect: [204, 403, 403, 403],
  },
  { area: 'Public link', method: 'POST', path: (f) => `/pages/${f.pageId}/public-link`, expect: [200, 200, 403, 403] },
  { area: 'Versions', method: 'GET', path: (f) => `/pages/${f.pageId}/versions`, expect: [200, 200, 200, 403] },
  { area: 'Versions', method: 'POST', path: (f) => `/pages/${f.pageId}/versions`, body: () => ({ name: 'v' }), expect: [201, 201, 403, 403] },
  { area: 'Comments', method: 'GET', path: (f) => `/pages/${f.pageId}/threads`, expect: [200, 200, 200, 403] },
  {
    area: 'Comments',
    method: 'POST',
    path: (f) => `/pages/${f.pageId}/threads`,
    body: () => ({ anchorStart: anchor(), anchorEnd: anchor(), quote: 'b', body: 'Question?' }),
    expect: [201, 201, 201, 403],
  },
  { area: 'Sync', method: 'POST', path: () => '/sync-ticket', body: (f) => ({ pageId: f.pageId }), expect: [200, 200, 200, 403] },
  {
    area: 'Uploads',
    method: 'POST',
    path: (f) => `/pages/${f.pageId}/attachments`,
    body: () => ({ mimeType: 'image/png', sizeBytes: 1000 }),
    expect: [201, 201, 403, 403],
  },
  { area: 'Flashcards', method: 'GET', path: (f) => `/notebooks/${f.notebookId}/flashcards`, expect: [200, 200, 200, 403] },
  {
    area: 'Flashcards',
    method: 'POST',
    path: () => '/flashcards',
    body: (f) => ({ notebookId: f.notebookId, front: 'Q', back: 'A' }),
    expect: [201, 201, 403, 403],
  },
];

let ts: TestServer;
let f: Fx;
const results: { c: Case; got: number[] }[] = [];

beforeAll(async () => {
  await resetDb();
  ts = await startServer();
  f = await fixture(ts.url);
});
afterAll(async () => {
  // Print and save the matrix so it can be linked from the README.
  const lines = [
    '| Area | Route | Owner | Editor | Viewer | Non-member |',
    '|---|---|---|---|---|---|',
    ...results.map(({ c, got }) => {
      const route = `${c.method} ${CASE_LABELS.get(c) ?? ''}`;
      return `| ${c.area} | \`${route}\` | ${got.map((g, i) => (g === c.expect[i] ? `${g}` : `**${g}≠${c.expect[i]}**`)).join(' | ')} |`;
    }),
  ];
  const table = lines.join('\n');
  console.log(`\nPermissions matrix (HTTP status per role)\n\n${table}\n`);
  const dir = resolve(__dirname, '../../../reports');
  mkdirSync(dir, { recursive: true });
  writeFileSync(resolve(dir, 'permissions-matrix.md'), `# Permissions matrix\n\nGenerated by \`apps/server/test/permissions.int.test.ts\` on ${new Date().toISOString()}.\n\n${table}\n`);
  await ts.stop();
  await testDb.$disconnect();
});

const CASE_LABELS = new Map<Case, string>();

describe('permissions matrix', () => {
  for (const c of CASES) {
    it(`${c.area}: ${c.method} → ${c.expect.join('/')}`, async () => {
      const clients: Record<RoleName, ApiClient> = { owner: f.owner, editor: f.editor, viewer: f.viewer, 'non-member': f.stranger };
      const got: number[] = [];
      for (const role of ROLES) {
        const path = await c.path(f);
        if (!CASE_LABELS.has(c)) CASE_LABELS.set(c, path.replace(/[0-9a-f-]{36}/g, ':id'));
        const res = await clients[role].request(c.method, path, c.body?.(f) ?? (c.method === 'GET' ? undefined : {}));
        got.push(res.status);
      }
      results.push({ c, got });
      expect(got).toEqual(c.expect);
    });
  }

  it('search only returns pages from groups the user belongs to', async () => {
    const page = await f.owner.get<{ title: string }>(`/pages/${f.pageId}`);
    const word = page.body.title.split(' ')[0]!;
    const mine = await f.viewer.get<{ results: unknown[] }>(`/search?q=${encodeURIComponent(word)}`);
    const theirs = await f.stranger.get<{ results: unknown[] }>(`/search?q=${encodeURIComponent(word)}`);
    expect(mine.body.results.length).toBeGreaterThan(0);
    expect(theirs.body.results.length).toBe(0);
  });

  it('unauthenticated requests get 401', async () => {
    const res = await fetch(`${ts.url}/groups/${f.groupId}`);
    expect(res.status).toBe(401);
  });
});
