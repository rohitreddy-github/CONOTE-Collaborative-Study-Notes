# CoNote — Build Specification

> **For Claude Code:** This file is the full specification. Read all of it before writing any code. Build it milestone by milestone (Section 15). After each milestone, run its checks and dont stop for my confirmation. If something is unclear or contradictory, figure it out yourself.. Section 17 has the rules for how to work.

---

## 0. One-paragraph summary

CoNote is a **real-time collaborative notes app for student study groups**. Each note looks like a real sheet of grid paper: a black frame, light beige paper, a black grid, and "Subject" and "Date" boxes in the corner. Friends in a group edit the same page at the same time and see each other's named cursors. They can keep editing **offline**, and changes merge automatically when they reconnect. Every page has **version history**, **comments with @mentions**, search, and export. The project is for my **software engineer (full-stack) resume**. The hard parts are written by me (through you): the real-time sync server, the permission system, persistence, version history and offline support. Libraries are used only for the CRDT itself (Yjs) and the editor (Tiptap).

---

## 1. Why this project exists (context for decisions)

- Audience: interviewers for **full-stack / software engineer** internships and roles, and German Master's admissions.
- It must show: a polished React frontend, a real backend I wrote, WebSockets, a real-time sync protocol, authentication and authorization, relational data modelling, caching/pub-sub, automated tests (including multi-browser end-to-end tests), CI/CD and deployment.
- It must be **usable by my friends** through a public URL on free hosting.
- Time budget: **2–3 weeks**. Money budget: **$0** (free tiers only).

---

## 2. Goals, non-goals, anti-goals

### Goals
- G1: Sign up / log in; create study groups; invite friends by link; roles owner / editor / viewer.
- G2: Grid-paper pages with live collaborative editing, named cursors and presence.
- G3: Offline editing that merges correctly on reconnect.
- G4: Version history: browse, preview, restore.
- G5: Comments on highlighted text, threads, @mentions and in-app notifications.
- G6: Search across all my pages; quick switcher (Ctrl/Cmd + K).
- G7: Export a page to PDF (looks like the paper) and Markdown.
- G8: Study features: subject/date header, tags, checklists, math formulas, code blocks, images, page templates, "make flashcard" from highlighted text, flashcard review mode.
- G9: Two sync-server instances run correctly at the same time (Redis pub/sub).
- G10: Tests: unit, integration, Playwright end-to-end with 2 browsers + offline test, and a load test with 50 simulated editors.
- G11: CI/CD with GitHub Actions; deployed to free hosting (Section 13).

### Non-goals (do NOT build)
- Handwriting / drawing with a stylus. A whiteboard canvas is a stretch goal only.
- AI features (no LLM calls).
- Native mobile apps. The website must still work well on phone screens (responsive).
- My own CRDT algorithm. Use **Yjs**.
- A hosted collaboration service (Liveblocks, Hocuspocus Cloud, Firebase, Supabase Realtime). **The sync server is ours.**
- Hocuspocus server library. Write the sync server directly with `y-protocols` so the logic is visible in my code.

### Anti-goals (failure even if it "works")
- Lost text: any edit that disappears after a reconnect, a restore or a server restart.
- A viewer able to change a page through a modified client. Permissions are checked **on the server**.
- Secrets (database URL, JWT secret, API keys) committed to Git.
- Fake numbers in the README. Every number comes from an actual test run.
- A generic-looking UI. The paper look in Section 6 is the identity of the app.

---

## 3. Tech stack (fixed decisions)

| Area | Choice |
|---|---|
| Monorepo | **pnpm workspaces**: `apps/web`, `apps/server`, `packages/shared` |
| Language | **TypeScript** everywhere, `strict: true`, no `any` |
| Frontend | **React 18 + Vite**, React Router, **TanStack Query** (server state), **Zustand** (small UI state) |
| Styling | **Tailwind CSS** with the design tokens from Section 6 as CSS variables |
| Editor | **Tiptap** (ProseMirror) + `@tiptap/extension-collaboration` + `@tiptap/extension-collaboration-cursor` |
| CRDT | **Yjs**, `y-protocols` (sync + awareness), `y-indexeddb` (offline storage in the browser) |
| Offline app shell | `vite-plugin-pwa` (service worker; the app opens without internet after the first visit) |
| Math | KaTeX (Tiptap math extension or a small custom node) |
| Backend | **Node.js 22 + Fastify** (REST) + `ws` (WebSockets) on the same HTTP server |
| ORM / DB | **Prisma** + **PostgreSQL 16** |
| Pub/sub + rate limits | **Redis** (`ioredis`) |
| Validation | **zod**, shared between web and server via `packages/shared` |
| Auth | Own implementation: **argon2** password hashing, short-lived JWT access token (15 min) + rotating refresh token in an httpOnly cookie |
| Email | **Resend** (free tier) for password reset and invite emails. Optional; in dev, emails are printed to the console |
| File storage | **Supabase Storage** (free tier) for images, accessed through signed URLs |
| PDF export | Browser print with a dedicated print stylesheet (no server rendering) |
| Tests | **Vitest** (unit + integration), **Playwright** (end-to-end), a custom Node load-test script |
| Local dev | **Docker Compose** with Postgres + Redis |
| CI/CD | **GitHub Actions** |
| Lint / format | ESLint + Prettier; **gitleaks** pre-commit secret scan |

