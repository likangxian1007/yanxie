---
title: Local and cloud models, and the privacy guard
description: How hybrid AI routes each call to the local model or the cloud by task, how health checks and fallback work, how "Local only" keeps content on the machine, and the redaction rules, placeholders and streaming restoration applied before content goes to the cloud
group: Hybrid AI & Privacy
order: 600
updated: 2026-11-25
---

Most of Thinkloft's AI calls go to cloud models. But a research group's manuscripts often contain unpublished data, sample IDs and collaborators' names, and some institutions require that content never leave their own machines. The hybrid AI layer (`apps/server/src/agents/llm/hybrid.ts`) solves two problems:

1. **Routing**: frequent small tasks such as polishing, translation, summarization and context compaction go first to an inference service the deployer runs on the local machine; long-form generation and group meeting reports go to the cloud.
2. **Privacy guard**: for text that must go to the cloud, sensitive fragments are first replaced with placeholders locally, and the originals are restored locally when the cloud result comes back.

For how members use this, see [AI in documents and the local model](/guide/doc-ai). This page covers the mechanism. Members can also hand the local models on their own computers to the Thinkloft scheduler with the [Thinkloft Desktop Assistant](/guide/desktop-client); its implementation is in [Desktop Assistant: architecture and security model](/engineering/desktop-client).

::diagram[hybrid-routing]

## Deployment prerequisites

The whole module is switched by environment variables (`apps/server/src/config.ts`):

| Variable | Default | Purpose |
| --- | --- | --- |
| `LOCAL_LLM_BASE_URL` | empty | OpenAI-compatible URL of the local inference service, e.g. OpenVINO Model Server, Ollama, LM Studio |
| `LOCAL_LLM_MODEL` | empty | Local model name |
| `LOCAL_LLM_API_KEY` | empty | Used when the local service requires authentication |
| `LOCAL_LLM_DEVICE` | empty | The hardware it runs on; shown on the diagnostics page only |
| `LOCAL_LLM_MAX_INPUT_CHARS` | 24000 | Maximum input (characters) the local model takes in one call; anything longer goes to the cloud |
| `HYBRID_ROUTES` | empty | JSON overriding the default routing rules |
| `HYBRID_REDACT` | `true` | Whether to redact before going to the cloud |

