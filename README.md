# CoNote

**Real-time collaborative study notes on grid paper.** Friends in a study group write on the same page at the same
time, see each other's named cursors, keep writing offline, and never lose a line.

**Live demo: https://conote-six.vercel.app** (free hosting: the first request after 15 idle minutes takes about a minute while the server wakes up).

![Alice's view of a shared page: Bob's green named caret and selection show live while both type](docs/screenshot-two-editors.png)

*A real screenshot: Alice's browser while Bob types on the same page from another browser. Bob's caret and selection
appear in his colour with his name.*

---

## Features

- **Live collaboration:** named cursors and selections, avatars of everyone on the page, follow mode (click an avatar to scroll along with that person).
- **Offline editing:** pages you have opened are kept in IndexedDB and the app shell is cached by a service worker. Changes merge on reconnect with no conflict popups.
- **Version history:** automatic snapshots (every 10 minutes while editing, and when the last person leaves) plus named versions (Ctrl/Cmd+S). Read-only previews on the paper. A restore is a new version and never deletes history.
- **Comments:** threads anchored to highlighted text that stay attached while the text around them changes; replies, resolve/reopen, **@mentions**, and live in-app notifications.
- **Study groups:** owner/editor/viewer roles, invite links with expiry and maximum uses, notebooks, pages, templates (Lecture, Cornell, Lab record, To-do, Blank), tags, pin, trash with restore.
- **The paper editor:** headings, lists, checklists, code blocks with highlighting, inline and block math (KaTeX), images, tables, 4 highlighter colours, a slash menu, Markdown shortcuts, and text that sits on the 24 px grid.
- **Study tools:** select text and press "Make flashcard"; reviews use a 5-box Leitner schedule.
- **Search:** PostgreSQL full-text search across all your groups with highlighted snippets, and a Ctrl/Cmd+K quick switcher.
- **Export and share:** PDF through a print stylesheet that keeps the paper look, Markdown download, and a public read-only link.
- **Works at 360 px phone width** and on desktop; keyboard-reachable, with a `?` shortcuts sheet.

## Architecture

```mermaid
flowchart LR
  subgraph Browser
    UI[React UI]
    YD[(Y.Doc)]
    IDB[(IndexedDB)]
    SP[SyncProvider]
    UI --- YD
    YD <--> IDB
    YD <--> SP
  end

  subgraph Servers["Node servers (2 instances)"]
    REST[REST API<br/>Fastify]
    WS[WebSocket sync<br/>y-protocols]
  end

  SP <-- "WebSocket /sync (single-use ticket)" --> WS
  UI -- "HTTPS /api (JWT + refresh cookie)" --> REST
  WS <-- "pub/sub: updates, awareness" --> R[(Redis)]
  REST -- "tickets, rate limits" --> R
  WS -- "persist Yjs state" --> PG[(PostgreSQL)]
  REST --> PG
  REST -- "signed URLs" --> ST[(Supabase Storage)]
  UI -. "images" .-> ST
```

The repo is a pnpm monorepo: `apps/web` (React 18, Vite, Tiptap, Yjs, PWA), `apps/server` (Node 22, Fastify, `ws`,
Prisma, PostgreSQL 16, Redis) and `packages/shared` (zod schemas, the sync message codec and templates used by both).
More detail: [docs/architecture.md](docs/architecture.md). Endpoints: [docs/api.md](docs/api.md).

## How real-time sync works

Every page is one **Yjs document**, a CRDT. An edit is a small binary update, and updates can be applied in any order
with the same result. That property is what lets offline edits merge without conflicts.

1. The browser asks the REST API for a **ticket**: 32 random bytes kept in Redis for 30 seconds, single use, tied to one
   user and one page. It then opens `/sync?ticket=…`, so no long-lived token ever appears in a URL or a log.
2. Client and server exchange **state vectors** (what each already has) and then send each other only what is missing
   (y-protocols sync step 1 and step 2).
3. After that, every keystroke is an update. The server applies it to its in-memory copy, forwards it to the other
   sockets on the page, and publishes it to **Redis** so the other server instance forwards it to its own clients.
   Updates that arrive in the same event-loop turn are merged and sent as one message.