---

## 4. Features in detail

### 4.1 Accounts
- Sign up: name, email, password (minimum 8 characters, checked against a short common-password list). Log in, log out, log out of all devices.
- Forgot password: emails a reset link valid for 30 minutes, single use.
- Profile: display name, cursor colour (chosen from 8 preset colours; this colour is used for the live cursor and avatar).
- Settings: note font (Serif / Handwriting / Sans), default paper style, email notifications on/off.

### 4.2 Study groups
- Create a group: name, an emoji-free short code shown as a coloured initial badge, optional description.
- Roles:
  - **Owner** (one per group): everything, including deleting the group and transferring ownership.
  - **Editor**: create, edit and delete pages; comment.
  - **Viewer**: read and comment only.
- Invite link: `https://<app>/invite/<token>`, with a chosen role, an expiry (1 day / 7 days / never) and optional maximum uses. The owner can revoke links.
- Members list: avatars, roles, "online now" dots; the owner can change roles and remove members.
- Leaving a group.

### 4.3 Notebooks and pages
- A group contains **notebooks** (e.g. "Distributed Systems", "Compiler Design"). A notebook contains **pages**.
- Each page has: title, **Subject** and **Date** fields (shown in the header boxes), tags, a paper style, a font, a created/updated time and the last editor.
- Page actions: new, duplicate, move to another notebook, pin, delete (goes to **Trash** for 30 days, restorable), delete forever (owner only).
- **Templates** when creating a page: Blank grid, Lecture notes (headings: Topic / Key points / Questions / Summary), Cornell notes (two columns + summary row), Lab record, To-do.

### 4.4 The editor (the paper page)
- Text blocks: headings (H1–H3), paragraph, bullet list, numbered list, **checklist**, quote, divider, **code block** with syntax highlighting, **math** (inline `$...$` and block), image (paste, drop or upload; max 5 MB; stored in Supabase Storage), table (simple), highlight in 4 marker colours (yellow, pink, green, blue).
- Slash menu: typing `/` opens a block menu.
- Formatting toolbar appears when text is selected: bold, italic, underline, strikethrough, highlight, link, comment, **make flashcard**.
- Markdown shortcuts: `# `, `- `, `[] `, `1. `, `> `, three backticks.
- Text sits on the grid: the line height equals the grid size (24px), so writing lines up with the grid like on real paper.
- **Live collaboration:** each other user's cursor shows as a 2px caret in their colour with a small name tag; their selection is a 20% tint of the same colour. The avatars of everyone on the page appear in the top bar.
- **Follow mode:** click someone's avatar to scroll along with them.
- **Connection badge** in the top bar: "Live" (green dot), "Connecting…", "Offline, changes saved on this device" (amber dot), "Read only" (viewer).
- Word count and reading time in the footer.

### 4.5 Offline
- Every opened page is stored in IndexedDB (`y-indexeddb`). Editing works with no internet.
- The service worker caches the app shell, so the app opens offline if it was opened before.
- On reconnect, the client syncs automatically (Yjs sync protocol step 1/step 2). Nothing is lost and there are no conflict popups.
- A page never opened before cannot be opened offline. Show a friendly message.

### 4.6 Version history
- The server saves a **snapshot** of each page:
  - automatically every 10 minutes while someone is editing, if the page changed;
  - when the last person leaves the page;
  - manually through "Save version" (with an optional name, e.g. "Before exam edits").
- The history panel lists versions with time, author(s) and name.
- Preview a version read-only, with the paper look.
- **Restore:** creates a new version whose content equals the old one. Restoring never deletes history. Implementation: compute the restore as a new Yjs update applied to the live document, so connected users see it live.
- Keep all named versions; keep automatic versions for 30 days.

### 4.7 Comments, mentions, notifications
- Select text → "Comment" → a thread anchored to that text. Anchors use **Yjs relative positions**, so they stay attached when text around them changes.
- Threads: replies, edit/delete own comment, **resolve** / reopen. The comment side panel lists open threads; clicking one scrolls to the text.
- **@mentions** in comments: typing `@` shows group members. A mention creates a notification.
- **Notifications:** a bell icon with an unread count; a list of mentions, replies to my threads and "added you to a group". Mark as read / mark all read. Delivered live over a user WebSocket channel and also fetched over REST. Optional email for mentions (user setting).

### 4.8 Search and quick switcher
- Ctrl/Cmd + K opens a quick switcher: search page titles, notebooks and groups the user belongs to; arrow keys + Enter to open.
- Full-text search page: searches page text across all my groups, using **PostgreSQL full-text search** (`tsvector` + GIN index). Results show the page title, group, matching snippet with highlights, and the last update. Filters: group, tag, subject.
- The server keeps a plain-text copy of each page (`page_text`), extracted from the Yjs document whenever it persists (Section 7.6).

