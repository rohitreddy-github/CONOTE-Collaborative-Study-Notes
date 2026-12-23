import * as Y from 'yjs';
import type { Db } from '../lib/db';
import { extractText, previewOf } from './textExtract';
import { readMeta } from './ydoc';

export interface StoredPage {
  id: string;
  groupId: string;
  state: Uint8Array | null;
  deleted: boolean;
}

/** Origin used when merging the stored database state into a live document. */
export const DB_ORIGIN = 'db';

export function dayToDate(day: string | undefined | null): Date | null {
  if (!day || !/^\d{4}-\d{2}-\d{2}$/.test(day)) return null;
  return new Date(`${day}T00:00:00.000Z`);
}

export function dateToDay(date: Date | null): string | null {
  return date ? date.toISOString().slice(0, 10) : null;
}

export async function loadPage(db: Db, pageId: string): Promise<StoredPage | null> {
  const page = await db.page.findUnique({
    where: { id: pageId },
    select: { id: true, groupId: true, yjsState: true, deletedAt: true },
  });
  if (!page) return null;
  return {
    id: page.id,
    groupId: page.groupId,
    state: page.yjsState ? new Uint8Array(page.yjsState) : null,
    deleted: page.deletedAt !== null,
  };
}

/**
 * Persists a page's live document: the full merged Yjs state plus the derived columns (plain text,
 * preview, title/subject/date from the meta map, search vector), in one transaction.
 *
 * Before writing, the stored state is read under a row lock (SELECT … FOR UPDATE) and merged INTO the
 * live doc. So the written state always contains everything that was stored before, even when two
 * server instances persist the same page at the same moment: no write can drop another's edits.
 * We store the merged state rather than an update log; see docs/decisions.md (ADR 3).
 */
export async function persistDoc(
  db: Db,
  pageId: string,
  doc: Y.Doc,
  lastEditedBy: string | null,
): Promise<void> {
  await db.$transaction(async (tx) => {
    const rows = await tx.$queryRaw<{ yjs_state: Uint8Array | null }[]>`
      SELECT yjs_state FROM pages WHERE id = ${pageId}::uuid FOR UPDATE`;
    const stored = rows[0]?.yjs_state;
    if (stored && stored.length) Y.applyUpdate(doc, new Uint8Array(stored), DB_ORIGIN);

    const state = Y.encodeStateAsUpdate(doc);
    const text = extractText(doc);
    const meta = readMeta(doc);
    await tx.page.update({
      where: { id: pageId },
      data: {
        yjsState: Buffer.from(state),
        pageText: text,
        previewText: previewOf(text),
        ...(meta.title !== undefined ? { title: meta.title.slice(0, 200) } : {}),
        ...(meta.subject !== undefined ? { subject: meta.subject.slice(0, 100) } : {}),
        ...(meta.pageDate !== undefined ? { pageDate: dayToDate(meta.pageDate) } : {}),
        updatedAt: new Date(),
        ...(lastEditedBy ? { lastEditedBy } : {}),
      },
    });
    await tx.$executeRaw`
      UPDATE pages
      SET search_vector = to_tsvector('simple', coalesce(title, '') || ' ' || coalesce(subject, '') || ' ' || coalesce(page_text, ''))
      WHERE id = ${pageId}::uuid`;
  });
}

/** Writes a brand-new page state (page creation, duplicate, seed) without merging. */
export async function writeInitialState(db: Db, pageId: string, state: Uint8Array, userId: string): Promise<void> {
  const doc = new Y.Doc();
  Y.applyUpdate(doc, state);
  await persistDoc(db, pageId, doc, userId);
  doc.destroy();
}
