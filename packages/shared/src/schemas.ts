import { z } from 'zod';
import { CURSOR_COLORS, LIMITS, NOTE_FONTS, PAGE_TEMPLATES, PAPER_STYLES } from './constants';
import { LEITNER_GRADES } from './leitner';
import { ROLES } from './roles';

/* ---------- primitives ---------- */

export const idSchema = z.uuid();
const isoDate = z.string(); // ISO-8601 timestamp sent over JSON
const dayString = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Expected YYYY-MM-DD');
export const roleSchema = z.enum(ROLES);
export const memberRoleSchema = z.enum(['editor', 'viewer']);
export const paperStyleSchema = z.enum(PAPER_STYLES);
export const noteFontSchema = z.enum(NOTE_FONTS);
export const cursorColorSchema = z.enum(CURSOR_COLORS);
export const templateSchema = z.enum(PAGE_TEMPLATES);

/* ---------- errors ---------- */

export const ERROR_CODES = [
  'VALIDATION_ERROR',
  'UNAUTHORIZED',
  'TOKEN_EXPIRED',
  'FORBIDDEN',
  'NOT_FOUND',
  'CONFLICT',
  'RATE_LIMITED',
  'PAYLOAD_TOO_LARGE',
  'INTERNAL',
] as const;
export type ErrorCode = (typeof ERROR_CODES)[number];
export const errorResponseSchema = z.object({
  error: z.object({ code: z.enum(ERROR_CODES), message: z.string() }),
});
export type ErrorResponse = z.infer<typeof errorResponseSchema>;

/* ---------- auth & users ---------- */

/** A short list of passwords that are too common to accept. */
export const COMMON_PASSWORDS = new Set([
  'password',
  'password1',
  'password123',
  '12345678',
  '123456789',
  '1234567890',
  'qwertyuiop',
  'qwerty123',
  'iloveyou',
  'abc12345',
  'letmein1',
  'welcome1',
  'football',
  'baseball',
  'sunshine',
  'princess',
  'admin123',
  '11111111',
  '00000000',
  'passw0rd',
]);

export const emailSchema = z
  .string()
  .trim()
  .toLowerCase()
  .pipe(z.email({ message: 'Enter a valid email address' }));

export const newPasswordSchema = z
  .string()
  .min(LIMITS.passwordMin, `Password must be at least ${LIMITS.passwordMin} characters`)
  .max(200)
  .refine((p) => !COMMON_PASSWORDS.has(p.toLowerCase()), 'This password is too common');

export const signupSchema = z.object({
  name: z.string().trim().min(1, 'Name is required').max(60),
  email: emailSchema,
  password: newPasswordSchema,
});
export type SignupInput = z.infer<typeof signupSchema>;

export const loginSchema = z.object({
  email: emailSchema,
  password: z.string().min(1).max(200),
});
export type LoginInput = z.infer<typeof loginSchema>;

export const forgotSchema = z.object({ email: emailSchema });
export const resetSchema = z.object({ token: z.string().min(10).max(200), password: newPasswordSchema });
export const changePasswordSchema = z.object({
  currentPassword: z.string().min(1).max(200),
  newPassword: newPasswordSchema,
});

export const userSchema = z.object({
  id: idSchema,
  email: z.string(),
  name: z.string(),
  cursorColor: z.string(),
  noteFont: noteFontSchema,
  defaultPaper: paperStyleSchema,
  emailNotifications: z.boolean(),
  createdAt: isoDate,
});
export type User = z.infer<typeof userSchema>;

export const updateMeSchema = z
  .object({
    name: z.string().trim().min(1).max(60),
    cursorColor: cursorColorSchema,
    noteFont: noteFontSchema,
    defaultPaper: paperStyleSchema,
    emailNotifications: z.boolean(),
  })
  .partial();
export type UpdateMeInput = z.infer<typeof updateMeSchema>;

export const authResponseSchema = z.object({ accessToken: z.string(), user: userSchema });
export type AuthResponse = z.infer<typeof authResponseSchema>;

export const deleteAccountSchema = z.object({ password: z.string().min(1).max(200) });