### 4.9 Flashcards (study feature)
- Select text → "Make flashcard" → a small popover with **Front** (prefilled with the selection) and **Back** (empty). Saved per notebook with a link back to the source page.
- Notebook → "Review flashcards": a card flips on click or Space; buttons "Again" / "Good" / "Easy". Use a simple **Leitner box** system (5 boxes; Again → box 1, Good → +1, Easy → +2; box n is due after 1, 2, 4, 8, 16 days). Show "N cards due today".
- Flashcards are normal rows in PostgreSQL, not part of the Yjs document.

### 4.10 Export and sharing
- **Export PDF:** opens the browser print dialog with a print stylesheet that keeps the grid paper, header boxes and the black frame. A4 size.
- **Export Markdown:** downloads a `.md` file of the page (math as `$...$`, images as links).
- **Public read-only link** (owner/editor can turn it on per page): `https://<app>/p/<publicToken>`, no login, shows the paper page read-only with no comments and no names. Can be turned off at any time.

### 4.11 Keyboard shortcuts
Ctrl/Cmd+K switcher, Ctrl/Cmd+S "Save version", Ctrl/Cmd+Alt+M comment, Ctrl/Cmd+Shift+F flashcard, `?` opens a shortcuts sheet.

---

## 5. Screens

1. **Landing page** (logged out): short pitch, a large example paper page (static image of the editor), "Sign up" / "Log in".
2. **Sign up / Log in / Forgot password / Reset password.**
3. **Home** (`/`):
   - Left sidebar (collapsible; a drawer on mobile): moon logo + "CoNote", "Home", "Search", "Flashcards due", "Trash", the list of my groups, "+ New group", my avatar + settings at the bottom.
   - Main area: "Continue where you left off" (last 4 opened pages as **mini paper thumbnails** with the grid look), then "My groups" as cards (name, member avatars, number of pages, online count), then "Recently edited by friends".
4. **Group page** (`/g/:groupId`): notebooks as tabs or a list on the left; pages as a grid of paper thumbnails or a list (toggle); sort by updated / title / date field; filter by tag; "+ New page" (with template picker); members button; invite button; group settings (owner).
5. **Page editor** (`/g/:groupId/p/:pageId`):
   - Top bar: breadcrumb (Group › Notebook › Page), live avatars, connection badge, buttons: History, Comments, Share, more (⋯: duplicate, move, export, delete).
   - Centre: **the paper page** (Section 6), max width 860px, centred; the page grows downward as you write.
   - Right side panel slides in for History or Comments.
6. **Flashcard review** (`/g/:groupId/n/:notebookId/review`).
7. **Search results** (`/search?q=`).
8. **Notifications** (dropdown from the bell + a full page `/notifications`).
9. **Settings** (`/settings`): profile, cursor colour, note font, paper style default, notifications, change password, log out everywhere, delete account.
10. **Invite accept** (`/invite/:token`): shows the group name and role. If not logged in, sign up/log in first, then join.
11. **Public page** (`/p/:publicToken`).
12. **Trash** (`/trash`), **404**, **offline-no-cache page**.

Every screen must work at 360px phone width and on desktop.

---

## 6. Visual design (the identity of the app)

### 6.1 The paper page (approved by me — do not change without asking)
- **Frame:** black `#141414` around the paper, 14–20px padding, 12px corner radius on the frame, 3px on the paper.
- **Paper:** light beige `#F6EEDD`.
- **Grid:** black lines at about 18% opacity (`rgba(26,26,26,0.18)`), **24px** squares (scale with zoom), drawn with CSS `background-image` linear-gradients so it is crisp and cheap.
- **Header inside the frame, above the paper:** on the left, a **crescent moon** icon in beige `#F3EAD8`; on the right, a two-row box table with thin `#8A8170` borders: `Subject | <value>` and `Date | <value>`, text in `#F3EAD8`. Both values are editable inline (click to edit). Date uses a date picker and displays like "23 Dec 2026".
- **Footer inside the frame:** small centred "CoNote" in `#8A8170`, and the word count on the right.
- **Ink (text) colour:** `#1F1F1F`. Line height = grid size, so text sits on the grid lines.
- **Note fonts** (user setting, loaded from Google Fonts): Serif = **Lora** (default), Handwriting = **Patrick Hand**, Sans = **Inter**.
- **Paper styles** (per page; default grid): Grid (approved look), Dotted (same colours, dots at the grid points), Ruled (horizontal lines only), Blank.
- **Live cursor tags:** rounded 4px label in the user's colour, white 11px text, Inter.
- Highlight marker colours (translucent): yellow `#F7D46A80`, pink `#ED93B180`, green `#97C45980`, blue `#85B7EB80`.

