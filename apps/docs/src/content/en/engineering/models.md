---
title: Model routing and selection
description: Where providers come from, how model ids are written, how default and pinned models resolve, how reasoning effort is translated into each vendor's parameters, retries and fallback, and why DeepSeek is the default and these six models are on OpenRouter
group: Models
order: 300
updated: 2026-11-24
---

Yanxie's agents and document AI are not tied to one model vendor. Every call goes through a model catalog first: it merges providers from the deployment configuration and from project settings, finds the concrete model by `<provider>/<model>`, and translates the reasoning effort a member chose into parameters that vendor's API understands. This page covers that routing chain and the reasoning behind the defaults and the model list.

How members choose models and add providers in the UI is covered in [Models and providers](/guide/models) and [Goal, default model and muting the coordinator](/guide/goal-model-mute).

::diagram[model-routing]

## Where providers come from

The catalog merges sources in order; each project sees "deployment-level + this project's own". `apps/server/src/agents/llm/registry.ts`

| Order | Source | Configured in | Provider id | Visible to | Billed |
| --- | --- | --- | --- | --- | --- |
| 1 | Main service | `LLM_BASE_URL` / `LLM_API_KEY` | `deepseek` when the URL is DeepSeek's official API, otherwise `default` | Whole site | Yes |
| 2 | OpenRouter | Appears only when `OPENROUTER_API_KEY` is set | `openrouter` | Whole site | Yes |
| 3 | Extra providers | `LLM_PROVIDERS` (JSON array) | Given in the entry | Whole site | Yes |
| 4 | Project-configured | Added under Settings → Model, stored in table `llm_providers` | Generated id | That project only | No |

The first three are env providers (`source: 'env'`) and are read-only in the UI; the fourth is `source: 'project'`. Only env providers are billed, because only for those does the platform pay upstream (see [Billing and the credit ledger](/engineering/billing)).

The main service joins the catalog only when it has a real key (not empty and not containing a `your-` placeholder). If the main service has no `LLM_MODELS`, its models are inferred from the URL: DeepSeek's official URL gets the two built-in DeepSeek models; any other URL gets `LLM_MODEL` and `LLM_MODEL_REASONING`. `apps/server/src/config.ts`

Each `LLM_PROVIDERS` entry is schema-validated: the id must match `^[a-z0-9][a-z0-9_-]{0,31}$`; the key can be given directly as `apiKey` or through `apiKeyEnv`, which names another environment variable; when `thinkingFormat` is omitted, a DeepSeek URL gets `deepseek` and anything else gets `openai`. If the whole field is not valid JSON, an entry is malformed, or its id duplicates an existing provider, that entry is skipped and logged without affecting the others.

A project-configured provider must speak the OpenAI-compatible API: name, URL, key (stored in plain text in the database and never echoed by the API), thinking format, and 1–40 models. Only owners and advisors can add, edit or delete them, and they can run "Test connection". `packages/shared/src/harness.ts`, `apps/server/src/modules/harness/index.ts`

## Model id rules

Model ids are always `<providerId>/<model>`, for example `deepseek/deepseek-flash` or `openrouter/z-ai/glm-5.3`. The provider id is the part before the first `/`, so the `vendor/` prefix in OpenRouter model names can stay as it is. `apps/server/src/agents/llm/registry.ts`

`resolveModel` looks up in this order:

1. Split at the first `/` and look among enabled providers for a matching provider id and model name.
2. If not found, treat the whole string as a bare model name and search all enabled providers by model name.
3. If still not found (the model was removed, or its provider disabled), fall back to the default model.
4. If the catalog has no models at all, raise `llm_unavailable`: "还没有可用的模型：请在 .env 配置 LLM_API_KEY，或在设置里添加模型" (no model available; configure LLM_API_KEY or add a model in settings).

Old values `deepseek-chat` / `deepseek-reasoner` are not in the current catalog and fall through to step 3. A code comment notes that DeepSeek has merged them into `deepseek-flash`.

