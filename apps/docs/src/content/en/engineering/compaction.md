---
title: Context compaction
description: When history exceeds its budget, how older turns are merged into a summary chunk by chunk, which recent turns are kept, how failures fall back, and why the local model is tried first
group: Context engineering
order: 210
updated: 2026-11-25
---

The coordinator is one long-lived session per project, and threads and personal sessions can also run for dozens of rounds. Sooner or later the history outgrows the window. Yanxie's answer is to have a model write the older turns into a bounded Chinese summary stored on the session; from then on each turn replays only the turns after the summary. This page covers the trigger, the algorithm, the failure fallback and the trade-offs.

Where the budgets (`prompt`, `historyBudget` and so on) come from is explained in [Context assembly and token budgets](/engineering/context).

::diagram[compaction]

## Data structure

Compaction state is just two columns on `agent_sessions`: `apps/server/src/agents/runtime/turn.ts`

| Column | Meaning |
| --- | --- |
| `context_summary` | The summary text, at most 3,000 characters (`SUMMARY_MAX_CHARS`) |
| `summary_through_turn_id` | The last turn (inclusive) the summary covers. History replay only takes steps after this turn |

No raw record is deleted: every model output and tool call stays in `agent_steps`, and the reasoning panel can still show them. Compaction only changes what is sent to the model next.

## When it runs

### Automatically

Checked once at the start of every turn: `apps/server/src/agents/runtime/turn.ts`

```text
room = prompt − tokens(system) − tokens(wakeText) − specTokens
if tokens(all history after the summary) > room:
    compact
```

The test is against the whole prompt, not the history alone. The same history triggers earlier in a session with bigger memory, a longer wake or more tools (for example, connected MCP servers).

