import type { FastifyBaseLogger } from 'fastify';
import type { Redis } from 'ioredis';
import {
  Awareness,
  applyAwarenessUpdate,
  encodeAwarenessUpdate as encodeAwarenessState,
  removeAwarenessStates,
} from 'y-protocols/awareness';
import * as Y from 'yjs';
import {
  TIMINGS,
  WS_CLOSE,
  Y_CONTENT_FIELD,
  Y_META_MAP,
  canEdit,
  encodeAwareness,
  encodeAwarenessUpdate,
  encodeControl,
  encodeSyncStep1,
  encodeSyncStep2,
  encodeUpdate,
  parseMessage,
  type ControlMessage,
  type Role,
} from '@conote/shared';
import type { Db } from '../lib/db';
import { DB_ORIGIN, loadPage, persistDoc } from './persistence';
import type { ConnectionRateLimiter } from './rateLimiter';
import type { RedisBridge } from './redisBridge';

/** Transaction origins for changes that don't come from a local client connection. */
export const REDIS_ORIGIN = 'redis';
export const RESTORE_ORIGIN = 'restore';

/** One open WebSocket on one page. Created by wsServer.ts. */
export interface SyncConnection {
  readonly id: string;
  readonly userId: string;
  readonly pageId: string;
  role: Role;
  /** Awareness client ids this connection announced, so we can remove them when it leaves. */
  readonly awarenessClients: Set<number>;
  readonly limiter: ConnectionRateLimiter;
  lastNoticeAt: number;
  send(data: Uint8Array): void;
  close(code: number, reason: string): void;
}

interface DocEntry {
  pageId: string;
  groupId: string;
  doc: Y.Doc;
  awareness: Awareness;
  connections: Set<SyncConnection>;
  /** Changed since the last successful persist. */
  dirty: boolean;
  lastEditor: string | null;
  changedSinceSnapshot: boolean;
  editorsSinceSnapshot: Set<string>;
  loadedAt: number;
  persistTimer: NodeJS.Timeout | null;
  unloadTimer: NodeJS.Timeout | null;
  snapshotTimer: NodeJS.Timeout;
  /** Persists run one after another per doc. */
  persistChain: Promise<void>;
  /** Updates waiting to be fanned out on the next flush (see onDocUpdate). */
  outbox: { update: Uint8Array; origin: unknown }[];
  flushScheduled: boolean;
}

export interface DocManagerOptions {
  db: Db;
  redis: Redis;
  bridge: RedisBridge;
  log: FastifyBaseLogger;
  lookupRole(userId: string, groupId: string): Promise<Role | null>;
  timings?: Partial<{ persistDebounceMs: number; autoSnapshotMs: number; unloadDelayMs: number }>;
}

export class PageUnavailableError extends Error {}

export class DocManager {
  private readonly docs = new Map<string, DocEntry>();
  private readonly loading = new Map<string, Promise<DocEntry>>();
  private readonly unloading = new Map<string, Promise<void>>();
  private readonly persistDebounceMs: number;
  private readonly autoSnapshotMs: number;
  private readonly unloadDelayMs: number;
  private closing = false;

  constructor(private readonly opts: DocManagerOptions) {
    this.persistDebounceMs = opts.timings?.persistDebounceMs ?? TIMINGS.persistDebounceMs;
    this.autoSnapshotMs = opts.timings?.autoSnapshotMs ?? TIMINGS.autoSnapshotMs;
    this.unloadDelayMs = opts.timings?.unloadDelayMs ?? TIMINGS.unloadDelayMs;
  }

  /* ---------------- loading and unloading ---------------- */

  private async acquire(pageId: string): Promise<{ entry: DocEntry; fresh: boolean }> {
    await this.unloading.get(pageId);
    const existing = this.docs.get(pageId);
    if (existing) {
      this.cancelUnload(existing);
      return { entry: existing, fresh: false };
    }
    let promise = this.loading.get(pageId);
    const fresh = !promise;
    if (!promise) {
      promise = this.load(pageId).finally(() => this.loading.delete(pageId));
      this.loading.set(pageId, promise);
    }
    const entry = await promise;
    this.cancelUnload(entry);
    return { entry, fresh };
  }