When a session model is set or a project default is saved, the API first runs `resolveModel`; if the returned id differs from the requested one, the request is rejected ("model missing or disabled") so it never silently lands on the default. `apps/server/src/modules/harness/index.ts`

## Default and pinned models

### Deployment default

`pickDefault`: if `LLM_DEFAULT_MODEL` is in the catalog (among enabled providers that have models), use it; otherwise use the first model in the catalog. The main service is listed first, so the default is the main service's first model. In production the main service is DeepSeek and the first model is `deepseek-flash`. `apps/server/src/agents/llm/registry.ts`

The default reasoning effort for new sessions is `LLM_DEFAULT_EFFORT`, `high` by default. `apps/server/src/config.ts`

### Project defaults and modelPinned

Owners and advisors can set a model and effort for the coordinator and for new threads under Settings → Model → Workspace defaults. They are stored in the project's `settings` (`coordinatorModel` / `coordinatorEffort` / `threadModel` / `threadEffort`); empty means "Deployment default". Personal sessions are not affected by project defaults. `packages/shared/src/agent-settings.ts`, `apps/server/src/modules/projects/agent-settings.ts`

Each session has a boolean column `model_pinned` that distinguishes "follows the default" from "chosen individually":

| Session | At creation | Every turn afterwards |
| --- | --- | --- |
| Coordinator | Deployment default model, `pinned = false` | Re-resolved from the project default while not pinned |
| Project thread | Project thread default, else deployment default, `pinned = false` | Same |
| Personal session | The model chosen at creation, or the deployment default | Ignores project defaults |

`apps/server/src/modules/projects/service.ts`, `apps/server/src/modules/threads/service.ts`

`prepareHarness` computes the route for each turn: `apps/server/src/agents/harness/index.ts`

```ts
defaults = (!pinned && role !== 'personal') ? projectDefault(role) : null
modelId  = defaults?.model  ?? session.model
effort   = defaults?.effort ?? session.effort ?? profile?.effort ?? null
// then resolveModel(modelId, effort ?? LLM_DEFAULT_EFFORT)
```

Rules of the session settings API: `apps/server/src/modules/harness/index.ts`

- Choosing a specific model writes it to the session and sets `pinned = true`.
- Changing only the effort also sets `pinned = true`; later changes to the project default no longer override it.
- Choosing "default" (sending null) returns the model to the role default and sets `pinned = false`; unless an effort is given in the same request, the effort returns to the default too.
- When a project default changes, the `model` / `effort` columns of every unpinned coordinator and project thread session are rewritten together and an update is pushed; the change takes effect from the next call.

The model and effort actually used by each call are recorded in the step data, which is how the reasoning panel shows whether a switch took effect. `apps/server/src/agents/runtime/turn.ts`

## Translating reasoning effort

Yanxie uses five levels throughout: `off / low / medium / high / max`. Each model declares which it supports and its default: `packages/shared/src/harness.ts`, `apps/server/src/agents/llm/registry.ts`

| Model source | Supported levels | Default |
| --- | --- | --- |
| Built-in DeepSeek models | off, low, high, max | high |
| Built-in OpenRouter models | off, low, medium, high | low |
| Self-configured, format `openai` / `openrouter`, levels not listed | off, low, medium, high | high |
| Self-configured, format `deepseek`, levels not listed | Same as DeepSeek | high |
| Self-configured, format `none` | off | off |

A self-configured model uses its declared default if that is one of its levels; otherwise `high` if available, otherwise the last level.

### Aligning to supported levels

When the requested effort is not one of the model's levels, `fitEffort` does:

```ts
if (efforts.includes(wanted)) return wanted;
if (wanted !== 'off') {
  const fb = ['high', 'medium', 'low'].find((x) => efforts.includes(x));
  if (fb) return fb;
}
return defaultEffort;
```

