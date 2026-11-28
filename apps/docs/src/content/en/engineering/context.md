---
title: Context assembly and token budgets
description: The layers that make up the prompt of every agent call, how each layer's token limit is computed, and why the first layers must stay byte-stable
group: Context engineering
order: 200
updated: 2026-11-25
---

Yanxie agents are event-driven. Each wakeup runs one turn, and a turn makes at most 24 model ↔ tool round trips (see [Executing a turn](/engineering/turn)). Every step sends the model a complete prompt. This page explains how that prompt is assembled, how many tokens each part may take, what happens when a part runs over, and the trade-offs behind those rules.

Compaction (turning old conversation into a summary) has its own page, [Context compaction](/engineering/compaction). The rules for picking what goes into the `<memory>` block are in [Injecting and maintaining project memory](/engineering/memory).

::diagram[context-assembly]

## Design goals

Context engineering has to satisfy three goals that pull against each other:

| Goal | Why it matters | Mechanism |
| --- | --- | --- |
| Never exceed the window | Upstream rejects the request and the turn is wasted | One conservative estimator + per-block budgets + compaction + truncation fallback |
| Hit the prefix cache | Most of the input in a multi-step agent call repeats, and cached input is much cheaper | The first two blocks are byte-stable; anything that changes goes later; in-turn trimming edits each message once |
| Never drop information silently | In research collaboration, who said what and what was decided carries weight | Every cut says "truncated, read the original with tool X"; members' words are copied verbatim by the server |

## Token estimation

Every "does it fit?" check uses one estimator. No tokenizer is called. `apps/server/src/agents/runtime/budget.ts`

```ts
estimateTokens(text) = ceil(cjk + (len(text) - cjk) / 3.5)
```

- `cjk` counts CJK characters: Han characters, kana, Hangul and Bopomofo, plus full-width punctuation and full-width forms. The regular expression covers ranges including U+2E80–U+2FFF, U+3000–U+303F, U+3040–U+30FF, U+3400–U+4DBF, U+4E00–U+9FFF, U+AC00–U+D7FF and U+FF00–U+FFEF. Each counts as 1 token.
- All other characters (English, digits, code, JSON, whitespace) count at 3.5 characters per token.
- Each message adds a fixed `MESSAGE_OVERHEAD = 4` for the role and separators. Each tool_call in an assistant message adds another 4 plus the estimate of `name + arguments`.

The estimate is deliberately conservative. Its goal is to stay inside the window, not to bill precisely. Billing uses the real usage reported by upstream (see [Billing and the credit ledger](/engineering/billing)); the two are independent.

| Text | Characters | Estimated tokens |
| --- | --- | --- |
| `上下文预算` | 5 | 5 |
| `context budget` | 14 | 4 |
| `{"path":"MEMORY.md"}` | 20 | 6 |

Tool definitions (JSON Schema) count too. At the start of each turn, the specs of every tool available to the session are serialized to JSON and estimated once as `specTokens`. `apps/server/src/agents/runtime/turn.ts`

## Window and block budgets

The window and the output reserve come from two deployment settings; every other budget is derived from them by ratio. `apps/server/src/config.ts`, `apps/server/src/agents/runtime/budget.ts`

| Field | Formula | Default (128K window) | When exceeded |
| --- | --- | --- | --- |
| `window` | `AGENT_CONTEXT_TOKENS` (min 8,000) | 128,000 | — |
| `outputReserve` | `min(AGENT_OUTPUT_RESERVE_TOKENS, floor(window/2))` (setting min 1,000) | 16,000 | — |
| `prompt` | `window − outputReserve` | 112,000 | Hard cap on the whole prompt |
| `systemBase` | `round(prompt × 0.3)` | 33,600 | Warning only, nothing is cut |
| `memory` | `min(6,000, round(prompt × 0.06))` | 6,000 | Fewer files included, see [memory](/engineering/memory) |
| `summary` | `SUMMARY_MAX_CHARS` = 3,000 | 3,000 | Truncated |
| `wake` | `round(prompt × 0.15)` | 16,800 | Truncated with a pointer to the original |
| `compactChunk` | `min(60,000, round(prompt × 0.5))` | 56,000 | Chunked compaction |
| `keepRecentTurns` | constant | 2 | — |
| `keepRecentShare` | constant | 0.5 | — |

History has no fixed cap; it gets whatever is left:

```ts
historyBudget = max(0, prompt − tokens(system) − (tokens(wake) + specTokens))
```

Here `system` is the system message actually built for this turn (including memory, summary and harness sections), not the expected value `systemBase`. If memory or the summary takes a little more, history gets a little less, and the total is always bounded by `prompt`.

To use a model with a smaller window, change only `AGENT_CONTEXT_TOKENS`; every block scales with it:

| Window | prompt | memory | wake | compactChunk |
| --- | --- | --- | --- | --- |
| 128,000 | 112,000 | 6,000 | 16,800 | 56,000 |
| 64,000 | 48,000 | 2,880 | 7,200 | 24,000 |
| 32,000 | 16,000 | 960 | 2,400 | 8,000 |

With a 32K window the output reserve is capped at 16,000 by `floor(window/2)`, so only half the window is left for the prompt.

:::note Output limit
`outputReserve` is the room left in the window for output, including reasoning tokens. Requests to OpenRouter additionally send an explicit `max_tokens = 16,384` (`AGENT_MAX_OUTPUT_TOKENS`); see [Model routing](/engineering/models#translating-reasoning-effort) for why. `apps/server/src/agents/llm/complete.ts`
:::

## What a prompt is made of

### The system message

The system prompt is one message: the blocks below joined by blank lines. The order is fixed, and earlier blocks are more stable. `apps/server/src/agents/runtime/context.ts`, `apps/server/src/agents/runtime/turn.ts`

| Order | Block | Contents | Changes per turn? |
| --- | --- | --- | --- |
| 1 | `shared-protocol.md` | The protocol all roles share: platform overview, trust levels, memory rules, claim rules and more | No |
| 2 | Role file | `coordinator.md` / `thread.md` / `personal.md`; only project name, thread title, who the thread works for and owner name are substituted | Not within a session |
| 3 | `<session-context nonce>` | Facts for this turn, generated by the server (below) | Every turn |
| 4 | `<memory>` | The `MEMORY.md` index plus up to 6 memory files | When memory is edited |
| 5 | `<boundaries>` | Standing rules set by members (only when there are any); see [Runtime implementation of goals, project to-dos and mute](/engineering/goal-todos) | When rules are added or removed |
| 6 | `<context-summary>` | The compaction summary, when non-empty | After compaction |
| 7 | Harness sections | `<profile>` → `<skills>` → `<goal>` → `<mcp-servers>`, each only when it has content | When session settings change |

The role files used to carry the current time in a `{{now}}` variable. It is now always replaced by the fixed literal "（见 session-context）" ("see session-context"), and the tool list likewise lives only in session-context. This keeps blocks 1 and 2 byte-identical within a session.

### session-context

Block 3 holds every fact that may differ from turn to turn. Its opening and closing tags carry a nonce (8 random bytes, hex), and every `<` and `>` in its body is escaped, so the model can trust that this block alone was written by the server. `apps/server/src/agents/runtime/context.ts`

- Project name and id, project description, project instructions
- Members (name, role, id) and the requester of this turn
- Project thread: title and who it works for; a note when members have muted the coordinator
- Personal session: title and owner
- The latest version of the plan card's progress checklist (members may have edited it directly)
- Project to-dos: a thread agent sees its own thread's, the coordinator sees the whole project's, a personal session sees none. They are re-read from the ledger every turn, so they survive compaction (see [Goal, project to-dos and mute](/engineering/goal-todos))
- The session id, link syntax, tool names available this turn, and the current time

### The message sequence

After the system message come:

1. **History turns after the summary**, rebuilt from `agent_steps`. Each turn is "the wake envelope at the time → assistant / tool round trips". Reminders inserted back then (wrap-up nudges, goal reminders) are replayed as they were. A tool_call left without a result by a crashed turn gets a `{"error":"未完成"}` ("unfinished") result so the message format stays valid. `apps/server/src/agents/runtime/turn.ts`
2. **This turn's `<wake>` envelope**, containing only new events. Members' words are copied verbatim from the database and escaped by the server; agents pass only ids to each other (see [Roles, wakeups and routing](/engineering/agent-roles)). Threads and personal sessions end with `<thread-state>`.
3. **On a continuation turn**, a goal reminder is added at the start.
4. **Within the turn**, the assistant / tool round trips of each step. New wakeups that arrive mid-turn are injected between steps as a fresh `<wake>`.

### The wake budget

When this turn's wake text exceeds `wake` (16,800 by default), `clipToTokens` keeps the head and appends a note saying the wake content was truncated and the original can be read with read_thread / read_message. `clipToTokens` binary-searches over character positions for the longest prefix whose estimate fits. `apps/server/src/agents/runtime/budget.ts`

## Budget check on every turn

```text
turn start
  system   = buildSystemPrompt() + harness sections
  wakeText = clipToTokens(wake, budget.wake)
  history  = loadHistory(turns after the summary)
  room     = historyBudget(budget, tokens(system), tokens(wakeText) + specTokens)
  if tokens(history) > room:
      keep = turnsToKeep(turn sizes, room)            # 0–2 turns
      if compact(old turns → summary, keep the last `keep`) succeeds:
          rebuild system and history, recompute room
      history = truncateHistory(history, room)        # still over: drop the oldest whole turns
  messages = [system, ...history, wakeText]
  every step:
      shrinkToolResults(messages, prompt − specTokens, keep the latest 4)
      call the model
```

`apps/server/src/agents/runtime/turn.ts`

Compaction details (how many turns to keep, how chunks merge, what happens on failure) are in [Context compaction](/engineering/compaction).

## Trimming tool output within a turn

A turn has up to 24 steps and a single tool result can be up to 12,000 characters, so the tool traffic of one turn can by itself exceed the prompt cap. Compaction runs only at the start of a turn; within the turn, `shrinkToolResults` handles growth: `apps/server/src/agents/runtime/budget.ts`

1. Before each model call, estimate the whole message sequence. If it fits in `prompt − specTokens`, do nothing.
2. Otherwise, starting from the oldest tool result, replace its content with a one-line placeholder: `[已省略较早的工具输出 N 字，需要时重新调用]` ("earlier tool output of N characters omitted; call again if needed"), where N is the original character count.
3. Recompute the total after each replacement and stop as soon as it fits.
4. The latest 4 tool results are kept as they are; placeholders are skipped; the scan starts at index 1, so the system message is never touched.

Nothing replaced is lost: the step log still holds the full content, and the model can call the tool again if it needs it.

### Per-result cap

A tool result longer than `TOOL_RESULT_CHARS = 12,000` characters is cut to 12,000 with a note giving the original length. Replayed history is cut to 12,000 as well, with the suffix "（截断）" ("truncated"). Step content stored in the database is capped at 60,000 characters (`STEP_CONTENT_CHARS`). `apps/server/src/agents/runtime/turn.ts`

## Why the prefix cache needs byte stability

DeepSeek and other upstreams cache input prefixes: if the beginning of a request is byte-identical to an earlier request, that part of the input is billed at the cache-hit price. In Yanxie's fallback price table, the DeepSeek Flash cache-hit price is 1/5 of the miss price (0.06 vs 0.30 USD per million tokens). A code comment records that DeepSeek's real ratio is about 1/10 and that 1/5 is used to leave a margin; another records that about 85% of input in multi-round agent calls is a cache hit. `apps/server/src/modules/billing/pricing.ts`

So the first principle of prompt layout is "the longest possible common prefix":

- **Across turns**: blocks 1 and 2 do not change within a session, so at least that part hits on the first request of every turn. session-context changes every turn (time, nonce, requester) and must therefore come after them. Writing the current time into a role file would invalidate the whole protocol every turn.
- **Within a turn**: the system message is built once at the start of the turn and not rebuilt during its 24 steps; history and the wake are only appended to, never edited. The request at step k is the request at step k−1 plus the new assistant / tool messages, so nearly the whole prefix hits. This is the main source of the 85% hit rate.
- **Harness sections go last**: profile, skill catalog, goal and MCP notes sit after the stable prefix, so choosing a profile does not break the protocol's cache. `apps/server/src/agents/harness/index.ts`
- **In-turn trimming edits once**: `shrinkToolResults` replaces an older tool result in place, which invalidates the cache from that position on. But once a message has become a placeholder it never changes again, so the next step hits all the way up to the newest position again. Scaling down every old result proportionally on each step would change the prefix on every step.

:::tip Checkpoint when editing prompts
Putting anything that varies per turn (time, members, tool list, counters) into `shared-protocol.md` or a role file invalidates the cache for the first request of every turn. Such content belongs in session-context.
:::

## Context usage ring and Compact now

The budgets above used to be invisible to members. Since 2026-11-25 (PR #102, migration `0033_agent_context_usage.sql`), the composer toolbar on the coordinator page and in threads shows a small ring: how far this session's prompt is from the automatic compaction line. The user-facing description is in [Slash commands](/guide/slash-commands#built-in-commands).

### Snapshot: written after every model call

`agent_sessions` gained a `context_usage jsonb` column; `null` means the session has not called a model yet. In the turn loop, after every model call returns, it is written in the same `updateSession` as the live `token_usage`. `apps/server/src/agents/runtime/turn.ts`, `contextSnapshot` in `apps/server/src/agents/runtime/budget.ts`

Its shape is the shared contract `AgentContextUsage` (`packages/shared/src/entities.ts`), delivered to the web client as `AgentSession.context`:

| Field | Source | Meaning |
| --- | --- | --- |
| `used` | Upstream `usage.prompt_tokens` (including the cache-hit part) | The real size of the prompt sent at this step. If upstream reports nothing (0), the sum of the three estimated parts below is used |
| `window` | `budget.window` | Model window, i.e. `AGENT_CONTEXT_TOKENS` |
| `limit` | `budget.prompt` | The automatic compaction line = `window − outputReserve`, 112,000 by default |
| `parts.system` | `estimateTokens(system)` | This turn's system message (protocol, role, session-context, memory, rules, summary, harness sections) |
| `parts.tools` | `specTokens` | JSON Schemas of the tool definitions |
| `parts.messages` | `messagesTokens(messages.slice(1))` | Everything after the system message: history, this turn's wake, in-turn round trips |
| `summarized` | `Boolean(session.contextSummary)` | Whether a compaction summary exists |
| `at` | Write time | ISO string |
| `stale` | Optional | Set to `true` after a manual compact or clear; see below |

Real `used`, estimated `parts` is a deliberate split: the total has to be accurate because members decide whether to compact from it, while the breakdown only shows "where the bulk is", and upstream does not report tokens by source. How `used` is read: `apps/server/src/agents/llm/complete.ts`.

A failure of that `updateSession` is swallowed (`.catch(() => undefined)`) and does not affect the turn.

### How the client computes it

`contextView` (`apps/web/src/features/harness/context-meter.ts`) turns the snapshot into ring readings:

```ts
ratio   = max(0, used / max(1, limit))
percent = min(100, round(ratio × 100))
level   = ratio ≥ 0.9 ? 'full' : ratio ≥ 0.7 ? 'high' : 'ok'   // FULL_AT / HIGH_AT
left    = max(0, limit − used)
scale   = min(used, limit) / (parts.system + parts.tools + parts.messages)
share_k = parts_k × scale / limit                              // segmented bar, sums to ≤ 1
```

| Level | Threshold | Ring color | Hint in the details |
| --- | --- | --- | --- |
| `ok` | < 70% | Gray | "About N left. At limit it compacts automatically before the next turn." |
| `high` | ≥ 70% | Yellow | Same |
| `full` | ≥ 90% | Red | "Almost full: earlier conversation will be compacted into a summary before the next turn." |

The segmented bar distributes the real usage in proportion to the estimates, so its three segments add up to `used`; the list next to it shows the raw estimate for each part ("about N"). On phones only the ring is shown, without the percentage. `apps/web/src/features/harness/components/ContextMeter.tsx`

### Entry points and limits

| Entry | Behavior | When it is unavailable |
| --- | --- | --- |
| Click the ring | Opens the details: percentage, `used / limit`, the three-part breakdown, how much is left before automatic compaction, whether a summary exists | The ring is hidden until the session has a snapshot |
| **Compact now** in the details | Same as sending `/compact` (goes through `POST P/commands/run`) | The agent is working ("The agent is working. Compact after this turn ends"); guests ("Guests can't compact") |
| `/context` | Opens the same details | Without a snapshot it shows "No context usage yet. It shows up after the agent replies once." |
| `/usage` | Jumps to the project usage page | Not offered in personal sessions (usage is counted per project) |

`apps/web/src/features/harness/components/HarnessComposer.tsx`, `apps/web/src/features/harness/slash.ts`

How compaction itself works, and why the snapshot turns gray after a manual compact, is in [Context compaction](/engineering/compaction#context-usage-ring-and-compact-now).

:::note The ring is an approximation
The automatic compaction decision (see "Budget check on every turn" above) compares the **estimated** history size with `room` at the start of a turn; the ring compares the **actual** prompt tokens of the previous step with `limit`. The two measure different things: a ring at 100% does not guarantee the next turn compacts, and compaction can happen below it (for example when the next wake is very long). The ring is for seeing the trend and the bulk, not a precise forecast.
:::

## Trade-offs

| Choice | What it gives up | Reason |
| --- | --- | --- |
| Character-ratio estimate, no tokenizer | Precision | Providers use different tokenizers; the estimate only answers "does it fit", so conservative is enough |
| History gets the remainder, not a fixed share | Unpredictable history length | Memory and the summary may be small; a fixed share would waste room |
| `systemBase` overflow only warns | System could in principle crowd out history | The protocol and role files cannot be cut without making agent behavior unpredictable |
| Wake truncation keeps the head | The tail has to be read with tools | The head carries the reason, the time and the earliest messages; a cut tail is easier to read back |
| In-turn trimming starts from the oldest | Early search results have to be fetched again | The latest results are the most likely to be in use; an old result replaced once stays stable, which helps the cache |

## Related code

- `apps/server/src/agents/runtime/budget.ts`: estimator, budgets, `turnsToKeep`, `shrinkToolResults`, `clipToTokens`, `contextSnapshot`
- `apps/web/src/features/harness/context-meter.ts`, `components/ContextMeter.tsx`: ring readings and details
- `apps/server/src/agents/runtime/context.ts`: system assembly, session-context, `renderMemory`
- `apps/server/src/agents/runtime/turn.ts`: per-turn budget check, history replay, tool result truncation
- `apps/server/src/agents/runtime/wake.ts`: the wake envelope
- `apps/server/prompts/README.md`: notes on prompt assembly order