/** Public info about another member (no email). */
export const memberUserSchema = z.object({
  id: idSchema,
  name: z.string(),
  cursorColor: z.string(),
});
export type MemberUser = z.infer<typeof memberUserSchema>;

/* ---------- groups ---------- */

export const createGroupSchema = z.object({
  name: z.string().trim().min(1, 'Name is required').max(80),
  description: z.string().trim().max(500).optional(),
});
export const updateGroupSchema = createGroupSchema.partial();

export const groupSchema = z.object({
  id: idSchema,
  name: z.string(),
  description: z.string().nullable(),
  ownerId: idSchema,
  myRole: roleSchema,
  memberCount: z.number().int(),
  pageCount: z.number().int(),
  onlineCount: z.number().int(),
  members: z.array(memberUserSchema),
  createdAt: isoDate,
});
export type Group = z.infer<typeof groupSchema>;

export const memberSchema = memberUserSchema.extend({
  role: roleSchema,
  joinedAt: isoDate,
  online: z.boolean(),
});
export type Member = z.infer<typeof memberSchema>;

export const changeRoleSchema = z.object({ role: memberRoleSchema });
export const transferSchema = z.object({ userId: idSchema });

/* ---------- invites ---------- */

export const INVITE_EXPIRY = ['1d', '7d', 'never'] as const;
export const createInviteSchema = z.object({
  role: memberRoleSchema,
  expiresIn: z.enum(INVITE_EXPIRY),
  maxUses: z.number().int().min(1).max(1000).nullable().optional(),
});
export type CreateInviteInput = z.infer<typeof createInviteSchema>;

export const inviteSchema = z.object({
  id: idSchema,
  role: memberRoleSchema,
  expiresAt: isoDate.nullable(),
  maxUses: z.number().int().nullable(),
  uses: z.number().int(),
  revokedAt: isoDate.nullable(),
  createdAt: isoDate,
  /** Only present right after creation: the raw token is never stored. */
  url: z.string().optional(),
});
export type Invite = z.infer<typeof inviteSchema>;

export const invitePreviewSchema = z.object({
  groupId: idSchema,
  groupName: z.string(),
  role: memberRoleSchema,
  invitedBy: z.string(),
  alreadyMember: z.boolean(),
});
export type InvitePreview = z.infer<typeof invitePreviewSchema>;

/* ---------- notebooks ---------- */

export const createNotebookSchema = z.object({ name: z.string().trim().min(1).max(80) });
export const updateNotebookSchema = createNotebookSchema;
export const reorderNotebooksSchema = z.object({ ids: z.array(idSchema).min(1).max(500) });
export const notebookSchema = z.object({
  id: idSchema,
  groupId: idSchema,
  name: z.string(),
  position: z.number().int(),
  pageCount: z.number().int(),
  createdAt: isoDate,
});
export type Notebook = z.infer<typeof notebookSchema>;

/* ---------- pages ---------- */

export const tagSchema = z.string().trim().toLowerCase().min(1).max(30);
export const createPageSchema = z.object({
  template: templateSchema.default('blank'),
  title: z.string().trim().max(200).optional(),
});
export type CreatePageInput = z.input<typeof createPageSchema>;

export const updatePageSchema = z
  .object({
    tags: z.array(tagSchema).max(20),
    paperStyle: paperStyleSchema,
    font: noteFontSchema,
    pinned: z.boolean(),
  })
  .partial();
export type UpdatePageInput = z.infer<typeof updatePageSchema>;

export const movePageSchema = z.object({ notebookId: idSchema });

export const PAGE_SORTS = ['updated', 'title', 'date'] as const;
export const listPagesQuerySchema = z.object({
  sort: z.enum(PAGE_SORTS).default('updated'),
  tag: tagSchema.optional(),
});