  private async load(pageId: string): Promise<DocEntry> {
    const stored = await loadPage(this.opts.db, pageId);
    if (!stored || stored.deleted) throw new PageUnavailableError('Page not found');
    const doc = new Y.Doc();
    if (stored.state) Y.applyUpdate(doc, stored.state, DB_ORIGIN);
    const awareness = new Awareness(doc);
    awareness.setLocalState(null); // the server itself has no cursor
    const entry: DocEntry = {
      pageId,
      groupId: stored.groupId,
      doc,
      awareness,
      connections: new Set(),
      dirty: false,
      lastEditor: null,
      changedSinceSnapshot: false,
      editorsSinceSnapshot: new Set(),
      loadedAt: Date.now(),
      persistTimer: null,
      unloadTimer: null,
      snapshotTimer: setInterval(() => void this.autoSnapshot(entry), this.autoSnapshotMs).unref(),
      persistChain: Promise.resolve(),
      outbox: [],
      flushScheduled: false,
    };
    doc.on('update', (update: Uint8Array, origin: unknown) => this.onDocUpdate(entry, update, origin));
    awareness.on('update', (changes: AwarenessChanges, origin: unknown) => this.onAwarenessUpdate(entry, changes, origin));
    this.docs.set(pageId, entry);
    // Listen for other instances' updates, then ask them for anything newer than the database.
    await this.opts.bridge.subscribeDoc(pageId);
    this.opts.bridge.requestSync(pageId);
    return entry;
  }

  private cancelUnload(entry: DocEntry): void {
    if (entry.unloadTimer) clearTimeout(entry.unloadTimer);
    entry.unloadTimer = null;
  }

  private scheduleUnload(entry: DocEntry): void {
    this.cancelUnload(entry);
    entry.unloadTimer = setTimeout(() => void this.unload(entry), this.unloadDelayMs);
    entry.unloadTimer.unref();
  }

  private async unload(entry: DocEntry): Promise<void> {
    const idle = () => entry.connections.size === 0 && this.docs.get(entry.pageId) === entry;
    if (!idle()) return;
    // Save while the doc is still in memory. If the save fails (database unreachable), keep the doc
    // and try again later: dropping it now would lose every edit that is not in PostgreSQL yet.
    try {
      await this.persist(entry, true);
    } catch (err) {
      this.opts.log.error({ err, pageId: entry.pageId }, 'Save before unload failed; keeping the doc in memory');
      if (idle() && !this.closing) this.scheduleUnload(entry);
      return;
    }
    if (!idle()) return; // someone opened the page while we were saving
    this.docs.delete(entry.pageId);
    const done = (async () => {
      clearInterval(entry.snapshotTimer);
      if (entry.persistTimer) clearTimeout(entry.persistTimer);
      // Usually a no-op; catches an update relayed from another instance during the save above.
      await this.persist(entry, true).catch((err) =>
        this.opts.log.error({ err, pageId: entry.pageId }, 'Final save on unload failed'),
      );
      await this.opts.bridge.unsubscribeDoc(entry.pageId).catch(() => undefined);
      entry.awareness.destroy();
      entry.doc.destroy();
    })();
    this.unloading.set(entry.pageId, done);
    await done.finally(() => this.unloading.delete(entry.pageId));
  }

  /* ---------------- connections ---------------- */

  /** Registers a connection and starts the sync handshake. Throws PageUnavailableError. */
  async connect(conn: SyncConnection): Promise<void> {
    const { entry } = await this.acquire(conn.pageId);
    entry.connections.add(conn);
    conn.send(encodeControl({ type: 'HELLO', role: conn.role }));
    // Sync step 1: our state vector. The client answers with step 2 (whatever we are missing,
    // e.g. edits made offline) and sends its own step 1, which we answer in handleMessage.
    conn.send(encodeSyncStep1(entry.doc));
    const others = [...entry.awareness.getStates().keys()];
    if (others.length) conn.send(encodeAwareness(entry.awareness, others));
  }

  disconnect(conn: SyncConnection): void {
    const entry = this.docs.get(conn.pageId);
    if (!entry || !entry.connections.delete(conn)) return;
    if (conn.awarenessClients.size) {
      removeAwarenessStates(entry.awareness, [...conn.awarenessClients], null);
    }
    if (entry.connections.size === 0 && !this.closing) void this.onLastLeave(entry);
  }

  private async onLastLeave(entry: DocEntry): Promise<void> {
    try {
      await this.persist(entry, true);
      if (entry.changedSinceSnapshot && entry.connections.size === 0) await this.snapshot(entry, 'auto');
    } catch (err) {
      this.opts.log.error({ err, pageId: entry.pageId }, 'Failed to persist after last user left');
    }
    if (entry.connections.size === 0) this.scheduleUnload(entry);
  }

