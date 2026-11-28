---
title: How the coordinator dispatches, follows up and wraps up
description: Server-side semantics of start_thread and message_thread, the single-writer constraint, post-delivery wakeups, upstream change sync, the stall watcher and the no-progress hint, and branching into a new thread
group: Agent Orchestration
order: 120
updated: 2026-11-25
---

The coordinator is the single dispatch hub of each project. It does no hands-on work itself. Instead it splits members' requests into threads, relays follow-ups to threads, and moves things to the next step when a thread delivers or gets stuck. This page covers only **what the server enforces**. How the coordinator "should judge" is written in the prompt `apps/server/prompts/coordinator.md`; for product usage, see [Coordinator](/guide/coordinator).

::diagram[coordinator-dispatch]

## Single writer

A thread has only one voice. This rule is not enforced by the prompt but guaranteed by the signatures in the tool layer (`apps/server/src/agents/tools/messaging.ts`):

| Constraint | How it is implemented |
| --- | --- |
| A thread agent can only write in its own thread | `reply` has no `thread_id` parameter; its target is fixed to `tc.thread` |
| The coordinator cannot speak in threads | The coordinator has no `reply`; its `post_message` hard-codes `threadId: null`, so it can only post on the Hub |
| The coordinator can affect a thread only by relaying | `message_thread` only writes a wakeup and produces no thread message |
| You can only edit your own messages | `update_message` requires the author to be an agent whose author id equals this session's id |
| A thread agent can only resolve its own thread | For the thread role, `set_thread_resolved` checks that `thread_id` is its own; the coordinator must pass `thread_id` explicitly |
| Decision cards are posted only by the side doing the work | `ask_decision` and `close_decision` are given only to the thread and personal roles |

Apart from members, the only author that can write messages in a thread is the **system**, for example mute notes, upstream change notices and work-paused notes. The router ignores system messages, so these messages wake no agent.

::diagram[coordination]

## Opening a thread: start_thread

```
start_thread(anchor_message_id, title, label?, brief, context_message_ids ≤ 8, working_for_user_id?)
```

The server processes it in this order:

