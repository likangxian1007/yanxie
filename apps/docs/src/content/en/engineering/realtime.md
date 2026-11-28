---
title: Event bus and real-time push
description: How a write is persisted in the same transaction and given a contiguous per-project seq, how /ws authenticates, replays, deduplicates and keeps heartbeats, and why it can currently only run as a single instance
group: Collaboration & Consistency
order: 400
updated: 2026-11-25
---

Everything that "happens" in Thinkloft goes through one channel: after business code changes the database, it appends an event to the `events` table in passing, and once committed the event is broadcast in-process. The browser's `/ws` connections, agent wakeup routing, the collaboration service, auto snapshots and group notifications are all subscribers to this broadcast. This page covers the channel's data structures, ordering guarantees, the `/ws` frame protocol and the reconnect replay algorithm, and why it can currently only run as a single instance. The body of collaborative documents goes through a different channel (Yjs); see [Collaborative documents (CRDT)](/engineering/collab).

::diagram[event-bus]

## Design goals

| Goal | Approach |
| --- | --- |
| No "ghost events" | Events are written in the same transaction as the business tables and broadcast only after the transaction commits; on rollback nothing is pushed |
| Consumers miss nothing | Within a project, events have a contiguous, gap-free, increasing `seq`, and both client and server keep their books by `seq` |
| Catch up after disconnecting | On reconnect, the client says "where I processed up to" (`afterSeq`) and the server replays from the table |
| Clients only replace | The payload is the complete object after the change, not a diff; the client replaces its cache wholesale by id |
| No extra components | Broadcasting happens in process memory, with no Redis or message queue |

