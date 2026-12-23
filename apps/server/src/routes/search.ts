import type { FastifyInstance } from 'fastify';
import { Prisma } from '@prisma/client';
import { LIMITS, searchQuerySchema, searchResponseSchema } from '@conote/shared';
import type { AppContext } from '../context';
import { out, parse, requireAuth, userIdOf } from '../http';

/**
 * Turns user input into a safe prefix tsquery: "raft elec" → 'raft:* & elec:*'.
 * Only letters and digits survive, so the text can't inject tsquery operators.
 */
export function toPrefixQuery(q: string): string | null {
  const words = q
    .toLowerCase()
    .split(/[^\p{L}\p{N}]+/u)
    .filter(Boolean)
    .slice(0, 8);
  if (!words.length) return null;
  return words.map((w) => `${w}:*`).join(' & ');
}

interface SearchRow {
  id: string;
  group_id: string;
  group_name: string;
  notebook_name: string;
  title: string;
  subject: string;
  tags: string[];
  snippet: string;
  updated_at: Date;
}

export function searchRoutes(api: FastifyInstance, ctx: AppContext): void {
  api.get('/search', { preHandler: requireAuth }, async (req) => {
    const userId = userIdOf(req);
    const input = parse(searchQuerySchema, req.query);
    const tsquery = toPrefixQuery(input.q);
    if (!tsquery) return out(searchResponseSchema, { results: [], page: input.page, hasMore: false });
    const size = LIMITS.searchPageSize;
    const filters: Prisma.Sql[] = [];
    if (input.groupId) filters.push(Prisma.sql`AND p.group_id = ${input.groupId}::uuid`);
    if (input.tag) filters.push(Prisma.sql`AND ${input.tag} = ANY(p.tags)`);
    if (input.subject) filters.push(Prisma.sql`AND p.subject ILIKE ${'%' + input.subject + '%'}`);
    // Only pages in groups the user belongs to: the join on group_members is the permission check.
    const rows = await ctx.db.$queryRaw<SearchRow[]>`
      SELECT p.id, p.group_id, g.name AS group_name, n.name AS notebook_name, p.title, p.subject, p.tags, p.updated_at,
        ts_headline('simple', p.title || E'\n' || p.page_text, query,
          'StartSel=«, StopSel=», MaxWords=24, MinWords=8, MaxFragments=2, FragmentDelimiter=" … "') AS snippet
      FROM pages p
      JOIN groups g ON g.id = p.group_id AND g.deleted_at IS NULL
      JOIN notebooks n ON n.id = p.notebook_id
      JOIN group_members m ON m.group_id = p.group_id AND m.user_id = ${userId}::uuid,
      to_tsquery('simple', ${tsquery}) AS query
      WHERE p.deleted_at IS NULL AND p.search_vector @@ query
      ${filters.length ? Prisma.join(filters, ' ') : Prisma.empty}
      ORDER BY ts_rank(p.search_vector, query) DESC, p.updated_at DESC
      LIMIT ${size + 1} OFFSET ${(input.page - 1) * size}`;
    return out(searchResponseSchema, {
      results: rows.slice(0, size).map((r) => ({
        pageId: r.id,
        groupId: r.group_id,
        groupName: r.group_name,
        notebookName: r.notebook_name,
        title: r.title,
        subject: r.subject,
        tags: r.tags,
        snippet: r.snippet,
        updatedAt: r.updated_at.toISOString(),
      })),
      page: input.page,
      hasMore: rows.length > size,
    });
  });
}