  handleMessage(conn: SyncConnection, data: Uint8Array): void {
    if (this.closing) return; // the client re-sends anything we miss after it reconnects
    const entry = this.docs.get(conn.pageId);
    if (!entry || !entry.connections.has(conn)) return;
    const msg = parseMessage(data);
    switch (msg.kind) {
      case 'sync-step1':
        conn.send(encodeSyncStep2(entry.doc, msg.stateVector));
        return;
      case 'sync-step2':
      case 'sync-update': {
        // Permission enforcement happens here, for every message: viewers can never change a page.
        if (!canEdit(conn.role)) return this.notice(conn, { type: 'ERROR', error: 'READ_ONLY' });
        const decision = conn.limiter.check();
        if (decision === 'limited') return this.notice(conn, { type: 'ERROR', error: 'RATE_LIMITED' });
        if (decision === 'disconnect') return conn.close(WS_CLOSE.RATE_LIMITED, 'Rate limited');
        try {
          Y.applyUpdate(entry.doc, msg.update, conn);
        } catch {
          conn.close(4400, 'Malformed update');
        }
        return;
      }
      case 'awareness':
        try {
          applyAwarenessUpdate(entry.awareness, msg.update, conn);
        } catch {
          conn.close(4400, 'Malformed awareness update');
        }
        return;
      case 'control':
        return; // clients don't send control messages
      case 'invalid':
        conn.close(4400, 'Malformed message');
    }
  }

  /** Sends an error notice at most once per second per connection. */
  private notice(conn: SyncConnection, message: ControlMessage): void {
    const now = Date.now();
    if (now - conn.lastNoticeAt < 1000) return;
    conn.lastNoticeAt = now;
    conn.send(encodeControl(message));
  }

  /* ---------------- updates ---------------- */

  private isConnection(entry: DocEntry, origin: unknown): origin is SyncConnection {
    return entry.connections.has(origin as SyncConnection);
  }

  private onDocUpdate(entry: DocEntry, update: Uint8Array, origin: unknown): void {
    // Fan-out is batched: updates are queued and sent once per event-loop turn. Sending every update
    // to every socket right away costs one write syscall per update per connection, which saturated
    // a server at ~140 edits/s with 50 editors (see reports/). Under load the batches grow on their
    // own; when idle a flush happens on the next tick, so latency is unchanged.
    entry.outbox.push({ update, origin });
    if (!entry.flushScheduled) {
      entry.flushScheduled = true;
      setImmediate(() => this.flush(entry));
    }
    // Content merged from the database is already stored; everything else needs persisting.
    if (origin === DB_ORIGIN) return;
    entry.dirty = true;
    entry.changedSinceSnapshot = true;
    if (this.isConnection(entry, origin)) {
      entry.lastEditor = origin.userId;
      entry.editorsSinceSnapshot.add(origin.userId);
    }
    this.schedulePersist(entry);
  }

  /**
   * Sends the queued updates. Most connections get one merged message with everything; a connection
   * that produced some of the queued updates gets a merge of the others, so nobody receives its own
   * edits back. Updates from Redis are not published again.
   */
  private flush(entry: DocEntry): void {
    entry.flushScheduled = false;
    const queued = entry.outbox;
    entry.outbox = [];
    if (!queued.length) return;
    const merge = (items: typeof queued) => (items.length === 1 ? items[0]!.update : Y.mergeUpdates(items.map((i) => i.update)));
    const everything = encodeUpdate(merge(queued));
    const origins = new Set(queued.map((q) => q.origin));
    for (const conn of entry.connections) {
      if (!origins.has(conn)) {
        conn.send(everything);
        continue;
      }
      const others = queued.filter((q) => q.origin !== conn);
      if (others.length) conn.send(encodeUpdate(merge(others)));
    }
    const local = queued.filter((q) => q.origin !== REDIS_ORIGIN);
    if (local.length) this.opts.bridge.publishUpdate(entry.pageId, merge(local));
  }

  private onAwarenessUpdate(entry: DocEntry, changes: AwarenessChanges, origin: unknown): void {
    if (this.isConnection(entry, origin)) {
      for (const id of [...changes.added, ...changes.updated]) origin.awarenessClients.add(id);
      for (const id of changes.removed) origin.awarenessClients.delete(id);
    }
    const changed = [...changes.added, ...changes.updated, ...changes.removed];
    const raw = encodeAwarenessState(entry.awareness, changed);
    const message = encodeAwarenessUpdate(raw);
    for (const conn of entry.connections) if (conn !== origin) conn.send(message);
    if (origin !== REDIS_ORIGIN) this.opts.bridge.publishAwareness(entry.pageId, raw);
  }

