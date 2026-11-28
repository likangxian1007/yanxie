---
title: Executing a turn
description: "From acquiring the run lock to wrapping up: context assembly, the 24-step tool loop, wrap-up and goal reminders, the visible-tool ending rule, automatic continuation and failure handling"
group: Agent Orchestration
order: 110
updated: 2026-11-24
---

A turn is the smallest unit of agent execution. It starts when the scheduler picks up the session and ends when the session status is written back as idle, queued, failed or stopped. The implementation is concentrated in `apps/server/src/agents/runtime/turn.ts`. For how wakeups are produced and queued, see [Roles, wakeups and routing](/engineering/agent-roles).

::diagram[turn-loop]

## Key constants

| Constant | Value | Meaning |
| --- | --- | --- |
| `MAX_ROUNDS` | 24 | The most model calls in one turn (each call is a "step") |
| `MAX_CONTINUATIONS` | 2 | The most automatic continuations after the steps run out |
| `WRAP_UP_AT` | 4 | How many steps remain when the wrap-up reminder is inserted |
| `GOAL_REMINDER_EVERY` | 8 | How many steps between replays of the task goal |
| `LOCK_MS` | 10 minutes | Run lock duration, renewed before each step |
| `TOOL_RESULT_CHARS` | 12000 | Truncation length of a single tool result before it is handed to the model |
| `STEP_CONTENT_CHARS` | 60000 | Truncation length of a single step record stored in the database |

All of these come from `apps/server/src/agents/runtime/turn.ts`.

So one stretch of "continuous work" is at most 1 turn plus 2 automatic continuations, 3 × 24 = 72 steps in total. Automatic progress on a standing goal has its own limit (see below); the two are counted independently.

## Preparation

### 1. Acquire the lock and consume wakeups

```ts
runTurn(sessionId):
  if (!acquireLock()) return 'locked'          // conditional UPDATE, see the run lock
  turnId = 'trn_' + ulid()
  rows = pendingWakeups(sessionId)
  if (!rows.some(r => r.wakes)) return 'skipped'   // awareness items only: do not run
  consumeWakeups(rows, turnId)                 // fyi items are consumed too
  status = 'running'; activity = '正在阅读新消息'   // "reading new messages"
  try { return executeTurn(...) } finally { releaseLock() }
```

When there are only awareness items (`wakes = false`), the turn does not run. Those items wait and are delivered together with the next real wakeup.

### 2. Render the envelope and the harness

- `renderWake` renders the consumed rows into a `<wake>` envelope and works out this turn's requester and deliverable sources.
- `prepareHarness` works out the model route, plus several system sections (profile, skill catalog, standing goal, MCP notes) and extra tools. See [Models and routing](/engineering/models).

### 3. Who pays

Whose account this turn's model calls are billed to: a project session draws on team credits first (provided the member has not exceeded their monthly limit), otherwise on this turn's requester; when there is no requester (scheduled tasks, background wakeups), on the project creator. A personal session draws only on personal credits. See [Billing](/engineering/billing).

### 4. Tool list

```ts
builtin = toolsFor(ctx, session.role)          // filtered by role + enabled()
tools   = [...builtin, ...harness.tools.filter(t => !builtin.has(t.name))]
```

When a built-in tool has the same name as an MCP or harness tool, the built-in one wins. The tool names are written into session-context as "tools available this turn". For the permission model, see [Tools and permissions](/engineering/tools).

### 5. Assemble the context and budget

The system message is joined in a fixed order:

1. `shared-protocol.md`
2. The role file
3. `<session-context nonce>`
4. `<memory>`
5. `<context-summary>`
6. Harness sections

The first two blocks are byte-stable so they hit the prefix cache. After that come the replayed history turns following the summary, and finally this turn's envelope. How each block is built is described in [Context assembly](/engineering/context).

The budget is estimated over the whole prompt:

- The envelope is first truncated to `budget.wake`, with a note to "read the original when needed".
- When history exceeds the remaining room, `turnsToKeep` first works out how many recent turns to keep, then `safeCompact` compacts the earlier part.
- If compaction fails or the result is still over budget, `truncateHistory` keeps only the most recent whole turns that fit, and always keeps at least one.

The compaction algorithm is in [Context compaction](/engineering/compaction).

### 6. Task anchor