### 6.2 App chrome (around the paper)
- Dark, calm look that matches the black frame:
  - App background `#1B1A18`, sidebar `#141414`, cards/panels `#22201D`, hairline borders `#FFFFFF14`.
  - Text: primary `#F3EAD8` (beige), secondary `#B8AE9C`, muted `#8A8170`.
  - Accent (buttons, focus, links): pink `#D4537E`; hover `#993556`. One primary button per screen; others are outlined.
  - Success `#1D9E75`, warning `#EF9F27`, danger `#E24B4A`.
- UI font **Inter**; headings in **Lora** for the "notebook" feel.
- Paper thumbnails on Home and Group pages are tiny versions of the real paper (black frame + beige grid + the first 3–4 lines of text).
- Motion: subtle only (150–200ms fades/slides); respect `prefers-reduced-motion`.
- Accessibility: all actions reachable by keyboard; visible focus rings; text contrast at least 4.5:1 on the chrome; icon buttons have `aria-label`s; icons from **Tabler Icons** (outline).
- Put all colours in `apps/web/src/styles/tokens.css` as CSS variables and use them through Tailwind. No hard-coded hex values in components.

---

## 7. Real-time sync (the core of the project)

### 7.1 Concepts (put a short version of this in `docs/sync.md`)
- Each page is one **Yjs document** (`Y.Doc`). Edits are small binary **updates**. Updates can be applied in any order and still give the same result. This is what makes offline merging work.
- **Awareness** is a separate, temporary channel for cursors, selections, names and colours. It is never saved.

### 7.2 Connection
1. The client asks `POST /api/sync-ticket { pageId }` (authenticated by its access token). The server checks the user's role for that page and returns a **ticket**: a random 32-byte token stored in Redis for **30 seconds**, mapped to `{ userId, pageId, role }`. Single use.
2. The client opens `wss://<server>/sync?ticket=<ticket>`. The server consumes the ticket (deletes it from Redis) and rejects the connection with close code 4401 if it's missing, expired or already used. This keeps long-lived JWTs out of WebSocket URLs and server logs.
3. Reconnect with exponential backoff (0.5s, 1s, 2s, 4s … max 30s, with random jitter), getting a fresh ticket each time.
4. Heartbeat: the server pings every 25s; a client that doesn't answer twice is disconnected.

### 7.3 Messages (binary, y-protocols framing)
- Message types: `SYNC` (step 1: state vector; step 2: missing updates; update), `AWARENESS`, and our own `CONTROL` type (JSON: errors, "permission changed", "page deleted", "version restored").
- **Permission enforcement:** if the connection's role is `viewer`, the server **drops any SYNC update message** from that client and sends `CONTROL {error: "READ_ONLY"}`. Viewers may still send awareness (so their cursor and presence show). This must be tested with a hand-crafted malicious client (Section 11).
- Limits: maximum message size 1 MB; per-connection rate limit of 60 update messages per second (token bucket in memory); over the limit → `CONTROL {error: "RATE_LIMITED"}`, and disconnect if it continues for 10 seconds.
- If a user's role changes or they are removed from the group, the server sends `CONTROL {type: "PERMISSION_CHANGED"}` to their open connections and closes or downgrades them.

### 7.4 Server document lifecycle (`apps/server/src/sync/DocManager.ts`)
- The server keeps a map `pageId → { doc: Y.Doc, awareness, connections: Set, dirty, lastSnapshotAt }` in memory.
- **First connection** to a page: load `pages.yjs_state` (bytea) from PostgreSQL and apply it to a new `Y.Doc`.
- **On each update** from a client: apply it to the server doc (with the connection as `origin`), broadcast it to the page's other local connections, publish it to Redis (7.5), and mark the doc `dirty`.
- **Persist** (debounced): at most every 2 seconds while dirty, write the full state `Y.encodeStateAsUpdate(doc)` to `pages.yjs_state` and refresh `page_text` + `search_vector`. Use one transaction. Persisting the full state (not a log of updates) keeps it simple; document this trade-off in `docs/decisions.md`.
- **Last connection leaves:** persist immediately, create an automatic snapshot if the page changed since the last one, then remove the doc from memory after 30 seconds (unless someone reconnects).
- **Graceful shutdown** (SIGTERM): stop accepting connections, persist every dirty doc, close sockets with code 1012 ("service restart") so clients reconnect, then exit. Test this.

### 7.5 Multiple server instances (Redis pub/sub)
- Each server instance has a random `instanceId`.
- Updates are published to Redis channel `doc:<pageId>` as `{ instanceId, update(base64) }`; awareness to `aw:<pageId>`.
- An instance subscribes to a channel when it loads that page, and unsubscribes when it unloads it.
- Messages from its own `instanceId` are ignored. Others are applied to the local doc (origin = "redis") and broadcast to local connections.
- When an instance loads a doc, it also asks the others for their state: publish `sync-request:<pageId>`; any instance holding the doc answers with its full state update. Because Yjs merges, extra updates are harmless.
- Persistence with two instances: both may persist the same doc; this is safe because each writes a merged state. To reduce duplicate writes, take a Redis lock `persist:<pageId>` (SET NX PX 3000) before writing; if the lock is taken, skip this round.
- Provide `docker-compose.multi.yml` that runs **2 server instances** behind a tiny Nginx load balancer (round-robin, WebSocket upgrade enabled) for local testing and for the end-to-end test in Section 11.

