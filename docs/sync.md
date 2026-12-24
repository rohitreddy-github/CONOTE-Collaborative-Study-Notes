# How real-time sync works

## The short version

- Each page is one **Yjs document** (`Y.Doc`). An edit is a small binary **update**. Updates can be applied in any order, any number of times, and every copy ends up the same. That property is what makes live collaboration and offline merging work without a central "who wins" rule.
- **Awareness** is a separate, temporary channel for cursors, selections, names and colours. It is never saved.
- The browser keeps its copy of each opened page in **IndexedDB**, so pages open instantly and edits made offline are kept. When the connection comes back, the two sides exchange what the other is missing.
- The server keeps the live document in memory while anyone is connected, relays updates, enforces permissions **on every message**, and saves the document to PostgreSQL.

## Messages

Every WebSocket frame starts with a varint message type (`packages/shared/src/protocol.ts`):

| Type | Name | Payload |
|---|---|---|
| 0 | SYNC | y-protocols sync: step 1 (state vector), step 2 (missing updates), or a live update |
| 1 | AWARENESS | y-protocols awareness update |
| 2 | CONTROL | JSON: `HELLO` (your role), `ERROR` (e.g. `READ_ONLY`), `PERMISSION_CHANGED`, `PAGE_DELETED`, `VERSION_RESTORED`, `COMMENTS_CHANGED` |

## A connection, step by step

1. The client asks `POST /api/sync-ticket` for a ticket (random 32 bytes, stored in Redis for 30 s together with user and page).
2. It opens `wss://…/sync?ticket=…`. The server consumes the ticket with `GETDEL` (single use), loads the user's current role, and replies with `HELLO {role}`. Unknown or reused ticket → close `4401`; no access → `4403`.
3. Both sides send **step 1** (their state vector). Each answers the other's step 1 with **step 2** (exactly the updates the other lacks). After this, both have everything.
4. From then on, every local change is sent as an **update**; the server applies it to its copy and forwards it to the other sockets on that page and to the other instances through Redis.

### Batched fan-out

The server does not forward each update the moment it arrives. Updates that arrive during one turn of the
Node event loop are collected and sent at the end of that turn (`setImmediate` in `DocManager.flush`):

- Sockets that sent none of the queued updates get one message: all of them merged with `Y.mergeUpdates`.
- A socket that sent some of them gets the merge of the *others* only, so nobody receives their own edits back.
- One Redis publish carries all updates that came from local sockets.

Why: with 50 editors, forwarding one by one meant about 7,000 socket writes per second for about 140 edits per
second, and the CPU profile showed most busy time inside `writev`. With batching, p95 latency at 50 editors on one
server went from 7,659 ms to 78 ms (runs 4 and 5 in `reports/investigation/`). Yjs updates are commutative and a
merged update is equivalent to its parts, so batching never changes the final document, only how many frames carry it.

## Permissions per message

The server never trusts the client's idea of its role:

- From a **viewer**, step 2 and update messages are **dropped** and answered with `ERROR READ_ONLY` (throttled). Awareness is allowed, so viewers still show up as present. The "viewer attack" integration test sends raw update frames from a viewer and checks the document is unchanged on the server and for other clients.
- When a role changes or a member is removed, a `control` event over Redis reaches every instance; affected sockets get `PERMISSION_CHANGED` (or are closed with `4403`).
- Each connection has a token bucket of 60 updates per second; after 10 s of continuous limiting it is closed with `4429`. Frames above 1 MB are rejected by the WebSocket server.

## Saving

- Changes mark the document dirty; it is saved 2 s after the last change, when the last user leaves, and on shutdown.
- A save runs in one transaction: lock the page row (`SELECT … FOR UPDATE`), **merge the stored state into the live document**, then write the full state plus extracted plain text, preview text, title/subject/date from the document's `meta` map, and the full-text search vector.
- Because of that merge, two instances saving the same page can never drop each other's edits: whichever saves second already contains the first one's state. The Redis lock `persist:<pageId>` (SET NX, 3 s) only stops instances from doing the same work twice.
- A page leaves server memory only after a successful save. If the database is unreachable, the document stays in memory and the save is retried, so no edit is dropped (integration test "a failed save keeps the doc in memory").
- An automatic version (snapshot) is taken every 10 minutes while a page is being edited and when the last user leaves (lock `snapshot:<pageId>`). Named versions are saved with Ctrl/Cmd+S.

## Several server instances

| Redis channel | Purpose |
|---|---|
| `doc:<pageId>` | Updates, tagged with the sending instance's id so it ignores its own |
| `aw:<pageId>` | Awareness updates |
| `sync-request:<pageId>` | A newly loading instance asks the others to publish their full state |
| `control` | Permission changes, deletions, restores, comment changes (handled by every instance) |
| `user:<userId>` | Notification events for `/user-events` sockets |

When an instance loads a page from the database, it waits briefly (250 ms) for other instances that already hold the page in memory to send newer state.

## Restoring a version

Restoring never deletes history. The server replaces the document's content with copies of the old version's nodes (and the old meta values) **in one Yjs transaction**, so every connected client receives it as a normal update. Then it saves immediately and records a new `restore` version. Other instances learn about it through `control` and tell their clients (`VERSION_RESTORED`).

## Offline and reconnecting (client)

- `y-indexeddb` stores every change locally first. The editor connects only after the local copy has loaded.
- `SyncProvider` reconnects with exponential backoff (0.5 s doubling to a 30 s cap, ±25 % jitter) and a fresh ticket for each attempt; it reacts to the browser's `online`/`offline` events.
- The service worker (vite-plugin-pwa) caches the app shell, so a page opened before can be opened and edited with no network.

## Comment anchors

A comment thread stores two **Yjs relative positions** (start and end), not character offsets. Relative positions point at specific characters in the CRDT, so they keep pointing at the same text while others insert or delete around it. The client converts them back to editor positions to draw the yellow highlight.

## Graceful shutdown

On SIGTERM the server stops accepting connections, ignores incoming messages, saves every dirty document, and closes sockets with code `1012` (service restart), so clients reconnect immediately, usually to another instance.
