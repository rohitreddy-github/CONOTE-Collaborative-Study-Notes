import type { FastifyInstance, FastifyRequest } from 'fastify';
import { z } from 'zod';
import {
  commentSchema,
  createCommentSchema,
  createThreadSchema,
  editCommentSchema,
  fromBase64,
  threadSchema,
  toBase64,
  type Comment,
  type Thread,
} from '@conote/shared';
import type { AppContext } from '../context';
import { out, parse, requireAuth, userIdOf, type IdParams } from '../http';
import { forbidden, notFound } from '../lib/errors';
import { memberUser, memberUserSelect } from '../services/mappers';

const threadInclude = {
  creator: { select: memberUserSelect },
  resolver: { select: memberUserSelect },
  comments: { orderBy: { createdAt: 'asc' as const }, include: { author: { select: memberUserSelect } } },
};

type CommentRow = {
  id: string;
  threadId: string;
  body: string;
  createdAt: Date;
  editedAt: Date | null;
  deletedAt: Date | null;
  author: { id: string; name: string; cursorColor: string };
};

function commentDto(c: CommentRow): Comment {
  const deleted = c.deletedAt !== null;
  return {
    id: c.id,
    threadId: c.threadId,
    author: memberUser(c.author),
    body: deleted ? '' : c.body,
    createdAt: c.createdAt.toISOString(),
    editedAt: c.editedAt?.toISOString() ?? null,
    deleted,
  };
}

type ThreadRow = {
  id: string;
  pageId: string;
  anchorStart: Uint8Array;
  anchorEnd: Uint8Array;
  quote: string;
  resolvedAt: Date | null;
  createdAt: Date;
  creator: { id: string; name: string; cursorColor: string };
  resolver: { id: string; name: string; cursorColor: string } | null;
  comments: CommentRow[];
};

function threadDto(t: ThreadRow): Thread {
  return {
    id: t.id,
    pageId: t.pageId,
    anchorStart: toBase64(new Uint8Array(t.anchorStart)),
    anchorEnd: toBase64(new Uint8Array(t.anchorEnd)),
    quote: t.quote,
    resolvedAt: t.resolvedAt?.toISOString() ?? null,
    resolvedBy: t.resolver ? memberUser(t.resolver) : null,
    createdBy: memberUser(t.creator),
    createdAt: t.createdAt.toISOString(),
    comments: t.comments.map(commentDto),
  };
}

