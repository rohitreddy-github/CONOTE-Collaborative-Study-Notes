import type { Redis } from 'ioredis';
import { LIMITS, type Role } from '@conote/shared';
import { randomToken } from '../lib/crypto';

/**
 * Short-lived, single-use tickets for opening WebSockets. The client gets one over authenticated
 * REST, then passes it in the WebSocket URL. This keeps long-lived JWTs out of URLs and logs.
 */
export interface SyncTicket {
  userId: string;
  pageId: string;
  role: Role;
}
export interface UserTicket {
  userId: string;
}

type Kind = 'sync' | 'user';

const key = (kind: Kind, ticket: string) => `ticket:${kind}:${ticket}`;

export async function issueTicket(redis: Redis, kind: 'sync', data: SyncTicket): Promise<string>;
export async function issueTicket(redis: Redis, kind: 'user', data: UserTicket): Promise<string>;
export async function issueTicket(redis: Redis, kind: Kind, data: SyncTicket | UserTicket): Promise<string> {
  const ticket = randomToken(32);
  await redis.set(key(kind, ticket), JSON.stringify(data), 'EX', LIMITS.syncTicketTtlSeconds);
  return ticket;
}

/** Atomically reads and deletes a ticket (GETDEL), so it can be used only once. */
export async function consumeTicket(redis: Redis, kind: 'sync', ticket: string): Promise<SyncTicket | null>;
export async function consumeTicket(redis: Redis, kind: 'user', ticket: string): Promise<UserTicket | null>;
export async function consumeTicket(
  redis: Redis,
  kind: Kind,
  ticket: string,
): Promise<SyncTicket | UserTicket | null> {
  if (!ticket || ticket.length > 100) return null;
  const raw = await redis.getdel(key(kind, ticket));
  return raw ? (JSON.parse(raw) as SyncTicket | UserTicket) : null;
}
