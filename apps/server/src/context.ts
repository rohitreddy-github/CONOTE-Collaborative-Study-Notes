import type { FastifyBaseLogger } from 'fastify';
import type { Redis } from 'ioredis';
import type { Config } from './config';
import type { AccessTokens } from './auth/jwt';
import type { RefreshTokenStore } from './auth/refreshTokens';
import type { Db } from './lib/db';
import type { Mailer } from './lib/email';
import type { Storage } from './lib/storage';
import type { Access } from './permissions/requireRole';
import type { Notifier } from './services/notifications';
import type { DocManager } from './sync/DocManager';
import type { Presence } from './sync/presence';
import type { RedisBridge } from './sync/redisBridge';

/** Everything a route needs, created once per server instance in app.ts. */
export interface AppContext {
  config: Config;
  db: Db;
  redis: Redis;
  bridge: RedisBridge;
  docs: DocManager;
  presence: Presence;
  storage: Storage;
  mailer: Mailer;
  access: Access;
  tokens: AccessTokens;
  refreshStore: RefreshTokenStore;
  notifier: Notifier;
  log: FastifyBaseLogger;
  instanceId: string;
}
