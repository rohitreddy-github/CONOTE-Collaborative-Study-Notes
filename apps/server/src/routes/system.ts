import type { FastifyInstance } from 'fastify';
import { syncTicketRequestSchema, ticketResponseSchema } from '@conote/shared';
import type { AppContext } from '../context';
import { out, parse, requireAuth, userIdOf } from '../http';
import { issueTicket } from '../sync/tickets';

export function systemRoutes(api: FastifyInstance, ctx: AppContext): void {
  /** A single-use, 30-second ticket for opening the page's sync WebSocket. The role is decided here. */
  api.post('/sync-ticket', { preHandler: requireAuth }, async (req) => {
    const userId = userIdOf(req);
    const { pageId } = parse(syncTicketRequestSchema, req.body);
    const { role } = await ctx.access.page(userId, pageId, 'viewer');
    const ticket = await issueTicket(ctx.redis, 'sync', { userId, pageId, role });
    return out(ticketResponseSchema, { ticket, role });
  });

  api.post('/user-ticket', { preHandler: requireAuth }, async (req) => {
    const ticket = await issueTicket(ctx.redis, 'user', { userId: userIdOf(req) });
    return out(ticketResponseSchema, { ticket });
  });

  api.get('/health', { config: { rateLimit: false } }, async (_req, reply) => {
    const [db, redis] = await Promise.all([
      ctx.db.$queryRaw`SELECT 1`.then(() => true, () => false),
      ctx.redis.ping().then((r) => r === 'PONG', () => false),
    ]);
    const ok = db && redis;
    return reply.status(ok ? 200 : 503).send({ ok, db, redis, instanceId: ctx.instanceId });
  });

  if (ctx.config.ENABLE_DEBUG_METRICS === '1') {
    api.get('/debug/metrics', { config: { rateLimit: false } }, async () => ({
      instanceId: ctx.instanceId,
      memory: process.memoryUsage(),
      cpu: process.cpuUsage(),
      uptimeSeconds: process.uptime(),
      ...ctx.docs.stats(),
    }));
  }
}
