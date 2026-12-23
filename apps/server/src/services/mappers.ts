import type { Page, User } from '@prisma/client';
import type { MemberUser, NoteFont, PageSummary, PaperStyle, User as UserDto } from '@conote/shared';
import { dateToDay } from '../sync/persistence';

/** Converts database rows into API shapes (dates as ISO strings, no secrets). */

export function userDto(u: User): UserDto {
  return {
    id: u.id,
    email: u.email,
    name: u.name,
    cursorColor: u.cursorColor,
    noteFont: u.noteFont as NoteFont,
    defaultPaper: u.defaultPaper as PaperStyle,
    emailNotifications: u.emailNotifications,
    createdAt: u.createdAt.toISOString(),
  };
}

export const memberUserSelect = { id: true, name: true, cursorColor: true } as const;

export function memberUser(u: { id: string; name: string; cursorColor: string }): MemberUser {
  return { id: u.id, name: u.name, cursorColor: u.cursorColor };
}

export const pageSummarySelect = {
  id: true,
  groupId: true,
  notebookId: true,
  title: true,
  subject: true,
  pageDate: true,
  tags: true,
  paperStyle: true,
  font: true,
  pinned: true,
  previewText: true,
  createdAt: true,
  updatedAt: true,
  deletedAt: true,
  lastEditor: { select: memberUserSelect },
} as const;

type PageSummaryRow = Pick<
  Page,
  | 'id'
  | 'groupId'
  | 'notebookId'
  | 'title'
  | 'subject'
  | 'pageDate'
  | 'tags'
  | 'paperStyle'
  | 'font'
  | 'pinned'
  | 'previewText'
  | 'createdAt'
  | 'updatedAt'
  | 'deletedAt'
> & { lastEditor: { id: string; name: string; cursorColor: string } | null };

export function pageSummary(p: PageSummaryRow): PageSummary {
  return {
    id: p.id,
    groupId: p.groupId,
    notebookId: p.notebookId,
    title: p.title,
    subject: p.subject,
    pageDate: dateToDay(p.pageDate),
    tags: p.tags,
    paperStyle: p.paperStyle as PaperStyle,
    font: p.font as NoteFont,
    pinned: p.pinned,
    previewText: p.previewText,
    lastEditedBy: p.lastEditor ? memberUser(p.lastEditor) : null,
    createdAt: p.createdAt.toISOString(),
    updatedAt: p.updatedAt.toISOString(),
    deletedAt: p.deletedAt?.toISOString() ?? null,
  };
}

export const iso = (d: Date | null | undefined) => (d ? d.toISOString() : null);