Compaction never runs mid-turn. Growth within a turn is handled by [tool output trimming](/engineering/context#trimming-tool-output-within-a-turn).

### Manually

Members can send `/clear` or `/compact` (session-type slash commands): `apps/server/src/modules/harness/index.ts`, `apps/server/src/agents/runtime/index.ts`

| Command | Behavior | While the session is running |
| --- | --- | --- |
| `/compact` | Compacts now, keeping only the latest 1 turn, with effort fixed at off. If the history is too short, it replies that the conversation is still short and doesn't need compacting | Refused until the turn ends |
| `/clear` | Clears the summary and moves `summary_through_turn_id` to the latest turn. Earlier conversation no longer enters the context; messages and step records are kept | Refused; stop it first |

The **Compact now** button in the composer's context usage ring sends exactly `/compact`; see [Context usage ring and Compact now](#context-usage-ring-and-compact-now) below.

## How many recent turns to keep

Compaction does not turn all history into summary. What just happened has the most detail and should be kept verbatim. `turnsToKeep` decides how many turns: `apps/server/src/agents/runtime/budget.ts`

```ts
function turnsToKeep(turnTokens, historyTokens, b) {
  const cap = historyTokens * b.keepRecentShare;   // 0.5
  let keep = 0, sum = 0;
  for (let i = turnTokens.length - 1; i >= 0 && keep < b.keepRecentTurns; i--) {  // at most 2
    sum += turnTokens[i];
    if (sum > cap) break;
    keep += 1;
  }
  return keep;
}
```

- Count back from the newest turn, at most 2.
- The kept turns together may not exceed half the history budget (`room`); the other half is left for conversation that happens after compaction.
- If the newest turn alone is more than half, the result is 0 and every turn goes into the summary.

Example: `room` is 60,000 and the last three turns are 8,000, 20,000 and 35,000 (newest first). The cap is 30,000. Keep the newest 8,000; adding 20,000 gives 28,000, still within the cap, so keep it; that makes 2, so stop.

## The algorithm

`compact(ctx, model, session, turns, keep)`: `apps/server/src/agents/runtime/turn.ts`

:::steps
1. **Split**: if `turns.length <= keep`, return (nothing to compact). Otherwise `old = turns[0 .. length−keep)`.
2. **Transcribe**: render the messages of `old` as plain-text lines. An assistant line is `[assistant] text` plus each tool call as `调用 name(first 600 characters of the arguments)`; lines from other roles (wakes, tool results) are cut to 3,000 characters each.
3. **Chunk**: pack lines into chunks of `compactChunk` (56,000 tokens by default). A single line larger than a chunk is first truncated with "…（截断）".
4. **Merge chunk by chunk**: `summary` starts from the existing `context_summary`. For chunk i, send one request whose user message is "Existing summary: … / Conversation to merge (part i/n): …". The reply, cut to 3,000 characters, becomes the new `summary`.
5. **Persist**: write `context_summary = summary` and `summary_through_turn_id` = the id of the last turn in `old`.
6. **Rebuild**: the caller re-reads the session, rebuilds the system message (the new summary goes into `<context-summary>`), reloads the history after the summary and recomputes `room`.
:::

### Why chunks are merged serially, not in parallel

When the transcript spans several chunks, the obvious options are to summarize each chunk in parallel and concatenate, or to summarize only the last few. Yanxie rolls serially instead: each chunk is merged together with the summary produced from the previous one.

- Every request has bounded input: at most a 3,000-character summary + one chunk + the instructions.
- Nothing in the middle is dropped silently: the model sees every part once and merges it with the summary so far, removing duplicates.
- The cost is serial latency: n chunks take n calls. Compaction only happens at the start of a turn, and once it has made room the next trigger is usually many rounds away.

### Compaction instructions

The system instructions ask for a Chinese summary that keeps: `apps/server/src/agents/runtime/turn.ts`

- Members' requests and the gist of their words, with who said them
- Decisions made
- Work done and work not yet done
- Ids and links of artifacts
- Claims held
- Questions waiting for an answer

They also ask for facts only, no speculation, and at most 3,000 characters in total ("anything beyond is cut off"), and they require keeping whatever in the existing summary is still valid.

### How the summary enters the next turn

The summary sits in block 5 of the system message, always prefixed with:

> 以下是你此前对话的压缩摘要（有损，承重事实请重新读取验证）
> (Below is a compressed summary of your earlier conversation. It is lossy; re-read and verify any load-bearing facts.)

`apps/server/src/agents/runtime/context.ts`

This works with the shared protocol's "re-read before acting" rule: the summary only tells the agent what has happened; document contents, claim state and memory must be re-read with tools. State such as project to-dos and the plan checklist does not rely on the summary at all; it is re-read from the ledger into session-context every turn (see [Context assembly](/engineering/context#session-context)). Standing rules set by members work the same way: they are stored in `projects.settings.boundaries` and written into the `<boundaries>` block every turn (after memory, before the summary), so neither compaction nor `/clear` can touch them (see [Runtime implementation of goals, project to-dos and mute](/engineering/goal-todos)).

## Local model first

Each chunk's merge request first tries the local model: `apps/server/src/agents/runtime/turn.ts`, `apps/server/src/agents/llm/hybrid.ts`

```text
local = tryLocal(config, 'compact', COMPACT_SYSTEM, user, { maxTokens: 3000 })
if local != null: next = local
else:             next = the session's current model(route, billing)
```

`tryLocal` returns null when no local model is configured (either `LOCAL_LLM_BASE_URL` or `LOCAL_LLM_MODEL` is empty), when the routing rules set `compact` to `cloud`, when the local health check fails, or when the input exceeds `LOCAL_LLM_MAX_INPUT_CHARS` (24,000 characters by default). The default rule for `compact` is `auto`. If a local call fails, the local model is immediately marked down and that chunk is done in the cloud.

There are three reasons to prefer local:

| Reason | Detail |
| --- | --- |
| No charge | Local calls do not go through the billing layer |
| Data stays on the machine | The transcript contains members' words and project material |
| A small model is enough | Summarizing is an extraction task with a clear format; it does not need long-range reasoning |

Local calls turn thinking off: `/no_think` is appended to the system message and any `<think>…</think>` span is stripped from the output.

The cloud fallback uses the session's current model and route, with this turn's billing context (the payer is this turn's requester). A manual `/compact` has no turn, so the billing context defaults to `note: 'agent-compact'` and the payer falls to the project creator under the [billing rules](/engineering/billing#who-pays); personal sessions are charged to personal credits only.

:::note Production today
No local model is configured in production, so all compaction runs in the cloud and is billed at the session model's price.
:::

## Failure fallback

Compaction is a model call and can time out, fail or return nothing. `safeCompact` catches every exception, logs that compaction failed and this turn will use truncated history, and returns false. An empty summary also counts as a failure (it throws "压缩模型返回了空摘要", "the compaction model returned an empty summary"). `apps/server/src/agents/runtime/turn.ts`

Whether compaction succeeded or not, `truncateHistory(history, room)` runs next:

1. If the history fits, return it unchanged.
2. Otherwise accumulate from the newest turn backwards until adding one more would exceed `room`.
3. If not even one fits, keep the newest turn anyway and let in-turn trimming shrink its tool output.
4. The older turns dropped here are **not written to the database**: they do not enter the summary and `summary_through_turn_id` does not move. A warning is logged, and the next turn tries compacting again.

This guarantees two things: an upstream outage does not stall the agent, and a single failure does not permanently lose the middle of the conversation (those turns are still after the summary and will be merged the next time compaction succeeds).

If compaction succeeds but things still don't fit (for example, the two kept turns are too large), `truncateHistory` and in-turn trimming catch it the same way.

## Context usage ring and Compact now

PR #102 (migration `0033_agent_context_usage.sql`) turned "how far is automatic compaction" into a ring on the composer toolbar, so members can decide when to compact instead of waiting for it to trigger. The snapshot fields and the ring's arithmetic are in [Context assembly](/engineering/context#context-usage-ring-and-compact-now); this section covers only how it relates to compaction.

### limit is the automatic compaction line

The snapshot's `limit` is `budget.prompt = window − outputReserve` (128,000 − 16,000 = 112,000 by default), the upper bound of `room` in "When it runs" above. `used` is the real prompt token count of the previous model call (upstream's `prompt_tokens`). `contextSnapshot` in `apps/server/src/agents/runtime/budget.ts`

| Reading | Threshold | Ring | Meaning |
| --- | --- | --- | --- |
| `used / limit` < 0.7 | — | Gray | Normal |
| ≥ 0.7 | `HIGH_AT` | Yellow | Heads-up: getting close to the line |
| ≥ 0.9 | `FULL_AT` | Red | "Almost full: earlier conversation will be compacted into a summary before the next turn." |

The thresholds live in `apps/web/src/features/harness/context-meter.ts`. Note that automatic compaction does not look at this reading: at the start of a turn it compares the estimated `tokens(history)` with `room`. The ring only lets members see the trend early.

### Compact now

**Compact now** in the details popover calls `runSession('compact', '')`, which goes through the same `POST P/commands/run` as a member sending `/compact`; the effect is as described under "Manually": keep only the latest 1 turn, effort off. `apps/web/src/features/harness/components/HarnessComposer.tsx`

The button is disabled in two cases, with the reason shown beside it:

| Condition | Hint |
| --- | --- |
| Session `status = running` | "The agent is working. Compact after this turn ends" |
| The current member has no write access (guest) | "Guests can't compact" |

Beyond the client-side disable, the server also refuses `/compact` for a running session, so bypassing the UI still can't compact a half-finished turn.

### stale: after a compact or clear

After a successful manual `/compact` (it replies "Compressed earlier conversation into a summary.") or a `/clear`, the old snapshot no longer describes the next prompt, but there is no new data until the agent calls a model again. The server rewrites the snapshot in place with `markContextStale`: `apps/server/src/modules/agents/service.ts`, `apps/server/src/modules/harness/index.ts`

| Operation | `parts.messages` | `used` | `summarized` | `stale` |
| --- | --- | --- | --- | --- |
| `/compact` (actually compacted) | Unchanged | Unchanged | `true` | `true` |
| `/clear` | Set to 0 | `parts.system + parts.tools` | `false` | `true` |

When `/compact` replies that the conversation is still short, the snapshot is left alone; if the session has no snapshot yet, `markContextStale` does nothing.

When the client sees `stale: true`, the ring turns gray (no 70% / 90% coloring), the "Almost full" hint is not shown, and the details add "Just compacted or cleared. This updates after the next reply." The next model call writes a fresh snapshot without the `stale` field, so the mark disappears on its own. `apps/web/src/features/harness/components/ContextMeter.tsx`

Why not recompute right after compacting: the real prompt size after compaction depends on the next turn's wake, memory and tools, and is only known once a request is actually sent. An estimated "after compaction" number would not match the real value upstream reports on the next step and would only confuse members. Graying out says honestly that "there is no trustworthy reading right now".

## Trade-offs

| Choice | What it gives up | Reason |
| --- | --- | --- |
| Lossy summary, no vector recall | Exact recall of old conversation details | Load-bearing facts (documents, claims, memory, to-dos) have live tools and ledgers; the summary only needs to tell the agent what happened and what to read |
| Fixed 3,000-character summary cap | Late in a very long session, old details are squeezed out | The cap keeps the system message predictable; the instructions keep what is still valid, so stale details are naturally replaced by new facts |
| Keep the last 0–2 turns, at most half the history budget | A large recent turn may be compacted too | Leaves room to grow after compaction so the next turn doesn't trigger again immediately |
| Serial rolling chunks | Latency | Nothing in the middle is dropped silently |
| On failure, truncate but don't write | This turn can't see the earliest part | A failure never becomes permanent information loss |
| Compact only at turn start | History can't be compacted mid-turn | Rewriting history mid-turn would break the prefix cache; one-time tool-output placeholders do the job instead |

## Related code

- `apps/server/src/agents/runtime/turn.ts`: `compact`, `safeCompact`, `truncateHistory`, `COMPACT_SYSTEM`
- `apps/server/src/agents/runtime/budget.ts`: `turnsToKeep`, `SUMMARY_MAX_CHARS`, `compactChunk`
- `apps/server/src/agents/llm/hybrid.ts`: `tryLocal`, default routing for `compact`
- `apps/server/src/agents/runtime/index.ts`: `/compact`
- `apps/server/src/modules/harness/service.ts`: `/clear`
- `apps/server/src/modules/agents/service.ts`: `markContextStale`
- `apps/web/src/features/harness/context-meter.ts`: ring thresholds and readings
