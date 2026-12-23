import type { FastifyInstance } from 'fastify';
import { notificationListSchema } from '@conote/shared';
import type { AppContext } from '../context';
import { out, requireAuth, userIdOf, type IdParams } from '../http';
import { notFound } from '../lib/errors';
import { notificationDto } from '../services/notifications';

export function notificationRoutes(api: FastifyInstance, ctx: AppContext): void {
  const { db } = ctx;
  const opts = { preHandler: requireAuth };

  api.get('/notifications', opts, async (req) => {
    const userId = userIdOf(req);
    const [items, unreadCount] = await Promise.all([
      db.notification.findMany({ where: { userId }, orderBy: { createdAt: 'desc' }, take: 50 }),
      db.notification.count({ where: { userId, readAt: null } }),
    ]);
    return out(notificationListSchema, { items: items.map(notificationDto), unreadCount });
  });

  api.post<{ Params: IdParams }>('/notifications/:id/read', opts, async (req, reply) => {
    const res = await db.notification.updateMany({
      where: { id: req.params.id, userId: userIdOf(req), readAt: null },
      data: { readAt: new Date() },
    });
    if (res.count === 0) {
      const exists = await db.notification.findFirst({ where: { id: req.params.id, userId: userIdOf(req) } });
      if (!exists) throw notFound('Notification');
    }
    return reply.status(204).send();
  });

  api.post('/notifications/read-all', opts, async (req, reply) => {
    await db.notification.updateMany({ where: { userId: userIdOf(req), readAt: null }, data: { readAt: new Date() } });
    return reply.status(204).send();
  });
}