:::steps
1. **Validate the anchor**: the anchor must be a top-level message on the Hub, not a reply inside a thread.
2. **Decide "who it works for"**: take `working_for_user_id`; if absent, the anchor's member author; if still absent, this turn's requester.
3. **Idempotent creation** (`createProjectThread`): `threads.root_message_id` has the unique index `threads_root_uq`. If the anchor already has a thread, it returns `already_running` and nothing is delivered this time. When two `start_thread` calls race, the later insert hits the unique constraint, which is caught and also returns `already_running`.
4. **Write two rows in one transaction**: the thread row (`status_bucket = working`; `label` is normalised by `normalizeThreadLabel`: split on "/", trimmed, at most 3 segments of 16 characters, 40 in total) and the thread session row (`status = queued`, model taken from the project default, `model_pinned = false`).
5. **Record a to-do automatically**: when the anchor is a member message or a forwarded card, a project to-do with `auto = true` is recorded with the title as its text; a failure here does not affect opening the thread. See [Runtime implementation of goals, project to-dos and mute](/engineering/goal-todos#project-to-dos).
6. **Write the spawn wakeup**: `relay { reason:'spawn', note: brief, citedIds, fromSessionId }`. `citedIds` = the anchor (when it is a member message or forwarded card) plus `context_message_ids`, deduplicated, at most 9 entries.
7. **Refresh the root message**: republish `message.updated` for the anchor message, so the front end shows a thread card under the original question.
:::

In the envelope the thread agent reads on its first turn, `<cited author="user">` holds the member's original words fetched verbatim by the server, and `<note>` is the brief, with `role="initiator"`. The prompt says "when the brief and the original words disagree, the original words win". The mechanism for forwarding original words is in [Roles, wakeups and routing](/engineering/agent-roles#forwarding-original-words).

The coordinator prompt asks for a `label` on every new thread: reuse an existing label from `list_threads` verbatim, use "parent/child" only to subdivide, and never coin a near-synonym of an existing label. The thread session context shows "Thread label: …", so a thread agent whose thread is already labelled doesn't call `set_thread_label`. `list_threads(label)` filters by prefix (`label === x || label.startsWith(x + '/')`) and returns `idle_days`.

## Tidying threads: propose_tidy

Modelled on DSH's tidy. Tidying has two steps, **propose** and **apply**, with a member's confirmation in between:

:::steps
1. **Trigger**: a member clicks **Tidy** in the thread panel → `POST /projects/:id/threads/tidy`, which queues a `tidy-request` wake for the coordinator. Asking on the Hub works too.
2. **Propose** (`propose_tidy`, coordinator only): `labels[]` (add or change a label), `merges[]` (`from → to`; sub-labels move along, so `Lit review/Preprints → Literature/Preprints`) and `resolve[]`. The server checks each item; unknown threads, merges no thread uses, and threads that don't qualify for resolving come back to the coordinator in `rejected` and stay off the card.
3. **Resolve rule** (`resolvableReason`): not resolved, `status_bucket` not `working / blocked / failed`, and `last_activity_at` more than 3 days ago.
4. **Post the card**: changes to the same thread merge into one row, written as a Hub message with `kind = widget` and `meta.tidy = { state:'open', summary, changes[] }`; `body` is a plain-text version for agents. Nothing to change means no card.
5. **Apply** (`POST /projects/:id/tidy/:messageId { accept, skip[] }`, members only): each item re-reads its thread and is **skipped if the thread changed after the proposal** (label no longer `fromLabel`, already resolved, or active again), recorded in `stale`. The rest go through `updateThread`, emitting `thread.updated` as usual. The card becomes `applied / dismissed` with a `message.updated`, and the client collapses it to a one-line result. Confirming twice returns 409.
6. **Report back**: the outcome goes to the coordinator as a non-waking note (how many applied, how many skipped), telling it not to propose unticked items again soon.
:::

## Relaying a follow-up: message_thread

```
message_thread(thread_id, note, context_message_ids ≤ 8)
```

:::steps
1. The target must be a project thread in this project, and it must have a session.
2. **Mute check**: when the thread is muted, the call goes through only if `context_message_ids` contains a member message that was sent **after the mute**, is visible to agents and is not deleted. Otherwise it returns `{ok:false, delivered:false, coordinator_muted:true}` with an explanation, and nothing is sent. See [Mute](/engineering/goal-todos#mute-coordinator).
3. **Automatic reopen**: when the thread is resolved and the citations include a member message, the thread is first set back to unresolved, and `reopened: true` is returned.
4. Write a `mention` wakeup: `relay { reason:'followup', note, citedIds }`.
:::

Relaying produces no message in the thread. Members only see the thread agent's subsequent reaction or reply.

## What the coordinator sees

The coordinator's inputs fall into three kinds, with different weights:

| Source | reason | wakes | Purpose |
| --- | --- | --- | --- |
| Member messages and forwarded cards on the Hub | `mention` / `forward` | true | Things to triage |
| What members and agents say in threads | `thread-activity` | false | Awareness only, delivered with the next wakeup |
| Notes from thread or personal agents | `cross-session` | true | Colleague information, `trust = relay`. For a personal session only the title "a member's personal session" is given, not the thread id |
| Platform-generated follow-ups | `thread-delivered` / `upstream-changed` / `stalled-thread` / `member-joined` / `routine` | true | See below |

`thread-activity` does not trigger a turn by itself, so that the coordinator does not wake up and repeat things every time a thread says something. The cost is that the coordinator's awareness of thread progress is delayed until it next wakes for some other reason. The moments when it really needs to act are covered by the platform wakeups below.

## Waking the coordinator after delivery

After a thread agent's turn ends with `reply` (a natural end, or continuations used up but a reply was sent), the runtime calls `notifyDelivered` (`apps/server/src/agents/runtime/followups.ts`):

```
if 会话不是项目线程: return
if 线程已禁言协调者: return                    // 交付由成员自己看
if 协调者队列里已有这条线程未消费的 thread-delivered: return   // 合并
if 过去 1 小时内这条线程已发过 ≥ 6 次: return   // 防来回互相唤醒
enqueueWake(coord, 'thread-delivered', {threadId, title, bucket, statusText[:1500]})
```

`bucket` is `completed` when the thread is resolved, otherwise the current status column. The `<thread-delivered>` in the coordinator's envelope comes with this guidance:

- If the next stage in the plan that was waiting on it now has everything it needs, start it;
- If the next stage has to wait for a person, say clearly on the Hub who and what it is waiting for;
- If the new conclusion does not match outputs already delivered by other threads, have the relevant thread sync;
- If none of these apply, `no_reply_needed`.

With this wakeup, the coordinator can write "once these two threads produce results I will arrange the next step" in the plan, without members having to push.

:::note Why there is a rate limit
A thread delivery wakes the coordinator, and a coordinator relay wakes the thread again. If either side's prompt judgment is not stable enough, this can turn into ping-pong. 6 per thread per hour (`DELIVERY_WAKES_PER_HOUR`) is a conservative hard cap; a normal multi-stage plan never comes close.
:::

## Upstream change sync

The dependency watcher `createDepsWatcher` handles the case "one document changed, so things written based on it may be out of date".

### Where dependencies come from

Dependencies are not declared by agents but inferred from `agent_steps`, so they survive restarts:

- **Upstream**: documents the session has called `read_document` on.
- **Downstream**: documents the session has changed with `edit_document` (the `doc_id` in the arguments) or created with `create_document` (the id in the result). The upstream document itself is removed from the downstream set, and only unarchived documents count.

### Trigger flow

:::steps
1. Only `document.updated` events are handled. Archived documents are ignored, as are events whose `updatedAt` is more than 15 seconds away from the current time: events such as rename, move or icon change carry the old body update time.
2. Debounce per `project:document`, 2 minutes by default. A run of edits is counted once, after it stops. If the editor is itself an agent that is running or queued, wait for its turn to end before checking: retry at an interval of `min(debounce, 30 seconds)`.
3. Find the thread sessions and personal sessions in the project that have read this document, excluding the editor. Sessions with no downstream output are skipped.
4. Deduplicate: skip a session if an `upstream-changed` for the same document has already been sent since its last read.
5. Thread sessions: first post a system message in the thread saying that "「某文档」刚被某人修改，这条线程依据它写的「…」可能已经过期，agent 正在核对并同步" ("'a document' was just changed by someone; the '…' this thread wrote based on it may be out of date; the agent is checking and syncing") (`meta.upstreamChanged`), then write the `upstream-changed` wakeup with the list of downstream documents.
:::

The guidance in the envelope asks the agent to reread, check citations and numbers one by one, and edit the original document rather than starting a new one. If nothing changed, `no_reply_needed`.

## Stall watcher

The runtime runs a tick every 30 seconds (`apps/server/src/agents/runtime/index.ts`), and one of its jobs is finding "stuck threads":

| Trigger | Condition | Deduplication |
| --- | --- | --- |
| No steps for a long time | The thread session has `status = running` and `last_activity_at` is more than 20 minutes ago (`stallMs` defaults to 20 minutes) | Recorded in process by `sessionId:last_activity_at`; one stall is reported only once |
| A failed turn | The scheduler gets a `failed` outcome | Once per failure |

Both call `notifyStalled`, which writes a `stalled-thread` wakeup to the coordinator, with the reason "no new steps for 20 minutes" or "the last turn failed with an error" respectively. It is not sent when:

- the project has no coordinator;
- the thread is resolved;
- the thread has muted the coordinator.

The coordinator's handling rules are in the prompt:

- When waiting on a person (an unanswered decision card), say nothing, because the matter is already in that person's Inbox.
- When execution failed or stopped halfway, push once with `message_thread`.
- If it still does not move after a push, or what is missing can only come from a person, name the requester on the Hub.

The coordinator cannot release other sessions' claims.

### The front-end "No progress for N min"

The server's 20-minute watcher is for the coordinator. On the members' side, PR #104 added an earlier, lighter hint to the thread list in the right panel: for a thread whose status is "Running", if its agent session's `lastActivityAt` is more than 10 minutes in the past, the row gets an extra line of yellow text, "No progress for N min". `apps/web/src/features/coordinator/thread-panel.ts`, `components/StaleHint.tsx`

```ts
STALE_AFTER_MIN = 10
staleMinutes(since, now) = (min = floor((now − since) / 60000)) >= 10 ? min : null
```

- `lastActivityAt` is refreshed by `updateSession` every time the session is written (`apps/server/src/modules/agents/service.ts`). In the turn loop, usage and a context snapshot are written after every model call, so "unchanged for 10 minutes" essentially means "no step completed for 10 minutes".
- The component recomputes every 60 seconds with the local clock and sends no extra requests; once the session has new activity and `lastActivityAt` updates, the hint disappears on its own.
- It is display only: it wakes no one and changes no state.

| | Front-end hint | Server stall watcher |
| --- | --- | --- |
| Threshold | 10 minutes (`STALE_AFTER_MIN`) | 20 minutes (`stallMs`) |
| For whom | Members looking at the right panel | The coordinator (`stalled-thread` wakeup) |
| Action | Shows one line of text | The coordinator decides whether to push once or name the requester |
| Muted threads | Shown as usual | Not notified |

The point of two thresholds: long tool calls (compiling, running a Notebook, long literature searches) occasionally exceed 10 minutes, so members are informed first and judge for themselves; only at 20 minutes does the coordinator step in, which cuts down on interruptions from false alarms.

The same release also split the right panel's "waiting on you" status into "Awaiting your decision" (the thread has an unanswered decision card), "Needs your review" (a delivery awaiting review) and "Awaiting your reply" (everything else), and the "N threads are waiting on you" at the top adds a breakdown when there is more than one kind, for example "1 decisions · 1 reviews" (`waitKindOf`, `waitBreakdown`).

## Branching into a new thread

"Branch into a new thread" in the thread menu (PR #104) lets a member start a new line from a thread's current progress: the new thread carries the original thread's context up to now and the same model settings and keeps going, while the original thread is untouched. Typical uses are "park this approach here and try a different baseline on another line", or a thread whose topic has drifted that you want to restart with its background. The endpoint is `POST P/threads/:threadId/fork { title?, note? }`, implemented in `apps/server/src/modules/threads/fork.ts`.

### Preconditions

| Condition | When not met |
| --- | --- |
| The caller is a member (`actor.kind = 'user'`) with write permission who can see the thread | 403 "Only members can branch threads" |
| The source thread is a project thread | 400 "Only project threads can be branched" (personal sessions cannot be branched) |
| The source thread already has a thread agent session | 400 "This thread has no agent conversation yet and cannot be branched" |
| `title` ≤ 80 characters, `note` ≤ 8,000 characters | Validation failure (`ThreadForkInput`) |

### Server steps

:::steps
1. **Title**: use the title the member gave, otherwise "Original title (branch)", truncated to 80 characters.
2. **Root message**: post a **system** message on the Hub, "<name> branched a new thread '<new title>' from '<original title>'". The router ignores system messages, so this step does not wake the coordinator.
3. **Create the thread**: reuse `createProjectThread` (the same path as `start_thread`): the thread row and thread session row are written in one transaction, with `working_for` set to the member who started the branch. Unlike `start_thread`, no spawn wakeup is written and no to-do is recorded automatically.
4. **Choose the turns to copy**: take all of the source session's turns in ascending turn id order. If the source session has `status = running`, drop the last one (it has not finished); the last remaining one is the copy end point `through`.
5. **Copy steps** (in one transaction): copy the rows in `agent_steps` with `turn_id ≤ through` to the new session in `(turn_id, index)` order, giving each row a new id and keeping all other fields (including `turn_id`) as they are; insert in batches of 500 rows.
6. **Copy session settings**: `model`, `effort`, `profile`, `model_pinned`, `context_summary` and `summary_through_turn_id` are copied as is; `token_usage` is reset to zero.
7. **Status**: `queued` when a `note` was written, otherwise `idle`.
8. **First message**: when a `note` was written, it is posted as the first message in the new thread under the member's identity. This is an ordinary member message, and the router uses it to wake the new thread's agent.
:::

The new thread is returned and the front end navigates to it (`apps/web/src/features/threads/components/ForkDialog.tsx`).

### Why it copies this way

- **The summary and steps move together, and `turn_id` is not changed**: when the new session replays history, it takes only the steps after `summary_through_turn_id` (see [Context compaction](/engineering/compaction#data-structure)). Because the steps keep their original `turn_id`, this pointer is still valid in the new session: turns already compacted into the summary do not appear twice, and turns after the summary replay as they were. The new thread's context is exactly the same as the original thread's at the moment of branching.
- **The in-progress turn is not copied**: its steps may stop at a tool call with no result, and carrying them over would only mean filling in "unfinished" placeholders; bringing only completed turns is cleaner.
- **The original thread is left untouched**: the source data is only read, with no locks and no state changes, so the original thread carries on as usual even if it is running. Afterwards each side writes its own steps without affecting the other.
- **Without a `note`, it waits first**: a branch is often just a placeholder until the member has thought it through. If it started running automatically, the new thread's first turn would have no new instruction and would only repeat what the original thread was last doing.
- **Usage reset to zero**: what is copied is historical steps, not new model calls; the new session's `token_usage` counts from zero and reflects only the tokens it spends after the branch.

### What is not carried over

| Not copied | Notes |
| --- | --- |
| Messages in the thread (the timeline) | The new thread has its own root message; the context is already carried by the steps and summary |
| Standing goal (`goal`) | The goal belongs to the session; a branch usually changes direction, and keeping the old goal would trigger automatic continuation |
| Project to-dos | A to-do records a result owed to a member and is attached to the original thread; requirements for the new thread come from the `note` or later messages |
| Claims | Claims belong to the original session; two sessions holding the same claim would break the single writer |
| Progress checklist (`status_text`) | The new thread rewrites it for its own task on its first turn |

Standing rules do not need copying: project-level rules apply to the new thread automatically; the original thread's thread-level rules are attached to the original `threadId` and do not follow, so if needed the member adds one again in the new thread's "Standing rules".

## Scheduled tasks

The same tick reads scheduled tasks that are due (`listDueRoutines`):

- When a task names a thread, that thread's session is woken; otherwise the coordinator is.
- `markRoutineRan` is written first, then the `routine` wakeup.
- The envelope states "this is a stored scheduled task, not a member's authorization at this moment", and the body goes in `<stored-prompt>`.

When a personal session is deleted, scheduled tasks that pointed to it wake the coordinator instead (`deletePersonalThread`).

## Member joins

When a `member.joined` event arrives (except the owner creating the project and guests joining), the router does two things:

- Writes a `member-joined` system note to the coordinator.
- Among unresolved threads, those whose progress checklist mentions "加入" (join), "入组" (join the group), "进项目" (enter the project) or the new member's name also get one, reminding them to check with `list_members` before continuing.

This is useful for plans like "submit for review once the advisor joins": the thread does not need to poll the member list.
