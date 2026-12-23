import { randomUUID } from 'node:crypto';
import type { IncomingMessage, Server } from 'node:http';
import type { Duplex } from 'node:stream';
import type { FastifyBaseLogger } from 'fastify';
import type { Redis } from 'ioredis';
import { WebSocket, WebSocketServer, type RawData } from 'ws';
import { LIMITS, TIMINGS, WS_CLOSE, type UserEvent } from '@conote/shared';
import { PageUnavailableError, type DocManager, type SyncConnection } from './DocManager';
import type { Presence } from './presence';
import { ConnectionRateLimiter } from './rateLimiter';
import type { RedisBridge } from './redisBridge';
import { consumeTicket } from './tickets';

export interface WsDeps {
  redis: Redis;
  docs: DocManager;
  bridge: RedisBridge;
  presence: Presence;
  log: FastifyBaseLogger;
  heartbeatMs?: number;
}

interface Tracked {
  ws: WebSocket;
  missedPongs: number;
  userId: string;
}

/**
 * WebSocket endpoints on the same HTTP server as the REST API:
 *   /sync?ticket=…         one page's Yjs sync + awareness (DocManager)
 *   /user-events?ticket=…  live notifications and "page list changed" events for one user
 */
export class WsServer {
  private readonly wss = new WebSocketServer({ noServer: true, maxPayload: LIMITS.wsMaxMessageBytes });
  private readonly sockets = new Set<Tracked>();
  private readonly userSockets = new Map<string, Set<WebSocket>>();
  private heartbeat: NodeJS.Timeout | null = null;
  private presenceTimer: NodeJS.Timeout | null = null;
  private closing = false;

  constructor(private readonly deps: WsDeps) {}

  attach(server: Server): void {
    server.on('upgrade', (req: IncomingMessage, socket: Duplex, head: Buffer) => {
      const url = new URL(req.url ?? '/', 'http://localhost');
      if (this.closing || (url.pathname !== '/sync' && url.pathname !== '/user-events')) {
        socket.write('HTTP/1.1 503 Service Unavailable\r\n\r\n');
        socket.destroy();
        return;
      }
      this.wss.handleUpgrade(req, socket, head, (ws) => {
        const ticket = url.searchParams.get('ticket') ?? '';
        if (url.pathname === '/sync') void this.handleSync(ws, ticket);
        else void this.handleUserEvents(ws, ticket);
      });
    });

    // Heartbeat: ping every 25 s; a client that misses two pongs in a row is dropped.
    this.heartbeat = setInterval(() => {
      for (const t of this.sockets) {
        if (t.missedPongs >= 2) {
          t.ws.terminate();
          continue;
        }
        t.missedPongs++;
        t.ws.ping();
      }
    }, this.deps.heartbeatMs ?? TIMINGS.heartbeatMs);
    this.heartbeat.unref();

    this.presenceTimer = setInterval(() => void this.touchPresence(), 20_000);
    this.presenceTimer.unref();
  }

  private track(ws: WebSocket, userId: string): Tracked {
    const t: Tracked = { ws, missedPongs: 0, userId };
    this.sockets.add(t);
    ws.on('pong', () => (t.missedPongs = 0));
    ws.on('close', () => this.sockets.delete(t));
    return t;
  }

  private async touchPresence(): Promise<void> {
    const ids = new Set<string>();
    for (const t of this.sockets) ids.add(t.userId);
    await this.deps.presence.touch(ids).catch(() => undefined);
  }

