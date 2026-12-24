import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import * as Y from 'yjs';
import { WS_CLOSE, encodeSyncStep2, encodeUpdate, fromBase64, toBase64 } from '@conote/shared';
import { HeadlessClient, typeParagraph } from './headlessClient';
import { fixture, resetDb, sleep, startServer, testDb, type TestServer } from './helpers';

const servers: TestServer[] = [];
const clients: HeadlessClient[] = [];

async function server(opts: Parameters<typeof startServer>[0] = {}) {
  const s = await startServer(opts);
  servers.push(s);
  return s;
}
async function connect(s: TestServer, ticket: string) {
  const c = await HeadlessClient.connect(s.wsUrl, ticket);
  clients.push(c);
  return c;
}
const pageText = async (pageId: string) =>
  (await testDb.page.findUniqueOrThrow({ where: { id: pageId }, select: { pageText: true } })).pageText;

beforeEach(resetDb);
afterEach(async () => {
  await Promise.all(clients.splice(0).map((c) => c.close()));
  await Promise.all(servers.splice(0).map((s) => s.stop()));
});
afterAll(() => testDb.$disconnect());

describe('sync server', () => {
  it('1. two clients editing the same page end with identical content', async () => {
    const s = await server();
    const f = await fixture(s.url);
    const a = await connect(s, await f.owner.syncTicket(f.pageId));
    const b = await connect(s, await f.editor.syncTicket(f.pageId));
    typeParagraph(a.doc, 'from A');
    typeParagraph(b.doc, 'from B');
    await a.waitFor(() => a.text().includes('from B'), 3000, 'A to see B');
    await b.waitFor(() => b.text().includes('from A'), 3000, 'B to see A');
    expect(a.text()).toBe(b.text());
  });

  it('fan-out is batched: a burst arrives merged, and nobody gets their own edits back', async () => {
    const s = await server();
    const f = await fixture(s.url);
    const a = await connect(s, await f.owner.syncTicket(f.pageId));
    const b = await connect(s, await f.editor.syncTicket(f.pageId));
    let echoesToA = 0;
    let messagesToB = 0;
    a.onRemoteUpdate = () => (echoesToA += 1);
    b.onRemoteUpdate = () => (messagesToB += 1);
    // 50 separate updates sent back to back (within the 60/s rate limit): the server reads them in
    // a few event-loop turns and forwards them as a few merged messages.
    for (let i = 0; i < 50; i++) typeParagraph(a.doc, `line ${i}`);
    await b.waitFor(() => b.text().includes('line 49'), 5000, 'B to receive the burst');
    await sleep(200);
    expect(b.text()).toBe(a.text());
    expect(messagesToB).toBeLessThan(50);
    expect(echoesToA).toBe(0);
  });

  it('2. viewer attack: a hand-crafted SYNC update from a viewer is dropped everywhere', async () => {
    const s = await server();
    const f = await fixture(s.url);
    const editor = await connect(s, await f.editor.syncTicket(f.pageId));
    const attacker = await connect(s, await f.viewer.syncTicket(f.pageId));
    expect(attacker.role).toBe('viewer');

    // Build a malicious update outside the normal client logic and send it raw, twice: as a live
    // update and as a sync step 2.
    const evil = new Y.Doc();
    Y.applyUpdate(evil, Y.encodeStateAsUpdate(attacker.doc));
    typeParagraph(evil, 'HACKED BY VIEWER');
    const update = Y.encodeStateAsUpdate(evil, Y.encodeStateVector(attacker.doc));
    attacker.send(encodeUpdate(update));
    attacker.send(encodeSyncStep2(evil));

    await attacker.waitFor(
      () => attacker.controls.some((c) => c.type === 'ERROR' && c.error === 'READ_ONLY'),
      3000,
      'READ_ONLY notice',
    );
    // Give the server time to (not) broadcast and persist.
    typeParagraph(editor.doc, 'legit edit');
    await sleep(1000);
    expect(editor.text()).not.toContain('HACKED');
    expect(await pageText(f.pageId)).toContain('legit edit');
    expect(await pageText(f.pageId)).not.toContain('HACKED');
    // A fresh client sees the legit edit but not the attack.
    const fresh = await connect(s, await f.owner.syncTicket(f.pageId));
    expect(fresh.text()).toContain('legit edit');
    expect(fresh.text()).not.toContain('HACKED');
    // Viewers can still share presence (awareness).
    attacker.awareness.setLocalStateField('user', { name: 'Vera', color: '#378ADD' });
    await editor.waitFor(
      () => [...editor.awareness.getStates().values()].some((st) => (st as { user?: { name: string } }).user?.name === 'Vera'),
      3000,
      'viewer presence',
    );
  });

  it('3. a reused ticket and an expired ticket are rejected with 4401', async () => {
    const s = await server();
    const f = await fixture(s.url);
    const ticket = await f.owner.syncTicket(f.pageId);
    await connect(s, ticket);
    const reused = await HeadlessClient.open(s.wsUrl, ticket);
    await reused.waitFor(() => reused.closeCode !== null, 3000, 'close');
    expect(reused.closeCode).toBe(WS_CLOSE.UNAUTHORIZED);

    // An expired ticket: stored with a 50 ms TTL, used after 150 ms.
    await s.server.ctx.redis.set(
      'ticket:sync:expired-ticket-value',
      JSON.stringify({ userId: f.owner.userId, pageId: f.pageId, role: 'owner' }),
      'PX',
      50,
    );
    await sleep(150);
    const expired = await HeadlessClient.open(s.wsUrl, 'expired-ticket-value');
    await expired.waitFor(() => expired.closeCode !== null, 3000, 'close');
    expect(expired.closeCode).toBe(WS_CLOSE.UNAUTHORIZED);

    const garbage = await HeadlessClient.open(s.wsUrl, 'not-a-ticket');
    await garbage.waitFor(() => garbage.closeCode !== null, 3000, 'close');
    expect(garbage.closeCode).toBe(WS_CLOSE.UNAUTHORIZED);
  });

  it('4. persistence: edit, wait 3 s, restart the server, reconnect → content is still there', async () => {
    const s1 = await startServer();
    const f = await fixture(s1.url);
    const a = await HeadlessClient.connect(s1.wsUrl, await f.owner.syncTicket(f.pageId));
    typeParagraph(a.doc, 'survives restarts');
    await sleep(3000);
    // Persisted by the debounced writer (before any shutdown logic runs).
    expect(await pageText(f.pageId)).toContain('survives restarts');
    await a.close();
    await s1.stop();

    const s2 = await server();
    f.owner.base = s2.url; // the same access token works on the restarted server
    const b = await connect(s2, await f.owner.syncTicket(f.pageId));
    expect(b.text()).toContain('survives restarts');
  });

  it('a failed save keeps the doc in memory and retries, so the edit reaches the database later', async () => {
    const s = await server();
    const f = await fixture(s.url);
    const a = await HeadlessClient.connect(s.wsUrl, await f.owner.syncTicket(f.pageId));
    // Simulate the database being unreachable: every save fails while `down` is true.
    const db = s.server.ctx.db;
    const realTransaction = db.$transaction.bind(db) as (...args: unknown[]) => Promise<unknown>;
    let down = true;
    const outage = vi
      .spyOn(db, '$transaction')
      .mockImplementation(((...args: unknown[]) =>
        down ? Promise.reject(new Error('database unreachable')) : realTransaction(...args)) as typeof db.$transaction);
    typeParagraph(a.doc, 'written during an outage');
    await a.close(); // last user leaves: the save fails, and so does the save before unloading
    await sleep(1500); // several unload attempts (unload delay is 500 ms in tests)
    expect(await pageText(f.pageId)).not.toContain('written during an outage');

    down = false; // the database is back
    const deadline = Date.now() + 5000;
    while (!(await pageText(f.pageId)).includes('written during an outage') && Date.now() < deadline) await sleep(100);
    expect(await pageText(f.pageId)).toContain('written during an outage');
    outage.mockRestore();
  });

  it('5. graceful shutdown persists dirty docs and closes sockets with 1012', async () => {
    const s = await startServer({ timings: { persistDebounceMs: 60_000 } });
    const f = await fixture(s.url);
    const a = await HeadlessClient.connect(s.wsUrl, await f.owner.syncTicket(f.pageId));
    const b = await HeadlessClient.connect(s.wsUrl, await f.editor.syncTicket(f.pageId));
    typeParagraph(a.doc, 'written just before shutdown');
    await b.waitFor(() => b.text().includes('written just before shutdown'), 3000, 'server to receive');
    expect(await pageText(f.pageId)).not.toContain('written just before shutdown'); // debounce not fired
    await s.stop();
    expect(await pageText(f.pageId)).toContain('written just before shutdown');
    await a.waitFor(() => a.closeCode !== null, 3000, 'close');
    expect(a.closeCode).toBe(WS_CLOSE.SERVICE_RESTART);
  });

  it('6. two instances: clients on different instances converge through Redis', async () => {
    const s1 = await server({ instanceId: 'instance-one' });
    const s2 = await server({ instanceId: 'instance-two' });
    const f = await fixture(s1.url);
    const a = await connect(s1, await f.owner.syncTicket(f.pageId));
    const b = await connect(s2, await f.editor.syncTicket(f.pageId));
    typeParagraph(a.doc, 'via instance one');
    typeParagraph(b.doc, 'via instance two');
    await a.waitFor(() => a.text().includes('via instance two'), 5000, 'A to see B');
    await b.waitFor(() => b.text().includes('via instance one'), 5000, 'B to see A');
    expect(a.text()).toBe(b.text());
    // Presence crosses instances too.
    a.awareness.setLocalStateField('user', { name: 'Olivia' });
    await b.waitFor(
      () => [...b.awareness.getStates().values()].some((st) => (st as { user?: { name: string } }).user?.name === 'Olivia'),
      5000,
      'awareness across instances',
    );
    // A third client joining instance two late still gets everything.
    await sleep(800);
    const c = await connect(s2, await f.viewer.syncTicket(f.pageId));
    expect(c.text()).toContain('via instance one');
    expect(c.text()).toContain('via instance two');
  });

  it('7. restore a version: clients see it live and history only grows', async () => {
    const s = await server();
    const f = await fixture(s.url);
    const a = await connect(s, await f.owner.syncTicket(f.pageId));
    typeParagraph(a.doc, 'alpha version');
    await sleep(500);
    const saved = await f.owner.post<{ id: string }>(`/pages/${f.pageId}/versions`, { name: 'Before exam edits' });
    expect(saved.status).toBe(201);
    typeParagraph(a.doc, 'beta edits');
    await sleep(500);
    const before = (await f.owner.get<{ id: string }[]>(`/pages/${f.pageId}/versions`)).body;

    const restore = await f.editor.post(`/pages/${f.pageId}/versions/${saved.body.id}/restore`);
    expect(restore.status).toBe(200);
    await a.waitFor(() => !a.text().includes('beta edits'), 3000, 'restored content');
    expect(a.text()).toContain('alpha version');
    await a.waitFor(() => a.controls.some((c) => c.type === 'VERSION_RESTORED'), 3000, 'restore notice');

    const after = (await f.owner.get<{ id: string; kind: string }[]>(`/pages/${f.pageId}/versions`)).body;
    expect(after.length).toBe(before.length + 1);
    expect(after[0]!.kind).toBe('restore');
    for (const v of before) expect(after.some((x) => x.id === v.id)).toBe(true);
    expect(await pageText(f.pageId)).not.toContain('beta edits');
  });

  it('8. comment anchors (Yjs relative positions) survive insertions before the anchor', async () => {
    const s = await server();
    const f = await fixture(s.url);
    const a = await connect(s, await f.owner.syncTicket(f.pageId));
    const b = await connect(s, await f.editor.syncTicket(f.pageId));
    typeParagraph(a.doc, 'Consensus needs a quorum');
    await b.waitFor(() => b.text().includes('quorum'), 3000, 'sync');

    const frag = a.doc.getXmlFragment('content');
    const para = frag.get(frag.length - 1) as Y.XmlElement;
    const text = para.get(0) as Y.XmlText;
    const start = text.toString().indexOf('quorum');
    const encode = (i: number) => toBase64(Y.encodeRelativePosition(Y.createRelativePositionFromTypeIndex(text, i)));
    const created = await f.viewer.post<{ id: string }>(`/pages/${f.pageId}/threads`, {
      anchorStart: encode(start),
      anchorEnd: encode(start + 'quorum'.length),
      quote: 'quorum',
      body: 'What size is a quorum? @Olivia',
      mentionIds: [f.owner.userId],
    });
    expect(created.status).toBe(201);

    // B inserts text before the anchor.
    const bFrag = b.doc.getXmlFragment('content');
    ((bFrag.get(bFrag.length - 1) as Y.XmlElement).get(0) as Y.XmlText).insert(0, 'Raft and Paxos: ');
    await a.waitFor(() => a.text().includes('Raft and Paxos'), 3000, 'insert to arrive');

    const threads = (await f.owner.get<{ anchorStart: string; anchorEnd: string }[]>(`/pages/${f.pageId}/threads`)).body;
    const resolve = (b64: string) => Y.createAbsolutePositionFromRelativePosition(Y.decodeRelativePosition(fromBase64(b64)), a.doc)!;
    const s0 = resolve(threads[0]!.anchorStart);
    const e0 = resolve(threads[0]!.anchorEnd);
    expect(text.toString().slice(s0.index, e0.index)).toBe('quorum');

    // The mention created a notification for the owner.
    const notes = (await f.owner.get<{ items: { type: string }[]; unreadCount: number }>('/notifications')).body;
    expect(notes.items.some((n) => n.type === 'mention')).toBe(true);
  });

  it('rate limit: flooding updates gets RATE_LIMITED notices', async () => {
    const s = await server();
    const f = await fixture(s.url);
    const a = await connect(s, await f.owner.syncTicket(f.pageId));
    for (let i = 0; i < 150; i++) a.doc.getText('flood').insert(0, 'x');
    await a.waitFor(() => a.controls.some((c) => c.type === 'ERROR' && c.error === 'RATE_LIMITED'), 3000, 'notice');
  });

  it('role changes reach open connections: downgraded editors become read-only', async () => {
    const s = await server();
    const f = await fixture(s.url);
    const ed = await connect(s, await f.editor.syncTicket(f.pageId));
    const owner = await connect(s, await f.owner.syncTicket(f.pageId));
    expect((await f.owner.patch(`/groups/${f.groupId}/members/${f.editor.userId}`, { role: 'viewer' })).status).toBe(204);
    await ed.waitFor(() => ed.controls.some((c) => c.type === 'PERMISSION_CHANGED' && c.role === 'viewer'), 3000, 'change');
    const evil = new Y.Doc();
    typeParagraph(evil, 'after downgrade');
    ed.send(encodeUpdate(Y.encodeStateAsUpdate(evil)));
    await sleep(500);
    expect(owner.text()).not.toContain('after downgrade');

    // Removing a member closes their sockets.
    expect((await f.owner.del(`/groups/${f.groupId}/members/${f.editor.userId}`)).status).toBe(204);
    await ed.waitFor(() => ed.closeCode !== null, 3000, 'close');
    expect(ed.closeCode).toBe(WS_CLOSE.FORBIDDEN);
  });
});
