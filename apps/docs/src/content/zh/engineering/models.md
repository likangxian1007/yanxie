---
title: 模型路由与选择考量
description: provider 从哪来、模型 id 怎么写、默认模型与单独选过的模型怎么解析、推理强度如何翻译成各家参数、重试与回退，以及为什么默认用 DeepSeek、OpenRouter 上为什么是这六个模型
group: 模型
order: 300
updated: 2026-11-24
---

研协的 agent 和文档 AI 不绑定某一家模型。所有调用都先经过一张“模型目录”：把部署配置和项目设置里的服务商（provider）合并起来，按 `<provider>/<model>` 找到具体模型，再把成员选的推理强度翻译成这家接口认识的参数。本页讲这条路由链，以及默认值和模型清单背后的考量。

成员在界面上怎么选模型、怎么添加服务商，见 [模型与服务商](/guide/models) 和 [Goal、默认模型与禁言协调者](/guide/goal-model-mute)。

::diagram[model-routing]

## provider 从哪来

目录由三处来源按顺序合并，每个项目看到的是“部署级 + 本项目级”。`apps/server/src/agents/llm/registry.ts`

| 顺序 | 来源 | 配置位置 | provider id | 谁能看到 | 计费 |
| --- | --- | --- | --- | --- | --- |
| 1 | 主服务 | `LLM_BASE_URL` / `LLM_API_KEY` | 地址是 DeepSeek 官方时为 `deepseek`，否则 `default` | 全站 | 计费 |
| 2 | OpenRouter | `OPENROUTER_API_KEY` 设了才出现 | `openrouter` | 全站 | 计费 |
| 3 | 额外 provider | `LLM_PROVIDERS`（JSON 数组） | 条目里自己写 | 全站 | 计费 |
| 4 | 项目自配 | 「设置 → 模型」添加，存表 `llm_providers` | 生成的 id | 只在该项目 | 不计费 |

前三类统称 env provider（`source: 'env'`），界面上只读；第四类是 `source: 'project'`。计费只针对 env provider，因为只有这些是平台付钱给上游的（见 [计费与积分账本](/engineering/billing)）。

主服务未配置真实 key（为空或包含 `your-` 占位）时不加入目录。主服务没写 `LLM_MODELS` 时按地址推断模型：DeepSeek 官方地址用内置的两个 DeepSeek 模型；其他地址用 `LLM_MODEL` 和 `LLM_MODEL_REASONING` 两项。`apps/server/src/config.ts`

`LLM_PROVIDERS` 每个条目按 schema 校验：id 必须匹配 `^[a-z0-9][a-z0-9_-]{0,31}$`，可以直接写 `apiKey` 或用 `apiKeyEnv` 引用另一个环境变量；`thinkingFormat` 不写时，DeepSeek 地址取 `deepseek`，其他取 `openai`。整个字段不是合法 JSON、某条格式不对，或 id 与已有 provider 重复时，跳过该条并打日志，不影响其他条目。

项目自配 provider 必须是 OpenAI 兼容接口：名称、地址、key（明文存库，接口永不回显）、思考格式和 1–40 个模型。只有负责人和导师能增删改，可以“测试连接”。`packages/shared/src/harness.ts`、`apps/server/src/modules/harness/index.ts`

## 模型 id 规则

模型 id 统一写成 `<providerId>/<model>`，例如 `deepseek/deepseek-flash`、`openrouter/z-ai/glm-5.3`。provider id 取第一个 `/` 之前的部分，所以 OpenRouter 模型名里自带的 `vendor/` 前缀可以原样保留。`apps/server/src/agents/llm/registry.ts`

`resolveModel` 的查找顺序：

1. 按第一个 `/` 拆开，在已启用的 provider 里找 provider id 和模型名都对上的。
2. 找不到，就把整个字符串当成裸模型名，在所有已启用 provider 里按模型名找。
3. 还找不到（例如模型已删除、provider 被停用），就退回默认模型。
4. 目录里一个模型都没有时报 `llm_unavailable`：“还没有可用的模型：请在 .env 配置 LLM_API_KEY，或在设置里添加模型”。

