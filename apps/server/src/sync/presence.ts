import type { Redis } from 'ioredis';

const KEY = 'presence';
const ONLINE_WINDOW_MS = 60_000;

/**
 * "Online now" tracking shared by all instances: a Redis sorted set of userId → last-seen time.
 * Each instance touches the users it has sockets for every 20 seconds.
 */
export class Presence {
  constructor(private readonly redis: Redis) {}

  async touch(userIds: Iterable<string>): Promise<void> {
    const now = Date.now();
    const args: (string | number)[] = [];
    for (const id of userIds) args.push(now, id);
    if (args.length) await this.redis.zadd(KEY, ...args);
  }

  async online(userIds: string[]): Promise<Set<string>> {
    if (!userIds.length) return new Set();
    const scores = await this.redis.zmscore(KEY, ...userIds);
    const cutoff = Date.now() - ONLINE_WINDOW_MS;
    return new Set(userIds.filter((_, i) => Number(scores[i] ?? 0) > cutoff));
  }

  async prune(): Promise<void> {
    await this.redis.zremrangebyscore(KEY, 0, Date.now() - ONLINE_WINDOW_MS * 5);
  }
}
