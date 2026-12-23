import {
  Awareness,
  applyAwarenessUpdate,
  encodeAwarenessUpdate,
  removeAwarenessStates,
} from 'y-protocols/awareness';
import * as Y from 'yjs';
import {
  WS_CLOSE,
  canEdit,
  encodeAwarenessUpdate as frameAwareness,
  encodeSyncStep1,
  encodeSyncStep2,
  encodeUpdate,
  parseMessage,
  type ControlMessage,
  type Role,
} from '@conote/shared';
import { backoffDelay } from './backoff';

/**
 * Our WebSocket provider for one page's Y.Doc (spec 7.7). It
 *  - fetches a fresh single-use ticket before every connection attempt,
 *  - runs the y-protocols handshake (send step 1, answer the server's step 1 with step 2),
 *  - streams local updates and awareness (cursors) to the server,
 *  - reconnects with exponential backoff, and immediately when the browser comes back online,
 *  - reports a connection status for the UI and forwards CONTROL messages.
 * Edits made while offline stay in the Y.Doc (and IndexedDB); the handshake on reconnect exchanges
 * exactly what each side is missing, so nothing is lost and there are no conflict dialogs.
 */

export type ConnectionStatus = 'connecting' | 'live' | 'offline' | 'forbidden' | 'deleted';

export interface ProviderState {
  status: ConnectionStatus;
  role: Role | null;
}

export interface SyncProviderOptions {
  pageId: string;
  /** Base WebSocket URL, e.g. wss://api.example.com */
  wsUrl: string;
  /** Gets a ticket from POST /api/sync-ticket. Throw { status } for HTTP errors. */
  getTicket(pageId: string): Promise<string>;
  onControl?(message: ControlMessage): void;
  WebSocketImpl?: typeof WebSocket;
}

type Listener = (state: ProviderState) => void;

export class SyncProvider {
  readonly awareness: Awareness;
  private ws: WebSocket | null = null;
  private state: ProviderState = { status: 'connecting', role: null };
  private listeners = new Set<Listener>();
  private attempt = 0;
  private retryTimer: ReturnType<typeof setTimeout> | null = null;
  private destroyed = false;
  private readonly WS: typeof WebSocket;

  constructor(
    readonly doc: Y.Doc,
    private readonly opts: SyncProviderOptions,
  ) {
    this.WS = opts.WebSocketImpl ?? WebSocket;
    this.awareness = new Awareness(doc);
    doc.on('update', this.onDocUpdate);
    this.awareness.on('update', this.onAwarenessUpdate);
    if (typeof window !== 'undefined') {
      window.addEventListener('online', this.onOnline);
      window.addEventListener('offline', this.onOffline);
    }
  }

  /* ---------- state for React ---------- */

  getState(): ProviderState {
    return this.state;
  }

  subscribe(listener: Listener): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  private setState(patch: Partial<ProviderState>): void {
    this.state = { ...this.state, ...patch };
    for (const l of this.listeners) l(this.state);
  }

  get canWrite(): boolean {
    return canEdit(this.state.role);
  }

  /* ---------- connection lifecycle ---------- */

  async connect(): Promise<void> {
    if (this.destroyed || this.ws) return;
    if (typeof navigator !== 'undefined' && navigator.onLine === false) {
      this.setState({ status: 'offline' });
      return; // the 'online' event reconnects
    }
    this.setState({ status: this.state.status === 'offline' ? 'offline' : 'connecting' });
    let ticket: string;
    try {
      ticket = await this.opts.getTicket(this.opts.pageId);
    } catch (err) {
      const status = (err as { status?: number }).status ?? 0;
      if (status === 403) return this.setState({ status: 'forbidden' });
      if (status === 404) return this.setState({ status: 'deleted' });
      this.setState({ status: status === 0 ? 'offline' : 'connecting' });
      return this.scheduleReconnect();
    }
    if (this.destroyed) return;

    const ws = new this.WS(`${this.opts.wsUrl}/sync?ticket=${encodeURIComponent(ticket)}`);
    ws.binaryType = 'arraybuffer';
    this.ws = ws;
    ws.onopen = () => {
      this.attempt = 0;
      ws.send(encodeSyncStep1(this.doc));
      if (this.awareness.getLocalState() !== null) {
        ws.send(frameAwareness(encodeAwarenessUpdate(this.awareness, [this.doc.clientID])));
      }
    };
    ws.onmessage = (event: MessageEvent) => this.onMessage(new Uint8Array(event.data as ArrayBuffer));
    ws.onclose = (event: CloseEvent) => this.onClose(ws, event.code);
    ws.onerror = () => undefined; // onclose follows
  }