  /* ---------------- Redis bridge callbacks ---------------- */

  applyRemoteUpdate(pageId: string, update: Uint8Array): void {
    const entry = this.docs.get(pageId);
    if (entry) Y.applyUpdate(entry.doc, update, REDIS_ORIGIN);
  }

  applyRemoteAwareness(pageId: string, update: Uint8Array): void {
    const entry = this.docs.get(pageId);
    if (entry) applyAwarenessUpdate(entry.awareness, update, REDIS_ORIGIN);
  }

  /** Another instance just loaded this page: send it our full state (merging makes extras harmless). */
  answerSyncRequest(pageId: string): void {
    const entry = this.docs.get(pageId);
    if (entry) this.opts.bridge.publishUpdate(pageId, Y.encodeStateAsUpdate(entry.doc));
  }

  /* ---------------- persistence and snapshots ---------------- */

  private schedulePersist(entry: DocEntry): void {
    if (entry.persistTimer || this.closing) return;
    entry.persistTimer = setTimeout(() => {
      entry.persistTimer = null;
      void this.persist(entry, false).catch((err) =>
        this.opts.log.error({ err, pageId: entry.pageId }, 'Persist failed'),
      );
    }, this.persistDebounceMs);
    entry.persistTimer.unref();
  }

  /**
   * Persists the doc if dirty. Debounced rounds first take the Redis lock persist:<pageId> so two
   * instances don't both write the same doc; if it's taken we retry next round. Forced persists
   * (last user left, shutdown) skip the lock: persistDoc merges under a row lock, so it's still safe.
   */
  private persist(entry: DocEntry, force: boolean): Promise<void> {
    const run = async () => {
      if (!entry.dirty) return;
      if (!force) {
        const ok = await this.opts.redis.set(`persist:${entry.pageId}`, this.opts.bridge.instanceId, 'PX', 3000, 'NX');
        if (!ok) return this.schedulePersist(entry);
      }
      entry.dirty = false;
      try {
        await persistDoc(this.opts.db, entry.pageId, entry.doc, entry.lastEditor);
      } catch (err) {
        entry.dirty = true;
        if (!this.closing) this.schedulePersist(entry);
        throw err;
      }
    };
    const next = entry.persistChain.then(run, run);
    entry.persistChain = next.catch(() => undefined);
    return next;
  }

  private async autoSnapshot(entry: DocEntry): Promise<void> {
    if (!entry.changedSinceSnapshot || entry.connections.size === 0) return;
    await this.persist(entry, false).catch(() => undefined);
    await this.snapshot(entry, 'auto').catch((err) =>
      this.opts.log.error({ err, pageId: entry.pageId }, 'Auto snapshot failed'),
    );
  }

  private async snapshot(
    entry: DocEntry,
    kind: 'auto' | 'manual' | 'restore',
    name?: string | null,
    authorIds?: string[],
  ): Promise<{ id: string } | null> {
    if (kind === 'auto') {
      // With two instances, only one takes the automatic snapshot.
      const ok = await this.opts.redis.set(`snapshot:${entry.pageId}`, '1', 'PX', 60_000, 'NX');
      if (!ok) return null;
    }
    const authors = authorIds ?? [...entry.editorsSinceSnapshot];
    entry.changedSinceSnapshot = false;
    entry.editorsSinceSnapshot.clear();
    return this.opts.db.pageVersion.create({
      data: {
        pageId: entry.pageId,
        yjsState: Buffer.from(Y.encodeStateAsUpdate(entry.doc)),
        kind,
        name: name ?? null,
        authorIds: authors,
      },
      select: { id: true },
    });
  }

  /**
   * Runs `fn` with the live doc for a page, loading it if needed (REST actions such as save version
   * and restore). A freshly loaded doc waits briefly for other instances to send newer state.
   */
  private async withDoc<T>(pageId: string, fn: (entry: DocEntry) => Promise<T>): Promise<T> {
    const { entry, fresh } = await this.acquire(pageId);
    try {
      if (fresh) await new Promise((r) => setTimeout(r, 250));
      return await fn(entry);
    } finally {
      if (entry.connections.size === 0) this.scheduleUnload(entry);
    }
  }

  /** "Save version": a manual snapshot of the latest state. */
  saveVersion(pageId: string, userId: string, name: string | null): Promise<{ id: string }> {
    return this.withDoc(pageId, async (entry) => {
      await this.persist(entry, true);
      const authors = new Set([...entry.editorsSinceSnapshot, userId]);
      const v = await this.snapshot(entry, 'manual', name, [...authors]);
      return v!;
    });
  }

