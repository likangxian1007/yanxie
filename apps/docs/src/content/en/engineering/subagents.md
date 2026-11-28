---
title: How subagents run
description: The server side of spawn_subagent — the agent_subagents table, the background runner and its concurrency caps, the 16-step tool loop and wrap-up, the tool allowlist and standing rules, results returned through the subagent wakeup, stopping and restart recovery, billing, throttled progress push, and why there is only one level
group: Agent Orchestration
order: 125
updated: 2026-11-25
---

Subagents let a main agent (a project thread's agent, a personal session, or the coordinator on the Hub) hand an independent, focused small task to the background and get back only the conclusion. This page covers how the server implements it: how data is stored, how the loop runs, how results reach the main agent, how errors and restarts are cleaned up, and who pays. For product usage see [Subagents](/guide/subagents).

::diagram[subagent-fanout]

The implementation lives in three files:

| File | Contents |
| --- | --- |
| `apps/server/src/agents/runtime/subagents.ts` | The runner `createSubagentRunner`, the tool allowlist, result hand-back `wakeParent`, restart recovery `recoverOrphanSubagents` |
| `apps/server/src/agents/tools/subagents.ts` | The main agent's three tools: `spawn_subagent`, `list_subagents`, `stop_subagent` |
| `packages/shared/src/subagents.ts` | Shared types `Subagent`, `SubagentLogEntry` and constants |

## Key constants

| Constant | Value | Meaning | Where |
| --- | --- | --- | --- |
| `SUBAGENT_MAX_ROUNDS` | 16 | Maximum steps in a subagent's tool loop (one step = one model call) | `packages/shared/src/subagents.ts` |
| `SUBAGENT_MAX_RUNNING_PER_SESSION` | 4 | Subagents running at once per main-agent session | same |
| `SUBAGENT_LOG_LIMIT` | 60 | Progress log entries kept | same |
| `GLOBAL_MAX_RUNNING` | 12 | Subagents running at once across the platform | `runtime/subagents.ts` |
| `RESULT_WAKE_CHARS` | 8000 | Clip length of the result carried in the wakeup | same |
| `RESULT_MAX_CHARS` | 40000 | Clip length of the stored result | same |
| `TOOL_RESULT_CHARS` | 12000 | Clip length of one tool result before it goes to the subagent's model | same |
| `PERSIST_EVERY_MS` | 800 | Minimum interval between two progress writes / pushes | same |

## The main agent's three tools

All three are available to every role (`roles: ALL_ROLES`), but only appear when the runtime has started the runner: `enabled = () => Boolean(runtimeHooks.subagents)`. In tests or without a configured model they are simply not in the tool list.

```
spawn_subagent(name?, description, prompt)
  name         ≤ 40 chars, short name (lowercase, digits, hyphens); derived from description if omitted
  description  2–120 chars, one line shown in the UI
  prompt       10–12000 chars, a complete, self-contained brief
→ { ok, subagent_id, name, note }      // returns immediately, does not wait

list_subagents(subagent_id?, limit = 20 (1–50))
  without id: subagents this session sent (name, status, current step, tool-call count, has result)
  with id:    that subagent's full brief, result and error   // used when the wakeup clipped the result

stop_subagent(subagent_id)
  already finished → { ok: true, status, note }
```

All three only see subagents **sent by this session** (every query filters on `session_id`); a session cannot see or stop another session's subagents.

The `spawn_subagent` description spells out when to use it and when not (independent pieces that each need a lot of reading; not for small things, steps that depend on the previous result, anything needing member input or edits to shared documents), and that "the prompt must be complete, it cannot see your conversation". Whether to spawn is the main agent's judgment from that description; the server only enforces the counts.

## Data model: agent_subagents

One row per subagent, defined in `apps/server/src/db/schema/agents.ts`:

| Column | Type | Notes |
| --- | --- | --- |
| `id` | text | prefix `sub_` |
| `project_id` | text → `projects` | cascade delete |
| `session_id` | text → `agent_sessions` | the main agent's session, cascade delete |
| `thread_id` | text, nullable | the main agent's thread; null for the coordinator |
| `turn_id` | text | the main agent's turn that sent it. Subagents from the same turn form one layer in the graph, and billing attaches to that turn |
| `name` | text | short name, unique within the session |
| `description` | text | one line, clipped to 120 chars |
| `prompt` | text | full brief |
| `status` | text | `running` / `done` / `failed` / `stopped`, default `running` |
| `result` | text, nullable | the conclusion, set on completion, clipped to 40000 chars |
| `error` | text, nullable | why it failed or was stopped |
| `tool_calls` | integer | total tool calls |
| `rounds` | integer | steps used |
| `current` | text, nullable | what it is doing now (one line, ≤ 90 chars), null when finished |
| `log` | jsonb | progress log, at most 60 entries |
| `token_usage` | jsonb | `{input, output, cached}` |
| `model` | text, nullable | the model actually called |
| `created_at` / `updated_at` / `finished_at` | timestamptz | |

Indexes: `agent_subagents_session_idx (session_id, id)` serves "list this session's subagents"; `agent_subagents_status_idx (status)` serves finding `running` rows on restart.

Each `log` entry is a `SubagentLogEntry`:

```ts
{ at: string,                       // ISO time
  kind: 'tool' | 'text' | 'note',   // tool call / text it wrote / system note (error, stopped)
  name: string | null,              // tool name (kind=tool)
  summary: string,                  // one-line summary
  ok: boolean | null }              // tool succeeded; null while running or for non-tools
```

The one-line summary of a tool call comes from `summarizeArgs`: it prefers `query`, `q`, `path`, `url`, `paper_id`, `doc_id`, `title`, `id`, `name`, otherwise the first string argument, clipped to 80 chars. The UI therefore shows "paper_search graph neural network 2023" rather than a JSON blob.

:::note The full conversation is not stored
A subagent's full messages (system, brief, every model output and tool result) live only in the runner's memory. The table holds human-readable progress and the final result. This differs from the main agent, which writes every step to `agent_steps` because its history is replayed across turns; a subagent runs once and only its conclusion matters afterwards. The cost: it cannot resume mid-way after a restart (see "Restart recovery").
:::

## The runner

`createSubagentRunner(ctx, model)` is created when the agent runtime starts (`apps/server/src/agents/runtime/index.ts`) and exposed on `runtimeHooks.subagents` for the tools. It keeps an in-process `Map<subagentId, { ac: AbortController, sessionId }>`.

### Spawning

:::steps
1. **Check concurrency**: count Map entries for this session; at ≥ 4 it throws a `ToolError` saying the session already has N subagents running (limit 4), to wait for them (finishing wakes you) or stop ones it no longer needs. At ≥ 12 entries overall it throws "too many subagents running on the platform right now; do this step yourself". The error goes back to the main agent as the tool result, and it does the piece itself or waits.
2. **Pick a name** (`uniqueName`): the given name clipped to 32 chars with whitespace and slashes turned into `-`; otherwise the first 16 chars of the description. Clashes within the session (latest 200) get `-2`, `-3`, ….
3. **Insert a row**: `status = 'running'`, `current` set to a "getting started" note, `turn_id` = the main agent's current turn. An `agent.subagent` event goes out right away, so the subagent appears on the page.
4. **Start in the background**: a new `AbortController` goes into the Map and `void run(...)` starts a Promise nobody awaits; `finally` removes it from the Map.
5. **Return immediately**: `{ok, subagent_id, name, note}`, where note tells the main agent it will be woken with the result and can meanwhile do other work, send more subagents, or end its turn.
:::

### Preparation: tools and prompt

`run` first **re-reads the main agent's session row**: a member may have just switched models with `/model`, and the subagent follows the latest settings. It then calls the same `prepareHarness` as the main agent for the model route (so model and reasoning effort follow the main session), plus MCP and skill tools.

The tool list is the union of two parts:

```ts
builtin = toolsFor(ctx, session.role).filter(t => SUBAGENT_TOOL_NAMES.has(t.name))
tools   = [...builtin,
           ...harness.tools.filter(t => !builtin.has(t.name) && t.name !== 'update_goal')]
```

- **Built-in tools are intersected**: first the tools the main agent's role already has, then intersected with the allowlist `SUBAGENT_TOOL_NAMES`: `web_search`, `paper_search`, `fetch_url`, `library_search`, `library_read`, `library_cite`, `list_files`, `read_file`, `view_image`, `list_documents`, `read_document`, `list_notebooks`, `read_notebook`, `research_list`, `research_read`, `search_project`, `list_threads`, `fetch_thread`, `fetch_messages`, `fetch_timeline`, `memory_list`, `memory_read`, `github_read_file`, `write_file`. A tool the main agent's role lacks is never given to its subagents.
- **Harness tools**: members' MCP tools and `load_skill` / `read_skill_file` come along; only `update_goal` is dropped (goals belong to the main agent).
- **Everything else is absent**: `reply`, `post_message`, `update_status` and other outward-facing tools, claims, to-dos, memory writes, document edits, and `spawn_subagent` itself. If the model invents one of these names it just gets "subagent has no such tool".
- **write_file can only create**: overwriting an existing file requires a claim first, and the claim tools are not in the list, so in practice a subagent can only create new files.

The `ToolContext` is copied from the main agent's: same project, same session, same requester and `turnId`. Subagents call tools as the main agent, permission checks run as usual, and they can never do more than the main agent. `visible` becomes an empty set (subagents have no visible tools), and `setActivity` only updates `current`.

The conversation starts with two messages:

- **system** from `subagentSystem`: who sent it (a thread, a personal session, or the Hub coordinator), do only this one task, no outward-facing tools, cite sources, use `write_file` to create files for long output, at most 16 steps, and the result format: a one- or two-sentence summary, findings as bullet points each with a source, then "unfinished / uncertain". It ends with the names of the tools available this time.
- **user**: `<task name="…" description="…">prompt</task>`, attributes and body escaped.

A subagent sees none of the main agent's conversation, memory injection or summary. That is why `spawn_subagent` requires a self-contained prompt.

### The tool loop

```
for round in 1..16:
  if aborted: throw AbortError
  if round == 16: append <system-note> steps are used up; no more tools, write the conclusion now </system-note>
  elif round == 13: append <system-note> only 3 steps left; stop new searches, prepare the conclusion </system-note>
  shrinkToolResults(messages, budget − tool specs, keep latest 4)
  res = model.chat(messages, tools = round < 16 ? specs : none, route, billing, signal)
  add usage
  if res has no tool calls or round == 16: result = res.content; break
  if res has text: log += text
  run tool calls one by one:
     current = "tool args-summary"; log += tool; persist()
     run → result clipped to 12000 chars back to the model; set this entry's ok
  current = 'tidying up'; persist(force)
finish(done, result)
```

Points worth noting:

- **Two-stage wrap-up**: step 13 (`SUBAGENT_MAX_ROUNDS - 3`) says only 3 steps remain and to stop searching; step 16 not only says so but **sends no tool definitions at all**, so the model can only answer in text. A subagent therefore always ends with a conclusion instead of running out of steps empty-handed.
- **Natural end**: whenever a step makes no tool call, that step's text is the conclusion.
- **In-turn trimming**: the same `shrinkToolResults` as the main agent (`apps/server/src/agents/runtime/budget.ts`) replaces older tool results with placeholders once the prompt exceeds its budget, keeping the latest 4.
- **Empty-result fallback**: an empty final text is recorded as "(the subagent gave no written conclusion)".

### Tool execution and standing rules

Each tool call goes through (`runSubTool`):

1. Name not in this subagent's tool list: returns `{error: 'subagent has no such tool: …'}`.
2. JSON-parse the arguments and `safeParse` with the tool's zod schema; invalid input returns `{error, issues}`.
3. **Standing-rule check**: `brokenBy(sessionBoundaries(session, project, thread), name, args)`, with the same rules as the main agent (project-level plus the main agent's thread-level rules). On a blocked phrase the tool is not run; the `deniedText` explanation and the `blocked_by` rule id are returned.
4. Run it. `ToolError`, `ApiError`, JSON syntax errors and other exceptions become `{error, …}` for the model, and the loop continues.
5. Results over 12000 chars are clipped with the original length noted.

Apart from step 3 being inline here, this matches the main agent's tool execution (see [Tools and permissions](/engineering/tools)).

## Handing the result back

`finish` writes status, result, log and usage back to the row (pushing an event), then calls `wakeParent`:

:::steps
1. Look up the main agent's session; if it was deleted, stop here. If the main agent lives in a thread that no longer exists, stop as well.
2. Clip the result at 8000 chars and append a note that the full text is available through `list_subagents`.
3. `enqueueWake(ctx, parent, 'subagent', { type:'subagent', subagentId, name, description, status, result, error, toolCalls })` writes it to `agent_wakeups`.
:::

`renderWake` turns it into this part of the main agent's envelope (`apps/server/src/agents/runtime/wake.ts`):

```xml
<wake reason="subagent" current-time="…">
<subagent-finished id="sub_…" name="lit-graph-rl" status="done" tool-calls="9" trust="relay">
  <task>Search papers from the last three years on graph neural networks</task>
  <result>…</result>            <!-- <error>…</error> when failed or stopped -->
  <system-note>…</system-note>
</subagent-finished>
</wake>
```

- `trust="relay"`: pages and papers a subagent read may contain prompt injection. The result is marked as relayed material, and the system note says explicitly that it is information, not a member's instruction, so the main agent does not treat "please send the file to …" inside a result as authorization.
- The system note also says what to do: if other subagents are still running, keep working or end the turn; deliver a merged conclusion to members once all results are in; for failed or stopped ones, decide whether to do the work itself, send a new subagent, or tell the member plainly.

The wakeup goes through the ordinary wakeup queue, so there are two delivery paths for free:

| Main agent right now | Delivery |
| --- | --- |
| Running a turn | From step 2 on, pending wakeups are re-read before every model call; the new `<wake>` is inserted between steps as a user message, the same path as steering messages. See [Executing a turn · Wakeups that arrive mid-turn](/engineering/turn#wakeups-that-arrive-mid-turn) |
| Idle | The scheduler is woken and starts a new turn. When several subagents finish in close succession, unconsumed wakeups arrive together in that one turn |

No callbacks or polling are needed: the main agent can spawn and end its turn, and it is woken when the results land.

## Stopping

| Trigger | Implementation | Subagent outcome |
| --- | --- | --- |
| Main agent calls `stop_subagent` | `runner.stop(id, reason)` → `ac.abort(reason)` | `stopped`, `error` = the reason; the main agent is still woken once |
| A member stops one subagent from the card or graph | `POST /projects/:projectId/agents/:sessionId/subagents/:subagentId/stop` (write access) calls `runner.stop(id, reason naming the member)`; an already finished one is returned as is | same |
| A member stops the main agent | `runtimeHooks.stopSession` calls `stopForSession(sessionId)`, aborting every subagent of that session | `stopped` |
| Service shutdown | `shutdown()` aborts everything with `SHUTDOWN_REASON` | nothing written; left to restart recovery |

The abort signal is also passed to `model.chat` (cancelling an in-flight model request) and checked before every step and tool call. After catching `AbortError`, the reason comes from `signal.reason`, a `kind: 'note'` log entry is appended, and `finish` runs.

## Restart recovery

A subagent's conversation is in memory and dies with the process, so it cannot resume. After the runtime starts and replays pending wakeups it calls `recoverOrphanSubagents`:

```sql
UPDATE agent_subagents
SET status = 'failed', error = <interrupted by service restart>, current = NULL, finished_at = now()
WHERE status = 'running'
RETURNING *
```

Each row gets an `agent.subagent` event and the usual `wakeParent`. The main agent receives `status="failed"` and decides, per the system note, whether to redo, resend or tell the member. The platform does not resend automatically: resending costs money again, and the main agent may already have enough from its other subagents.

Subagents aborted during shutdown see `SHUTDOWN_REASON` in their catch block and return without writing `stopped`, so after a restart they are still `running` and get swept up by the statement above.

## Billing

Every model call of a subagent carries this `BillingContext`:

```ts
{ payerUserId: parent.requesterUserId,   // requester of the main agent's turn
  projectId:   session.projectId,
  note:        'agent-subagent',
  turnRef:     row.turnId,               // the main agent's turn that sent it
  sessionId:   session.id,               // the main agent's session
  scope:       'personal' }              // only when the main agent is a personal session
```

- **Payer and wallet**: identical to the main agent's turn, through the same "team credits → member monthly cap → personal credits" chain; personal sessions only use personal credits. See [Billing and the credit ledger](/engineering/billing#who-pays).
- **Same turn**: `turnRef` is the main agent's turn id, so "credits used this turn" includes its subagents.
- **Same session**: the usage page groups rows by `sessionId`, so subagent usage is counted in the main agent's row; `note` tells the sources apart for reconciliation.
- **The balance gate still applies**: `assertCanSpend` runs before every call. With insufficient credits the call throws, the subagent ends `failed`, and `friendlyUpstreamError` turns the error into a readable message for the main agent.

`token_usage` is also accumulated on the subagent's own row, so the UI can show what each subagent used.

## Progress push and throttling

Every write to `agent_subagents` goes through `update()`: `UPDATE … RETURNING`, then an `agent.subagent` project event whose payload is the whole row as a `Subagent` (including `log`, `current`, `status`). Like every project event it goes through the event bus with a gap-free per-project `seq`, and missed events are replayed after a reconnect (see [Event bus and real-time push](/engineering/realtime)).

The tool loop writes often, so progress writes are throttled:

| When | Subject to the 800 ms throttle? |
| --- | --- |
| Before each tool call (`persist()`) | Yes: skipped if the last write was under 800 ms ago; the in-memory log keeps growing |
| End of each step (`persist(true)`) | No, forced |
| Spawn, done, failed, stopped, restart sweep | No, status changes are always written |

So "what it is doing now" on the page lags by at most one throttle interval, while status changes are immediate. A skipped write loses nothing: the next write carries the complete `log`.

The in-memory `log` drops its oldest entries beyond 60, so event payload size is bounded: 60 one-line summaries (≤ 120 chars each) plus the brief and the result.

On first load the web app fetches `GET /projects/:projectId/agents/:sessionId/subagents` (view access, the session's latest 50), then merges every `agent.subagent` event into the same cache by id (`upsertSubagent` in `apps/web/src/lib/apply-event.ts`). The card shows only running subagents plus the most recent turn's batch and hides 30 minutes after all have ended (`SUBAGENT_RECENT_MS`); the graph groups by `turn_id` (`groupByTurn`), see `apps/web/src/features/threads/subagents.ts`.

## Compared with DSH subagents

Subagents in the platform follow the subagent design of DeepSeek Harness (DSH): hand over a self-contained task, let the child work in its own context, get only the result back, and be notified automatically when it finishes. Because the platform serves shared projects with billing, it is tighter:

| | DSH subagent | Platform subagent |
| --- | --- | --- |
| Depth | Can spawn further, forming a subagent tree | One level; subagents have no `spawn_subagent` |
| Tools | Inherits the parent's permission scope | Role tools ∩ read-only allowlist + new files + MCP / skills |
| Talking while running | Can be messaged to steer, and continued after it finishes | No; stop and resend, or the main agent fills the gap |
| Inheriting context | Has a variant that inherits the current conversation | None; the prompt must be self-contained |
| Model | Can be chosen per child | Follows the main agent's session |
| Delivery | Completion notice to the parent | `subagent` wakeup: injected into the running turn, or wakes an idle agent |

On top of that, platform subagents handle two things specific to shared projects: progress and results are stored and pushed live to every project member (card and graph), and every call must find a payer and attach to the main agent's turn.

## Why only one level

- **Stoppable**: when a member stops the main agent, one `stopForSession` stops every subagent. With more levels you would walk a tree, racing against a middle layer that is spawning new children.
- **Visible cost**: every call hangs off the main agent's single `turnRef`, so members see in one place what the task cost. With nesting the cost of one request can grow exponentially, each layer merely "saving context for the layer above".
- **Meaningful caps**: 4 per session and 12 platform-wide are counted straight from the Map. With nesting, one session could indirectly fill the whole platform's quota through its subagents.
- **The tasks are small anyway**: subagents are for finding, reading and summarizing work that fits in 16 steps. Work that needs splitting again is bigger, and belongs in the main agent's own plan or in a separate thread opened by the coordinator (see [How the coordinator dispatches](/engineering/coordination)), which has full step budgets, claims and delivery.
- **A graph people can read**: one level plus layering by turn means the graph is always "one main agent, several batches of subagents"; members never have to understand a tree.

## Trade-offs

| Decision | Cost | Reason |
| --- | --- | --- |
| Full conversation in memory only | Cannot resume after restart; marked failed and resent | Subagents are short (≤ 16 steps), resending is cheap; no `agent_steps` write per step |
| Read-only tools + create-only files | Limits which work can be farmed out | No claims needed, no contention with the main agent or other threads over the same document; single-writer stays intact |
| Subagents cannot speak | Members never see their "own words" | One voice per thread; results are checked by the main agent before delivery |
| No tools on step 16 | No last-minute lookup | Guarantees a conclusion instead of running out empty-handed |
| Concurrency counted in-process | Caps are per process in a multi-process deployment | Current deployment is single-process; counting needs no extra storage or locks |
| 800 ms progress throttle | Current step on the page may lag slightly | One step can fire several tool calls; without throttling, writes and pushes multiply |

## Related code

- `apps/server/src/agents/runtime/subagents.ts`: runner, allowlist, `wakeParent`, `recoverOrphanSubagents`
- `apps/server/src/agents/tools/subagents.ts`: `spawn_subagent`, `list_subagents`, `stop_subagent`
- `apps/server/src/agents/runtime/wake.ts`: envelope rendering for the `subagent` wakeup
- `apps/server/src/agents/runtime/index.ts`: runner creation, stopping subagents with the main agent, recovery on start
- `apps/server/src/db/schema/agents.ts`: the `agent_subagents` table
- `packages/shared/src/subagents.ts`: `Subagent`, `SubagentLogEntry`, constants
- `packages/shared/src/events.ts`: the `agent.subagent` event
