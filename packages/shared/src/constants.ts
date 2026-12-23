/** The grid square size in px. Text line height equals this so writing sits on the grid. */
export const GRID_SIZE = 24;

/** Preset cursor colours (used for the live caret, selection tint and avatar). */
export const CURSOR_COLORS = [
  '#D4537E',
  '#1D9E75',
  '#EF9F27',
  '#378ADD',
  '#7F77DD',
  '#E24B4A',
  '#639922',
  '#D85A30',
] as const;
export type CursorColor = (typeof CURSOR_COLORS)[number];

export const PAPER_STYLES = ['grid', 'dotted', 'ruled', 'blank'] as const;
export type PaperStyle = (typeof PAPER_STYLES)[number];

export const NOTE_FONTS = ['serif', 'handwriting', 'sans'] as const;
export type NoteFont = (typeof NOTE_FONTS)[number];

export const PAGE_TEMPLATES = ['blank', 'lecture', 'cornell', 'lab', 'todo'] as const;
export type PageTemplate = (typeof PAGE_TEMPLATES)[number];

export const HIGHLIGHT_COLORS = {
  yellow: '#F7D46A80',
  pink: '#ED93B180',
  green: '#97C45980',
  blue: '#85B7EB80',
} as const;
export type HighlightColor = keyof typeof HIGHLIGHT_COLORS;

export const LIMITS = {
  passwordMin: 8,
  commentMax: 2000,
  uploadMaxBytes: 5 * 1024 * 1024,
  wsMaxMessageBytes: 1024 * 1024,
  wsUpdatesPerSecond: 60,
  wsRateLimitedDisconnectMs: 10_000,
  previewChars: 300,
  searchPageSize: 20,
  syncTicketTtlSeconds: 30,
} as const;

export const TIMINGS = {
  accessTokenSeconds: 15 * 60,
  refreshTokenDays: 30,
  passwordResetMinutes: 30,
  persistDebounceMs: 2000,
  autoSnapshotMs: 10 * 60 * 1000,
  unloadDelayMs: 30_000,
  heartbeatMs: 25_000,
  trashRetentionDays: 30,
  autoVersionRetentionDays: 30,
} as const;

export const WS_CLOSE = {
  /** Missing, expired or reused ticket. */
  UNAUTHORIZED: 4401,
  /** Lost access to the page (removed from group, page deleted). */
  FORBIDDEN: 4403,
  /** Too many messages for too long. */
  RATE_LIMITED: 4429,
  /** Server restarting; the client should reconnect. */
  SERVICE_RESTART: 1012,
} as const;