旧数据里的 `deepseek-chat` / `deepseek-reasoner` 不在当前目录里，按第 3 步落到默认模型。代码注释说明 DeepSeek 已把它们并到 `deepseek-flash`。

设置会话模型、保存课题默认时，接口会先跑一遍 `resolveModel`，返回的 id 和请求的不一致就拒绝（“模型不存在或已停用”），防止静默落到默认模型。`apps/server/src/modules/harness/index.ts`

## 默认模型与单独选过的模型

### 部署默认

`pickDefault`：`LLM_DEFAULT_MODEL` 如果在目录里（已启用且有模型的 provider 中），就用它；否则用目录里的第一个模型。因为主服务排在最前，默认就是主服务的第一个模型；线上主服务是 DeepSeek，第一个是 `deepseek-flash`。`apps/server/src/agents/llm/registry.ts`

新会话默认推理强度是 `LLM_DEFAULT_EFFORT`，默认 `high`。`apps/server/src/config.ts`

### 课题默认与 modelPinned

负责人和导师可以在「设置 → 模型 → 协作台默认」为协调者和新线程分别设模型与强度，存在项目的 `settings` 里（`coordinatorModel` / `coordinatorEffort` / `threadModel` / `threadEffort`），留空表示跟随部署默认。个人会话不受课题默认影响。`packages/shared/src/agent-settings.ts`、`apps/server/src/modules/projects/agent-settings.ts`

每个会话有一个布尔列 `model_pinned`，区分“跟随默认”和“单独选过”：

| 会话 | 建会话时 | 之后每一轮 |
| --- | --- | --- |
| 协调者 | 部署默认模型，`pinned = false` | 未 pinned 时按课题默认重新解析 |
| 项目线程 | 课题线程默认，没有就部署默认，`pinned = false` | 同上 |
| 个人会话 | 新建时选的模型，或部署默认 | 不看课题默认 |

`apps/server/src/modules/projects/service.ts`、`apps/server/src/modules/threads/service.ts`

每一轮由 `prepareHarness` 算出本轮路由：`apps/server/src/agents/harness/index.ts`

```ts
defaults = (!pinned && role !== 'personal') ? 课题默认(role) : null
modelId  = defaults?.model  ?? session.model
effort   = defaults?.effort ?? session.effort ?? profile?.effort ?? null
// 然后 resolveModel(modelId, effort ?? LLM_DEFAULT_EFFORT)
```

会话设置接口的规则：`apps/server/src/modules/harness/index.ts`

- 选了具体模型：写入会话，`pinned = true`。
- 只改强度：同样置 `pinned = true`，之后课题默认变了也不再覆盖。
- 选“默认”（传 null）：模型回到角色默认，`pinned = false`；没同时指定强度时强度也回到默认。
- 课题默认被修改时，所有未 pinned 的协调者和项目线程会话的 `model` / `effort` 列会被一起改写并推送更新，从下一次调用起生效。

每次调用实际用的模型和强度记在步骤数据里，思路面板据此显示“切换后是否生效”。`apps/server/src/agents/runtime/turn.ts`

## 推理强度怎么翻译

研协统一用五档：`off / low / medium / high / max`。每个模型声明自己支持哪几档和默认档：`packages/shared/src/harness.ts`、`apps/server/src/agents/llm/registry.ts`

| 模型来源 | 支持的档位 | 默认档 |
| --- | --- | --- |
| DeepSeek 内置模型 | off、low、high、max | high |
| OpenRouter 内置模型 | off、low、medium、high | low |
| 自配，格式 `openai` / `openrouter`，未列档位 | off、low、medium、high | high |
| 自配，格式 `deepseek`，未列档位 | 同 DeepSeek | high |
| 自配，格式 `none` | off | off |

自配模型明确写了默认档且在档位里就用它；否则有 `high` 用 `high`，再否则用最后一档。

### 档位对齐

请求的强度不在模型档位里时，`fitEffort` 这样处理：

```ts
if (efforts.includes(wanted)) return wanted;
if (wanted !== 'off') {
  const fb = ['high', 'medium', 'low'].find((x) => efforts.includes(x));
  if (fb) return fb;
}
return defaultEffort;
```

