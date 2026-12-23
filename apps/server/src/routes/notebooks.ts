import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { createNotebookSchema, notebookSchema, reorderNotebooksSchema, updateNotebookSchema } from '@conote/shared';
import type { AppContext } from '../context';
import { out, parse, requireAuth, userIdOf, type IdParams } from '../http';
import { badRequest, notFound } from '../lib/errors';

type NotebookParams = { id: string; nid: string };

export function notebookRoutes(api: FastifyInstance, ctx: AppContext): void {
  const { db, access } = ctx;
  const opts = { preHandler: requireAuth };

  const list = async (groupId: string) => {
    const notebooks = await db.notebook.findMany({
      where: { groupId, deletedAt: null },
      orderBy: [{ position: 'asc' }, { createdAt: 'asc' }],
      include: { _count: { select: { pages: { where: { deletedAt: null } } } } },
    });
    return notebooks.map((n) => ({
      id: n.id,
      groupId: n.groupId,
      name: n.name,
      position: n.position,
      pageCount: n._count.pages,
      createdAt: n.createdAt.toISOString(),
    }));
  };

  const findInGroup = async (groupId: string, nid: string) => {
    const nb = await db.notebook.findFirst({ where: { id: nid, groupId, deletedAt: null } });
    if (!nb) throw notFound('Notebook');
    return nb;
  };

  api.get<{ Params: IdParams }>('/groups/:id/notebooks', opts, async (req) => {
    await access.requireRole(userIdOf(req), req.params.id, 'viewer');
    return out(z.array(notebookSchema), await list(req.params.id));
  });

  api.post<{ Params: IdParams }>('/groups/:id/notebooks', opts, async (req, reply) => {
    await access.requireRole(userIdOf(req), req.params.id, 'editor');
    const { name } = parse(createNotebookSchema, req.body);
    const last = await db.notebook.aggregate({ where: { groupId: req.params.id }, _max: { position: true } });
    const nb = await db.notebook.create({
      data: { groupId: req.params.id, name, position: (last._max.position ?? -1) + 1 },
    });
    await ctx.notifier.pagesChanged(req.params.id);
    return reply.status(201).send(
      out(notebookSchema, { ...nb, pageCount: 0, createdAt: nb.createdAt.toISOString() }),
    );
  });

  api.patch<{ Params: NotebookParams }>('/groups/:id/notebooks/:nid', opts, async (req) => {
    await access.requireRole(userIdOf(req), req.params.id, 'editor');
    const { name } = parse(updateNotebookSchema, req.body);
    await findInGroup(req.params.id, req.params.nid);
    await db.notebook.update({ where: { id: req.params.nid }, data: { name } });
    await ctx.notifier.pagesChanged(req.params.id);
    const nb = (await list(req.params.id)).find((n) => n.id === req.params.nid);
    return out(notebookSchema, nb!);
  });

  /** Deleting a notebook moves its pages to the trash too. */
  api.delete<{ Params: NotebookParams }>('/groups/:id/notebooks/:nid', opts, async (req, reply) => {
    await access.requireRole(userIdOf(req), req.params.id, 'editor');
    await findInGroup(req.params.id, req.params.nid);
    const now = new Date();
    const pages = await db.page.findMany({ where: { notebookId: req.params.nid, deletedAt: null }, select: { id: true } });
    await db.$transaction([
      db.notebook.update({ where: { id: req.params.nid }, data: { deletedAt: now } }),
      db.page.updateMany({ where: { notebookId: req.params.nid, deletedAt: null }, data: { deletedAt: now } }),
    ]);
    await Promise.all(pages.map((p) => ctx.bridge.publishControl({ type: 'page-deleted', pageId: p.id })));
    await ctx.notifier.pagesChanged(req.params.id);
    return reply.status(204).send();
  });

  api.post<{ Params: IdParams }>('/groups/:id/notebooks/reorder', opts, async (req) => {
    await access.requireRole(userIdOf(req), req.params.id, 'editor');
    const { ids } = parse(reorderNotebooksSchema, req.body);
    const existing = await db.notebook.findMany({ where: { groupId: req.params.id, deletedAt: null }, select: { id: true } });
    const known = new Set(existing.map((n) => n.id));
    if (ids.some((id) => !known.has(id))) throw badRequest('Unknown notebook in the new order');
    await db.$transaction(ids.map((id, position) => db.notebook.update({ where: { id }, data: { position } })));
    await ctx.notifier.pagesChanged(req.params.id);
    return out(z.array(notebookSchema), await list(req.params.id));
  });
}
