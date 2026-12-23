import { Redis } from 'ioredis';

/** Creates a Redis connection. Pub/sub needs its own dedicated connection, so we create several. */
export function createRedis(url: string, name: string): Redis {
  const redis = new Redis(url, {
    connectionName: `conote-${name}`,
    maxRetriesPerRequest: 3,
    // Upstash and other hosted Redis use TLS via rediss:// — ioredis handles that from the URL.
  });
  return redis;
}
