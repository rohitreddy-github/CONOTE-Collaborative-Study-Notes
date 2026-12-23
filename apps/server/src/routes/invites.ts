import type { FastifyInstance } from 'fastify';
import type { Invite as InviteRow } from '@prisma/client';
import { z } from 'zod';
import { createInviteSchema, inviteSchema, invitePreviewSchema, type Invite } from '@conote/shared';
import type { AppContext } from '../context';
import { out, parse, requireAuth, userIdOf, type IdParams } from '../http';
import { randomToken, sha256 } from '../lib/crypto';
import { HttpError, forbidden, notFound } from '../lib/errors';

const DAY_MS = 24 * 60 * 60 * 1000;

function inviteDto(i: InviteRow, url?: string): Invite {
  return {
    id: i.id,
    role: i.role === 'viewer' ? 'viewer' : 'editor',
    expiresAt: i.expiresAt?.toISOString() ?? null,
    maxUses: i.maxUses,
    uses: i.uses,
    revokedAt: i.revokedAt?.toISOString() ?? null,
    createdAt: i.createdAt.toISOString(),
    ...(url ? { url } : {}),
  };
}

function isUsable(i: InviteRow): boolean {
  if (i.revokedAt) return false;
  if (i.expiresAt && i.expiresAt.getTime() <= Date.now()) return false;
  if (i.maxUses !== null && i.uses >= i.maxUses) return false;
  return true;
}

export function inviteRoutes(api: FastifyInstance, ctx: AppContext): void {
  const { db, access, config } = ctx;
  const opts = { preHandler: requireAuth };

  /** Editors and owners can invite (editors can't hand out more than their own rights: editor). */
  api.post<{ Params: IdParams }>('/groups/:id/invites', opts, async (req, reply) => {
    const userId = userIdOf(req);
    await access.requireRole(userId, req.params.id, 'editor');
    const input = parse(createInviteSchema, req.body);
    const token = randomToken(24);
    const days = input.expiresIn === '1d' ? 1 : input.expiresIn === '7d' ? 7 : null;
    const invite = await db.invite.create({
      data: {
        groupId: req.params.id,
        tokenHash: sha256(token),
        role: input.role,
        expiresAt: days ? new Date(Date.now() + days * DAY_MS) : null,
        maxUses: input.maxUses ?? null,
        createdBy: userId,
      },
    });
    return reply.status(201).send(out(inviteSchema, inviteDto(invite, `${config.WEB_ORIGIN}/invite/${token}`)));
  });

  api.get<{ Params: IdParams }>('/groups/:id/invites', opts, async (req) => {
    await access.requireRole(userIdOf(req), req.params.id, 'editor');
    const invites = await db.invite.findMany({
      where: { groupId: req.params.id, revokedAt: null },
      orderBy: { createdAt: 'desc' },
    });
    return out(z.array(inviteSchema), invites.filter(isUsable).map((i) => inviteDto(i)));
  });

  api.delete<{ Params: IdParams }>('/invites/:id', opts, async (req, reply) => {
    const userId = userIdOf(req);
    const invite = await db.invite.findUnique({ where: { id: req.params.id } });
    if (!invite) throw notFound('Invite');
    const role = await access.requireRole(userId, invite.groupId, 'editor');
    if (role !== 'owner' && invite.createdBy !== userId) throw forbidden('Only the owner or the creator can revoke this link');
    await db.invite.update({ where: { id: invite.id }, data: { revokedAt: new Date() } });
    return reply.status(204).send();
  });

  const findByToken = async (token: string) => {
    if (!token || token.length > 100) throw notFound('Invite');
    const invite = await db.invite.findUnique({
      where: { tokenHash: sha256(token) },
      include: { group: true, creator: { select: { name: true } } },
    });
    if (!invite || invite.group.deletedAt) throw notFound('Invite');
    if (!isUsable(invite)) throw new HttpError('NOT_FOUND', 'This invite link has expired or was revoked');
    return invite;
  };

  /** Preview works without logging in, so the invite page can show the group name first. */
  api.get<{ Params: { token: string } }>('/invites/:token', async (req) => {
    const invite = await findByToken(req.params.token);
    const alreadyMember = req.userId
      ? !!(await db.groupMember.findUnique({ where: { groupId_userId: { groupId: invite.groupId, userId: req.userId } } }))
      : false;
    return out(invitePreviewSchema, {
      groupId: invite.groupId,
      groupName: invite.group.name,
      role: invite.role === 'viewer' ? 'viewer' : 'editor',
      invitedBy: invite.creator.name,
      alreadyMember,
    });
  });

  api.post<{ Params: { token: string } }>('/invites/:token/accept', opts, async (req) => {
    const userId = userIdOf(req);
    const invite = await findByToken(req.params.token);
    const existing = await db.groupMember.findUnique({
      where: { groupId_userId: { groupId: invite.groupId, userId } },
    });
    if (existing) return { groupId: invite.groupId };
    // Count the use atomically, so max_uses can't be exceeded by parallel accepts.
    const joined = await db.$transaction(async (tx) => {
      const used = await tx.$executeRaw`
        UPDATE invites SET uses = uses + 1
        WHERE id = ${invite.id}::uuid AND revoked_at IS NULL
          AND (expires_at IS NULL OR expires_at > now())
          AND (max_uses IS NULL OR uses < max_uses)`;
      if (used !== 1) return false;
      await tx.groupMember.create({ data: { groupId: invite.groupId, userId, role: invite.role } });
      return true;
    });
    if (!joined) throw new HttpError('CONFLICT', 'This invite link has been used up');
    await ctx.notifier.notify([userId], 'added_to_group', {
      actorName: invite.creator.name,
      groupId: invite.groupId,
      groupName: invite.group.name,
    });
    await ctx.notifier.event(userId, { type: 'groups-changed' });
    return { groupId: invite.groupId };
  });
}
