/**
 * The binary protocol between SyncProvider (browser) and the sync server. Every message starts with
 * a varUint message type (lib0 encoding), the same framing y-websocket uses:
 *   SYNC (0)      → a y-protocols sync message (step 1, step 2 or update)
 *   AWARENESS (1) → a y-protocols awareness update
 *   CONTROL (2)   → a varString holding JSON (our own: errors and lifecycle events)
 */
export const MESSAGE_SYNC = 0;
export const MESSAGE_AWARENESS = 1;
export const MESSAGE_CONTROL = 2;

export type ControlMessage =
  | { type: 'ERROR'; error: 'READ_ONLY' | 'RATE_LIMITED' | 'TOO_LARGE' }
  | { type: 'PERMISSION_CHANGED'; role: 'owner' | 'editor' | 'viewer' | null }
  | { type: 'PAGE_DELETED' }
  | { type: 'VERSION_RESTORED'; versionId: string; by: string }
  | { type: 'COMMENTS_CHANGED' }
  | { type: 'HELLO'; role: 'owner' | 'editor' | 'viewer' };

/** Names of the shared types inside each page's Y.Doc. */
export const Y_CONTENT_FIELD = 'content';
export const Y_META_MAP = 'meta';
