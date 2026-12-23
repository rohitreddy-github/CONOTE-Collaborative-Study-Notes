import type { FastifyInstance } from 'fastify';
import type { Prisma } from '@prisma/client';
import * as Y from 'yjs';
import { z } from 'zod';
import {
  TEMPLATE_TITLES,
  createPageSchema,
  listPagesQuerySchema,
  movePageSchema,
  pageDetailSchema,
  pageSummarySchema,
  publicLinkSchema,
  publicPageSchema,
  recentPageSchema,
  switcherItemSchema,
  templateContent,
  toBase64,
  updatePageSchema,
  type NoteFont,
  type PaperStyle,
  type SwitcherItem,
} from '@conote/shared';
import type { AppContext } from '../context';
import { out, parse, requireAuth, userIdOf, type IdParams } from '../http';
import { randomToken } from '../lib/crypto';
import { badRequest, notFound } from '../lib/errors';
import { pageSummary, pageSummarySelect } from '../services/mappers';
import { dateToDay, writeInitialState } from '../sync/persistence';
import { wordCount } from '../sync/textExtract';
import { createPageState, docFromState, readMeta, setMeta } from '../sync/ydoc';

export function pageRoutes(api: FastifyInstance, ctx: AppContext): void {
  const { db, access, config } = ctx;
  const opts = { preHandler: requireAuth };

  /** The newest state of a page: the live doc if loaded on this instance, else the database. */
  const currentState = async (pageId: string): Promise<Uint8Array> => {
    const live = ctx.docs.liveState(pageId);
    if (live) return live;
    const row = await db.page.findUniqueOrThrow({ where: { id: pageId }, select: { yjsState: true } });
    return row.yjsState ? new Uint8Array(row.yjsState) : new Uint8Array();
  };

  api.get<{ Params: IdParams }>('/notebooks/:id/pages', opts, async (req) => {
    const { notebook } = await access.notebook(userIdOf(req), req.params.id, 'viewer');
    const query = parse(listPagesQuerySchema, req.query);
    const orderBy: Prisma.PageOrderByWithRelationInput[] = [{ pinned: 'desc' }];
    if (query.sort === 'title') orderBy.push({ title: 'asc' });
    else if (query.sort === 'date') orderBy.push({ pageDate: { sort: 'desc', nulls: 'last' } });
    orderBy.push({ updatedAt: 'desc' });
    const pages = await db.page.findMany({
      where: { notebookId: notebook.id, deletedAt: null, ...(query.tag ? { tags: { has: query.tag } } : {}) },
      orderBy,
      select: pageSummarySelect,
    });
    return out(z.array(pageSummarySchema), pages.map(pageSummary));
  });

  api.post<{ Params: IdParams }>('/notebooks/:id/pages', opts, async (req, reply) => {
    const userId = userIdOf(req);
    const { notebook } = await access.notebook(userId, req.params.id, 'editor');
    const input = parse(createPageSchema, req.body);
    const user = await db.user.findUniqueOrThrow({ where: { id: userId } });
    const title = input.title || TEMPLATE_TITLES[input.template];
    const today = new Date().toISOString().slice(0, 10);
    const page = await db.page.create({
      data: {
        groupId: notebook.groupId,
        notebookId: notebook.id,
        title,
        paperStyle: user.defaultPaper,
        font: user.noteFont,
        createdBy: userId,
        lastEditedBy: userId,
      },
    });
    const state = createPageState({ title, subject: '', pageDate: today }, templateContent(input.template));
    await writeInitialState(db, page.id, state, userId);
    await ctx.notifier.pagesChanged(notebook.groupId);
    const row = await db.page.findUniqueOrThrow({ where: { id: page.id }, select: pageSummarySelect });
    return reply.status(201).send(out(pageSummarySchema, pageSummary(row)));
  });

  api.get<{ Params: IdParams }>('/pages/:id', opts, async (req) => {
    const userId = userIdOf(req);
    const { role } = await access.page(userId, req.params.id, 'viewer');
    const page = await db.page.findUniqueOrThrow({
      where: { id: req.params.id },
      select: {
        ...pageSummarySelect,
        publicToken: true,
        pageText: true,
        group: { select: { name: true } },
        notebook: { select: { name: true } },
      },
    });
    await db.pageView.upsert({
      where: { userId_pageId: { userId, pageId: page.id } },
      create: { userId, pageId: page.id },
      update: { lastOpenedAt: new Date() },
    });
    return out(pageDetailSchema, {
      ...pageSummary(page),
      groupName: page.group.name,
      notebookName: page.notebook.name,
      myRole: role,
      publicToken: page.publicToken,
      wordCount: wordCount(page.pageText),
    });
  });

  api.patch<{ Params: IdParams }>('/pages/:id', opts, async (req) => {
    await access.page(userIdOf(req), req.params.id, 'editor');
    const input = parse(updatePageSchema, req.body);
    const row = await db.page.update({
      where: { id: req.params.id },
      data: { ...input, ...(input.tags ? { tags: [...new Set(input.tags)] } : {}) },
      select: pageSummarySelect,
    });
    await ctx.notifier.pagesChanged(row.groupId);
    return out(pageSummarySchema, pageSummary(row));
  });

  api.post<{ Params: IdParams }>('/pages/:id/duplicate', opts, async (req, reply) => {
    const userId = userIdOf(req);
    const { page } = await access.page(userId, req.params.id, 'editor');
    const source = await db.page.findUniqueOrThrow({ where: { id: page.id } });
    const doc = docFromState(await currentState(page.id));
    const title = `${readMeta(doc).title ?? source.title} (copy)`.slice(0, 200);
    setMeta(doc, { title });
    const copy = await db.page.create({
      data: {
        groupId: source.groupId,
        notebookId: source.notebookId,
        title,
        subject: source.subject,
        tags: source.tags,
        paperStyle: source.paperStyle,
        font: source.font,
        createdBy: userId,
        lastEditedBy: userId,
      },
    });
    await writeInitialState(db, copy.id, Y.encodeStateAsUpdate(doc), userId);
    doc.destroy();
    await ctx.notifier.pagesChanged(source.groupId);
    const row = await db.page.findUniqueOrThrow({ where: { id: copy.id }, select: pageSummarySelect });
    return reply.status(201).send(out(pageSummarySchema, pageSummary(row)));
  });

  api.post<{ Params: IdParams }>('/pages/:id/move', opts, async (req) => {
    const userId = userIdOf(req);
    const { page } = await access.page(userId, req.params.id, 'editor');
    const { notebookId } = parse(movePageSchema, req.body);
    const target = await db.notebook.findFirst({ where: { id: notebookId, deletedAt: null } });
    if (!target || target.groupId !== page.groupId) throw badRequest('Pick a notebook in the same group');
    const row = await db.page.update({ where: { id: page.id }, data: { notebookId }, select: pageSummarySelect });
    await ctx.notifier.pagesChanged(page.groupId);
    return out(pageSummarySchema, pageSummary(row));
  });

  api.delete<{ Params: IdParams }>('/pages/:id', opts, async (req, reply) => {
    const { page } = await access.page(userIdOf(req), req.params.id, 'editor');
    await db.page.update({ where: { id: page.id }, data: { deletedAt: new Date() } });
    await ctx.bridge.publishControl({ type: 'page-deleted', pageId: page.id });
    await ctx.notifier.pagesChanged(page.groupId);
    return reply.status(204).send();
  });

  api.post<{ Params: IdParams }>('/pages/:id/restore', opts, async (req) => {
    const { page } = await access.page(userIdOf(req), req.params.id, 'editor', { allowDeleted: true });
    await db.notebook.updateMany({ where: { id: page.notebookId, deletedAt: { not: null } }, data: { deletedAt: null } });
    const row = await db.page.update({ where: { id: page.id }, data: { deletedAt: null }, select: pageSummarySelect });
    await ctx.notifier.pagesChanged(page.groupId);
    return out(pageSummarySchema, pageSummary(row));
  });

  api.delete<{ Params: IdParams }>('/pages/:id/forever', opts, async (req, reply) => {
    const { page } = await access.page(userIdOf(req), req.params.id, 'owner', { allowDeleted: true });
    await ctx.bridge.publishControl({ type: 'page-deleted', pageId: page.id });
    await db.page.delete({ where: { id: page.id } });
    await ctx.notifier.pagesChanged(page.groupId);
    return reply.status(204).send();
  });

  /* ---------- public read-only links ---------- */

  api.post<{ Params: IdParams }>('/pages/:id/public-link', opts, async (req) => {
    const { page } = await access.page(userIdOf(req), req.params.id, 'editor');
    const row = await db.page.findUniqueOrThrow({ where: { id: page.id }, select: { publicToken: true } });
    const publicToken = row.publicToken ?? randomToken(18);
    if (!row.publicToken) await db.page.update({ where: { id: page.id }, data: { publicToken } });
    return out(publicLinkSchema, { publicToken, url: `${config.WEB_ORIGIN}/p/${publicToken}` });
  });

  api.delete<{ Params: IdParams }>('/pages/:id/public-link', opts, async (req, reply) => {
    const { page } = await access.page(userIdOf(req), req.params.id, 'editor');
    await db.page.update({ where: { id: page.id }, data: { publicToken: null } });
    return reply.status(204).send();
  });

  const findPublic = async (token: string) => {
    if (!token || token.length > 64) throw notFound('Page');
    const page = await db.page.findFirst({
      where: { publicToken: token, deletedAt: null, group: { deletedAt: null } },
    });
    if (!page) throw notFound('Page');
    return page;
  };

  /** No login: the paper page read-only, without comments or names. */
  api.get<{ Params: { token: string } }>('/public/:token', async (req) => {
    const page = await findPublic(req.params.token);
    return out(publicPageSchema, {
      title: page.title,
      subject: page.subject,
      pageDate: dateToDay(page.pageDate),
      paperStyle: page.paperStyle as PaperStyle,
      font: page.font as NoteFont,
      state: toBase64(await currentState(page.id)),
    });
  });

  api.get<{ Params: { token: string; aid: string } }>('/public/:token/attachments/:aid', async (req) => {
    const page = await findPublic(req.params.token);
    const att = await db.attachment.findFirst({ where: { id: req.params.aid, pageId: page.id } });
    if (!att) throw notFound('Attachment');
    const url = await ctx.storage.createDownloadUrl(att.storagePath, 3600);
    return { url, expiresAt: new Date(Date.now() + 3600_000).toISOString() };
  });

  /* ---------- lists for Home, Trash and the quick switcher ---------- */

  const myGroupIds = async (userId: string, minEditor = false) => {
    const rows = await db.groupMember.findMany({
      where: { userId, group: { deletedAt: null }, ...(minEditor ? { role: { in: ['owner', 'editor'] } } : {}) },
      select: { groupId: true },
    });
    return rows.map((r) => r.groupId);
  };

  api.get('/me/recent-pages', opts, async (req) => {
    const userId = userIdOf(req);
    const groupIds = await myGroupIds(userId);
    const views = await db.pageView.findMany({
      where: { userId, page: { deletedAt: null, groupId: { in: groupIds } } },
      orderBy: { lastOpenedAt: 'desc' },
      take: 4,
      select: { lastOpenedAt: true, page: { select: { ...pageSummarySelect, group: { select: { name: true } } } } },
    });
    return out(
      z.array(recentPageSchema),
      views.map((v) => ({ ...pageSummary(v.page), groupName: v.page.group.name, lastOpenedAt: v.lastOpenedAt.toISOString() })),
    );
  });

  api.get('/me/friends-recent', opts, async (req) => {
    const userId = userIdOf(req);
    const groupIds = await myGroupIds(userId);
    const pages = await db.page.findMany({
      where: { groupId: { in: groupIds }, deletedAt: null, lastEditedBy: { not: userId } },
      orderBy: { updatedAt: 'desc' },
      take: 8,
      select: { ...pageSummarySelect, group: { select: { name: true } } },
    });
    return out(z.array(recentPageSchema), pages.map((p) => ({ ...pageSummary(p), groupName: p.group.name })));
  });

  api.get('/me/trash', opts, async (req) => {
    const userId = userIdOf(req);
    const groupIds = await myGroupIds(userId, true);
    const pages = await db.page.findMany({
      where: { groupId: { in: groupIds }, deletedAt: { not: null } },
      orderBy: { deletedAt: 'desc' },
      select: { ...pageSummarySelect, group: { select: { name: true } } },
    });
    return out(z.array(recentPageSchema), pages.map((p) => ({ ...pageSummary(p), groupName: p.group.name })));
  });

  api.get('/switcher', opts, async (req) => {
    const userId = userIdOf(req);
    const { q } = parse(z.object({ q: z.string().trim().max(100).default('') }), req.query);
    const groupIds = await myGroupIds(userId);
    const contains = q ? { contains: q, mode: 'insensitive' as const } : undefined;
    const [groups, notebooks, pages] = await Promise.all([
      db.group.findMany({ where: { id: { in: groupIds }, ...(contains ? { name: contains } : {}) }, take: 5 }),
      db.notebook.findMany({
        where: { groupId: { in: groupIds }, deletedAt: null, ...(contains ? { name: contains } : {}) },
        include: { group: { select: { name: true } } },
        take: 5,
      }),
      db.page.findMany({
        where: { groupId: { in: groupIds }, deletedAt: null, ...(contains ? { title: contains } : {}) },
        orderBy: { updatedAt: 'desc' },
        include: { group: { select: { name: true } }, notebook: { select: { name: true } } },
        take: 10,
      }),
    ]);
    const items: SwitcherItem[] = [
      ...pages.map((p) => ({
        kind: 'page' as const,
        id: p.id,
        title: p.title || 'Untitled page',
        subtitle: `${p.group.name} › ${p.notebook.name}`,
        href: `/g/${p.groupId}/p/${p.id}`,
      })),
      ...notebooks.map((n) => ({
        kind: 'notebook' as const,
        id: n.id,
        title: n.name,
        subtitle: n.group.name,
        href: `/g/${n.groupId}?notebook=${n.id}`,
      })),
      ...groups.map((g) => ({ kind: 'group' as const, id: g.id, title: g.name, subtitle: 'Group', href: `/g/${g.id}` })),
    ];
    return out(z.array(switcherItemSchema), items);
  });
}
