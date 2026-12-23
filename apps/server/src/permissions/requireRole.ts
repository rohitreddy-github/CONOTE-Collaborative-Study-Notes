import { hasRole, type Role } from '@conote/shared';
import type { Db } from '../lib/db';
import { forbidden, notFound } from '../lib/errors';

export interface Membership {
  groupExists: boolean;
  role: Role | null;
}

/** Looks up a user's role in a group. Injected so requireRole can be unit-tested without a database. */
export type MembershipLookup = (userId: string, groupId: string) => Promise<Membership>;

/**
 * The single place where group access is decided. Every route that touches a group (or anything
 * inside one) calls this. Throws NOT_FOUND if the group doesn't exist, FORBIDDEN if the user isn't a
 * member or their role is below `minRole`. Returns the user's role.
 */
export async function requireRole(
  lookup: MembershipLookup,
  userId: string,
  groupId: string,
  minRole: Role,
): Promise<Role> {
  const { groupExists, role } = await lookup(userId, groupId);
  if (!groupExists) throw notFound('Group');
  if (!role) throw forbidden('You are not a member of this group');
  if (!hasRole(role, minRole)) throw forbidden(`This needs the ${minRole} role`);
  return role;
}

export function prismaMembershipLookup(db: Db): MembershipLookup {
  return async (userId, groupId) => {
    const group = await db.group.findFirst({
      where: { id: groupId, deletedAt: null },
      select: { members: { where: { userId }, select: { role: true } } },
    });
    if (!group) return { groupExists: false, role: null };
    return { groupExists: true, role: group.members[0]?.role ?? null };
  };
}

/** Access helpers built on requireRole for things that live inside a group. */
export class Access {
  constructor(
    private readonly db: Db,
    private readonly lookup: MembershipLookup = prismaMembershipLookup(db),
  ) {}

  requireRole(userId: string, groupId: string, minRole: Role): Promise<Role> {
    return requireRole(this.lookup, userId, groupId, minRole);
  }

  async page(userId: string, pageId: string, minRole: Role, opts: { allowDeleted?: boolean } = {}) {
    const page = await this.db.page.findUnique({
      where: { id: pageId },
      select: { id: true, groupId: true, notebookId: true, deletedAt: true, title: true },
    });
    if (!page || (page.deletedAt && !opts.allowDeleted)) throw notFound('Page');
    const role = await this.requireRole(userId, page.groupId, minRole);
    return { page, role };
  }

  async notebook(userId: string, notebookId: string, minRole: Role) {
    const notebook = await this.db.notebook.findFirst({
      where: { id: notebookId, deletedAt: null },
      select: { id: true, groupId: true, name: true },
    });
    if (!notebook) throw notFound('Notebook');
    const role = await this.requireRole(userId, notebook.groupId, minRole);
    return { notebook, role };
  }

  async thread(userId: string, threadId: string, minRole: Role) {
    const thread = await this.db.commentThread.findUnique({
      where: { id: threadId },
      select: { id: true, pageId: true, createdBy: true, page: { select: { groupId: true, deletedAt: true, title: true } } },
    });
    if (!thread || thread.page.deletedAt) throw notFound('Thread');
    const role = await this.requireRole(userId, thread.page.groupId, minRole);
    return { thread, role };
  }
}