### 7.6 Plain text for search and thumbnails
- On persist, walk the Tiptap/ProseMirror JSON stored in the Yjs XML fragment (`doc.getXmlFragment('content')`), extract plain text (with newlines per block), store it in `pages.page_text`, and update `search_vector = to_tsvector('simple', title || ' ' || subject || ' ' || page_text)`.
- Also store `pages.preview_text` = the first 300 characters, used by the thumbnails.

### 7.7 Client side (`apps/web/src/sync/`)
- `SyncProvider` class (ours, about 300 lines): handles tickets, the WebSocket, the y-protocols sync handshake, awareness, reconnect/backoff, the connection status (exposed to React through a small store), and the `CONTROL` messages.
- `y-indexeddb` persistence is attached before connecting, so the page shows instantly from local data, then syncs.
- The Tiptap Collaboration extension binds to `doc.getXmlFragment('content')`. Page metadata that should be live (title, subject, date) lives in `doc.getMap('meta')` and is also copied to the `pages` table on persist.

---

## 8. Data model (PostgreSQL via Prisma)

Use UUIDs (`gen_random_uuid()`) for ids and `timestamptz` for times. Add indexes on all foreign keys.

- `users`: id, email (unique, lowercase), name, password_hash, cursor_color, note_font, default_paper, email_notifications (bool), created_at, deleted_at
- `refresh_tokens`: id, user_id, token_hash (sha256), family_id, expires_at, revoked_at, created_at, user_agent. **Rotation:** each refresh issues a new token and revokes the old one. If a revoked token is used again, revoke the whole family (theft detection).
- `password_resets`: id, user_id, token_hash, expires_at, used_at
- `groups`: id, name, description, owner_id, created_at, deleted_at
- `group_members`: group_id, user_id, role (`owner|editor|viewer`), joined_at; primary key (group_id, user_id)
- `invites`: id, group_id, token_hash, role, expires_at (nullable), max_uses (nullable), uses, created_by, revoked_at
- `notebooks`: id, group_id, name, position, created_at, deleted_at
- `pages`: id, group_id, notebook_id, title, subject, page_date (date), tags (text[]), paper_style, font, pinned (bool), **yjs_state (bytea)**, page_text (text), preview_text, search_vector (tsvector, GIN index), public_token (nullable, unique), created_by, last_edited_by, created_at, updated_at, deleted_at
- `page_versions`: id, page_id, yjs_state (bytea), name (nullable), kind (`auto|manual|restore`), author_ids (uuid[]), created_at
- `comment_threads`: id, page_id, anchor_start (bytea, Yjs relative position), anchor_end (bytea), quote (text, the highlighted text at creation), resolved_at, resolved_by, created_by, created_at
- `comments`: id, thread_id, author_id, body (text, max 2,000 chars), created_at, edited_at, deleted_at
- `notifications`: id, user_id, type (`mention|reply|added_to_group`), payload (jsonb), read_at, created_at; index (user_id, read_at)
- `flashcards`: id, notebook_id, page_id (nullable), front, back, box (1–5), due_at, created_by, created_at
- `attachments`: id, page_id, storage_path, mime_type, size_bytes, uploaded_by, created_at
- `page_views`: user_id, page_id, last_opened_at (for "Continue where you left off")

Seed script (`pnpm db:seed`): 3 users (`alice@`, `bob@`, `carol@example.com`, password `password123`, **dev only**), 1 group, 2 notebooks, 5 pages with sample notes, a comment thread and 10 flashcards.

---

## 9. REST API (Fastify, prefix `/api`)

All request/response bodies are validated with zod schemas from `packages/shared`. Errors use `{ "error": { "code": "FORBIDDEN", "message": "..." } }`. Every route that touches a group checks membership and role **in one shared function** `requireRole(userId, groupId, minRole)`. Never repeat that logic per route.

