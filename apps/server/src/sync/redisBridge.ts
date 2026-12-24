import type { Redis } from 'ioredis';
import { fromBase64, toBase64, type UserEvent } from '@conote/shared';

/**
 * Connects server instances through Redis pub/sub (spec 7.5).
 *   doc:<pageId>          Yjs updates        { instanceId, update(base64) }
 *   aw:<pageId>           awareness updates  { instanceId, update(base64) }
 *   sync-request:<pageId> "send me your state" { instanceId }
 *   user:<userId>         user events (notifications, page list changes)
 *   control               cluster-wide events (permission changes, deletions, restores)
 * Messages an instance published itself are ignored on the doc/aw/sync-request channels.
 */

export type ClusterControl =
  | { type: 'permission-changed'; userId: string; groupId: string }
  | { type: 'group-deleted'; groupId: string }
  | { type: 'page-deleted'; pageId: string }
  | { type: 'version-restored'; pageId: string; versionId: string; by: string }
  | { type: 'comments-changed'; pageId: string };

export interface BridgeHandlers {
  onDocUpdate(pageId: string, update: Uint8Array): void;
  onAwarenessUpdate(pageId: string, update: Uint8Array): void;
  onSyncRequest(pageId: string): void;
  onControl(message: ClusterControl): void;
  onUserEvent(userId: string, event: UserEvent): void;
}

interface Envelope {
  instanceId: string;
  update?: string;
}

const CONTROL_CHANNEL = 'control';

export class RedisBridge {
  private handlers: BridgeHandlers | null = null;
  private readonly docRefs = new Map<string, number>();

  constructor(
    private readonly pub: Redis,
    private readonly sub: Redis,
    readonly instanceId: string,
  ) {
    this.sub.on('message', (channel: string, message: string) => this.dispatch(channel, message));
  }

  async start(handlers: BridgeHandlers): Promise<void> {
    this.handlers = handlers;
    await this.sub.subscribe(CONTROL_CHANNEL);
  }

  private dispatch(channel: string, message: string): void {
    const h = this.handlers;
    if (!h) return;
    try {
      if (channel === CONTROL_CHANNEL) return h.onControl(JSON.parse(message) as ClusterControl);
      const sep = channel.indexOf(':');
      const prefix = channel.slice(0, sep);
      const id = channel.slice(sep + 1);
      if (prefix === 'user') return h.onUserEvent(id, JSON.parse(message) as UserEvent);
      const env = JSON.parse(message) as Envelope;
      if (env.instanceId === this.instanceId) return; // our own message, already applied locally
      if (prefix === 'doc' && env.update) h.onDocUpdate(id, fromBase64(env.update));
      else if (prefix === 'aw' && env.update) h.onAwarenessUpdate(id, fromBase64(env.update));
      else if (prefix === 'sync-request') h.onSyncRequest(id);
    } catch {
      // Ignore malformed messages from the bus.
    }
  }

  async subscribeDoc(pageId: string): Promise<void> {
    await this.sub.subscribe(`doc:${pageId}`, `aw:${pageId}`, `sync-request:${pageId}`);
  }

  async unsubscribeDoc(pageId: string): Promise<void> {
    await this.sub.unsubscribe(`doc:${pageId}`, `aw:${pageId}`, `sync-request:${pageId}`);
  }

  publishUpdate(pageId: string, update: Uint8Array): void {
    this.publishBestEffort(`doc:${pageId}`, { instanceId: this.instanceId, update: toBase64(update) });
  }

  publishAwareness(pageId: string, update: Uint8Array): void {
    this.publishBestEffort(`aw:${pageId}`, { instanceId: this.instanceId, update: toBase64(update) });
  }

  requestSync(pageId: string): void {
    this.publishBestEffort(`sync-request:${pageId}`, { instanceId: this.instanceId });
  }

  /**
   * Fan-out publishes are fire-and-forget: a failure (Redis briefly down, or already closed during
   * shutdown) must not crash the process. The edit itself is not lost: it is in the sender's doc and
   * is saved to PostgreSQL; another instance picks it up the next time it saves that page (saves merge
   * the stored state in) or loads it again.
   */
  private publishBestEffort(channel: string, envelope: Envelope): void {
    this.pub.publish(channel, JSON.stringify(envelope)).catch(() => undefined);
  }

  async publishControl(message: ClusterControl): Promise<void> {
    await this.pub.publish(CONTROL_CHANNEL, JSON.stringify(message));
  }

  /** Reference-counted, because one user may have several sockets open. */
  async subscribeUser(userId: string): Promise<void> {
    const n = this.docRefs.get(userId) ?? 0;
    this.docRefs.set(userId, n + 1);
    if (n === 0) await this.sub.subscribe(`user:${userId}`);
  }

  async unsubscribeUser(userId: string): Promise<void> {
    const n = (this.docRefs.get(userId) ?? 1) - 1;
    if (n <= 0) {
      this.docRefs.delete(userId);
      await this.sub.unsubscribe(`user:${userId}`);
    } else this.docRefs.set(userId, n);
  }

  async publishUserEvent(userId: string, event: UserEvent): Promise<void> {
    await this.pub.publish(`user:${userId}`, JSON.stringify(event));
  }
}
