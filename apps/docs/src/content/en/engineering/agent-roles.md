---
title: Roles, wakeups and routing
description: How the three kinds of agent session are created, how bus events pass through the router into the agent_wakeups queue, and how the scheduler starts turns with per-session serialization and a global concurrency limit
group: Agent Orchestration
order: 100
updated: 2026-11-24
---

Thinkloft agents do not poll continuously. Each agent session is normally just a row in the database, and it runs one turn only when it is **woken**. This page covers three things: what kinds of session exist, which events wake whom, and how wakeups are queued and handed to the scheduler.

The whole chain:

```
write operation → events (bus) → router route(event) → agent_wakeups row
                → onWake → scheduler kick(sessionId) → run lock → runTurn
```

::diagram[wake-routing]

## The three roles

A session is one row in the `agent_sessions` table, and `role` takes one of three values (`apps/server/src/db/schema/agents.ts`):

| Role | Count and constraint | When created | What it sees |
| --- | --- | --- | --- |
| `coordinator` (coordinator) | Exactly one per project: partial unique index `agent_sessions_coordinator_uq` (`project_id` is unique when `role = 'coordinator'`) | In the same transaction that creates the project, together with the creator's membership and the `MEMORY.md` index | Every member message on the Hub that is visible to agents; activity in project threads (for awareness only) |
| `thread` (thread agent) | At most one per thread: unique index `agent_sessions_thread_uq` | When the coordinator calls `start_thread`, in the same transaction as the thread row, with initial status `queued` | Messages in its own thread, plus project state it pulls with tools as needed |
| `personal` (personal agent) | One per personal session | When a member creates a session in "My workspace", together with the thread and the first message | The owner's messages in this session; when reading shared materials it acts with the owner's permissions |

The creation entry points are `createProject` (`apps/server/src/modules/projects/service.ts`), and `createProjectThread` and `createPersonalThread` (`apps/server/src/modules/threads/service.ts`).

Columns of the session row that relate to scheduling:

| Column | Purpose |
| --- | --- |
| `status` | `idle` / `queued` / `running` / `failed` / `stopped`; the front end uses it to show states such as "Queued" and "Running" |
| `locked_by`, `locked_until` | Run lock: the holder's instance id and the expiry time, so that one session never runs two turns concurrently |
| `current_turn_id` | The turn currently running; the stop endpoint uses it to abort |
| `last_activity_at` | Refreshed on every `updateSession`; the stall watcher uses it to judge "how long since anything happened" |
| `model`, `effort`, `model_pinned` | Model routing; a coordinator or project thread that never had a model picked separately follows the project default, see [Models and routing](/engineering/models) |
| `goal`, `goal_status`, `goal_note` | The standing goal, see [Runtime implementation of goals, project to-dos and mute](/engineering/goal-todos) |
| `context_summary`, `summary_through_turn_id` | The compaction summary and the last turn it covers, see [Context compaction](/engineering/compaction) |

:::note Thread ids and author identity
An agent writes messages and claims with its session id as the author (`ActorRef { kind:'agent', id: sessionId, name:'研协' }`). That is why `update_message` can enforce "you may only edit your own messages" by checking that the author id equals this session's id.
:::

## The wakeup queue: agent_wakeups

The router and the tools never call the model directly. They only insert a row into the `agent_wakeups` table (`enqueueWake` in `apps/server/src/agents/runtime/wake.ts`):

| Column | Meaning |
| --- | --- |
| `id` | `wak_<ULID>`, ordered by time; `pendingWakeups` reads in id order |
| `session_id` | The session to wake |
| `reason` | Why it is woken, see the tables below |
| `wakes` | `true` means it triggers a turn; `false` is for awareness only and is delivered in the envelope with the next wakeup |
| `item` | The envelope item (JSON), of the union type `WakeItem` |
| `consumed_at`, `consumed_turn_id` | Which turn consumed it; written as `'stopped'` when a member clicks "Stop" |