Examples: DeepSeek has no `medium`, so `medium` becomes `high`; OpenRouter models have no `max`, so `max` also becomes `high`. The front end applies the same rule, so the level shown in the UI is the level actually sent. `apps/web/src/features/harness/model-utils.ts`

### Request parameters

The aligned level is then translated according to the provider's `thinkingFormat`: `apps/server/src/agents/llm/registry.ts`

| thinkingFormat | off | low / medium / high / max |
| --- | --- | --- |
| `deepseek` | `thinking: { type: 'disabled' }` | `thinking: { type: 'enabled' }` + `reasoning_effort`; medium is sent as high |
| `openai` | No parameters | `reasoning_effort`; max is sent as high |
| `openrouter` | Only `usage: { include: true }` | `reasoning: { effort }` (max sent as high) + `usage: { include: true }` |
| `none` | Nothing | Nothing |

OpenRouter requests always include `usage.include`, so the returned usage carries the real cost `usage.cost` (USD), which billing uses directly. OpenRouter requests also get two special treatments: `apps/server/src/agents/llm/complete.ts`, `apps/server/src/agents/llm/registry.ts`

- An explicit `max_tokens = 16,384`. Without it, OpenRouter pre-authorizes credit for the model's full output limit (for example 131,072 for Kimi) and returns 402 when the platform's upstream balance is low.
- Attribution headers `HTTP-Referer: https://co.thinkloft.io` and `X-Title: Yanxie`. HTTP headers must be ASCII; a Chinese title would make the request throw before it is sent.

Streaming calls always send `stream_options: { include_usage: true }`, and usage is read from the last chunk. Cache-hit input is read from DeepSeek's `prompt_cache_hit_tokens` when present, otherwise from `prompt_tokens_details.cached_tokens`; reasoning content is read from `reasoning_content`.

## Retries and fallback

### Two layers of retry

| Layer | Rule | Source |
| --- | --- | --- |
| SDK | OpenAI SDK client `maxRetries: 2` | `apps/server/src/agents/llm/registry.ts` |
| Yanxie | `withRetry`: up to 4 attempts, waiting 1 s, 2 s, 4 s (`1000 × 2^(n−1)` ms) | `apps/server/src/agents/llm/complete.ts` |

`withRetry` retries only status codes 408, 409, 429, 500, 502, 503 and 504, plus errors with no status (network failures and the like); any other status (400, 401, 402, 404 and so on) fails immediately. If a member presses stop (abort), it exits at once without retrying.

### What members see on failure

