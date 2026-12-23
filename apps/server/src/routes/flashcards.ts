import type { FastifyInstance } from 'fastify';
import type { Flashcard as FlashcardRow } from '@prisma/client';
import { z } from 'zod';
import {
  createFlashcardSchema,
  dueSummarySchema,
  flashcardSchema,
  reviewSchema,
  scheduleReview,
  updateFlashcardSchema,
  type Flashcard,
} from '@conote/shared';
import type { AppContext } from '../context';
import { out, parse, requireAuth, userIdOf, type IdParams } from '../http';
import { badRequest, notFound } from '../lib/errors';

function flashcardDto(f: FlashcardRow): Flashcard {
  return {
    id: f.id,
    notebookId: f.notebookId,
    pageId: f.pageId,
    front: f.front,
    back: f.back,
    box: f.box,
    dueAt: f.dueAt.toISOString(),
    createdAt: f.createdAt.toISOString(),
  };
}

export function flashcardRoutes(api: FastifyInstance, ctx: AppContext): void {
  const { db, access } = ctx;
  const opts = { preHandler: requireAuth };

  const findCard = async (userId: string, id: string, minRole: 'viewer' | 'editor') => {
    const card = await db.flashcard.findUnique({ where: { id } });
    if (!card) throw notFound('Flashcard');
    await access.notebook(userId, card.notebookId, minRole);
    return card;
  };

  api.get<{ Params: IdParams }>('/notebooks/:id/flashcards', opts, async (req) => {
    await access.notebook(userIdOf(req), req.params.id, 'viewer');
    const cards = await db.flashcard.findMany({ where: { notebookId: req.params.id }, orderBy: { createdAt: 'asc' } });
    return out(z.array(flashcardSchema), cards.map(flashcardDto));
  });

  api.get<{ Params: IdParams }>('/notebooks/:id/flashcards/due', opts, async (req) => {
    await access.notebook(userIdOf(req), req.params.id, 'viewer');
    const cards = await db.flashcard.findMany({
      where: { notebookId: req.params.id, dueAt: { lte: new Date() } },
      orderBy: [{ box: 'asc' }, { dueAt: 'asc' }],
    });
    return out(z.array(flashcardSchema), cards.map(flashcardDto));
  });

  /** "N cards due today" per notebook, for the sidebar. */
  api.get('/me/flashcards-due', opts, async (req) => {
    const userId = userIdOf(req);
    const notebooks = await db.notebook.findMany({
      where: { deletedAt: null, group: { deletedAt: null, members: { some: { userId } } } },
      select: {
        id: true,
        name: true,
        groupId: true,
        group: { select: { name: true } },
        _count: { select: { flashcards: { where: { dueAt: { lte: new Date() } } } } },
      },
    });
    return out(
      z.array(dueSummarySchema),
      notebooks
        .filter((n) => n._count.flashcards > 0)
        .map((n) => ({
          notebookId: n.id,
          notebookName: n.name,
          groupId: n.groupId,
          groupName: n.group.name,
          due: n._count.flashcards,
        })),
    );
  });

  api.post('/flashcards', opts, async (req, reply) => {
    const userId = userIdOf(req);
    const input = parse(createFlashcardSchema, req.body);
    const { notebook } = await access.notebook(userId, input.notebookId, 'editor');
    if (input.pageId) {
      const page = await db.page.findFirst({ where: { id: input.pageId, groupId: notebook.groupId } });
      if (!page) throw badRequest('The source page is not in this group');
    }
    const card = await db.flashcard.create({
      data: { notebookId: notebook.id, pageId: input.pageId ?? null, front: input.front, back: input.back, createdBy: userId },
    });
    return reply.status(201).send(out(flashcardSchema, flashcardDto(card)));
  });

  api.patch<{ Params: IdParams }>('/flashcards/:id', opts, async (req) => {
    const card = await findCard(userIdOf(req), req.params.id, 'editor');
    const input = parse(updateFlashcardSchema, req.body);
    return out(flashcardSchema, flashcardDto(await db.flashcard.update({ where: { id: card.id }, data: input })));
  });

  api.delete<{ Params: IdParams }>('/flashcards/:id', opts, async (req, reply) => {
    const card = await findCard(userIdOf(req), req.params.id, 'editor');
    await db.flashcard.delete({ where: { id: card.id } });
    return reply.status(204).send();
  });

  /** Reviewing is studying, not editing a page, so every member (viewers included) can review. */
  api.post<{ Params: IdParams }>('/flashcards/:id/review', opts, async (req) => {
    const card = await findCard(userIdOf(req), req.params.id, 'viewer');
    const { grade } = parse(reviewSchema, req.body);
    const next = scheduleReview(card.box, grade);
    return out(flashcardSchema, flashcardDto(await db.flashcard.update({ where: { id: card.id }, data: next })));
  });
}