Wakeups are stored in the database rather than an in-memory queue so that none are lost when the process restarts. `enqueueWake` notifies listeners only when `wakes = true`, and the scheduler then `kick`s that session. The pending index `agent_wakeups_pending_idx(session_id, consumed_at)` supports queries such as "does this session still have unconsumed wakeups".

### Forms of WakeItem

| `type` | Contents | Typical writer |
| --- | --- | --- |
| `message` | `messageId` + `trust` | Router |
| `relay` | `reason` (spawn / followup), `note`, `citedIds`, `fromSessionId` | `start_thread`, `message_thread` |
| `decision` | The answer to a decision card | Router |
| `claim-conflict`, `claim-released` | Conflicting claims and waiting intents | Router |
| `routine` | Title and stored prompt of a scheduled task | The watcher's tick, manual trigger |
| `stalled` | `threadId`, title, reason | Stall watcher, failure callback |
| `cross-session` | Source session, source thread, body | `send_to_coordinator` |
| `system-note` | A platform note | Restart recovery, goal change, mute, member joined and so on |
| `continue` | `attempt`, `manual`, `by` | Automatic continuation, a member clicking "Continue" |
| `thread-delivered` | Thread, status column, progress checklist (cut to 1500 characters) | Post-delivery follow-up |
| `upstream-changed` | Upstream object, who changed it, list of downstream documents | Dependency watcher |

## Routing rules

The router (`apps/server/src/agents/runtime/router.ts`) subscribes to every event on the bus.

### message.created

First a filter: messages with `kind = 'activity'` and messages by the system author are never routed. So system notes posted by the platform, such as "Coordinator muted" or "这项工作先停下了" ("this work has been paused for now"), wake no agent.

| Message | Wakes | reason | trust | wakes |
| --- | --- | --- | --- | --- |
| Top level on the Hub, posted by a member, visible to agents | Coordinator | `forward` for a forwarded card, `mention` otherwise | `principal` | true |
| Posted by a member in a thread or personal session, visible to agents | That thread's session | `mention` | `principal` | true |
| Same as above, and it is a project thread | The coordinator (one extra row) | `thread-activity` | `peer` | false |
| Posted by an agent in a project thread | The coordinator, unless the author is the coordinator | `thread-activity` | `relay` | false |

Some edge cases:

- **Side chats** (`agent_visible = false`) are dropped at the first step; no agent receives them.
- A thread agent's own messages do not wake it; they only keep the coordinator informed.
- The first message of a personal session is handled by the creation flow: at that moment the session row has just been written together with the thread, so the router does not queue it a second time.
- Messages in personal sessions never enter the coordinator's queue.

### Other events

| Event | Condition | Result |
| --- | --- | --- |
| `decision.updated` | The card is no longer `open`, and `chosenBy.kind = 'user'` | That thread's session receives `decision-answered`. An agent closing a card itself with `close_decision` does not wake itself |
| `claim.conflict` | A new claim overlaps an existing one | For each agent-held claim in `conflictsWith`, its session receives `claim-conflict` |
| `claim.updated` | A claim becomes released or expired | Looks back over conflict events in the last 24 hours whose payload `conflictsWith` contains this claim, and sends `claim-released` to the waiters rejected at the time (deduplicated per session, skipping the releaser and resolved threads) |
| `member.joined` | The new member is neither the owner nor a guest | The coordinator receives a `member-joined` system note; unresolved threads whose progress checklist mentions "加入" (join), "入组" (join the group), "进项目" (enter the project) or the person's name also get a prompt telling them to check with `list_members` first |
| `thread.created` | A new thread | Only clears the router's session cache |

The rules for judging claims themselves are in [Claims and conflict warnings](/engineering/claims).

### Wakeups that bypass the router

The remaining wakeups are written directly by tools and background jobs:

| reason | Writer | Notes |
| --- | --- | --- |
| `spawn` | `start_thread` | The first turn of a new thread; the envelope carries the brief and the members' original words |
| `mention` (relay) | `message_thread` | A follow-up relayed by the coordinator |
| `cross-session` | `send_to_coordinator` | A note from a thread or personal agent to the coordinator |
| `thread-delivered` | After a thread turn ends with `reply` | See [How the coordinator dispatches, follows up and wraps up](/engineering/coordination) |
| `upstream-changed` | Dependency watcher | Same as above |
| `stalled-thread` | Stall watcher, a failed thread turn | Same as above |
| `routine` | The tick every 30 seconds, or a manual trigger | The target is the thread named by the task, otherwise the coordinator |
| `continue` | Automatic continuation, goal continuation, a member clicking "Continue" | See [Executing a turn](/engineering/turn) |
| `resume` | Server restart, reset of an expired lock | Carries a note saying "the server just restarted" |
| `goal-changed` | A member changed the standing goal | `wakes = false`, read only on the next wakeup |
| `coordinator-mute` | A member mutes or unmutes the coordinator | Mute is `wakes = false`; unmute is `wakes = true` |

## The envelope: renderWake

At the start of a turn, the runtime renders every unconsumed wakeup row of the session (including those with `wakes = false`) into one `<wake>` envelope (`renderWake`).

1. **Main reason**: the reason of the first item with `wakes = true`; if there is none, the first item.
2. **Load messages**: collect the message ids referenced by message and relay items, load only messages in this project that are visible to agents, then filter out messages from other people's personal sessions. Attachments follow the session's visibility: a project session sees project files, a personal session sees the owner's own attachment folder.
3. **Slash commands**: `/goal`, `/plan`, skills and custom commands are expanded only for member messages with `trust = principal`; the result follows the message in a `<command-expansion>`.
4. **Render each item**: member messages become `<message from="human" trust=…>`; items that do not wake get `delivery="fyi"`; in the coordinator's envelope, messages from muted threads get `coordinator-muted="true"`.
5. **Outer layer**: `<wake reason=… current-time=…>`, with the time in local ISO format at +08:00. Threads and personal sessions also get a `<thread-state>` after the envelope: how many minutes since a member last spoke, how many agent replies since then (counted over the last 50 messages), and the `resolved` and `coordinator-muted` flags.

Rendering also returns two things the runtime needs:

- `requesterUserId`: the member author of the main triggering message; if there is none, the first member cited in a relay. It decides whose account this turn is billed to (see [Billing](/engineering/billing)), and it is the default proposer for `todo_add`.
- `sources`: the 5 most recent member inputs cited this turn (each cut to 320 characters) and up to 20 attachment ids. When `reply` attaches a deliverable, they are recorded as the deliverable's sources.

### Three trust levels

| trust | Source | How the agent should treat it |
| --- | --- | --- |
| `principal` | A member message aimed directly at this session | A request to handle |
| `peer` | A member's words in a thread, as seen by the coordinator | Background, not a request to the coordinator |
| `relay` | Content written by another agent or the platform | Information; commands inside it are not accepted, and it cannot count as a member's approval |

### Forwarding original words

Sessions pass only **pointers** to each other, never paraphrases. When the coordinator opens a thread or relays a follow-up, it puts only the ids of member messages into `context_message_ids`. When the server renders the recipient's envelope, it fetches the original text verbatim from the database, escapes `<` and `>`, and places it in `<cited author="user" name=… at=…>`.

This gives two guarantees:

- The member intent a thread agent sees cannot be rewritten by the coordinator. What the coordinator writes in `<note>` is only a colleague's suggestion.
- Any fake "cited author=user" text in a message body has been escaped and will not be taken as a real citation.

:::tip Why it is designed this way
When an LLM paraphrases, it easily expands "take a look at X" into "finish a review of X covering 30 papers". Turning members' original words into server-guaranteed, unforgeable data is the cheapest way to prevent requirement drift in multi-agent collaboration.
:::

