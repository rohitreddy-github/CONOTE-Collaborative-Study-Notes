import { Awareness, applyAwarenessUpdate, encodeAwarenessUpdate } from 'y-protocols/awareness';
import WebSocket from 'ws';
import * as Y from 'yjs';
import {
  canEdit,
  encodeAwarenessUpdate as frameAwareness,
  encodeSyncStep1,
  encodeSyncStep2,
  encodeUpdate,
  parseMessage,
  type ControlMessage,
  type Role,
} from '@conote/shared';

/**
 * A browser-less sync client for integration and load tests. It speaks the same protocol as the
 * web app's SyncProvider: send step 1 on open, answer the server's step 1 with step 2, then exchange
 * live updates and awareness.
 */
export class HeadlessClient {
  readonly doc: Y.Doc;
  readonly awareness: Awareness;
  readonly controls: ControlMessage[] = [];
  role: Role | null = null;
  synced = false;
  closeCode: number | null = null;
  /** Hook for the load test: called for every remote update received. */
  onRemoteUpdate: ((update: Uint8Array) => void) | null = null;
  private ws: WebSocket;

  private constructor(url: string, doc?: Y.Doc) {
    this.doc = doc ?? new Y.Doc();
    this.awareness = new Awareness(this.doc);
    this.ws = new WebSocket(url);
    this.ws.binaryType = 'nodebuffer';
    this.ws.on('message', (data: Buffer) => this.onMessage(new Uint8Array(data)));
    this.ws.on('close', (code) => (this.closeCode = code));
    this.ws.on('error', () => undefined);
    this.doc.on('update', (update: Uint8Array, origin: unknown) => {
      if (origin !== this && canEdit(this.role)) this.send(encodeUpdate(update));
    });
    this.awareness.on('update', ({ added, updated, removed }: Record<string, number[]>, origin: unknown) => {
      if (origin === this) return;
      const changed = [...added!, ...updated!, ...removed!];
      this.send(frameAwareness(encodeAwarenessUpdate(this.awareness, changed)));
    });
  }

  /** Opens a connection and resolves once it is open (or closed, e.g. rejected with 4401). */
  static open(wsBase: string, ticket: string, doc?: Y.Doc): Promise<HeadlessClient> {
    const client = new HeadlessClient(`${wsBase}/sync?ticket=${encodeURIComponent(ticket)}`, doc);
    return new Promise((resolve) => {
      client.ws.once('open', () => {
        client.send(encodeSyncStep1(client.doc));
        resolve(client);
      });
      client.ws.once('close', () => resolve(client));
    });
  }

  /** Opens and waits until the initial sync finished. */
  static async connect(wsBase: string, ticket: string, doc?: Y.Doc): Promise<HeadlessClient> {
    const client = await HeadlessClient.open(wsBase, ticket, doc);
    await client.waitFor(() => client.synced, 5000, 'initial sync');
    return client;
  }

  private onMessage(data: Uint8Array): void {
    const msg = parseMessage(data);
    switch (msg.kind) {
      case 'sync-step1':
        // A viewer has nothing the server may accept, so it doesn't answer with its own updates.
        this.send(canEdit(this.role) ? encodeSyncStep2(this.doc, msg.stateVector) : encodeSyncStep2(new Y.Doc(), msg.stateVector));
        return;
      case 'sync-step2':
        Y.applyUpdate(this.doc, msg.update, this);
        this.synced = true;
        return;
      case 'sync-update':
        Y.applyUpdate(this.doc, msg.update, this);
        this.onRemoteUpdate?.(msg.update);
        return;
      case 'awareness':
        applyAwarenessUpdate(this.awareness, msg.update, this);
        return;
      case 'control':
        if (msg.message.type === 'HELLO') this.role = msg.message.role;
        this.controls.push(msg.message);
    }
  }

  /** Sends raw bytes: used by the "malicious client" tests. */
  send(data: Uint8Array): void {
    if (this.ws.readyState === WebSocket.OPEN) this.ws.send(data);
  }

  get isOpen(): boolean {
    return this.ws.readyState === WebSocket.OPEN;
  }

  text(field = 'content'): string {
    return this.doc.getXmlFragment(field).toString();
  }

  async waitFor(predicate: () => boolean, timeoutMs = 5000, what = 'condition'): Promise<void> {
    const start = Date.now();
    while (!predicate()) {
      if (Date.now() - start > timeoutMs) throw new Error(`Timed out waiting for ${what}`);
      await new Promise((r) => setTimeout(r, 20));
    }
  }

  close(): Promise<void> {
    if (this.ws.readyState === WebSocket.CLOSED) return Promise.resolve();
    return new Promise((resolve) => {
      this.ws.once('close', () => resolve());
      this.ws.close();
    });
  }
}

/** Appends a paragraph with `text` to the doc, the way Tiptap would store it. */
export function typeParagraph(doc: Y.Doc, text: string): void {
  const p = new Y.XmlElement('paragraph');
  p.insert(0, [new Y.XmlText(text)]);
  const frag = doc.getXmlFragment('content');
  frag.insert(frag.length, [p]);
}