- Auth: `POST /auth/signup`, `POST /auth/login`, `POST /auth/refresh` (cookie), `POST /auth/logout`, `POST /auth/logout-all`, `POST /auth/forgot`, `POST /auth/reset`, `GET /me`, `PATCH /me`, `POST /me/password`, `DELETE /me`
- Groups: `GET /groups`, `POST /groups`, `GET /groups/:id`, `PATCH /groups/:id`, `DELETE /groups/:id`, `GET /groups/:id/members`, `PATCH /groups/:id/members/:userId` (role), `DELETE /groups/:id/members/:userId`, `POST /groups/:id/leave`, `POST /groups/:id/transfer`
- Invites: `POST /groups/:id/invites`, `GET /groups/:id/invites`, `DELETE /invites/:id`, `GET /invites/:token` (preview), `POST /invites/:token/accept`
- Notebooks: CRUD under `/groups/:id/notebooks`, reorder
- Pages: `GET /notebooks/:id/pages?sort&tag`, `POST /notebooks/:id/pages {template}`, `GET /pages/:id`, `PATCH /pages/:id` (metadata), `POST /pages/:id/duplicate`, `POST /pages/:id/move`, `DELETE /pages/:id` (trash), `POST /pages/:id/restore`, `DELETE /pages/:id/forever`, `POST /pages/:id/public-link`, `DELETE /pages/:id/public-link`, `GET /public/:token`
- Recent: `GET /me/recent-pages`, `GET /me/friends-recent`
- Versions: `GET /pages/:id/versions`, `GET /pages/:id/versions/:vid` (state for preview), `POST /pages/:id/versions {name}`, `POST /pages/:id/versions/:vid/restore`
- Comments: `GET /pages/:id/threads`, `POST /pages/:id/threads`, `POST /threads/:id/comments`, `PATCH /comments/:id`, `DELETE /comments/:id`, `POST /threads/:id/resolve`, `POST /threads/:id/reopen`
- Notifications: `GET /notifications`, `POST /notifications/:id/read`, `POST /notifications/read-all`
- Search: `GET /search?q&groupId&tag&subject` (paginated, 20 per page, `ts_headline` snippets)
- Flashcards: `GET /notebooks/:id/flashcards`, `GET /notebooks/:id/flashcards/due`, `POST /flashcards`, `PATCH /flashcards/:id`, `DELETE /flashcards/:id`, `POST /flashcards/:id/review {grade}`
- Uploads: `POST /pages/:id/attachments` (returns a signed upload URL; max 5 MB; images only), `GET /attachments/:id` (signed download URL, 1 hour)
- Sync: `POST /sync-ticket`
- Health: `GET /health` (DB + Redis check)

Security for the REST API:
- Access token in memory on the client (not localStorage); refresh token in an `httpOnly; Secure; SameSite=Lax` cookie, path `/api/auth`.
- CORS: only the web app's origin.
- Rate limits (Redis-backed `@fastify/rate-limit`): login/signup/forgot 10 per 15 minutes per IP; general API 300 per minute per user.
- Security headers via `@fastify/helmet`.
- Comment bodies and anything user-typed are rendered as text, never as raw HTML.
- Real-time notifications: the same WebSocket server exposes `/user-events?ticket=` (ticket from `POST /api/user-ticket`) for live notifications and "page list changed" events; delivered across instances through the Redis channel `user:<userId>`.

---

## 10. Repository layout

```
conote/
├── README.md
├── CONOTE_SPEC.md                  # this file
├── package.json  pnpm-workspace.yaml  tsconfig.base.json
├── .gitignore  .env.example  .gitleaks.toml  .eslintrc.cjs  .prettierrc
├── docker-compose.yml              # postgres + redis (+ server + web optional)
├── docker-compose.multi.yml        # 2 server instances + nginx
├── infra/nginx.conf
├── apps/
│   ├── web/
│   │   ├── index.html  vite.config.ts  tailwind.config.ts
│   │   └── src/
│   │       ├── main.tsx  App.tsx  routes/
│   │       ├── styles/tokens.css  styles/paper.css  styles/print.css
│   │       ├── components/ (Sidebar, PaperFrame, PaperThumbnail, Avatars, ConnectionBadge, CommandPalette, ...)
│   │       ├── editor/ (Editor.tsx, extensions/, SlashMenu, BubbleMenu, MathNode, FlashcardPopover)
│   │       ├── sync/ (SyncProvider.ts, status store)
│   │       ├── features/ (auth, groups, pages, history, comments, notifications, search, flashcards, settings)
│   │       └── lib/ (api client with auto-refresh, query client)
│   └── server/
│       ├── Dockerfile
│       ├── prisma/schema.prisma  prisma/seed.ts  prisma/migrations/
│       └── src/
│           ├── index.ts  app.ts  config.ts (zod-validated env)
│           ├── auth/  routes/  services/  permissions/requireRole.ts
│           ├── sync/ (wsServer.ts, DocManager.ts, protocol.ts, redisBridge.ts, persistence.ts, textExtract.ts, rateLimiter.ts)
│           ├── jobs/ (snapshot cleanup, trash cleanup: run hourly in-process)
│           └── lib/ (db, redis, email, storage, logger)
├── packages/shared/src/ (zod schemas, types, roles, constants)
├── tests/
│   ├── e2e/ (Playwright specs)
│   └── load/ (simulated editors script)
├── docs/ (architecture.md with Mermaid diagrams, sync.md, decisions.md, api.md)
└── .github/workflows/ (ci.yml, deploy.yml)
```

Root scripts: `dev` (web + server + docker deps), `build`, `lint`, `typecheck`, `test`, `test:int`, `test:e2e`, `test:load`, `db:migrate`, `db:seed`, `db:reset`, `dev:multi`.

---

## 11. Testing