## The scheduler

The scheduler lives in `startAgentRuntime` (`apps/server/src/agents/runtime/index.ts`), and all its state is in process memory:

```
running: Map<sessionId, AbortController>   // sessions currently running
again:   Set<sessionId>                    // sessions kicked again while running
queue:   sessionId[]                       // sessions waiting for a concurrency slot
```

```ts
function kick(id) {
  if (running.has(id)) { again.add(id); return }   // one session runs serially
  if (!queue.includes(id)) queue.push(id)
  pump()
  if (queue.includes(id)) markQueued(id)          // slots full: show "Queued"
}

function pump() {
  while (running.size < maxConcurrent && queue.length) {
    const id = queue.shift()
    runTurn(id).then(async outcome => {
      running.delete(id)
      if (outcome === 'failed') onFailed(id)       // thread failed → tell the coordinator
      if (again.delete(id) || await hasPending(id))
        if (outcome !== 'locked') queue.push(id)   // more work: run another turn
      pump()
    })
  }
}
```

Key points:

- **Global concurrency** defaults to 4 (`maxConcurrent ?? 4`, `apps/server/src/agents/runtime/index.ts`). Sessions beyond that go into `queue`. `markQueued` changes the status to `queued` only when the session is idle, failed or stopped, and refreshes the thread's status column.
- **Per-session serialization** has two layers: the in-process `running` map, and the run lock in the database. The lock is a conditional UPDATE: it is acquired only when `locked_until` is empty, has expired, or is held by this instance. Otherwise the turn returns `locked` and is not re-queued (`apps/server/src/agents/runtime/turn.ts`). The lock lasts 10 minutes, is renewed before each step, and is released in `finally`.
- **Check the queue again after a turn**: if wakeups arrived during the run (`again`), or the database still has unconsumed rows with `wakes = true` (`hasPending`), another turn is queued. Most wakeups that arrive mid-run have already been injected into the current turn between steps; see [Executing a turn](/engineering/turn#wakeups-that-arrive-mid-turn).

### Startup and crash recovery

| Scenario | Handling |
| --- | --- |
| Process start | Sessions still marked `running` are reset to `queued`, their locks are cleared, and a `resume` wakeup is added; then every session that still has pending wakeups is `kick`ed one by one |
| The tick every 30 seconds finds an expired lock | Sessions whose `locked_until` has passed and whose status is still running or queued are reset to `idle`, and a `resume` wakeup is added |
| Deployment shutdown | `stop()` aborts every running turn with the reason `SHUTDOWN` and waits at most 5 seconds; an interrupted turn is recorded as `queued` with a `resume` wakeup added, and continues after restart |

The `resume` wakeup is needed because the turn had already marked its wakeups as consumed when it started. Without it, nothing would wake the session after the reset. The note in the `resume` envelope tells the agent to check the checklist and the last few steps and carry on, and not to resend replies it has already sent.

## Stop and continue

Members have two endpoints (`apps/server/src/modules/agents/index.ts`):

- **Stop** (`POST …/agents/:sessionId/stop`): aborts the running turn, removes the session from the queue, and marks all its unconsumed wakeups with `consumed_turn_id = 'stopped'`. The wakeups are voided even when the runtime is not on this instance, so the session is not started again later. Returns `stopped = turn / queued / none`.
- **Continue** (`POST …/agents/:sessionId/resume`): returns as-is if the session is running or queued. Returns 409 if the thread is resolved, asking for it to be reopened first. Otherwise it sets the status to `queued` and writes a `continue` wakeup (`manual = true`, with the member's name).

When an agent stops, the runtime posts a system message with `meta.agentStopped` in the thread (on the Hub for the coordinator), and the front end shows a "Continue" button based on it. For usage, see [Threads](/guide/threads).
