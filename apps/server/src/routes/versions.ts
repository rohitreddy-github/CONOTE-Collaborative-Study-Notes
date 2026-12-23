import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { createVersionSchema, toBase64, versionSchema, versionStateSchema, type MemberUser } from '@conote/shared';
import type { AppContext } from '../context';
import { out, parse, requireAuth, userIdOf, type IdParams } from '../http';
import { notFound } from '../lib/errors';
import { memberUser, memberUserSelect } from '../services/mappers';

type VersionParams = { id: string; vid: string };

export function versionRoutes(api: FastifyInstance, ctx: AppContext): void {
  const { db, access } = ctx;
  const opts = { preHandler: requireAuth };

  const authorsOf = async (ids: string[]): Promise<Map<string, MemberUser>> => {
    const users = await db.user.findMany({ where: { id: { in: [...new Set(ids)] } }, select: memberUserSelect });
    return new Map(users.map((u) => [u.id, memberUser(u)]));
  };

  api.get<{ Params: IdParams }>('/pages/:id/versions', opts, async (req) => {
    await access.page(userIdOf(req), req.params.id, 'viewer');
    const versions = await db.pageVersion.findMany({
      where: { pageId: req.params.id },
      orderBy: { createdAt: 'desc' },
      take: 200,
      select: { id: true, name: true, kind: true, authorIds: true, createdAt: true },
    });
    const authors = await authorsOf(versions.flatMap((v) => v.authorIds));
    return out(
      z.array(versionSchema),
      versions.map((v) => ({
        id: v.id,
        name: v.name,
        kind: v.kind,
        authors: v.authorIds.flatMap((id) => authors.get(id) ?? []),
        createdAt: v.createdAt.toISOString(),
      })),
    );
  });

  api.get<{ Params: VersionParams }>('/pages/:id/versions/:vid', opts, async (req) => {
    await access.page(userIdOf(req), req.params.id, 'viewer');
    const v = await db.pageVersion.findFirst({ where: { id: req.params.vid, pageId: req.params.id } });
    if (!v) throw notFound('Version');
    const authors = await authorsOf(v.authorIds);
    return out(versionStateSchema, {
      id: v.id,
      name: v.name,
      kind: v.kind,
      authors: v.authorIds.flatMap((id) => authors.get(id) ?? []),
      createdAt: v.createdAt.toISOString(),
      state: toBase64(new Uint8Array(v.yjsState)),
    });
  });

  api.post<{ Params: IdParams }>('/pages/:id/versions', opts, async (req, reply) => {
    const userId = userIdOf(req);
    await access.page(userId, req.params.id, 'editor');
    const { name } = parse(createVersionSchema, req.body);
    const v = await ctx.docs.saveVersion(req.params.id, userId, name || null);
    return reply.status(201).send({ id: v.id });
  });

  /** Restore never deletes history: it applies the old content as a new change and adds a version. */
  api.post<{ Params: VersionParams }>('/pages/:id/versions/:vid/restore', opts, async (req) => {
    const userId = userIdOf(req);
    await access.page(userId, req.params.id, 'editor');
    const v = await db.pageVersion.findFirst({ where: { id: req.params.vid, pageId: req.params.id } });
    if (!v) throw notFound('Version');
    const label = `Restored from ${v.name ?? v.createdAt.toISOString().slice(0, 16).replace('T', ' ')}`;
    const restored = await ctx.docs.restoreVersion(req.params.id, new Uint8Array(v.yjsState), userId, label);
    const user = await db.user.findUniqueOrThrow({ where: { id: userId }, select: { name: true } });
    await ctx.bridge.publishControl({ type: 'version-restored', pageId: req.params.id, versionId: restored.id, by: user.name });
    return { id: restored.id };
  });
}