### 11.1 Unit (Vitest)
- zod schemas, `requireRole`, refresh-token rotation and reuse detection, Leitner scheduling, text extraction from a Yjs doc, the rate limiter, the reconnect backoff calculation, Markdown export.

### 11.2 Integration (Vitest + real Postgres/Redis in Docker)
- Auth flows (signup → login → refresh → logout-all → old refresh fails).
- Permissions matrix: for every route group, owner/editor/viewer/non-member gets the expected status code. Generate this table in the test output.
- Sync server, using headless Yjs clients in Node:
  1. Two clients edit the same page; both end with identical content.
  2. **Viewer attack:** a raw WebSocket client with a viewer ticket sends a SYNC update; the server drops it; other clients and the database never contain that text.
  3. Ticket reuse is rejected (4401); an expired ticket is rejected.
  4. Persistence: edit, wait 3 seconds, restart the server, reconnect → the content is still there.
  5. Graceful shutdown persists dirty docs.
  6. **Two instances:** client A on instance 1, client B on instance 2 (through Redis) → both converge.
  7. Restore a version → connected clients receive the restored content; history now has an extra `restore` version and nothing was deleted.
  8. Comment anchors survive insertions before the anchor.

### 11.3 End-to-end (Playwright)
- Sign up, create a group, create a page from a template, type → the text is on the paper.
- **Two browsers** (two contexts, two users): user B accepts an invite; both type on the same page; each sees the other's text and named cursor within 1 second.
- **Offline:** user A goes offline (`context.setOffline(true)`), types a paragraph, user B types elsewhere meanwhile; A goes online → both pages show both paragraphs.
- Viewer sees "Read only" and cannot type.
- Comment with @mention → user B gets a notification badge.
- Version history: save a version, change text, restore → the old text is back.
- Search finds a word typed in a page (after persistence).
- Flashcard: create from a selection, review it.
- Run the two-browser test also against `docker-compose.multi.yml` (users connected to different instances).
- Visual check: screenshot the editor and compare to a stored baseline (Playwright `toHaveScreenshot`) for the paper look.

### 11.4 Load test (`pnpm test:load`)
- A Node script starts **N simulated editors** (default 50) as headless Yjs clients on one page, each typing a random character every 200–500 ms for 60 seconds.
- Each client marks its edits with a timestamp; the others record when they receive them. Report **p50 / p95 / p99 end-to-end sync latency**, messages per second, server CPU/memory (from `process.memoryUsage` via a debug endpoint), and finally verify that **all clients end with identical document content**.
- Write the results to `reports/load-<timestamp>.md`. Run it locally against the multi-instance setup, and once against the deployed server (with N small, e.g. 20, to respect free tiers).

---

## 12. Configuration and secrets
- `.env.example` (committed) lists every variable with dummy values: `DATABASE_URL`, `REDIS_URL`, `JWT_SECRET`, `WEB_ORIGIN`, `SERVER_PUBLIC_URL`, `RESEND_API_KEY` (optional), `SUPABASE_URL`, `SUPABASE_SERVICE_KEY`, `STORAGE_BUCKET`, `NODE_ENV`.
- Real `.env` files are git-ignored. Server config is parsed with zod at startup and refuses to start if a required value is missing.
- In production, secrets are set in the hosting dashboards / GitHub Actions secrets only.
- Never print secret values in logs.

---

## 13. Deployment (free tiers)

| Part | Host | Notes |
|---|---|---|
| Web (static build, PWA) | **Vercel** | Build `apps/web`; env `VITE_API_URL`, `VITE_WS_URL` |
| Server (REST + WebSockets) | **Render** web service (Docker) | Free instances sleep after ~15 min idle (cold start ~30–60s). Fly.io is an alternative without sleeping but may need a card |
| PostgreSQL | **Supabase** (or Neon) | Use the direct connection string for migrations, the pooled one for the app |
| File storage | **Supabase Storage** | Private bucket `attachments` |
| Redis | **Upstash** | TLS `rediss://` URL; check that pub/sub is supported on the chosen plan |
| Email | **Resend** | Optional; without a key, emails go to the server log |

These are free-tier limits as I understand them; **verify each provider's current limits before deploying** and note them in the README.

- Cookie note: the web app (Vercel) and server (Render) are on different domains, so the refresh cookie must be `SameSite=None; Secure`. Alternatively, use a Vercel rewrite so `/api` is proxied to the server and the cookie stays first-party (preferred; try this first). WebSockets connect directly to the Render URL using the ticket, so they don't need cookies.
- The client shows a friendly "Waking up the server…" message when the first request takes longer than 3 seconds.

### CI/CD (GitHub Actions)
- `ci.yml` on every pull request and push: install (pnpm cache), lint, typecheck, unit tests, integration tests (Postgres + Redis as service containers), build, Playwright end-to-end (Chromium only, with the server and web started in CI), upload Playwright report on failure.
- `deploy.yml` on push to `main` after CI passes: run `prisma migrate deploy` against production, trigger the Render deploy hook, and let Vercel deploy through its GitHub integration.