  private onClose(ws: WebSocket, code: number): void {
    if (this.ws !== ws) return;
    this.ws = null;
    // Remote cursors are stale once we're disconnected.
    const others = [...this.awareness.getStates().keys()].filter((id) => id !== this.doc.clientID);
    removeAwarenessStates(this.awareness, others, this);
    if (this.destroyed) return;
    if (code === WS_CLOSE.FORBIDDEN) {
      if (this.state.status !== 'deleted') this.setState({ status: 'forbidden' });
      return;
    }
    const online = typeof navigator === 'undefined' || navigator.onLine !== false;
    this.setState({ status: online ? 'connecting' : 'offline' });
    if (!online) return;
    if (code === WS_CLOSE.SERVICE_RESTART) this.attempt = 0; // another instance is ready: retry soon
    this.scheduleReconnect();
  }

  private scheduleReconnect(): void {
    if (this.destroyed || this.retryTimer) return;
    const delay = backoffDelay(this.attempt++);
    this.retryTimer = setTimeout(() => {
      this.retryTimer = null;
      void this.connect();
    }, delay);
  }

  private readonly onOnline = () => {
    if (this.retryTimer) clearTimeout(this.retryTimer);
    this.retryTimer = null;
    this.attempt = 0;
    void this.connect();
  };

  private readonly onOffline = () => {
    this.setState({ status: 'offline' });
    this.ws?.close();
  };

  /* ---------- messages ---------- */

  private send(data: Uint8Array): void {
    if (this.ws?.readyState === this.WS.OPEN) this.ws.send(data);
  }

  private onMessage(data: Uint8Array): void {
    const msg = parseMessage(data);
    switch (msg.kind) {
      case 'sync-step1':
        // Answer with what the server is missing (e.g. offline edits). Viewers have nothing to send.
        if (this.canWrite) this.send(encodeSyncStep2(this.doc, msg.stateVector));
        return;
      case 'sync-step2':
        Y.applyUpdate(this.doc, msg.update, this);
        this.setState({ status: 'live' });
        return;
      case 'sync-update':
        Y.applyUpdate(this.doc, msg.update, this);
        return;
      case 'awareness':
        applyAwarenessUpdate(this.awareness, msg.update, this);
        return;
      case 'control':
        return this.onControl(msg.message);
      case 'invalid':
        return;
    }
  }

  private onControl(message: ControlMessage): void {
    switch (message.type) {
      case 'HELLO':
        this.setState({ role: message.role });
        break;
      case 'PERMISSION_CHANGED':
        if (message.role) this.setState({ role: message.role });
        else this.setState({ role: null, status: 'forbidden' });
        break;
      case 'PAGE_DELETED':
        this.setState({ status: 'deleted' });
        break;
      case 'ERROR':
        if (message.error === 'READ_ONLY') this.setState({ role: 'viewer' });
        break;
    }
    this.opts.onControl?.(message);
  }

  private readonly onDocUpdate = (update: Uint8Array, origin: unknown) => {
    // Remote changes (origin === this) are not echoed back. Offline edits wait for the next handshake.
    if (origin !== this && this.canWrite) this.send(encodeUpdate(update));
  };

  private readonly onAwarenessUpdate = (
    { added, updated, removed }: { added: number[]; updated: number[]; removed: number[] },
    origin: unknown,
  ) => {
    if (origin === this) return;
    const changed = [...added, ...updated, ...removed];
    this.send(frameAwareness(encodeAwarenessUpdate(this.awareness, changed)));
  };

  /* ---------- teardown ---------- */

  destroy(): void {
    if (this.destroyed) return;
    // Tell the others our cursor is gone before closing.
    removeAwarenessStates(this.awareness, [this.doc.clientID], 'local');
    this.destroyed = true;
    if (this.retryTimer) clearTimeout(this.retryTimer);
    this.doc.off('update', this.onDocUpdate);
    this.awareness.off('update', this.onAwarenessUpdate);
    if (typeof window !== 'undefined') {
      window.removeEventListener('online', this.onOnline);
      window.removeEventListener('offline', this.onOffline);
    }
    this.ws?.close(1000, 'Closed');
    this.ws = null;
    this.awareness.destroy();
    this.listeners.clear();
  }
}