4. The server saves the full document state to PostgreSQL at most every 2 seconds, merging the stored state in under a
   row lock, so two instances saving at the same time can't drop each other's edits.
5. Cursors and names travel on a separate **awareness** channel that is never saved.

The sync server is written in this repo directly on `y-protocols` (no Hocuspocus, no hosted service).
Full write-up: [docs/sync.md](docs/sync.md).

## How permissions are enforced

The client is never trusted. Every REST route that touches a group calls one shared function,
`requireRole(userId, groupId, minRole)`. On the WebSocket, **each incoming message** is checked against the
connection's role:

- A **viewer's** document updates are dropped and answered with `READ_ONLY`; their presence (cursor) is still allowed.
- When an owner changes someone's role or removes them, the server sends `PERMISSION_CHANGED` to their open
  connections on every instance and downgrades or closes them.
- Each connection has a token-bucket rate limit (60 updates per second); 10 seconds of flooding closes it.

**Proof:** integration test `2. viewer attack` connects a hand-crafted raw WebSocket client with a viewer ticket and
sends a SYNC update frame. The test checks that the text never reaches other clients or the database.
[reports/permissions-matrix.md](reports/permissions-matrix.md) is generated by the permissions test and shows the
status code for owner, editor, viewer and non-member on every route group.

## Test and load results

Real runs on one laptop (Windows 11, Intel Core Ultra 7 155H; Node 24 for local processes, Node 22 in the server image; Postgres 16 and Redis 7 in Docker).

| Suite | Tests | Result |
|---|---|---|
| Unit (Vitest): schemas, `requireRole`, refresh-token rotation and reuse detection, Leitner, text extraction, rate limiter, backoff, Markdown export | 35 | all pass |
| Integration (Vitest, real Postgres + Redis): auth flows, permissions matrix, sync server tests 1–8 from the spec, batching, rate limit, role changes, a database outage during save | 43 | all pass |
| End-to-end (Playwright, Chromium): signup → template → type, **two browsers** with named cursors, **offline merge**, viewer read-only, @mention notification, version restore, search, flashcards, paper visual baseline | 9 scenarios | all pass |
| End-to-end, two-browser test against `docker-compose.multi.yml` (the two users connected to **different** server instances) | 1 | pass |

**Load test** (`pnpm test:load`): 50 simulated editors on one page, each typing a character every 200–500 ms.
Latency is measured from the moment one editor makes an edit to the moment another editor has applied it.

| Setup | Duration | Edits/s | p50 | p95 | p99 | Consistency check |
|---|---|---|---|---|---|---|
| 2 instances behind Nginx (`docker-compose.multi.yml`, Docker Desktop) | 60 s | 139.6 | 105 ms | 812 ms | 1902 ms | **PASS** (50 clients + a late joiner identical) |
| 2 instances as plain Node processes, sharing Postgres + Redis | 30 s | 139.4 | 13 ms | 65 ms | 166 ms | **PASS** |
| **Deployed** (Render free, Frankfurt; Supabase eu-west-1), **20 editors** driven from a laptop in India | 60 s | 56.9 | 164 ms | 208 ms | 421 ms | **PASS** (20 clients + a late joiner identical) |

The gap between the two rows is the overhead of Docker Desktop's VM and networking on Windows: the same code, the same
Redis relay. Full reports, including server CPU and memory: [reports/](reports/).
[reports/investigation/](reports/investigation/) records how the first load test found a real bottleneck. The server
was making one socket write per update per connection, and batching the fan-out cut p95 at 50 editors on one server
from 7,659 ms to 78 ms.

In the deployed run, each edit crosses the network twice (laptop in India → Frankfurt → laptop), so most of those
milliseconds are network distance rather than server time.

## Design decisions

Short ADRs in [docs/decisions.md](docs/decisions.md): Yjs instead of a home-made CRDT or OT; an own sync server; full
document state instead of an update log; tickets for WebSocket auth; Redis pub/sub with a persistence lock;
per-message permission checks; PostgreSQL full-text search; Leitner boxes instead of SM-2; batched fan-out; and the
library versions that differ from the original plan.

## Run it locally

Needs Node 22+, pnpm 9 and Docker.