export function commentRoutes(api: FastifyInstance, ctx: AppContext): void {
  const { db, access } = ctx;
  const opts = { preHandler: requireAuth };

  const changed = (pageId: string) => ctx.bridge.publishControl({ type: 'comments-changed', pageId });

  /** Sends mention and reply notifications. Only current group members can be mentioned. */
  const notifyFor = async (args: {
    authorId: string;
    groupId: string;
    pageId: string;
    pageTitle: string;
    threadId: string;
    body: string;
    mentionIds: string[];
    replyTo?: string[];
  }) => {
    const [author, group, members] = await Promise.all([
      db.user.findUniqueOrThrow({ where: { id: args.authorId }, select: { name: true } }),
      db.group.findUniqueOrThrow({ where: { id: args.groupId }, select: { name: true } }),
      db.groupMember.findMany({ where: { groupId: args.groupId }, select: { userId: true } }),
    ]);
    const memberIds = new Set(members.map((m) => m.userId));
    const payload = {
      actorName: author.name,
      groupId: args.groupId,
      groupName: group.name,
      pageId: args.pageId,
      pageTitle: args.pageTitle,
      threadId: args.threadId,
      excerpt: args.body.slice(0, 140),
    };
    const mentioned = args.mentionIds.filter((id) => id !== args.authorId && memberIds.has(id));
    await ctx.notifier.notify(mentioned, 'mention', payload);
    const replyTargets = (args.replyTo ?? []).filter(
      (id) => id !== args.authorId && memberIds.has(id) && !mentioned.includes(id),
    );
    await ctx.notifier.notify(replyTargets, 'reply', payload);
  };

  api.get<{ Params: IdParams }>('/pages/:id/threads', opts, async (req) => {
    await access.page(userIdOf(req), req.params.id, 'viewer');
    const threads = await db.commentThread.findMany({
      where: { pageId: req.params.id },
      orderBy: { createdAt: 'asc' },
      include: threadInclude,
    });
    return out(z.array(threadSchema), threads.map(threadDto));
  });

  // Viewers may comment (spec 4.2), so creating threads and replies needs only 'viewer'.
  api.post<{ Params: IdParams }>('/pages/:id/threads', opts, async (req, reply) => {
    const userId = userIdOf(req);
    const { page } = await access.page(userId, req.params.id, 'viewer');
    const input = parse(createThreadSchema, req.body);
    const thread = await db.commentThread.create({
      data: {
        pageId: page.id,
        anchorStart: Buffer.from(fromBase64(input.anchorStart)),
        anchorEnd: Buffer.from(fromBase64(input.anchorEnd)),
        quote: input.quote,
        createdBy: userId,
        comments: { create: { authorId: userId, body: input.body } },
      },
      include: threadInclude,
    });
    await notifyFor({
      authorId: userId,
      groupId: page.groupId,
      pageId: page.id,
      pageTitle: page.title,
      threadId: thread.id,
      body: input.body,
      mentionIds: input.mentionIds,
    });
    await changed(page.id);
    return reply.status(201).send(out(threadSchema, threadDto(thread)));
  });

  api.post<{ Params: IdParams }>('/threads/:id/comments', opts, async (req, reply) => {
    const userId = userIdOf(req);
    const { thread } = await access.thread(userId, req.params.id, 'viewer');
    const input = parse(createCommentSchema, req.body);
    const comment = await db.comment.create({
      data: { threadId: thread.id, authorId: userId, body: input.body },
      include: { author: { select: memberUserSelect } },
    });
    const participants = await db.comment.findMany({
      where: { threadId: thread.id, deletedAt: null },
      select: { authorId: true },
      distinct: ['authorId'],
    });
    await notifyFor({
      authorId: userId,
      groupId: thread.page.groupId,
      pageId: thread.pageId,
      pageTitle: thread.page.title,
      threadId: thread.id,
      body: input.body,
      mentionIds: input.mentionIds,
      replyTo: [thread.createdBy, ...participants.map((p) => p.authorId)],
    });
    await changed(thread.pageId);
    return reply.status(201).send(out(commentSchema, commentDto(comment)));
  });

  const ownComment = async (userId: string, commentId: string) => {
    const comment = await db.comment.findUnique({ where: { id: commentId } });
    if (!comment || comment.deletedAt) throw notFound('Comment');
    const { thread } = await access.thread(userId, comment.threadId, 'viewer');
    if (comment.authorId !== userId) throw forbidden('You can only change your own comments');
    return { comment, thread };
  };

  api.patch<{ Params: IdParams }>('/comments/:id', opts, async (req) => {
    const userId = userIdOf(req);
    const { comment, thread } = await ownComment(userId, req.params.id);
    const { body } = parse(editCommentSchema, req.body);
    const updated = await db.comment.update({
      where: { id: comment.id },
      data: { body, editedAt: new Date() },
      include: { author: { select: memberUserSelect } },
    });
    await changed(thread.pageId);
    return out(commentSchema, commentDto(updated));
  });

  api.delete<{ Params: IdParams }>('/comments/:id', opts, async (req, reply) => {
    const userId = userIdOf(req);
    const { comment, thread } = await ownComment(userId, req.params.id);
    await db.comment.update({ where: { id: comment.id }, data: { deletedAt: new Date() } });
    await changed(thread.pageId);
    return reply.status(204).send();
  });

  const setResolved = (resolved: boolean) => async (req: FastifyRequest<{ Params: IdParams }>) => {
    const userId = userIdOf(req);
    const { thread } = await access.thread(userId, req.params.id, 'viewer');
    const updated = await db.commentThread.update({
      where: { id: thread.id },
      data: resolved ? { resolvedAt: new Date(), resolvedBy: userId } : { resolvedAt: null, resolvedBy: null },
      include: threadInclude,
    });
    await changed(thread.pageId);
    return out(threadSchema, threadDto(updated));
  };
  api.post<{ Params: IdParams }>('/threads/:id/resolve', opts, setResolved(true));
  api.post<{ Params: IdParams }>('/threads/:id/reopen', opts, setResolved(false));
}