The module counts as enabled only when both `LOCAL_LLM_BASE_URL` and `LOCAL_LLM_MODEL` are non-empty (`hybridEnabled`). **When it is not enabled, everything goes to the cloud and no redaction happens** — the redaction entry point `prepareCloud` requires hybrid AI to be enabled (`apps/server/src/modules/collab-common/llm.ts`). This is also stated for users in [Redaction before sending to the cloud](/guide/doc-ai#redaction-before-sending-to-the-cloud).

Local model calls are not billed; cloud calls are billed by provider as usual (see [Billing and the credit ledger](/engineering/billing)).

## Tasks and routing rules

The routable task types are defined in `packages/shared/src/hybrid.ts`, and the default rules in `DEFAULT_ROUTES` (`apps/server/src/agents/llm/hybrid.ts`):

| Task | Triggered by | Default |
| --- | --- | --- |
| `doc-rewrite` | Document AI: polish, shorten, expand, make academic | `auto` |
| `doc-translate` | Document AI: translate to English, translate to Chinese | `auto` |
| `doc-summary` | Document AI: summarize, generate outline | `auto` |
| `doc-generate` | Document AI: continue writing, edit by instruction, generate tables / slides, LaTeX fixes and writing sections | `cloud` |
| `compact` | Agent context compaction summaries (see [Context compaction](/engineering/compaction)) | `auto` |
| `report` | Group meeting report generation | `cloud` |
| `redact` | Entity detection during redaction | `local` (it reads the original text, so it can only run locally) |
| `pdf-translate` | Full PDF translation (see [Layout-preserving full PDF translation](/engineering/pdf-translate)) | `auto` |

The mapping from document AI actions to tasks is in `docAiTask` (`apps/server/src/modules/documents/index.ts`). The three policies mean:

- `local`: local only; if the local model is unavailable, an error is returned.
- `cloud`: cloud only.
- `auto`: local if the local model is available and the input isn't too long; otherwise fall back to the cloud.

The deployer can change any entry with `HYBRID_ROUTES`, for example `{"report":"auto"}`. Unknown keys or values are logged and ignored; if the whole string isn't valid JSON it is also just ignored and the defaults apply (`hybridRoutes`).

Trade-off: local models are typically small, around 4B parameters. On "input determines output" tasks such as rewriting, translation and summarization they come close to cloud quality; continuing a text or writing a group meeting report requires synthesizing a lot of context and reasoning, where the quality gap of a small model is obvious, so those default to the cloud.

## Decision

Every call first asks `decide(task, inputChars, privacy)` (`apps/server/src/agents/llm/hybrid.ts`):

```ts
route = privacy === 'local_only' ? 'local' : routes[task]
if hybrid AI is not enabled:
    if privacy === 'local_only': error "This server has no local model configured, so "Local only" can't be used"
    return cloud
if route === 'cloud': return cloud
h = localHealth()                      // cached health check
fits = inputChars <= LOCAL_LLM_MAX_INPUT_CHARS
if h.up && (fits || route === 'local'): return local
if route === 'local': error "The local model is unavailable right now. The content is set to local-only processing and was not sent to the cloud"
return cloud (fallback = true)
```

Two details:

- **`local` is not subject to the length limit.** When a member requires content to stay on the machine, it is better to let the local model handle an overly long input (which may be truncated or slow) than to send it to the cloud because it is "too long".
- **`inputChars` is the total characters of system + user.** Document AI includes document context, taking at most the last 12000 characters of context (`aiUserPrompt`, `apps/server/src/modules/documents/ai.ts`). So even when the selection itself is short, a long document can push the total over 24000 and fall back to the cloud.

## Health checks and circuit breaking

```ts
localHealth():
  cache lifetime: last result up → 30 seconds; down → 10 seconds
  GET {LOCAL_LLM_BASE_URL}/models, 3-second timeout
  concurrent health checks share the same Promise
```

The numbers are `HEALTH_TTL_UP`, `HEALTH_TTL_DOWN` and `AbortSignal.timeout(3000)` (`apps/server/src/agents/llm/hybrid.ts`). The cache is shorter when the service is down, so once the local service recovers it is used again within at most 10 seconds.

If an actual call to the local model fails, `markLocalDown` immediately marks it unavailable. Requests in the next 10 seconds no longer try local and go straight to the cloud — effectively a simple circuit breaker, so that each request doesn't first wait for a timeout on a broken service. The local client does not retry (`maxRetries: 0`), and a single call times out after 120 seconds (`localClient`).

The **Check** button on the **Hybrid AI diagnostics** page calls `GET /hybrid/status?refresh=1`, forcing a fresh health check (`apps/server/src/modules/hybrid/index.ts`).

## Call paths and fallback

Collaboration modules (document AI, group meeting reports) all go through `completeText` / `streamText` (`apps/server/src/modules/collab-common/llm.ts`); agent context compaction uses the lighter `tryLocal`.

| Case | Behavior |
| --- | --- |
| Decided local, call succeeds | The local result is returned, not billed |
| Decided local, call fails, policy is `auto` | Local is marked unavailable and **the whole call is redone in the cloud**, marked as a fallback |
| Decided local, call fails, policy is `local` (including "Local only") | Error: "The local model call failed. The content is set to local-only processing and was not sent to the cloud" |
| During streaming, the local model has already emitted part of the output and then fails | An error is returned directly, without restarting in the cloud — otherwise the user would see a result stitched together from a local first half and a cloud second half |
| The user cancels midway | The cancellation is rethrown as is, no fallback |

Adaptations for local models:

- `/no_think` is appended to the end of the system prompt so hybrid-thinking models like Qwen3 turn thinking off for small tasks, saving time (`localSystemSuffix`).
- Any `<think>…</think>` segment in the output is always removed; when streaming, the beginning is held back until it is confirmed not to be a thinking segment, then pushed out (`stripThink`, `streamLocal`).
- Some local services don't report usage when streaming, so output tokens are estimated at about 1.6 characters per token for statistics (`streamLocal`).
- The local default `max_tokens` is 2048; the cloud default is 4096 (`completeLocal`, `completeCloud`).

## Telling the front end which side was used

Document AI is a streaming plain-text endpoint (`POST P/docs/:docId/ai`), and it sets three response headers (`routeHeaders`, `apps/server/src/modules/documents/index.ts`):

| Response header | Value |
| --- | --- |
| `x-srh-ai-route` | `local` / `cloud` |
| `x-srh-ai-fallback` | `1` means it should have been local-first but actually fell back to the cloud |
| `x-srh-ai-redacted` | How many sensitive fragments were replaced before going to the cloud |

To make these headers reliable, the server waits for the first chunk of output before writing the response headers: errors such as a model not being configured or an invalid key are thrown before the first chunk, so they can still be returned in the standard JSON error format. The front end shows a badge based on them (`routeLabel`, `apps/web/src/features/docs/ai/useDocAi.ts`): green "Local model", grey "Cloud", "Cloud · N redacted" or "Cloud (local unavailable, fell back)".

The "Local only" switch is stored in the browser; when on, requests carry `privacy: 'local_only'` (`apps/web/src/features/docs/ai/useDocAi.ts`). The server treats it as the `local` policy; see the decision pseudocode above. The full PDF translation dialog has a switch with the same name.

## Privacy guard: redaction

### When redaction happens

All of these must hold: the call carries a task type (document AI, group meeting reports), hybrid AI is enabled, `HYBRID_REDACT` is true, and this call was routed to the cloud (`prepareCloud`). Only the user message (document content, selection, instruction) is redacted; the system prompt is fixed text written by the platform and contains no user data.

Cloud calls that don't go through this path are not redacted, including agent conversation turns, library summaries and Q&A, and the compaction summary call when it falls back to the cloud. For these calls the privacy boundary is the provider itself (see [Model routing and selection](/engineering/models)).

### Two layers of detection

**Layer 1: deterministic rules.** Matched in order, longer patterns before shorter ones, so the "number" rule doesn't swallow phone and ID numbers (`RULES`, `apps/server/src/agents/llm/hybrid.ts`). The placeholders are the literal Chinese tokens the code emits (邮箱 = email, 证件号 = ID number, 电话 = phone, 编号 = code, 数值 = number):

| Category | Placeholder | Rule essentials |
| --- | --- | --- |
| Email | `〔邮箱1〕` | Standard email format |
| ID number | `〔证件号1〕` | 18 digits, the last may be X, not preceded or followed by a digit |
| Phone | `〔电话1〕` | Mainland China mobile number, optionally with `+86` |
| Code | `〔编号1〕` | 1–6 uppercase letters + at least 2 digits, e.g. `S-2031`, `BATCH07`, `P0012` |
| Number | `〔数值1〕` | Decimals (optionally with `<>≤≥=±` and common units such as mg, mL, μM, °C, nm, Hz, MPa) and percentages; whole-number years and sequence numbers are left alone |

In research manuscripts the most sensitive items are often **experimental values**: unpublished measurements, significance levels, concentrations. So the number rule covers decimals and numbers with units or comparison signs, but deliberately leaves integers alone — masking years, figure numbers and sample sizes would leave the cloud model unable to understand the context.

**Chinese personal name rules.** Names can't rely on a small model alone. There are three kinds of rule (`NAME_RULES`):

1. A common surname + 1–2 given-name characters, immediately followed by words like 在 ("at/is"), 和 ("and"), 提出 ("proposed"), 测得 ("measured"), 重跑 ("rerun") … or by punctuation: `张伟在…`, `让李娜重跑…`.
2. Any surname + a title: `王老师` (Teacher Wang), `欧阳同学` (classmate Ouyang).
3. A name after a strong context cue: `作者：王小明` (Author: Wang Xiaoming), `联系人张伟` (contact Zhang Wei).

Surnames are split into two groups. "Clean" surnames that rarely start an ordinary word (张, 刘, 陈 …) use the loose rules; surnames that often also start ordinary words (高, 方, 程, 温 …, as in 高斯 "Gauss", 方法 "method", 程序 "program", 温度 "temperature") are recognized only with a title or a strong context such as 作者： ("Author:"). A stoplist (张量 "tensor", 王国 "kingdom", 欧拉 "Euler", 鲁棒 "robust", 高斯 "Gauss" …) excludes matches from counting as names (`NAME_STOPLIST`). The principle is written in the code comment: better to mask a little too much than to miss a name.

**Layer 2: detection by the local model.** When the local model is available and the text is within the length limit, it is asked to find entities the rules can't catch: person names (person), institutions (org) and unpublished project or sample code names (term), output as a JSON array (`localEntities`). Temperature 0, `max_tokens` 400, 30-second timeout; returned fragments must appear verbatim in the original text and be 2–40 characters long. A model failure is only logged and detection falls back to rules only; **it never blocks the call**.

Rules for combining the two layers (`redact`):

- If most (≥60%) of something the model found is covered by the rules, it is left to the rules, whose labels are more accurate; the model only adds names, institutions and terms.
- "Names" from the model that hit the stoplist are dropped (small models occasionally treat 张量分解 "tensor decomposition" or 高斯分布 "Gaussian distribution" as names), but a real three-character name like 王国维 (Wang Guowei) is still masked.
- The rule-based name fallback **always runs**, whether or not the model found anything.
- During replacement the rules run first, and the spans they match are protected; model entities can only land in the remaining gaps. Otherwise the model might first replace an email domain `lab.cn` as an institution, the email rule would then fail to recognize the whole address, and the username would leak.
- Entities are replaced in descending order of length, so a short name never replaces part of a longer one first.
- The same original text uses the same placeholder across multiple text segments, numbered incrementally per category.

### Placeholders and restoration

A note is appended to the end of the cloud system prompt, asking the model to treat placeholders such as `〔数值1〕` as ordinary words and keep them verbatim (`REDACT_NOTE`). When the result comes back, they are replaced with the originals using the mapping table (`restore`).

During streaming, a placeholder may be split across two chunks. `createRestorer` keeps a tail buffer: if no `〕` has appeared after the last `〔` in the accumulated text and that stretch is no more than 12 characters, it is held back until the next chunk is joined and then restored; the remainder is flushed at the end.

The mapping table exists only in this request's memory; it is never written to the database or to logs.

### Test run

**Privacy guard test** on the diagnostics page calls `POST /hybrid/redact-preview` (available to any logged-in user, text up to 20000 characters, `HybridRedactPreviewInput`, `packages/shared/src/hybrid.ts`). The left side shows **What the cloud sees**, and the right side **Mapping kept only on this machine**. When the local model is not enabled, the page is labeled **Rules only (local model not enabled)**.

## Statistics and diagnostics

Each call records one entry: task, local / cloud, model, whether it fell back, redaction count, duration, time to first token, input and output tokens, and output speed (`recordCall`). Only the most recent 300 are kept, **in process memory only, cleared on restart** (`MAX_CALLS`). The records contain no body text, so the diagnostics page is open to all logged-in users (`apps/server/src/modules/hybrid/index.ts`).

`GET /hybrid/status` summarizes: the local endpoint's status and latency, the rule and local / cloud counts for each task type, fallback count, total redactions, tokens processed locally, and the "Cloud cost saved" — an estimate, at the price of the main cloud model, of what the locally processed tokens would have cost (`estimateCostMicros`) — plus the most recent 50 calls in reverse order. The entry point is **Hybrid AI diagnostics** at the bottom of the left navigation on the Settings page (route `/hybrid`).

## FAQ

**The badge always says "Cloud" and never "Local model".** The server has no local model configured, or the rule for this kind of task is `cloud`. Check the **Local** card and the **Routing rules** table on **Hybrid AI diagnostics**.

**The local model is online, but the badge shows "Cloud (local unavailable, fell back)".** The input (including document context) exceeded `LOCAL_LLM_MAX_INPUT_CHARS`, or the local model just errored and is within the 10-second unavailable cache.

**The "redacted" result still contains placeholders.** The cloud model altered a placeholder (for example translated it into English or split it apart), so restoration couldn't match it. Retrying usually fixes it; if confidentiality matters, just use "Local only".

**I get an error after turning on "Local only".** The three errors correspond to: the server has no local model configured, the local model is offline, and this call failed. In every case the content was not sent to the cloud.