export const pageSummarySchema = z.object({
  id: idSchema,
  groupId: idSchema,
  notebookId: idSchema,
  title: z.string(),
  subject: z.string(),
  pageDate: dayString.nullable(),
  tags: z.array(z.string()),
  paperStyle: paperStyleSchema,
  font: noteFontSchema,
  pinned: z.boolean(),
  previewText: z.string(),
  lastEditedBy: memberUserSchema.nullable(),
  createdAt: isoDate,
  updatedAt: isoDate,
  deletedAt: isoDate.nullable(),
});
export type PageSummary = z.infer<typeof pageSummarySchema>;

export const pageDetailSchema = pageSummarySchema.extend({
  groupName: z.string(),
  notebookName: z.string(),
  myRole: roleSchema,
  publicToken: z.string().nullable(),
  wordCount: z.number().int(),
});
export type PageDetail = z.infer<typeof pageDetailSchema>;

export const recentPageSchema = pageSummarySchema.extend({
  groupName: z.string(),
  lastOpenedAt: isoDate.optional(),
});
export type RecentPage = z.infer<typeof recentPageSchema>;

export const publicPageSchema = z.object({
  title: z.string(),
  subject: z.string(),
  pageDate: dayString.nullable(),
  paperStyle: paperStyleSchema,
  font: noteFontSchema,
  /** Full Yjs state, base64. The public viewer renders it read-only. */
  state: z.string(),
});
export type PublicPage = z.infer<typeof publicPageSchema>;

export const publicLinkSchema = z.object({ publicToken: z.string(), url: z.string() });

/* ---------- versions ---------- */

export const VERSION_KINDS = ['auto', 'manual', 'restore'] as const;
export const createVersionSchema = z.object({ name: z.string().trim().max(100).optional() });
export const versionSchema = z.object({
  id: idSchema,
  name: z.string().nullable(),
  kind: z.enum(VERSION_KINDS),
  authors: z.array(memberUserSchema),
  createdAt: isoDate,
});
export type Version = z.infer<typeof versionSchema>;
export const versionStateSchema = versionSchema.extend({ state: z.string() });
export type VersionState = z.infer<typeof versionStateSchema>;

/* ---------- comments ---------- */

export const commentBodySchema = z.string().trim().min(1).max(LIMITS.commentMax);
export const createThreadSchema = z.object({
  /** Yjs relative positions, base64-encoded. */
  anchorStart: z.string().min(1).max(2000),
  anchorEnd: z.string().min(1).max(2000),
  quote: z.string().max(1000),
  body: commentBodySchema,
  mentionIds: z.array(idSchema).max(20).default([]),
});
export type CreateThreadInput = z.input<typeof createThreadSchema>;
export const createCommentSchema = z.object({
  body: commentBodySchema,
  mentionIds: z.array(idSchema).max(20).default([]),
});
export type CreateCommentInput = z.input<typeof createCommentSchema>;
export const editCommentSchema = z.object({ body: commentBodySchema });

export const commentSchema = z.object({
  id: idSchema,
  threadId: idSchema,
  author: memberUserSchema,
  body: z.string(),
  createdAt: isoDate,
  editedAt: isoDate.nullable(),
  deleted: z.boolean(),
});
export type Comment = z.infer<typeof commentSchema>;

export const threadSchema = z.object({
  id: idSchema,
  pageId: idSchema,
  anchorStart: z.string(),
  anchorEnd: z.string(),
  quote: z.string(),
  resolvedAt: isoDate.nullable(),
  resolvedBy: memberUserSchema.nullable(),
  createdBy: memberUserSchema,
  createdAt: isoDate,
  comments: z.array(commentSchema),
});
export type Thread = z.infer<typeof threadSchema>;

/* ---------- notifications ---------- */

export const NOTIFICATION_TYPES = ['mention', 'reply', 'added_to_group'] as const;
export const notificationPayloadSchema = z.object({
  actorName: z.string(),
  groupId: idSchema,
  groupName: z.string(),
  pageId: idSchema.optional(),
  pageTitle: z.string().optional(),
  threadId: idSchema.optional(),
  excerpt: z.string().optional(),
});
export type NotificationPayload = z.infer<typeof notificationPayloadSchema>;
export const notificationSchema = z.object({
  id: idSchema,
  type: z.enum(NOTIFICATION_TYPES),
  payload: notificationPayloadSchema,
  readAt: isoDate.nullable(),
  createdAt: isoDate,
});
export type Notification = z.infer<typeof notificationSchema>;
export const notificationListSchema = z.object({
  items: z.array(notificationSchema),
  unreadCount: z.number().int(),
});
export type NotificationList = z.infer<typeof notificationListSchema>;