When upstream returns 402 or "insufficient credits", the message is rewritten to: "这个模型暂时不可用（平台的上游额度不足，已通知运维）。可以在输入框左下角换成 DeepSeek 继续。" (This model is temporarily unavailable because the platform's upstream credit ran out; ops has been notified. You can switch to DeepSeek at the bottom left of the input box.) Running out of Yanxie credits is a different matter; see [Billing](/engineering/billing#the-balance-gate-before-a-call). `apps/server/src/agents/llm/complete.ts`

### No automatic switching between models

Yanxie does not switch to another provider when one fails. Changing models changes capability and price, and members should know about that; the failure message tells them they can switch. The only automatic fallback is hybrid AI's "local → cloud" (see [Local model and cloud](/engineering/hybrid)).

## Why DeepSeek is the default

Yanxie's agent workload has one defining trait: input far outweighs output, and input is highly repetitive. Every step carries the protocol, role file, memory, history and every tool definition, and a turn can run up to 24 steps (see [Context assembly](/engineering/context)). What decides the cost is the price of repeated input.

The fallback price table (USD per million tokens; cache-miss input / cache-hit input / output): `apps/server/src/modules/billing/pricing.ts`

| Model | Input | Cache-hit input | Output |
| --- | --- | --- | --- |
| `deepseek-flash` | 0.30 | 0.06 | 1.20 |
| `deepseek-v4-pro` | 1.60 | 0.32 | 3.20 |
| `qwen3.7-plus` | 0.32 | — | 1.28 |
| `glm-5.3` | 0.07 | — | 1.40 |
| `kimi-k2.6` | 0.65 | — | 3.41 |
| `gemini-3.8-flash` | 0.825 | — | 4.125 |
| `claude-sonnet-5.5` | 2.00 | — | 10.00 |
| `gpt-5.6-terra` | 2.00 | — | 12.00 |

The table prices DeepSeek's cache hits at 1/5 of the miss price; a code comment records that the real ratio is about 1/10 and 1/5 leaves a margin. Another comment records that about 85% of input in multi-round agent calls is a cache hit. From those two numbers, the effective input price of `deepseek-flash` is about `0.15 × 0.30 + 0.85 × 0.06 ≈ 0.096` USD per million tokens. The OpenRouter models have no cache price in the table and fall back to the full price; actual billing uses the real cost OpenRouter returns.

On top of that:

- **Direct connection**: DeepSeek is the main service, connected directly with no middle layer, and its API reports cache-hit tokens directly (`prompt_cache_hit_tokens`).
- **The byte-stable prompt is designed for it**: protocol and role files are byte-stable and everything that changes goes later (see [prefix cache](/engineering/context#why-the-prefix-cache-needs-byte-stability)).
- **Two tiers**: `deepseek-flash` (DeepSeek V4.1 Flash) is fast and cheap, suited to everyday conversation and tool calls, and is the default; `deepseek-v4-pro` (DeepSeek V4 Pro) is stronger at reasoning and long-range planning, suited to complex research tasks, and members pick it when needed.
- **Four effort levels, including off**: `off` turns thinking off entirely, so simple tasks don't pay for reasoning tokens.

## The six models on OpenRouter

With `OPENROUTER_API_KEY` set, the catalog gains the `openrouter` provider and six built-in models: `apps/server/src/agents/llm/registry.ts`

| Model id | Display name | Group | Role |
| --- | --- | --- | --- |
| `openrouter/qwen/qwen3.7-plus` | 通义千问 3.7 Plus (Qwen 3.7 Plus) | China | Chinese writing and general tasks |
| `openrouter/z-ai/glm-5.3` | 智谱 GLM-5.3 (Zhipu GLM-5.3) | China | Good value |
| `openrouter/moonshotai/kimi-k2.6` | Kimi K2.6 | China | Long context and tool calling |
| `openrouter/anthropic/claude-sonnet-5.5` | Claude Sonnet 5.5 | International | Writing and code |
| `openrouter/openai/gpt-5.6-terra` | GPT-5.6 Terra | International | Strong all-rounder |
| `openrouter/google/gemini-3.8-flash` | Gemini 3.8 Flash | International | Fast |

How they were chosen:

- **3 + 3 groups**: three Chinese vendors and three international ones; the model picker shows them by group (DeepSeek is in the China group too). Research teams have scenarios centered on Chinese writing as well as a need to compare against mainstream international models.
- **Each model has a clear role**: long context, writing, code, speed and value each have one representative, so members don't have to compare a long list of versions.
- **All tested**: a code comment records that all six were tested to accept `reasoning: { effort }` and `usage.include`. The first makes the effort slider actually do something; the second gives the real cost so billing follows actual spend.
- **Default `low`**: OpenRouter models default to `low` effort, which the code comment says is to control cost; members can raise it.
- **One key, many vendors**: the platform maintains one upstream account and one bill instead of integrating each vendor's API and billing separately.

## Related code

- `apps/server/src/agents/llm/registry.ts`: provider merge, model catalog, `resolveModel`, `fitEffort`, `thinkingParams`
- `apps/server/src/agents/llm/complete.ts`: `withRetry`, stream parsing, billing wrapper, error messages
- `apps/server/src/agents/harness/index.ts`: per-turn route resolution
- `apps/server/src/modules/projects/agent-settings.ts`, `apps/server/src/modules/harness/index.ts`: project defaults and session settings
- `apps/server/src/modules/billing/pricing.ts`: fallback price table