```bash
git clone https://github.com/rohitreddy-github/CONOTE-Collaborative-Study-Notes.git conote && cd conote
pnpm install
pnpm bootstrap   # creates .env from .env.example, starts Postgres + Redis, migrates, seeds demo data
pnpm dev         # web on http://localhost:5173, API on http://localhost:4000
```

Log in as `alice@example.com`, `bob@example.com` or `carol@example.com` with password `password123` (seed data,
development only). Open the same page as Alice in one window and as Bob in a private window to see live editing.
`pnpm bootstrap` re-seeds, which **replaces** all local data; after the first time, `pnpm dev` is enough.

### Tests

```bash
pnpm lint && pnpm typecheck
pnpm test             # unit
pnpm test:int         # integration (needs the Docker Postgres + Redis from bootstrap)
pnpm test:e2e         # Playwright; builds the web app and starts its own server on :4100/:4173
pnpm dev:multi        # 2 server instances behind Nginx on :8080 (and :8081/:8082 pinned to one instance each)
pnpm test:e2e:multi   # two-browser test against dev:multi, users on different instances
pnpm test:load --base http://localhost:8080 --ws ws://localhost:8081,ws://localhost:8082   # report in reports/
```

A gitleaks pre-commit hook (installed by `pnpm install`) blocks commits that contain secrets, and CI runs the same scan.

### Deploy

| Part | Host |
|---|---|
| Web (static PWA) | Vercel, root directory `apps/web` ([apps/web/vercel.json](apps/web/vercel.json) proxies `/api` to the server, so the refresh cookie stays first-party) |
| Server (REST + WebSockets) | Render web service from [apps/server/Dockerfile](apps/server/Dockerfile) ([render.yaml](render.yaml)) |
| PostgreSQL + file storage | Supabase (transaction pooler for the app, session pooler for migrations; private bucket `attachments`) |
| Redis | Render Key Value, free plan, created by `render.yaml` and reached over Render's private network |
| Email | Resend, optional; without a key, emails are printed to the server log |

Secrets live only in the hosting dashboards and GitHub Actions secrets: never in the repo. `ci.yml` runs on every push
and pull request (gitleaks, lint, typecheck, unit, integration with Postgres + Redis service containers, build,
Playwright). After CI passes on `main`, `deploy.yml` runs `prisma migrate deploy` against production and starts a
Render deploy of that exact commit through Render's API (only when the repository variable `DEPLOY_ENABLED` is `true`);
Vercel deploys from its GitHub integration. Production runs in Europe: Supabase in eu-west-1 and Render in Frankfurt.

## Known limitations

- **Cold starts:** Render's free web service spins down after 15 minutes without traffic and takes about a minute to
  wake. The app shows "Waking up the server…" when a request takes longer than 3 seconds. Render's free plan also has
  750 instance hours per month.
- **Offline needs a first visit:** a page can be edited offline only if it was opened on that device before; otherwise
  the app shows a friendly message. The app shell itself works offline after the first visit.
- **Free-tier quotas** (checked December 2026): Render's free Key Value has 25 MB, 50 connections and no
  persistence, and Render may restart it at any time. CoNote keeps only short-lived data there (tickets, rate limits,
  presence, locks, pub/sub), so a restart just makes clients reconnect. Supabase's free plan has a 500 MB database and
  1 GB file storage, and pauses projects after 7 days of low activity. Resend's free plan sends 100 emails per day.
- **Full-state saves:** each save writes the whole document. Simple and safe, but write cost grows with page size
  (see ADR 3).
- **One page lives on one CPU core per instance:** at 50 active editors each instance used about 93% of a core in
  the Docker run. More instances spread connections, not the work of one very busy page.
- **Browser coverage:** end-to-end tests run on Chromium only.
- **Load numbers come from one laptop**, not a production network.

## Resume bullet

> Built CoNote, a real-time collaborative notes app (React, TypeScript, Tiptap, Yjs CRDTs, Node.js, WebSockets,
> PostgreSQL, Redis). It has offline editing, version history, comments with mentions and server-enforced
> permissions, and syncs **50** concurrent editors with p95 latency of **812 ms** across 2 server instances (load test,
> consistency check PASS), after profiling and batching the WebSocket fan-out cut p95 from 7.7 s to 78 ms on one
> instance.
