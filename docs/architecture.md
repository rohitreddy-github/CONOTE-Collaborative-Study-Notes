# Architecture

CoNote is a pnpm monorepo with three packages:

| Package | What it is |
|---|---|
| `apps/web` | React 18 + Vite single-page app (PWA). Tiptap editor bound to a Yjs document, stored offline in IndexedDB. |
| `apps/server` | Node 22 + Fastify. REST API under `/api`, WebSocket endpoints `/sync` (documents) and `/user-events` (notifications). Prisma + PostgreSQL, Redis. |
| `packages/shared` | Code both sides use: zod schemas and types, roles, the sync message codec, page templates, the Leitner schedule. |

```mermaid
flowchart LR
  subgraph Browser
    UI[React UI<br/>TanStack Query, Zustand]
    ED[Tiptap editor]
    YD[(Y.Doc)]
    IDB[(IndexedDB<br/>y-indexeddb)]
    SP[SyncProvider]
    UI --- ED --- YD
    YD <--> IDB
    YD <--> SP
  end

  subgraph Servers["Sync + API servers (1..n instances)"]
    REST[REST API<br/>Fastify]
    WS[WebSocket server<br/>y-protocols]
    DM[DocManager<br/>live docs in memory]
    WS --- DM
  end

  SP <-- "WebSocket /sync<br/>(ticket auth)" --> WS
  UI -- "HTTPS /api<br/>(JWT + refresh cookie)" --> REST
  DM <-- "pub/sub doc:, aw:, control" --> R[(Redis)]
  REST -- tickets, rate limits, presence --> R
  DM -- "persist (merge under row lock)" --> PG[(PostgreSQL<br/>pages, versions, comments,<br/>full-text search)]
  REST --> PG
  REST -- signed URLs --> ST[(Supabase Storage<br/>attachments)]
  ED -. images .-> ST
```

## Request paths

- **REST** (`/api/...`): every request carries a 15-minute access token (`Authorization: Bearer`). When it expires, the client calls `/api/auth/refresh` with the httpOnly refresh cookie, which rotates on every use; reuse of an old refresh token revokes the whole family. In production the web app's `/api` is a Vercel rewrite to the Render server, so the cookie is first-party.
- **Sync** (`/sync?ticket=...`): the client first asks `POST /api/sync-ticket` for a 30-second, single-use ticket bound to (user, page). The WebSocket upgrade consumes it with Redis `GETDEL`. No token goes in the URL and no cookies are involved.
- **User events** (`/user-events?ticket=...`): same ticket scheme; the server pushes new notifications and "pages changed" hints so lists update live.

## Server modules

| Module | Responsibility |
|---|---|
| `routes/*` | One file per resource. Each handler parses input with the shared zod schema, checks the role with `requireRole`, and returns data shaped by a response schema. |
| `permissions/requireRole.ts` | The single place that maps (user, group) → role and compares it to what an action needs. |
| `sync/wsServer.ts` | Upgrades, ticket checks, per-message permission checks, token-bucket rate limiting, close codes. |
| `sync/DocManager.ts` | Keeps live documents in memory, fans updates out to local sockets and Redis, debounced persistence, snapshots, unloading idle docs, graceful shutdown. |
| `sync/persistence.ts` | Loads and saves the Yjs state. Saving merges the stored state into the live doc under `SELECT ... FOR UPDATE`, then writes state, plain text, preview, search vector and metadata in one transaction. |
| `sync/redisBridge.ts` | Redis pub/sub channels between instances. |
| `services/notifications.ts` | Writes notifications, sends optional email, and pushes live events. |

## Data model (main tables)

`users`, `refresh_tokens`, `password_resets`, `groups`, `group_members` (role per user), `invites`, `notebooks`, `pages` (Yjs state as `bytea`, `page_text`, `preview_text`, `search_vector`, tags, paper style, soft delete), `page_versions`, `page_views`, `comment_threads` (Yjs relative-position anchors), `comments`, `comment_mentions`, `notifications`, `flashcards`, `attachments`. See `apps/server/prisma/schema.prisma`.

## Multi-instance

`docker-compose.multi.yml` runs two server instances behind Nginx. Any instance can serve any page: updates and awareness are relayed through Redis, a new instance asks the others for their state (`sync-request:<pageId>`), and persistence is safe without coordination because each save merges the stored state first. Redis locks (`persist:<pageId>`, `snapshot:<pageId>`) only avoid duplicate work. See [sync.md](sync.md).
