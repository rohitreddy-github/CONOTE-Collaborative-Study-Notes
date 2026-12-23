import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import {
  changeRoleSchema,
  createGroupSchema,
  groupSchema,
  memberSchema,
  transferSchema,
  updateGroupSchema,
  type Group,
  type Role,
} from '@conote/shared';
import type { AppContext } from '../context';
import { out, parse, requireAuth, userIdOf, type IdParams } from '../http';
import { badRequest, conflict, notFound } from '../lib/errors';
import { memberUser, memberUserSelect } from '../services/mappers';

export function groupRoutes(api: FastifyInstance, ctx: AppContext): void {
  const { db, access } = ctx;
  const opts = { preHandler: requireAuth };

  const loadGroups = async (userId: string, where: { id?: string }): Promise<Group[]> => {
    const memberships = await db.groupMember.findMany({
      where: { userId, group: { deletedAt: null, ...where } },
      orderBy: { joinedAt: 'asc' },
      select: {
        role: true,
        group: {
          select: {
            id: true,
            name: true,
            description: true,
            ownerId: true,
            createdAt: true,
            members: { select: { user: { select: memberUserSelect } }, orderBy: { joinedAt: 'asc' } },
            _count: { select: { pages: { where: { deletedAt: null } } } },
          },
        },
      },
    });
    const allIds = [...new Set(memberships.flatMap((m) => m.group.members.map((x) => x.user.id)))];
    const online = await ctx.presence.online(allIds);
    return memberships.map(({ role, group }) => ({
      id: group.id,
      name: group.name,
      description: group.description,
      ownerId: group.ownerId,
      myRole: role,
      memberCount: group.members.length,
      pageCount: group._count.pages,
      onlineCount: group.members.filter((m) => online.has(m.user.id)).length,
      members: group.members.map((m) => memberUser(m.user)),
      createdAt: group.createdAt.toISOString(),
    }));
  };

  const permissionChanged = async (userId: string, groupId: string) => {
    await ctx.bridge.publishControl({ type: 'permission-changed', userId, groupId });
    await ctx.notifier.event(userId, { type: 'groups-changed' });
  };

  api.get('/groups', opts, async (req) => out(z.array(groupSchema), await loadGroups(userIdOf(req), {})));

  api.post('/groups', opts, async (req, reply) => {
    const userId = userIdOf(req);
    const input = parse(createGroupSchema, req.body);
    const group = await db.group.create({
      data: {
        name: input.name,
        description: input.description || null,
        ownerId: userId,
        members: { create: { userId, role: 'owner' } },
        notebooks: { create: { name: 'General', position: 0 } },
      },
    });
    const [dto] = await loadGroups(userId, { id: group.id });
    return reply.status(201).send(out(groupSchema, dto!));
  });

  api.get<{ Params: IdParams }>('/groups/:id', opts, async (req) => {
    const userId = userIdOf(req);
    await access.requireRole(userId, req.params.id, 'viewer');
    const [dto] = await loadGroups(userId, { id: req.params.id });
    if (!dto) throw notFound('Group');
    return out(groupSchema, dto);
  });

  api.patch<{ Params: IdParams }>('/groups/:id', opts, async (req) => {
    const userId = userIdOf(req);
    await access.requireRole(userId, req.params.id, 'owner');
    const input = parse(updateGroupSchema, req.body);
    await db.group.update({
      where: { id: req.params.id },
      data: { name: input.name, description: input.description === undefined ? undefined : input.description || null },
    });
    const [dto] = await loadGroups(userId, { id: req.params.id });
    return out(groupSchema, dto!);
  });

  api.delete<{ Params: IdParams }>('/groups/:id', opts, async (req, reply) => {
    const userId = userIdOf(req);
    await access.requireRole(userId, req.params.id, 'owner');
    const members = await db.groupMember.findMany({ where: { groupId: req.params.id }, select: { userId: true } });
    await db.group.update({ where: { id: req.params.id }, data: { deletedAt: new Date() } });
    await ctx.bridge.publishControl({ type: 'group-deleted', groupId: req.params.id });
    await Promise.all(members.map((m) => ctx.notifier.event(m.userId, { type: 'groups-changed' })));
    return reply.status(204).send();
  });

  /* ---------- members ---------- */

  api.get<{ Params: IdParams }>('/groups/:id/members', opts, async (req) => {
    await access.requireRole(userIdOf(req), req.params.id, 'viewer');
    const members = await db.groupMember.findMany({
      where: { groupId: req.params.id },
      orderBy: { joinedAt: 'asc' },
      select: { role: true, joinedAt: true, user: { select: memberUserSelect } },
    });
    const online = await ctx.presence.online(members.map((m) => m.user.id));
    return out(
      z.array(memberSchema),
      members.map((m) => ({
        ...memberUser(m.user),
        role: m.role,
        joinedAt: m.joinedAt.toISOString(),
        online: online.has(m.user.id),
      })),
    );
  });

  type MemberParams = { id: string; userId: string };
  const findMember = async (groupId: string, userId: string) => {
    const member = await db.groupMember.findUnique({ where: { groupId_userId: { groupId, userId } } });
    if (!member) throw notFound('Member');
    return member;
  };

  api.patch<{ Params: MemberParams }>('/groups/:id/members/:userId', opts, async (req, reply) => {
    await access.requireRole(userIdOf(req), req.params.id, 'owner');
    const { role } = parse(changeRoleSchema, req.body);
    const member = await findMember(req.params.id, req.params.userId);
    if (member.role === 'owner') throw badRequest("The owner's role can't be changed; transfer ownership instead");
    await db.groupMember.update({
      where: { groupId_userId: { groupId: req.params.id, userId: req.params.userId } },
      data: { role },
    });
    await permissionChanged(req.params.userId, req.params.id);
    return reply.status(204).send();
  });

  api.delete<{ Params: MemberParams }>('/groups/:id/members/:userId', opts, async (req, reply) => {
    await access.requireRole(userIdOf(req), req.params.id, 'owner');
    const member = await findMember(req.params.id, req.params.userId);
    if (member.role === 'owner') throw badRequest("The owner can't be removed");
    await db.groupMember.delete({ where: { groupId_userId: { groupId: req.params.id, userId: req.params.userId } } });
    await permissionChanged(req.params.userId, req.params.id);
    return reply.status(204).send();
  });

  api.post<{ Params: IdParams }>('/groups/:id/leave', opts, async (req, reply) => {
    const userId = userIdOf(req);
    const role = await access.requireRole(userId, req.params.id, 'viewer');
    if (role === 'owner') throw conflict('Transfer ownership before leaving the group');
    await db.groupMember.delete({ where: { groupId_userId: { groupId: req.params.id, userId } } });
    await permissionChanged(userId, req.params.id);
    return reply.status(204).send();
  });

  api.post<{ Params: IdParams }>('/groups/:id/transfer', opts, async (req, reply) => {
    const userId = userIdOf(req);
    await access.requireRole(userId, req.params.id, 'owner');
    const { userId: targetId } = parse(transferSchema, req.body);
    if (targetId === userId) throw badRequest('You already own this group');
    await findMember(req.params.id, targetId);
    const groupId = req.params.id;
    const setRole = (uid: string, role: Role) =>
      db.groupMember.update({ where: { groupId_userId: { groupId, userId: uid } }, data: { role } });
    await db.$transaction([
      setRole(targetId, 'owner'),
      setRole(userId, 'editor'),
      db.group.update({ where: { id: groupId }, data: { ownerId: targetId } }),
    ]);
    await permissionChanged(targetId, groupId);
    await permissionChanged(userId, groupId);
    return reply.status(204).send();
  });
}