例：DeepSeek 没有 `medium`，选 `medium` 会落到 `high`；OpenRouter 模型没有 `max`，选 `max` 也落到 `high`。前端显示用同一套规则，所以界面上看到的就是实际发出的档位。`apps/web/src/features/harness/model-utils.ts`

### 翻译成请求参数

对齐后的档位再按 provider 的 `thinkingFormat` 翻译：`apps/server/src/agents/llm/registry.ts`

| thinkingFormat | off | low / medium / high / max |
| --- | --- | --- |
| `deepseek` | `thinking: { type: 'disabled' }` | `thinking: { type: 'enabled' }` + `reasoning_effort`；medium 改发 high |
| `openai` | 不发任何参数 | `reasoning_effort`；max 改发 high |
| `openrouter` | 只发 `usage: { include: true }` | `reasoning: { effort }`（max 改发 high）+ `usage: { include: true }` |
| `none` | 不发 | 不发 |

OpenRouter 始终带 `usage.include`，这样返回的用量里有真实成本 `usage.cost`（美元），计费直接用它。另外 OpenRouter 请求还带两点特殊处理：`apps/server/src/agents/llm/complete.ts`、`apps/server/src/agents/llm/registry.ts`

- 显式 `max_tokens = 16,384`。不传时 OpenRouter 会按模型上限预授权额度（例如 Kimi 是 131,072），平台上游余额低时直接返回 402。
- 来源标识头 `HTTP-Referer: https://co.thinkloft.io` 和 `X-Title: Yanxie`。HTTP 头只能是 ASCII，写中文会让请求在发出前就抛错。

流式调用一律带 `stream_options: { include_usage: true }`，用量从最后一个 chunk 读。缓存命中的输入优先读 DeepSeek 的 `prompt_cache_hit_tokens`，否则读 `prompt_tokens_details.cached_tokens`；推理内容读 `reasoning_content`。

## 重试与回退

### 两层重试

| 层 | 规则 | 来源 |
| --- | --- | --- |
| SDK | OpenAI SDK 客户端 `maxRetries: 2` | `apps/server/src/agents/llm/registry.ts` |
| 研协 | `withRetry`：最多 4 次尝试，间隔 1 s、2 s、4 s（`1000 × 2^(n−1)` ms） | `apps/server/src/agents/llm/complete.ts` |

`withRetry` 只重试状态码 408、409、429、500、502、503、504，以及没有状态码的错误（网络中断等）；其他状态（400、401、402、404 等）立即失败。成员点了停止（abort）时立刻退出，不再重试。

### 失败给成员看什么

