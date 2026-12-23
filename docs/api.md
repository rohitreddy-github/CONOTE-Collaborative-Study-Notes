# API

Base path `/api`. JSON in and out; request and response shapes are the zod schemas in `packages/shared/src/schemas.ts`. Errors look like `{ "error": { "code": "FORBIDDEN", "message": "…" } }`.

Auth: `Authorization: Bearer <access token>` (15 minutes). The refresh token is an httpOnly cookie (`conote_rt`, path `/api/auth`) that rotates on every refresh.

Role column: the minimum role in the group that owns the resource. `auth` = any logged-in user. Non-members get `403`. The full tested matrix is in [`reports/permissions-matrix.md`](../reports/permissions-matrix.md).

## Auth and account
| Method | Path | Role | Notes |
|---|---|---|---|
| POST | `/auth/signup` | public | Rate limited per IP. Returns access token + user, sets the cookie. |
| POST | `/auth/login` | public | Rate limited per IP. |
| POST | `/auth/refresh` | cookie | Rotates the refresh token. Reuse of an old token revokes its family. |
| POST | `/auth/logout` | cookie | |
| POST | `/auth/logout-all` | auth | Revokes every refresh token of the user. |
| POST | `/auth/forgot` | public | Always 204. Sends a 30-minute, single-use reset link. |
| POST | `/auth/reset` | public | |
| GET | `/me` | auth | |
| PATCH | `/me` | auth | name, cursor colour, note font, default paper, email notifications |
| POST | `/me/password` | auth | Signs out other devices. |
| DELETE | `/me` | auth | Needs the password. |

## Groups, members, invites
| Method | Path | Role |
|---|---|---|
| GET | `/groups` | auth |
| POST | `/groups` | auth (becomes owner; a "General" notebook is created) |
| GET | `/groups/:id` | viewer |
| PATCH | `/groups/:id` | owner |
| DELETE | `/groups/:id` | owner |
| GET | `/groups/:id/members` | viewer |
| PATCH | `/groups/:id/members/:userId` | owner (role change) |
| DELETE | `/groups/:id/members/:userId` | owner |
| POST | `/groups/:id/leave` | viewer (not the owner) |
| POST | `/groups/:id/transfer` | owner |
| GET | `/groups/:id/invites` | editor |
| POST | `/groups/:id/invites` | editor (role, expiry 1d/7d/never, max uses) |
| DELETE | `/invites/:id` | owner or the invite's creator |
| GET | `/invites/:token` | auth (preview) |
| POST | `/invites/:token/accept` | auth |

## Notebooks and pages
| Method | Path | Role |
|---|---|---|
| GET | `/groups/:id/notebooks` | viewer |
| POST | `/groups/:id/notebooks` | editor |
| PATCH / DELETE | `/groups/:id/notebooks/:nid` | editor |
| POST | `/groups/:id/notebooks/reorder` | editor |
| GET | `/notebooks/:id/pages?sort=updated\|title\|date&tag=` | viewer |
| POST | `/notebooks/:id/pages` | editor (template: blank, lecture, cornell, lab, todo) |
| GET | `/pages/:id` | viewer |
| PATCH | `/pages/:id` | editor (paper style, font, tags, pinned) |
| DELETE | `/pages/:id` | editor (to trash) |
| POST | `/pages/:id/restore` | editor (from trash) |
| DELETE | `/pages/:id/forever` | owner |
| POST | `/pages/:id/duplicate` | editor |
| POST | `/pages/:id/move` | editor (in both notebooks' group) |
| POST / DELETE | `/pages/:id/public-link` | editor |
| GET | `/public/:token` | public (read-only state) |
| GET | `/public/:token/attachments/:aid` | public (signed image URL) |
| GET | `/me/recent-pages`, `/me/friends-recent`, `/me/trash` | auth |
| GET | `/switcher?q=` | auth (Ctrl/Cmd+K) |

Title, subject and date live in the Yjs document (`meta` map) and are saved from it, so they sync live like the text.

## Versions
| Method | Path | Role |
|---|---|---|
| GET | `/pages/:id/versions` | viewer |
| GET | `/pages/:id/versions/:vid` | viewer (includes base64 state for preview) |
| POST | `/pages/:id/versions` | editor (named version) |
| POST | `/pages/:id/versions/:vid/restore` | editor |

## Comments and notifications
| Method | Path | Role |
|---|---|---|
| GET | `/pages/:id/threads` | viewer |
| POST | `/pages/:id/threads` | viewer (anchor = two Yjs relative positions, base64; mentions) |
| POST | `/threads/:id/comments` | viewer |
| POST | `/threads/:id/resolve`, `/threads/:id/reopen` | viewer |
| PATCH / DELETE | `/comments/:id` | author |
| GET | `/notifications` | auth |
| POST | `/notifications/:id/read`, `/notifications/read-all` | auth |

## Search, flashcards, attachments
| Method | Path | Role |
|---|---|---|
| GET | `/search?q=&groupId=&tag=&page=` | auth (only the user's groups) |
| GET | `/notebooks/:id/flashcards`, `/notebooks/:id/flashcards/due` | viewer |
| GET | `/me/flashcards-due` | auth |
| POST | `/flashcards` | editor |
| PATCH / DELETE | `/flashcards/:id` | editor |
| POST | `/flashcards/:id/review` | viewer (`again` / `good` / `easy`) |
| POST | `/pages/:id/attachments` | editor (returns a signed upload URL; PNG/JPEG/GIF/WebP, max 5 MB) |
| GET | `/attachments/:id` | viewer (signed download URL, 1 hour) |

## Real-time
| Method | Path | Notes |
|---|---|---|
| POST | `/sync-ticket` | viewer; body `{ pageId }` → `{ ticket, role }` |
| POST | `/user-ticket` | auth → `{ ticket }` |
| WS | `/sync?ticket=` | see [sync.md](sync.md). Close codes: 4401 bad/expired ticket, 4403 no access, 4429 rate limited, 4400 malformed, 1012 server restart. |
| WS | `/user-events?ticket=` | server → client JSON events: `notification`, `pages-changed`, `groups-changed` |

## System
| Method | Path | Notes |
|---|---|---|
| GET | `/health` | `{ ok, db, redis, instanceId }` |
| GET | `/debug/metrics` | only when `ENABLE_DEBUG_METRICS=1` (load test) |