  /**
   * Restore: computes the restore as a new Yjs change on the live doc (replace the content and meta
   * with the old version's), so connected users see it live and nothing in history is lost.
   * Then stores a 'restore' version whose content equals the old one.
   */
  restoreVersion(pageId: string, oldState: Uint8Array, userId: string, label: string): Promise<{ id: string }> {
    return this.withDoc(pageId, async (entry) => {
      const old = new Y.Doc();
      Y.applyUpdate(old, oldState);
      const oldContent = old.getXmlFragment(Y_CONTENT_FIELD);
      const oldMeta = old.getMap<string>(Y_META_MAP);
      const content = entry.doc.getXmlFragment(Y_CONTENT_FIELD);
      const meta = entry.doc.getMap<string>(Y_META_MAP);
      entry.doc.transact(() => {
        content.delete(0, content.length);
        // Clones are new, un-integrated copies of the old nodes (XmlHook is unused by Tiptap).
        const nodes = oldContent.toArray().filter((n): n is Y.XmlElement | Y.XmlText => !(n instanceof Y.XmlHook));
        content.insert(0, nodes.map((node) => node.clone()));
        for (const key of ['title', 'subject', 'pageDate']) {
          const value = oldMeta.get(key);
          if (value !== undefined && value !== meta.get(key)) meta.set(key, value);
        }
      }, RESTORE_ORIGIN);
      old.destroy();
      entry.lastEditor = userId;
      entry.dirty = true;
      await this.persist(entry, true);
      const v = await this.snapshot(entry, 'restore', label, [userId]);
      return v!;
    });
  }

  /** The latest state of a page: from memory if loaded here, otherwise null (caller uses the DB). */
  liveState(pageId: string): Uint8Array | null {
    const entry = this.docs.get(pageId);
    return entry ? Y.encodeStateAsUpdate(entry.doc) : null;
  }

  /* ---------------- access changes ---------------- */

  async onPermissionChanged(userId: string, groupId: string): Promise<void> {
    for (const entry of this.docs.values()) {
      if (entry.groupId !== groupId) continue;
      for (const conn of entry.connections) {
        if (conn.userId !== userId) continue;
        const role = await this.opts.lookupRole(userId, groupId);
        conn.send(encodeControl({ type: 'PERMISSION_CHANGED', role }));
        if (!role) conn.close(WS_CLOSE.FORBIDDEN, 'Access removed');
        else conn.role = role;
      }
    }
  }

  closePage(pageId: string): void {
    const entry = this.docs.get(pageId);
    if (!entry) return;
    for (const conn of entry.connections) {
      conn.send(encodeControl({ type: 'PAGE_DELETED' }));
      conn.close(WS_CLOSE.FORBIDDEN, 'Page deleted');
    }
  }

  closeGroup(groupId: string): void {
    for (const entry of this.docs.values()) if (entry.groupId === groupId) this.closePage(entry.pageId);
  }

  broadcastControl(pageId: string, message: ControlMessage): void {
    const entry = this.docs.get(pageId);
    if (!entry) return;
    const data = encodeControl(message);
    for (const conn of entry.connections) conn.send(data);
  }

  /* ---------------- shutdown and stats ---------------- */

  /** Graceful shutdown: stop applying messages, persist every dirty doc, then close with 1012. */
  async shutdown(): Promise<void> {
    this.closing = true;
    const entries = [...this.docs.values()];
    await Promise.all(
      entries.map(async (entry) => {
        clearInterval(entry.snapshotTimer);
        if (entry.persistTimer) clearTimeout(entry.persistTimer);
        if (entry.unloadTimer) clearTimeout(entry.unloadTimer);
        try {
          await this.persist(entry, true);
        } catch (err) {
          this.opts.log.error({ err, pageId: entry.pageId }, 'Persist on shutdown failed');
        }
        for (const conn of entry.connections) conn.close(WS_CLOSE.SERVICE_RESTART, 'Server restarting');
      }),
    );
    await Promise.all([...this.unloading.values()]);
  }

  stats(): { docs: number; connections: number } {
    let connections = 0;
    for (const entry of this.docs.values()) connections += entry.connections.size;
    return { docs: this.docs.size, connections };
  }

  onlineUserIds(): Set<string> {
    const ids = new Set<string>();
    for (const entry of this.docs.values()) for (const c of entry.connections) ids.add(c.userId);
    return ids;
  }
}

interface AwarenessChanges {
  added: number[];
  updated: number[];
  removed: number[];
}