  private async handleSync(ws: WebSocket, ticketValue: string): Promise<void> {
    ws.binaryType = 'nodebuffer';
    // Messages can arrive while we're still checking the ticket and loading the doc: queue them.
    const queue: Uint8Array[] = [];
    let conn: SyncConnection | null = null;
    ws.on('message', (data: RawData) => {
      const bytes = toBytes(data);
      if (conn) this.deps.docs.handleMessage(conn, bytes);
      else queue.push(bytes);
    });
    ws.on('error', () => undefined);

    const ticket = await consumeTicket(this.deps.redis, 'sync', ticketValue).catch(() => null);
    if (!ticket) return ws.close(WS_CLOSE.UNAUTHORIZED, 'Invalid or expired ticket');

    const candidate: SyncConnection = {
      id: randomUUID(),
      userId: ticket.userId,
      pageId: ticket.pageId,
      role: ticket.role,
      awarenessClients: new Set(),
      limiter: new ConnectionRateLimiter(LIMITS.wsUpdatesPerSecond, LIMITS.wsRateLimitedDisconnectMs),
      lastNoticeAt: 0,
      send: (data) => {
        if (ws.readyState === WebSocket.OPEN) ws.send(data);
      },
      close: (code, reason) => ws.close(code, reason),
    };
    ws.on('close', () => this.deps.docs.disconnect(candidate));
    if (ws.readyState !== WebSocket.OPEN) return;
    try {
      await this.deps.docs.connect(candidate);
    } catch (err) {
      if (err instanceof PageUnavailableError) return ws.close(WS_CLOSE.FORBIDDEN, 'Page not available');
      this.deps.log.error({ err }, 'Sync connect failed');
      return ws.close(1011, 'Internal error');
    }
    if (ws.readyState !== WebSocket.OPEN) return this.deps.docs.disconnect(candidate);
    conn = candidate;
    this.track(ws, ticket.userId);
    void this.deps.presence.touch([ticket.userId]).catch(() => undefined);
    for (const bytes of queue.splice(0)) this.deps.docs.handleMessage(conn, bytes);
  }

  private async handleUserEvents(ws: WebSocket, ticketValue: string): Promise<void> {
    ws.on('error', () => undefined);
    const ticket = await consumeTicket(this.deps.redis, 'user', ticketValue).catch(() => null);
    if (!ticket) return ws.close(WS_CLOSE.UNAUTHORIZED, 'Invalid or expired ticket');
    if (ws.readyState !== WebSocket.OPEN) return;
    const { userId } = ticket;
    let set = this.userSockets.get(userId);
    if (!set) this.userSockets.set(userId, (set = new Set()));
    set.add(ws);
    this.track(ws, userId);
    void this.deps.presence.touch([userId]).catch(() => undefined);
    await this.deps.bridge.subscribeUser(userId);
    ws.on('close', () => {
      set.delete(ws);
      if (!set.size) this.userSockets.delete(userId);
      void this.deps.bridge.unsubscribeUser(userId).catch(() => undefined);
    });
  }

  /** Delivers an event (arriving from Redis channel user:<id>) to this instance's sockets for that user. */
  deliverUserEvent(userId: string, event: UserEvent): void {
    const set = this.userSockets.get(userId);
    if (!set) return;
    const data = JSON.stringify(event);
    for (const ws of set) if (ws.readyState === WebSocket.OPEN) ws.send(data);
  }

  connectedUserIds(): Set<string> {
    const ids = new Set<string>();
    for (const t of this.sockets) ids.add(t.userId);
    return ids;
  }

  /** Stop accepting new sockets (DocManager closes the sync sockets after persisting). */
  stopAccepting(): void {
    this.closing = true;
  }

  async close(): Promise<void> {
    this.closing = true;
    if (this.heartbeat) clearInterval(this.heartbeat);
    if (this.presenceTimer) clearInterval(this.presenceTimer);
    for (const t of this.sockets) t.ws.close(WS_CLOSE.SERVICE_RESTART, 'Server restarting');
    for (const ws of this.wss.clients) ws.close(WS_CLOSE.SERVICE_RESTART, 'Server restarting');
    await new Promise<void>((resolve) => this.wss.close(() => resolve()));
  }
}

function toBytes(data: RawData): Uint8Array {
  if (Array.isArray(data)) return new Uint8Array(Buffer.concat(data));
  if (data instanceof ArrayBuffer) return new Uint8Array(data);
  return new Uint8Array(data.buffer, data.byteOffset, data.byteLength);
}