A thread agent has a task anchor, `taskAnchor`, made of:

- the thread title;
- the original message that started the thread (truncated beyond 400 characters);
- the standing goal (if any).

The coordinator and personal sessions have no single task, so their anchor is empty and they receive no goal reminders.

## The step loop

```
for round in 1..24:
  check the abort signal
  if round > 1: inject wakeups that arrived during the run
  renew the run lock; shrinkToolResults (in-turn trimming)
  res = model.chat(messages, tools)      // streams agent.delta, records usage, reasoning and text steps
  if res has no tool calls:
     if no visible tool call yet this turn and not yet nudged: insert nudge, continue
     natural end; break
  run the tool calls one by one (sequentially)
  if every call in this step is no_reply_needed: natural end; break
  if round == 20: insert the wrap-up reminder
  elif there is an anchor and round % 8 == 0: insert the goal reminder
```

### Wakeups that arrive mid-turn

From step 2 on, the session's pending wakeups are read again before every step. New items with `wakes = true` are consumed on the spot, rendered into a new `<wake>`, inserted between steps as a user message, and recorded as a `wake` step.

So when a member adds something while the agent is working, it can usually be read at the next step, without waiting for the turn to end.

### Tool execution

Each tool call goes through:

1. Record a `tool_call` step.
2. Parse the argument JSON and `safeParse` it with the tool's zod schema. If invalid, return `{error:'参数不合法', issues}` ("invalid arguments") instead of throwing.
3. Run the tool. Both `ToolError` and `ApiError` are converted to `{error, …details}` and handed back to the model, and the turn continues.
4. After a successful call to a tool defined with `visible: true`, its name is added to `tc.visible`.
5. The full result is stored (`tool_result` step, capped at 60000 characters); the copy handed to the model is cut to 12000 characters with the original length noted.

Multiple calls within one step run sequentially, not concurrently. That way the side effects of an earlier call (for example a successful claim) are visible to the next one.

### In-turn trimming

As tool round trips pile up, `shrinkToolResults` replaces earlier tool results with a one-line placeholder, "[已省略较早的工具输出 N 字，需要时重新调用]" ("earlier tool output of N characters omitted; call again if needed"). The latest 4 are kept as they are, and replacement continues until the whole prompt is back within budget (`apps/server/src/agents/runtime/budget.ts`). A message that has been replaced never changes again, so the prefix cache is invalidated only after the replaced position.

### Three inserted reminders

| Step name | When | Gist of the text |
| --- | --- | --- |
| `nudge` (must end with a tool) | A step where the model called no tool, while this turn has had no visible tool call yet; at most once per turn | Text written outside tools is seen by no one; end the turn with one of reply / post_message / update_status / react / no_reply_needed |
| `nudge` (wrap-up) | After step 20 runs (`MAX_ROUNDS - WRAP_UP_AT`) | Not the last continuation: 4 steps remain, after which work continues automatically; save results and refresh the checklist first, and do not start new searches. The last continuation: only 4 steps remain, after which the agent stops and waits for members; first reply with what is done and what is not, then update_status |
| `goal_reminder` | When there is an anchor, at steps 8, 16 and 24 (step 20 is taken by the wrap-up reminder); and at the start of each automatic continuation | "Reminder: you have only this one task", with the anchor attached, asking the agent to check against the tool results whether it has drifted |

All three reminders are written into `agent_steps` as `<system-note>`. When history is replayed later they come back as they were, so the model can see that it was reminded at the time.

## Ending with a visible tool

This is the only way an agent "speaks" to the outside. The shared protocol requires every turn to end with an externally visible tool call: text written outside tools goes only into the reasoning log, and nobody receives it.

Tools with `visible: true` (`apps/server/src/agents/tools/messaging.ts`):

| Tool | Roles |
| --- | --- |
| `reply` | Thread, personal |
| `post_message` | Coordinator |
| `update_status` | Thread, personal |
| `react` | All |
| `no_reply_needed` | All |
| `ask_decision` | Thread, personal |
| `start_thread` | Coordinator |
| `message_thread` | Coordinator |

Some details of the rule:

- When the model stops calling tools, the turn counts as a natural end as long as there has been at least one visible call this turn. Otherwise it is reminded once; if it still calls no tool the second time, the turn simply ends.
- When **every** tool call in a step is `no_reply_needed`, the turn ends immediately. Mixed with other tools in the same step, it does not trigger this.
- When the `reason` of `no_reply_needed` is not in the enum (the model occasionally passes Chinese), it is treated as `other`, to avoid spending an extra step on one bad argument.

## Wrap-up

```
natural end:
  note = goalContinuation()        // standing goal not done yet?
  if note: finish('queued'); write a continue wakeup (system-note = note)
  else:    finish('idle'); if reply was called this turn: notifyDelivered()

all 24 steps used:
  if attempt < 2: record a round_limit step "自动续跑 n/2" ("automatic continuation n/2"); finish('queued'); write a continue wakeup (attempt=n)
  else:           record "连续 3 轮都用满了步数" ("3 turns in a row used all their steps"); finish('idle')
                  if reply was called: notifyDelivered() else announceStop(...)
```

### Where the continuation count comes from

`attempt` is computed from the wakeups consumed this turn: only when every item with `wakes = true` is a `continue` does it take the largest `attempt` among the non-manual continuations; otherwise it is 0.

So if a member sends a new message during a continuation, or clicks "Continue" once (`manual = true`, attempt 0), the count resets to zero. After three turns use all their steps the agent stops. This is not marked as a failure, and the status is idle. A system message is simply posted in the thread explaining that the workload is large and work has paused; clicking "Continue" or replying picks it up again.

### finish and claims

`finish(status)` writes back the status, clears `activity` and `current_turn_id`, writes the accumulated usage, and then handles the claims held by this thread:

- Status `queued` (automatic continuation, goal continuation, interrupted by shutdown): the work is still ongoing, so `renewThreadClaims` renews them.
- Any other status (done, error, aborted): `releaseThreadClaims` releases them all, and the next turn claims again if needed.

So claims effectively last for one turn. The `claim` tool's description tells the model the same. For the claim mechanism, see [Claims and conflict warnings](/engineering/claims).

Finally `refreshThread` recomputes the thread's status column. The column is computed by the server, not self-reported by the agent:

| Condition | Column |
| --- | --- |
| Resolved | completed |
| Session failed | failed |
| Session queued or running | working |
| Has an unanswered decision card | blocked |
| Otherwise | idle |

### Waking the coordinator after delivery

When a thread agent's turn ends naturally (or its continuations run out) and it called `reply`, `notifyDelivered` sends the coordinator a `thread-delivered` wakeup so it can move the plan to the next stage. For the rules and rate limit, see [How the coordinator dispatches, follows up and wraps up](/engineering/coordination#waking-the-coordinator-after-delivery).

## Error paths

| Situation | Step record | Session status | What follows |
| --- | --- | --- | --- |
| Deployment shutdown (abort reason `SHUTDOWN`) | `interrupted` | queued | Writes a `resume` wakeup and continues automatically after restart; returns `stopped` |
| A member clicks "Stop" | `stopped`: "已被成员中止" ("aborted by a member") | stopped | The pending wakeups have already been voided by the stop endpoint |
| The model API or a tool throws an unhandled exception | `error`, with an error code (for example insufficient balance, for which the front end offers a top-up entry) | failed | Records an ops event; posts a system message "这一轮停下了…" ("this turn stopped…"); for a thread session the scheduler also sends `stalled-thread` to the coordinator |

English error messages from upstream APIs are translated into Chinese by `friendlyUpstreamError` before being shown; the platform's own `ApiError` keeps its original code.

:::note Why running out of steps is not a failure
Early versions also showed "only one delivery message short when the steps ran out" as "Failed", and members thought the results were lost. Now running out of steps only means the workload is large; everything already done is in the progress checklist and the outputs. Only real exceptions go into the failed column.
:::

## History replay

The next turn's history comes from `agent_steps`, not from a separately stored copy of the conversation (`loadHistory`):

- Starting from the turns after `summary_through_turn_id`, assistant / tool round trips are rebuilt, grouped by turn.
- Note steps of the `wake`, `nudge` and `goal_reminder` kinds are replayed as user messages exactly as they were.
- `sanitize` adds a `{"error":"未完成"}` ("unfinished") result to any tool call that has none, so the message sequence stays valid for the model API. Aborts or crashes can leave such calls behind.

The benefit: what you see in the reasoning panel is exactly what the model will read in the next turn.