/** Events pushed over the /user-events WebSocket. */
export type UserEvent =
  | { type: 'notification'; notification: Notification }
  | { type: 'pages-changed'; groupId: string }
  | { type: 'groups-changed' };

/* ---------- search ---------- */

export const searchQuerySchema = z.object({
  q: z.string().trim().min(1).max(200),
  groupId: idSchema.optional(),
  tag: tagSchema.optional(),
  subject: z.string().trim().max(100).optional(),
  page: z.coerce.number().int().min(1).max(100).default(1),
});
export const searchResultSchema = z.object({
  pageId: idSchema,
  groupId: idSchema,
  groupName: z.string(),
  notebookName: z.string(),
  title: z.string(),
  subject: z.string(),
  tags: z.array(z.string()),
  /** Snippet with matches wrapped in «» markers. Rendered as text, never as HTML. */
  snippet: z.string(),
  updatedAt: isoDate,
});
export type SearchResult = z.infer<typeof searchResultSchema>;
export const searchResponseSchema = z.object({
  results: z.array(searchResultSchema),
  page: z.number().int(),
  hasMore: z.boolean(),
});
export type SearchResponse = z.infer<typeof searchResponseSchema>;

export const switcherItemSchema = z.object({
  kind: z.enum(['page', 'notebook', 'group']),
  id: idSchema,
  title: z.string(),
  subtitle: z.string(),
  href: z.string(),
});
export type SwitcherItem = z.infer<typeof switcherItemSchema>;

/* ---------- flashcards ---------- */

export const createFlashcardSchema = z.object({
  notebookId: idSchema,
  pageId: idSchema.nullable().optional(),
  front: z.string().trim().min(1).max(1000),
  back: z.string().trim().max(2000).default(''),
});
export type CreateFlashcardInput = z.input<typeof createFlashcardSchema>;
export const updateFlashcardSchema = z
  .object({ front: z.string().trim().min(1).max(1000), back: z.string().trim().max(2000) })
  .partial();
export const reviewSchema = z.object({ grade: z.enum(LEITNER_GRADES) });
export const flashcardSchema = z.object({
  id: idSchema,
  notebookId: idSchema,
  pageId: idSchema.nullable(),
  front: z.string(),
  back: z.string(),
  box: z.number().int().min(1).max(5),
  dueAt: isoDate,
  createdAt: isoDate,
});
export type Flashcard = z.infer<typeof flashcardSchema>;
export const dueSummarySchema = z.object({
  notebookId: idSchema,
  notebookName: z.string(),
  groupId: idSchema,
  groupName: z.string(),
  due: z.number().int(),
});
export type DueSummary = z.infer<typeof dueSummarySchema>;

/* ---------- uploads ---------- */

export const ALLOWED_IMAGE_TYPES = ['image/png', 'image/jpeg', 'image/gif', 'image/webp'] as const;
export const createAttachmentSchema = z.object({
  mimeType: z.enum(ALLOWED_IMAGE_TYPES),
  sizeBytes: z.number().int().min(1).max(LIMITS.uploadMaxBytes),
});
export const attachmentUploadSchema = z.object({
  attachmentId: idSchema,
  uploadUrl: z.string(),
  headers: z.record(z.string(), z.string()),
});
export type AttachmentUpload = z.infer<typeof attachmentUploadSchema>;
export const attachmentUrlSchema = z.object({ url: z.string(), expiresAt: isoDate });

/* ---------- sync ---------- */

export const syncTicketRequestSchema = z.object({ pageId: idSchema });
export const ticketResponseSchema = z.object({ ticket: z.string(), role: roleSchema.optional() });
export type TicketResponse = z.infer<typeof ticketResponseSchema>;
