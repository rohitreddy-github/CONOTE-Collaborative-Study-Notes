import { randomUUID } from 'node:crypto';
import cookie from '@fastify/cookie';
import cors from '@fastify/cors';
import helmet from '@fastify/helmet';
import rateLimit from '@fastify/rate-limit';
import Fastify, { type FastifyError, type FastifyInstance } from 'fastify';
import type { Config } from './config';
import type { AppContext } from './context';
import { AccessTokens } from './auth/jwt';
import { prismaRefreshTokenStore } from './auth/refreshTokens';
import { startJobs } from './jobs/cleanup';
import { createDb } from './lib/db';
import { createMailer } from './lib/email';
import { HttpError } from './lib/errors';
import { loggerOptions } from './lib/logger';
import { createRedis } from './lib/redis';
import { createStorage } from './lib/storage';
import { Access, prismaMembershipLookup } from './permissions/requireRole';
import { registerRoutes } from './routes';
import { Notifier } from './services/notifications';
import { DocManager } from './sync/DocManager';
import { Presence } from './sync/presence';
import { RedisBridge, type ClusterControl } from './sync/redisBridge';
import { WsServer } from './sync/wsServer';

export interface ServerOptions {
  /** Override sync timings (tests use short ones). */
  timings?: { persistDebounceMs?: number; autoSnapshotMs?: number; unloadDelayMs?: number };
  runJobs?: boolean;
}

export interface ConoteServer {
  app: FastifyInstance;
  ctx: AppContext;
  listen(port?: number, host?: string): Promise<string>;
  /** Graceful shutdown: stop accepting, persist dirty docs, close sockets with 1012, close resources. */
  stop(): Promise<void>;
}

export async function createServer(config: Config, opts: ServerOptions = {}): Promise<ConoteServer> {
  const app = Fastify({
    logger: loggerOptions(config),
    trustProxy: true,
    bodyLimit: 1024 * 1024,
  });

  const db = createDb(config.DATABASE_URL);
  const redis = createRedis(config.REDIS_URL, 'cmd');
  const pub = createRedis(config.REDIS_URL, 'pub');
  const sub = createRedis(config.REDIS_URL, 'sub');
  const instanceId = config.INSTANCE_ID ?? randomUUID();
  const bridge = new RedisBridge(pub, sub, instanceId);
  const lookup = prismaMembershipLookup(db);
  const access = new Access(db, lookup);
  const mailer = createMailer(config, app.log);
  const docs = new DocManager({
    db,
    redis,
    bridge,
    log: app.log,
    lookupRole: async (userId, groupId) => (await lookup(userId, groupId)).role,
    timings: opts.timings,
  });
  const presence = new Presence(redis);
  const ws = new WsServer({ redis, docs, bridge, presence, log: app.log });

  const ctx: AppContext = {
    config,
    db,
    redis,
    bridge,
    docs,
    presence,
    storage: createStorage(config),
    mailer,
    access,
    tokens: new AccessTokens(config.JWT_SECRET),
    refreshStore: prismaRefreshTokenStore(db),
    notifier: new Notifier(db, bridge, mailer, config),
    log: app.log,
    instanceId,
  };

  const onControl = (msg: ClusterControl) => {
    switch (msg.type) {
      case 'permission-changed':
        return void docs.onPermissionChanged(msg.userId, msg.groupId);
      case 'group-deleted':
        return docs.closeGroup(msg.groupId);
      case 'page-deleted':
        return docs.closePage(msg.pageId);
      case 'version-restored':
        return docs.broadcastControl(msg.pageId, { type: 'VERSION_RESTORED', versionId: msg.versionId, by: msg.by });
      case 'comments-changed':
        return docs.broadcastControl(msg.pageId, { type: 'COMMENTS_CHANGED' });
    }
  };
  await bridge.start({
    onDocUpdate: (pageId, update) => docs.applyRemoteUpdate(pageId, update),
    onAwarenessUpdate: (pageId, update) => docs.applyRemoteAwareness(pageId, update),
    onSyncRequest: (pageId) => docs.answerSyncRequest(pageId),
    onControl,
    onUserEvent: (userId, event) => ws.deliverUserEvent(userId, event),
  });

  /* ---------- plugins ---------- */

  await app.register(helmet, {
    // Signed image URLs from the local storage driver are loaded by the web app's origin.
    crossOriginResourcePolicy: { policy: 'cross-origin' },
  });
  await app.register(cors, { origin: config.WEB_ORIGIN, credentials: true });
  await app.register(cookie);

  // Parse the access token (if any) for every request. Routes that need a user call userIdOf().
  app.decorateRequest('userId', null);
  app.decorateRequest('authError', null);
  app.addHook('onRequest', async (req) => {
    const header = req.headers.authorization;
    if (!header?.startsWith('Bearer ')) return;
    const result = await ctx.tokens.verify(header.slice(7));
    if (result.ok) req.userId = result.userId;
    else req.authError = result.reason;
  });

  await app.register(rateLimit, {
    global: true,
    max: config.API_RATE_LIMIT_MAX,
    timeWindow: '1 minute',
    redis,
    nameSpace: 'rl:',
    hook: 'preHandler',
    keyGenerator: (req) => req.userId ?? req.ip,
    errorResponseBuilder: () => new HttpError('RATE_LIMITED', 'Too many requests. Please slow down.'),
  });

  app.setErrorHandler((err: FastifyError | HttpError, req, reply) => {
    if (err instanceof HttpError) {
      return reply.status(err.statusCode).send({ error: { code: err.code, message: err.message } });
    }
    const status = err.statusCode ?? 500;
    if (status === 413) {
      return reply.status(413).send({ error: { code: 'PAYLOAD_TOO_LARGE', message: 'Request too large' } });
    }
    if (status >= 400 && status < 500) {
      return reply.status(status).send({ error: { code: 'VALIDATION_ERROR', message: err.message } });
    }
    req.log.error({ err }, 'Unhandled error');
    return reply.status(500).send({ error: { code: 'INTERNAL', message: 'Something went wrong' } });
  });
  app.setNotFoundHandler((_req, reply) =>
    reply.status(404).send({ error: { code: 'NOT_FOUND', message: 'Route not found' } }),
  );

  await app.register((api, _opts, done) => {
    registerRoutes(api, ctx);
    done();
  }, { prefix: '/api' });

  await app.ready();
  ws.attach(app.server);
  const stopJobs = opts.runJobs === false ? () => undefined : startJobs(ctx);

  let stopping: Promise<void> | null = null;
  const stop = () =>
    (stopping ??= (async () => {
      app.log.info('Shutting down: persisting documents…');
      stopJobs();
      ws.stopAccepting();
      await docs.shutdown();
      await ws.close();
      await app.close();
      await Promise.allSettled([sub.quit(), pub.quit(), redis.quit()]);
      await db.$disconnect();
    })());

  return {
    app,
    ctx,
    listen: (port = config.PORT, host = config.HOST) => app.listen({ port, host }),
    stop,
  };
}