上游返回 402 或“insufficient credits”时，提示改写为：“这个模型暂时不可用（平台的上游额度不足，已通知运维）。可以在输入框左下角换成 DeepSeek 继续。”研协自己的余额不足是另一件事，见 [计费](/engineering/billing#调用前的余额闸门)。`apps/server/src/agents/llm/complete.ts`

### 不同模型之间不自动回退

研协不会在一个 provider 失败时自动换到另一家。原因是换模型会改变能力和计价，成员应当知道；失败时提示里直接告诉成员可以切换。唯一的自动回退是混合 AI 的“本机 → 云端”（见 [本机模型与云端协同](/engineering/hybrid)）。

## 为什么默认用 DeepSeek

研协的 agent 负载有一个鲜明特点：输入远大于输出，而且输入高度重复。每一步都要带上协议、角色、记忆、历史和全部工具定义，一个 turn 最多 24 步（见 [上下文组装](/engineering/context)）。所以决定成本的是“重复输入的单价”。

兜底价表（每百万 token，美元；未命中缓存 / 命中缓存 / 输出）：`apps/server/src/modules/billing/pricing.ts`

| 模型 | 输入 | 缓存命中输入 | 输出 |
| --- | --- | --- | --- |
| `deepseek-flash` | 0.30 | 0.06 | 1.20 |
| `deepseek-v4-pro` | 1.60 | 0.32 | 3.20 |
| `qwen3.7-plus` | 0.32 | — | 1.28 |
| `glm-5.3` | 0.07 | — | 1.40 |
| `kimi-k2.6` | 0.65 | — | 3.41 |
| `gemini-3.8-flash` | 0.825 | — | 4.125 |
| `claude-sonnet-5.5` | 2.00 | — | 10.00 |
| `gpt-5.6-terra` | 2.00 | — | 12.00 |

表里 DeepSeek 的缓存命中价按未命中价的 1/5 计；代码注释记录 DeepSeek 实际约为 1/10，按 1/5 是留余量。注释还记录 agent 多轮调用里约 85% 的输入是缓存命中。按这两个数估算，`deepseek-flash` 的有效输入单价约为 `0.15 × 0.30 + 0.85 × 0.06 ≈ 0.096` 美元每百万 token。OpenRouter 模型的表里没有缓存价，按全价兜底；实际计费用 OpenRouter 返回的真实成本。

在此基础上：

- **直连**：DeepSeek 走主服务直连，没有中间层，缓存命中 token 由接口直接返回（`prompt_cache_hit_tokens`）。
- **字节稳定的提示词就是为它设计的**：协议和角色文件字节稳定、会变的内容后置（见 [前缀缓存](/engineering/context#为什么前缀缓存需要字节稳定)）。
- **两档分工**：`deepseek-flash`（DeepSeek V4.1 Flash）响应快、成本低，适合日常对话与工具调用，作默认；`deepseek-v4-pro`（DeepSeek V4 Pro）推理与长程规划更强，适合复杂科研任务，由成员按需选。
- **四档强度可关**：`off` 直接关掉思考，简单任务不付推理 token。

## OpenRouter 上的六个模型

设置 `OPENROUTER_API_KEY` 后，目录里出现 `openrouter` provider 和六个内置模型：`apps/server/src/agents/llm/registry.ts`

| 模型 id | 显示名 | 分组 | 定位 |
| --- | --- | --- | --- |
| `openrouter/qwen/qwen3.7-plus` | 通义千问 3.7 Plus | 国内 | 中文写作与通用任务 |
| `openrouter/z-ai/glm-5.3` | 智谱 GLM-5.3 | 国内 | 性价比高 |
| `openrouter/moonshotai/kimi-k2.6` | Kimi K2.6 | 国内 | 长文本与工具调用 |
| `openrouter/anthropic/claude-sonnet-5.5` | Claude Sonnet 5.5 | 国际 | 写作与代码 |
| `openrouter/openai/gpt-5.6-terra` | GPT-5.6 Terra | 国际 | 综合能力强 |
| `openrouter/google/gemini-3.8-flash` | Gemini 3.8 Flash | 国际 | 速度快 |

选择依据：

- **3 + 3 分组**：国内三家、国际三家，模型选择器按组显示（DeepSeek 也在国内组）。研究团队既有中文写作为主的场景，也有对标国际主流模型的需求。
- **每个模型有明确分工**：长文本、写作、代码、速度、性价比各有一个代表，成员不用在一长串型号里比较。
- **都经过实测**：代码注释记录这六个模型都实测接受 `reasoning: { effort }` 与 `usage.include`。前者保证强度滑块真的起作用，后者保证能拿到真实成本、按实际花费计费。
- **默认 `low`**：OpenRouter 模型默认强度是 `low`，代码注释写明是为了控制成本；成员可以自己调高。
- **一个 key 接入多家**：平台只需维护一个上游账户和一张账单，不必分别对接每家的接口与计费。

## 相关代码

- `apps/server/src/agents/llm/registry.ts`：provider 合并、模型目录、`resolveModel`、`fitEffort`、`thinkingParams`
- `apps/server/src/agents/llm/complete.ts`：`withRetry`、流式解析、计费包装、错误提示
- `apps/server/src/agents/harness/index.ts`：每轮的路由解析
- `apps/server/src/modules/projects/agent-settings.ts`、`apps/server/src/modules/harness/index.ts`：课题默认与会话设置
- `apps/server/src/modules/billing/pricing.ts`：兜底价表