---

## 14. Things to note in `docs/decisions.md` (short ADRs)
1. Yjs instead of my own CRDT or operational transformation (OT).
2. Own sync server with y-protocols instead of Hocuspocus or a hosted service.
3. Storing the full document state instead of an update log, and the trade-off.
4. Tickets for WebSocket auth instead of a JWT in the URL.
5. Redis pub/sub for multiple instances, with a persistence lock.
6. Permissions enforced on the server for every message.
7. PostgreSQL full-text search instead of Elasticsearch/Meilisearch (simpler, free).
8. Leitner boxes instead of SM-2 for flashcards (simpler, good enough).

---

## 15. Milestones (≈ 2–3 weeks)

Each milestone ends with: checks green, a git commit, and a short summary to me of what to try by hand.

| # | Days | Milestone | Done when |
|---|---|---|---|
| M0 | 1 | Monorepo scaffold, tooling, Docker Compose (Postgres + Redis), gitleaks, env validation, Prisma schema + migration + seed | `pnpm dev` starts both apps; `pnpm db:seed` works |
| M1 | 1 | **Design system + static paper page**: tokens, fonts, PaperFrame with header boxes, grid styles, app shell with sidebar | I approve the look in the browser (desktop and phone width) |
| M2 | 2 | Auth (signup/login/refresh rotation/logout-all/reset) + API client with auto-refresh | Auth integration tests pass |
| M3 | 2 | Groups, members, roles, invites, notebooks, pages CRUD, trash, templates, Home + Group screens | Permissions matrix test passes |
| M4 | 3 | **Sync server + SyncProvider + Tiptap editor**: tickets, y-protocols, awareness cursors, persistence, viewer enforcement, rate limit, graceful shutdown, IndexedDB offline, PWA | Sync integration tests 1–5 pass; two browsers edit live on my machine |
| M5 | 1 | Multi-instance: Redis bridge, persist lock, `docker-compose.multi.yml` + Nginx | Sync test 6 passes; two-browser test works across instances |
| M6 | 2 | Version history (auto/manual/restore, preview) + comments with anchors, mentions, notifications (REST + live) | Sync tests 7–8 pass; e2e comment + history tests pass |
| M7 | 2 | Editor extras (slash menu, checklist, code, math, images upload, highlights, tables) + search + Ctrl+K + flashcards + export PDF/Markdown + public link | Their e2e tests pass |
| M8 | 1 | Full Playwright suite incl. offline + visual baseline + load test with report | All tests green; load report written with real numbers |
| M9 | 1 | Deploy (Vercel + Render + Supabase + Upstash), CI/CD, README, docs | A friend can sign up through the public URL and edit with me live |

Stretch goals (only after M9): a whiteboard/drawing page type; dark paper style; page outline sidebar from headings; "who wrote this" colouring mode (author highlighting from Yjs); per-page activity feed; keyboard-driven focus mode.

---

## 16. README requirements (final deliverable)
1. Name, one-line pitch, the **live demo link**, and a screenshot/GIF of two people editing on the paper page.
2. Feature list (short).
3. Architecture diagram (Mermaid): browser (React + Yjs + IndexedDB) ↔ WebSocket ↔ sync servers ↔ Redis ↔ PostgreSQL; REST API; storage.
4. "How real-time sync works" in plain words (link to `docs/sync.md`).
5. How permissions are enforced (server-side, per message), with the viewer-attack test as proof.
6. **Test and load results table** from real runs: number of tests, e2e scenarios, load test N editors, p50/p95/p99 sync latency, final consistency check PASS/FAIL. Link to `reports/`.
7. Design decisions (link to `docs/decisions.md`).
8. Local setup in under 5 commands; how to run tests; how to deploy.
9. Known limitations (free-tier cold starts, offline requires opening the page first, etc.).
10. Resume bullet **filled only from real results**, e.g.: "Built CoNote, a real-time collaborative notes app (React, TypeScript, Tiptap, Yjs CRDTs, Node.js, WebSockets, PostgreSQL, Redis). It has offline editing, version history, comments with mentions and server-enforced permissions, and syncs **<N>** concurrent editors with p95 latency of **<X> ms** across 2 server instances."

---

## 17. Rules for Claude Code while building
- Work milestone by milestone and no need to stop after each for my confirmation.
- **The paper look (Section 6.1) is approved by me.** Build it exactly; ask before changing it.
- Keep code simple and readable: small functions, clear names, typed everywhere, no `any`, no clever tricks. Explain non-obvious sync logic with short comments.
- Write tests together with the code.
- Before creating any account, deploying, or running anything that needs my credentials, tell me what you need and wait.
- Never commit secrets; never print secret values.
- If a library's current API differs from what this spec assumes (Tiptap, Yjs, Fastify, Prisma versions), check its current docs, follow the current API and tell me what changed.
- Never write made-up results into the README or reports.
- while commiting to github, strictly, dont include yourself as the contributor. i need to be the only one.
- commit after each phase or wherever you feel is relevant