The last one buys simple deployment; for the cost, see [Single-instance boundary](#single-instance-boundary).

## Data structures

### The `events` table

Defined in `apps/server/src/db/schema/agents.ts`:

| Column | Type | Meaning |
| --- | --- | --- |
| `id` | bigserial | Global auto-increment primary key, used only for storage |
| `seq` | bigint | Contiguous sequence number **within the project**; consumers rely only on this |
| `project_id` | text | Owning project; cascade-deleted when the project is deleted |
| `thread_id` | text, nullable | Related thread, used to route events to thread agents and to filter personal-thread visibility |
| `type` | text | Event type, e.g. `message.created`, `document.updated` |
| `payload` | jsonb | The complete object after the change; deletion events carry only the `id` |
| `actor` | jsonb | Who did it: a member, an agent or the system |
| `created_at` | timestamptz | Write time |

The unique index `events_project_seq_uq (project_id, seq)` guarantees no duplicate sequence numbers within a project. The counter is `projects.event_seq` (`apps/server/src/db/schema/core.ts`), default 0.

The list of event types is `EVENT_PAYLOADS` in `packages/shared/src/events.ts`, merged from several groups (core, collaboration, library, versioning, research, sharing, project to-dos and others), and each type has a zod schema. The convention is **append only, never rename or delete**: older clients simply ignore types they don't recognize.

There is no job in the code that periodically purges `events`; events are kept for the life of the project. The only bulk deletion happened in migration `apps/server/drizzle/0027_streamline_workspace.sql`, which removed old event types left over from retired features.

### Ephemeral events

High-frequency data that doesn't need replay is not persisted and goes through `bus.ephemeral`: no `seq`, pushed only to connections that are online at the moment. Currently this is mainly `agent.delta`, the incremental text of an agent's streaming output (`packages/shared/src/events.ts`), emitted by `apps/server/src/agents/runtime/turn.ts` each time the model returns a chunk of text. The complete reply is persisted as a message and steps when the turn ends, so a disconnect only loses the "typing" animation.

## Write path and seq allocation

`EventBus` (`apps/server/src/realtime/bus.ts`) has just three write methods:

```ts
// inside a transaction: record first, emit after commit
const ev = await db.transaction(async (tx) => {
  ...write business tables...
  return bus.record(tx, { projectId, threadId, type, payload, actor });
});
bus.emit(ev);

// outside a transaction: publish = open its own transaction to record + emit after commit
await bus.publish({ projectId, type, payload, actor });
```

The core of `record` is two statements:

```sql
UPDATE projects SET event_seq = event_seq + 1 WHERE id = $project RETURNING event_seq;  -- get the seq
INSERT INTO events (project_id, seq, thread_id, type, payload, actor) VALUES (...);
```

The first `UPDATE` takes a row lock on the project's row and holds it until the transaction commits. So two concurrent write transactions in the same project queue up here: whoever gets the lock first is numbered first and commits first, and the next one must wait for that commit before it can get the next number. This rules out "seq 11 commits before seq 10": when a consumer sees 11, 10 is guaranteed to be readable already, so replaying by `seq > afterSeq` never misses anything.

The cost is that write transactions within one project are serialized on this row. Projects don't affect each other, and a research group's write rate is far below this lock's throughput, so correctness was chosen here.

`emit` calls each listener in turn in memory; if a single listener throws, it is only logged and does not affect the other listeners (`apps/server/src/realtime/bus.ts`).

## Subscribers

The callers of `bus.onEvent` are the complete set of consumers of this bus:

| Subscriber | Location | What it does with events |
| --- | --- | --- |
| `/ws` push | `apps/server/src/realtime/ws.ts` | Pushes to online project members; disconnects when a member is removed or the project is archived |
| Real-time permission cache | `apps/server/src/realtime/access.ts` | Maintains the personal-thread owner table and the removed-member table |
| Collaboration service | `apps/server/src/realtime/collab.ts` | Disconnects `/collab` connections when a member is removed, a role changes or the project is archived |
| Agent routing | `apps/server/src/agents/runtime/index.ts` | Decides which session to wake and writes `agent_wakeups`; see [Roles, wakeups and routing](/engineering/agent-roles) |
| Auto snapshots | `apps/server/src/modules/versioning/service.ts` | Saves versions at intervals after documents, Notebooks and files change; see [Versioning](/engineering/versioning) |
| Group notifications | `apps/server/src/modules/notify/pump.ts` | Forwards events to group bots when `NOTIFY_ENABLED` is on |
| Research spaces, paper Q&A, external access | `modules/research/hooks.ts`, `modules/library/qa-routes.ts`, `modules/integrations/results.ts` | Their own follow-up processing |

Agent wakeups do not rely on re-reading the `events` table: when the router receives an event in memory, it writes the entries to be delivered into the `agent_wakeups` table, and after a process restart it recovers from that table (`apps/server/src/db/schema/agents.ts`).

## The /ws protocol

Frames are defined in `packages/shared/src/ws.ts`; all are JSON text frames.

### Client → server

| `op` | Fields | Purpose |
| --- | --- | --- |
| `ping` | — | Application-level heartbeat |
| `subscribe` | `projectId`, `afterSeq` (default 0), `replay?` | Subscribe to a project and request replay of events with `seq > afterSeq` |
| `unsubscribe` | `projectId` | Unsubscribe |
| `presence` | `projectId`, `view`, `objectId`, `activity` | Report which page you are looking at and whether you are typing (`viewing` / `typing` / `editing`) |

`replay` removes an ambiguity: in the old semantics, `afterSeq = 0` meant "real-time events only", yet a freshly created project's latest seq is legitimately 0. With `replay: true`, 0 is also treated as a lower bound for replay.

### Server → client

| `op` | Fields | Meaning |
| --- | --- | --- |
| `ready` | `userId`, `serverTime` | Authentication passed |
| `pong` | — | Reply to `ping` |
| `subscribed` | `projectId`, `latestSeq` | Replay finished; real-time events from here on |
| `event` | `event` | One persisted project event (with `seq`) |
| `ephemeral` | `projectId`, `type`, `payload` | An ephemeral event, such as `agent.delta` |
| `presence` | `projectId`, `members` | The state of every current online connection in that project |
| `resync` | `projectId`, `latestSeq` | The gap is too large; refetch everything over REST |
| `error` | `code`, `message` | E.g. `forbidden`, `bad_frame`, `internal` |

Close codes (`packages/shared/src/ws.ts`): `4401` not signed in or token invalid, `4403` no permission or origin not allowed. The browser client stops reconnecting when it receives either of these codes (`apps/web/src/lib/ws.ts`).

## Handshake and authentication

The `/ws` handler (`apps/server/src/realtime/ws.ts`) does the following in order:

:::steps
1. **Check the origin**: `isAllowedOrigin` requires the `Origin` sent by the browser to equal the origin of `PUBLIC_URL`, or to match the request's Host (`X-Forwarded-Host` when behind a proxy); otherwise it closes with `4403`. Non-browser clients without an `Origin` header are let through and left to the identity check that follows (`apps/server/src/realtime/access.ts`).
2. **Attach the listener before authenticating**: the client may send frames right after the handshake, so the `message` listener is registered first, frames that arrive before authentication completes are queued, and they are processed in order afterwards.
3. **Identify the caller**: an API token (`Authorization: Bearer …`) takes precedence, then the session cookie `srh_session`; with neither, `4401`. Token connections are also tracked by `watchApiTokenSocket`, and when the token is revoked or expires they are actively disconnected with `4401` (`apps/server/src/modules/integrations/service.ts`).
4. **Send `ready`**, then process the queued frames.
:::

On subscribe, `canAccessProject` requires the user to be a project member and the project not to be archived; when a token restricts projects, projects outside its scope are always treated as no permission. In non-production environments with `REALTIME_DEV_ANON` explicitly turned on, unauthenticated `/ws` connections are admitted as anonymous guests, purely for local frontend debugging; `/collab` and REST are unaffected by this switch and always require sign-in (`apps/server/src/realtime/access.ts`, `apps/server/src/config.ts`).

### Per-event filtering

Being able to subscribe to a project doesn't mean seeing every event in it. `canSeeEvent` decides synchronously before pushing (a hot path that only checks memory):

- `inbox.*` is pushed only to the item's `userId`.
- Every event of a personal thread (`kind = personal`) is pushed only to its owner.
- Documents and papers in personal spaces, along with their comments, versions and proposals, are pushed only to the owner and the people they are shared with (`apps/server/src/realtime/audience.ts`); the rule fails closed: anything registered as a personal resource is filtered.
- A member who has been removed from the project receives no further events from it.
- Old event types from retired features (prefixes such as board, legacy to-do tables, review and plan) are no longer sent on reconnect either.

The caches these checks depend on are loaded in one batch from the database the first time a project is subscribed, and are then maintained incrementally by events such as `thread.created`, `thread.updated`, `member.removed` and `member.joined`. The catch-up endpoint for when WebSocket is unavailable, `GET /api/v1/projects/:projectId/events`, reuses the same filtering (`apps/server/src/modules/projects/index.ts`). For the detailed permission model, see [Permission model](/engineering/permissions).

## Replay and deduplication algorithm

At subscribe time, two data sources overlap: historical events in the database, and new events arriving in real time during the subscription. The server's approach is "buffer first, replay next, then flush by seq":

```ts
on subscribe(projectId, afterSeq, replay):
  if (!canAccessProject) → error forbidden
  register the connection; buffering[projectId] = []   // from now on, real-time events go into the buffer first
  check canAccessProject again                          // covers removal/archiving between auth and registration
  latest = projects.event_seq
  if replay && latest - afterSeq > 1000:
    send resync(latest); sentSeq = latest       // gap too large: have the client refetch everything
  else if replay:
    history = events where seq > afterSeq order by seq limit 1000
    sentSeq = afterSeq; for e in history: sendEvent(e)
  for e in buffering: sendEvent(e)             // sendEvent skips events with seq <= sentSeq
  delete the buffer; send subscribed(max(latest, sentSeq)); send presence
```

`sendEvent` tracks the highest seq already pushed per connection and per project, and drops anything with `event.seq <= sentSeq`. Events of a project are therefore pushed to the client strictly increasing, with no duplicates and no gaps. The threshold 1000 is `WS_RESYNC_THRESHOLD` (`packages/shared/src/ws.ts`).

The REST catch-up endpoint returns 500 events per page by default and at most 1000 (`packages/shared/src/api.ts`); the `X-Next-Event-Seq` response header gives the cursor for the next page. After filtering, an entire page may be invisible, so the cursor advances by the raw page, and an empty page must not be taken as the end (`apps/server/src/modules/projects/index.ts`).

## Browser client

`RealtimeClient` (`apps/web/src/lib/ws.ts`) is a global singleton; when a project page is entered, `useProjectRealtime` (`apps/web/src/lib/realtime.ts`) connects and subscribes.

### Replay lower bound

The first screen's data comes from REST, and the `/ws` subscription is established a little later. If the subscription asked only for real-time events, the events in between would be lost. So the subscription must carry a lower bound "no later than the first-screen data", taken as the minimum of the following two (`apps/web/src/lib/realtime-cursor.ts`):

- The project's `eventSeq` returned by `/auth/me`. The app shell waits for `me` before rendering the page, so the page's REST data is never older than it.
- The seq this tab had processed up to when it last unsubscribed from this project.

Replaying a few extra events has no side effects: events carry complete objects, and `applyEvent` replaces them wholesale by id. The client also deduplicates by seq itself, so duplicate `event` frames are not dispatched to the page. On `subscribed` or `resync` the cursor advances to `latestSeq`; on `resync`, every query cache under `['p', projectId, …]` and the inbox are invalidated and refetched wholesale (`apps/web/src/lib/realtime.ts`).

### Reconnection and heartbeats

| Parameter | Value | Source |
| --- | --- | --- |
| Client `ping` interval | 25 seconds | `WS_PING_INTERVAL_MS`, `packages/shared/src/ws.ts` |
| Watchdog | If no frame at all arrives within interval × 1.8 = 45 seconds, actively close with `4000` and reconnect | `apps/web/src/lib/ws.ts` |
| Reconnect backoff | Starts at 0.5 seconds and doubles exponentially, capped at 10 seconds, multiplied by a random jitter of 0.85–1.15 | `apps/web/src/lib/ws.ts` |
| Server protocol-level heartbeat | Sends a WebSocket ping every 30 seconds; connections that didn't answer the previous round with a pong are terminated | `HEARTBEAT_MS`, `apps/server/src/realtime/ws.ts` |
| Per-frame limit | 5 MiB (shared by `/ws` and `/collab`) | `apps/server/src/app.ts` |

When the server terminates a dead connection, it also clears that connection's presence and broadcasts the change. After a successful reconnect, the client resubscribes each project with the highest seq it has processed, and the server replays from there; that is the whole of "replay by afterSeq after a disconnect".

On close code `4401` / `4403`, or `forbidden` in an `error` frame, the client concludes that access has changed: it unsubscribes from that project, drops all of its query caches and refetches `/auth/me` (`apps/web/src/lib/realtime.ts`).

## Presence

Presence is not persisted; it exists only in the `/ws` process's memory, organized as "project → connection id → state" (`apps/server/src/realtime/ws.ts`). Each state contains `userId`, name, avatar color, `view`, `objectId`, `activity` and `lastSeenAt`; any change broadcasts the complete list to all connections of that project.

The client derives `view` and `objectId` from the route (for example `/p/:pid/threads/:id` → `thread` + the thread id) and reports again when the route changes. The input box's "typing" state reports `typing` at most once every 3 seconds, and returns to `viewing` 4 seconds after typing stops (`apps/web/src/lib/realtime.ts`).

Cursors in collaborative documents don't go through here but through Yjs awareness; see [Collaborative documents (CRDT)](/engineering/collab#cursors-and-presence).

## Permission changes take effect in real time

Authentication at handshake time is not good forever. When the following events arrive, `/ws` immediately handles the affected connections (`apps/server/src/realtime/ws.ts`):

| Event | Handling |
| --- | --- |
| `member.removed` (the removed member is this user) | If subscribed only to this one project: send `error forbidden`, then close with `4403`; otherwise just leave this project |
| `project.updated` with `archivedAt` | Leave the project and send `error forbidden` |

For the corresponding disconnect logic on the `/collab` side, see [Collaborative documents (CRDT)](/engineering/collab#disconnecting-on-permission-changes).

## Single-instance boundary

The `app` container is the only business process, and the following state exists only in this process's memory:

| State | Location | What happens with multiple instances |
| --- | --- | --- |
| Event listeners | `EventBus.listeners`, `apps/server/src/realtime/bus.ts` | Events committed on instance A are not received by browsers connected to instance B, nor by B's agent routing |
| Presence | `presence`, `apps/server/src/realtime/ws.ts` | Each instance sees only the people connected to itself |
| Visibility caches | Personal-thread owners, removed members, personal-resource audiences, `access.ts` / `audience.ts` | Maintained incrementally by events; they go stale when events from elsewhere don't arrive |
| Token connection table | `apps/server/src/modules/integrations/service.ts` | Revoking a token can only disconnect connections on this instance |
| Live Y.Docs | Hocuspocus document table, `apps/server/src/realtime/collab.ts` | The same document has a separate in-memory copy on each of two instances, and neither sees the other's edits |

So for now it can only run as a single instance. A comment in `bus.ts` spells out the extension point: with multiple instances, replace the in-memory broadcast with Postgres `LISTEN/NOTIFY`, and callers of `record` / `emit` / `publish` need no changes. The events themselves are already in the database with contiguous seqs, so that part naturally supports multiple instances; what's missing is cross-instance broadcasting, presence aggregation, and either routing all connections to the same collaborative document to one instance or syncing Yjs updates between instances. None of that exists in the code yet.

For a research group's load, a single Node process is enough; in exchange, deployment needs only one app container plus one database, with no Redis or message queue to maintain.

## FAQ

**The page doesn't update in real time; I have to refresh to see others' changes.** Check the connection state first: the client won't reconnect after `4401` / `4403`, which usually means your sign-in expired or you were removed from the project; sign in again or re-enter the project. When the network flickers, the client reconnects automatically with backoff and replays, waiting at most about 10 seconds between attempts.

**After being offline for a long time, the whole page flickered when I came back.** When the gap exceeds 1000 events, the server sends `resync` and the client refetches all project data; this is expected.

**An agent's streaming text didn't resume after a disconnect.** `agent.delta` is an ephemeral event and is not replayed; when the turn ends, the complete reply is persisted as a message and displays normally then.

For the unified security rules (Origin checks, non-members always get 404 and so on), see [Security](/engineering/security).
