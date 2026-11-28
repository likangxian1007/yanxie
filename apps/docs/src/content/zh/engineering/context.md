---
title: 上下文组装与 token 预算
description: 每一轮 agent 调用的 prompt 由哪几层组成、各层的 token 上限怎么算、为什么前几层必须字节稳定
group: 上下文工程
order: 200
updated: 2026-11-25
---

研协的 agent 是事件驱动的：每次被唤醒跑一个 turn，turn 内最多 24 步“模型 ↔ 工具”往返（见 [一轮 turn 的执行](/engineering/turn)）。每一步发给模型的都是一条完整的 prompt。本页讲这条 prompt 怎么拼出来、每一块最多能占多少 token、超了怎么办，以及这些规则背后的取舍。

压缩（把旧对话变成摘要）单独放在 [上下文压缩](/engineering/compaction)，`<memory>` 块的挑选规则放在 [项目记忆的注入与维护](/engineering/memory)。

::diagram[context-assembly]

## 设计目标

上下文工程要同时满足三件事，它们彼此拉扯：

| 目标 | 为什么重要 | 对应机制 |
| --- | --- | --- |
| 不超窗口 | 超了上游直接报错，这一轮白跑 | 统一的保守估算 + 分块预算 + 压缩 + 截断兜底 |
| 前缀缓存命中 | agent 多步调用里大部分输入是重复的，命中缓存的输入单价低很多 | 前两块字节稳定，会变的东西一律后置；轮内裁剪只改一次 |
| 不悄悄丢信息 | 科研协作里“谁说过什么、定过什么”是承重的 | 截断处都写明“已截断，用某工具读原文”；成员原话由服务器逐字取出 |

## token 估算

所有“放不放得下”的判断只用一个估算函数，不调用分词器。`apps/server/src/agents/runtime/budget.ts`

```ts
estimateTokens(text) = ceil(cjk + (len(text) - cjk) / 3.5)
```

- `cjk` 是中日韩字符的个数：汉字、假名、谚文、注音，以及全角标点和全角字符（正则覆盖 U+2E80–U+2FFF、U+3000–U+303F、U+3040–U+30FF、U+3400–U+4DBF、U+4E00–U+9FFF、U+AC00–U+D7FF、U+FF00–U+FFEF 等区段）。每个按 1 token 计。
- 其余字符（英文、数字、代码、JSON、空白）按 3.5 字符 1 token 计。
- 每条消息另加固定开销 `MESSAGE_OVERHEAD = 4`（角色和分隔符）；assistant 消息里的每个 tool_call 再加 4，并估算 `name + arguments` 的长度。

估算有意偏保守：目标是不超窗口，不是精确计费。计费用的是上游返回的真实用量（见 [计费与积分账本](/engineering/billing)），两套口径互不影响。

| 文本 | 字符数 | 估算 token |
| --- | --- | --- |
| `上下文预算` | 5 | 5 |
| `context budget` | 14 | 4 |
| `{"path":"MEMORY.md"}` | 20 | 6 |

工具定义（JSON Schema）也计入：每轮开始时把本会话全部工具的 spec 序列化成 JSON 估算一次，记作 `specTokens`。`apps/server/src/agents/runtime/turn.ts`

## 窗口与各块预算

窗口和输出预留来自两项部署配置，其余预算都按比例推出。`apps/server/src/config.ts`、`apps/server/src/agents/runtime/budget.ts`

| 字段 | 公式 | 默认值（128K 窗口） | 超出时 |
| --- | --- | --- | --- |
| `window` | `AGENT_CONTEXT_TOKENS`（最小 8,000） | 128,000 | — |
| `outputReserve` | `min(AGENT_OUTPUT_RESERVE_TOKENS, floor(window/2))`（配置最小 1,000） | 16,000 | — |
| `prompt` | `window − outputReserve` | 112,000 | 整条 prompt 的硬上限 |
| `systemBase` | `round(prompt × 0.3)` | 33,600 | 只告警，不裁剪 |
| `memory` | `min(6,000, round(prompt × 0.06))` | 6,000 | 按优先级少放文件，见 [记忆](/engineering/memory) |
| `summary` | `SUMMARY_MAX_CHARS` = 3,000 | 3,000 | 截断 |
| `wake` | `round(prompt × 0.15)` | 16,800 | 截断并提示读原文 |
| `compactChunk` | `min(60,000, round(prompt × 0.5))` | 56,000 | 分块压缩 |
| `keepRecentTurns` | 常量 | 2 | — |
| `keepRecentShare` | 常量 | 0.5 | — |

历史没有固定上限，用的是“剩下的”：

```ts
historyBudget = max(0, prompt − tokens(system) − (tokens(wake) + specTokens))
```

这里的 `system` 是本轮实际拼好的 system 消息（含记忆、摘要和 harness 段），不是 `systemBase` 这个预期值。所以记忆或摘要多占一点，历史就少一点，整条 prompt 的总量始终受 `prompt` 约束。

换更小窗口的模型时只需要调 `AGENT_CONTEXT_TOKENS`，各块自动缩放：

| 窗口 | prompt | memory | wake | compactChunk |
| --- | --- | --- | --- | --- |
| 128,000 | 112,000 | 6,000 | 16,800 | 56,000 |
| 64,000 | 48,000 | 2,880 | 7,200 | 24,000 |
| 32,000 | 16,000 | 960 | 2,400 | 8,000 |

32K 窗口时输出预留被 `floor(window/2)` 限到 16,000，prompt 只剩一半。

:::note 输出上限
`outputReserve` 是窗口里给输出（含推理 token）留的空间。走 OpenRouter 时请求里还会显式带 `max_tokens = 16,384`（`AGENT_MAX_OUTPUT_TOKENS`），原因见 [模型路由](/engineering/models#推理强度怎么翻译)。`apps/server/src/agents/llm/complete.ts`
:::

## 一条 prompt 的组成

### system 消息

system 是一条消息，由下面几块用空行拼接。顺序是固定的，越靠前越稳定。`apps/server/src/agents/runtime/context.ts`、`apps/server/src/agents/runtime/turn.ts`

| 顺序 | 块 | 内容 | 每轮会变吗 |
| --- | --- | --- | --- |
| 1 | `shared-protocol.md` | 所有角色共用的协议：平台全貌、信任等级、记忆规则、认领规则等 | 不变 |
| 2 | 角色文件 | `coordinator.md` / `thread.md` / `personal.md`，只替换项目名、线程标题、为谁工作、主人姓名 | 同一会话内不变 |
| 3 | `<session-context nonce>` | 服务器生成的本轮事实，见下 | 每轮都变 |
| 4 | `<memory>` | `MEMORY.md` 索引 + 至多 6 个记忆文件 | 记忆被改时变 |
| 5 | `<boundaries>` | 成员定下的常驻规则（有规则时才出现），见 [常驻规则](/engineering/goal-todos#常驻规则) | 规则增删时变 |
| 6 | `<context-summary>` | 压缩摘要（非空时） | 压缩后变 |
| 7 | harness 段 | `<profile>` → `<skills>` → `<goal>` → `<mcp-servers>`，各自有内容才出现 | 会话设置改了才变 |

角色文件里原本写当前时间的变量 `{{now}}` 被固定替换成字面量“（见 session-context）”，工具清单也只放在 session-context 里。这样第 1、2 块在同一个会话里逐字节相同。

### session-context

第 3 块收纳所有“每轮都可能不同”的事实。它用一个每次随机生成的 nonce（8 字节十六进制）开闭标签，正文里的 `<` `>` 一律转义，保证模型只认这一块是服务器写的。`apps/server/src/agents/runtime/context.ts`

- 项目名称与 id、项目说明、项目指令
- 成员列表（姓名、角色、id）和本次请求人
- 项目线程：线程标题、为谁工作；成员禁言了协调者时附一句说明
- 个人会话：会话标题和主人
- 计划卡上的进度清单最新版本（成员可能直接在计划卡上改过）
- 项目待办：线程 agent 只带本线程的，协调者带整个项目的，个人会话没有。每轮从账本重新读，所以压缩之后仍在（见 [Goal、项目待办与禁言](/engineering/goal-todos)）
- 本会话 id、站内链接写法、本轮可用的工具名、当前时间

### 消息序列

system 之后依次是：

1. **摘要之后的历史 turn**：从 `agent_steps` 重建，每个 turn 是“当时的唤醒信封 → assistant / tool 往返”，中间插入过的提醒（收尾 nudge、目标提醒）按原样重放。中途崩溃留下的、没有结果的 tool_call 会补一条 `{"error":"未完成"}`，保证消息格式合法。`apps/server/src/agents/runtime/turn.ts`
2. **本轮的 `<wake>` 信封**：只含新事件。成员原话由服务器从库里逐字取出并转义，agent 之间只传 id（见 [角色、唤醒与路由](/engineering/agent-roles)）。线程和个人会话末尾附 `<thread-state>`。
3. **续跑轮**额外在开头加一条目标提醒。
4. **轮内**：每一步的 assistant / tool 往返；运行中到达的新唤醒在两步之间作为新的 `<wake>` 注入。

### 唤醒信封的预算

本轮唤醒文本超过 `wake`（默认 16,800）时，用 `clipToTokens` 保留开头，末尾接一句“本次唤醒内容超出预算，已截断；需要时用 read_thread / read_message 读原文”。`clipToTokens` 对字符位置做二分查找，找到估算值不超上限的最长前缀。`apps/server/src/agents/runtime/budget.ts`

## 每一轮的预算检查

```text
turn 开始
  system   = buildSystemPrompt() + harness 段
  wakeText = clipToTokens(wake, budget.wake)
  history  = loadHistory(摘要之后的 turn)
  room     = historyBudget(budget, tokens(system), tokens(wakeText) + specTokens)
  if tokens(history) > room:
      keep = turnsToKeep(各 turn 大小, room)          # 0~2 个
      if compact(旧 turn → 摘要, 保留 keep 个) 成功:
          重建 system 与 history，重算 room
      history = truncateHistory(history, room)        # 仍超就丢最早的整 turn
  messages = [system, ...history, wakeText]
  每一步:
      shrinkToolResults(messages, prompt − specTokens, 保留最近 4 条)
      调用模型
```

`apps/server/src/agents/runtime/turn.ts`

压缩的细节（保留几个 turn、分块怎么并、失败怎么办）见 [上下文压缩](/engineering/compaction)。

## 轮内工具输出裁剪

一个 turn 最多 24 步，单条工具结果最多 12,000 字，一轮里的工具往返本身就可能超过 prompt 上限。压缩只在 turn 开始时做，轮内靠 `shrinkToolResults`：`apps/server/src/agents/runtime/budget.ts`

1. 每一步调用模型前，估算整条消息序列；不超 `prompt − specTokens` 就什么都不做。
2. 超了，就从最早的工具结果开始，把内容换成一行占位：`[已省略较早的工具输出 N 字，需要时重新调用]`，N 是原文字符数。
3. 每换一条就重算总量，回到预算内立刻停。
4. 最近 4 条工具结果原样保留；已经是占位的跳过；从下标 1 开始扫描，不碰 system。

被换掉的结果并没有丢：步骤记录里仍是完整内容，模型需要时重新调用工具即可。

### 单条工具结果的上限

工具返回的内容超过 `TOOL_RESULT_CHARS = 12,000` 字符时，截到 12,000 并注明“结果过长已截断，共 N 字符”。从历史重放时同样截到 12,000，后缀“（截断）”。落库的步骤内容上限是 60,000 字符（`STEP_CONTENT_CHARS`）。`apps/server/src/agents/runtime/turn.ts`

## 为什么前缀缓存需要字节稳定

DeepSeek 等上游对输入做前缀缓存：一次请求的开头若与之前某次请求逐字节相同，这段输入按“缓存命中”计价。研协的兜底价表里，DeepSeek Flash 命中价是未命中价的 1/5（每百万 token 0.06 美元对 0.30 美元），代码注释记录 DeepSeek 实际约为 1/10，按 1/5 计是留余量；注释还记录 agent 多轮调用里约 85% 的输入是缓存命中。`apps/server/src/modules/billing/pricing.ts`

所以 prompt 的排列以“尽量长的公共前缀”为第一原则：

- **跨 turn**：第 1、2 块在同一会话里不变，每个 turn 的第一次请求至少能命中这一段。session-context 每轮都变（时间、nonce、请求人），所以必须放在它们之后。若把当前时间写进角色文件，整个协议就会每轮失效。
- **同一 turn 内**：system 在 turn 开始时拼好一次，24 步里不再重建；历史和本轮唤醒也只追加不修改。第 k 步的请求是第 k−1 步请求加上新的 assistant / tool 消息，前缀几乎全部命中。这是 85% 命中率的主要来源。
- **harness 段后置**：profile、skill 目录、目标、MCP 说明放在稳定前缀之后，选了 profile 不会破坏协议部分的缓存。`apps/server/src/agents/harness/index.ts`
- **轮内裁剪只改一次**：`shrinkToolResults` 原地替换较早的工具结果，会让该位置之后的缓存失效；但已换成占位的消息之后不再变化，下一步又能从头命中到最新位置。如果改成每步按比例压缩所有旧结果，前缀会每步都变。

:::tip 改提示词时的检查点
在 `shared-protocol.md` 或角色文件里加入任何随轮变化的内容（时间、成员、工具清单、计数），都会让每轮首个请求的缓存失效。这类内容应放进 session-context。
:::

## 上下文占用环与立即压缩

上面这些预算对成员原本是不可见的。2026-11-25 起（PR #102，迁移 `0033_agent_context_usage.sql`），协调者页和线程输入框的工具栏上有一个小圆环，显示这个会话的 prompt 离自动压缩线还有多远。产品侧说明见 [斜杠指令](/guide/slash-commands#上下文占用)。

### 快照：每次模型调用后写一次

`agent_sessions` 新增一列 `context_usage jsonb`，`null` 表示还没调用过模型。turn 循环里每一步模型调用返回后，和实时用量 `token_usage` 在同一次 `updateSession` 里写入。`apps/server/src/agents/runtime/turn.ts`、`apps/server/src/agents/runtime/budget.ts` 的 `contextSnapshot`

结构是共享契约 `AgentContextUsage`（`packages/shared/src/entities.ts`），经 `AgentSession.context` 下发给前端：

| 字段 | 来源 | 说明 |
| --- | --- | --- |
| `used` | 上游返回的 `usage.prompt_tokens`（含缓存命中部分） | 这一步实际送出的 prompt 大小。上游没报（为 0）时用下面三段估算之和兜底 |
| `window` | `budget.window` | 模型窗口，即 `AGENT_CONTEXT_TOKENS` |
| `limit` | `budget.prompt` | 自动压缩线 = `window − outputReserve`，默认 112,000 |
| `parts.system` | `estimateTokens(system)` | 本轮 system 消息（协议、角色、session-context、记忆、规则、摘要、harness 段） |
| `parts.tools` | `specTokens` | 工具定义的 JSON Schema |
| `parts.messages` | `messagesTokens(messages.slice(1))` | system 之后的全部消息：历史、本轮唤醒、轮内往返 |
| `summarized` | `Boolean(session.contextSummary)` | 是否已有压缩摘要 |
| `at` | 写入时间 | ISO 字符串 |
| `stale` | 可选 | 手动压缩或清空后置 `true`，见下 |

`used` 用真实值、`parts` 用估算，是有意的分工：总量要准（成员据此判断要不要压缩），拆分只用来看“大头在哪”，而上游不会按来源报 token。`used` 的读取见 `apps/server/src/agents/llm/complete.ts`。

写快照的 `updateSession` 失败会被吞掉（`.catch(() => undefined)`），不影响这一轮。

### 前端怎么算

`contextView`（`apps/web/src/features/harness/context-meter.ts`）把快照换成圆环读数：

```ts
ratio   = max(0, used / max(1, limit))
percent = min(100, round(ratio × 100))
level   = ratio ≥ 0.9 ? 'full' : ratio ≥ 0.7 ? 'high' : 'ok'   // FULL_AT / HIGH_AT
left    = max(0, limit − used)
scale   = min(used, limit) / (parts.system + parts.tools + parts.messages)
share_k = parts_k × scale / limit                              // 分段条，总和 ≤ 1
```

| 档位 | 阈值 | 圆环颜色 | 明细里的提示 |
| --- | --- | --- | --- |
| `ok` | < 70% | 灰 | “还剩约 N，用到 limit 时会在下一轮开始前自动压缩” |
| `high` | ≥ 70% | 黄 | 同上 |
| `full` | ≥ 90% | 红 | “快满了：下一轮开始前会自动把较早的对话压缩成摘要” |

分段条按估算比例分摊实际用量，所以三段加起来与 `used` 一致；列表里每段旁边写的是原始估算值（“约 N”）。手机上只显示圆环，不显示百分比。`apps/web/src/features/harness/components/ContextMeter.tsx`

### 入口与限制

| 入口 | 行为 | 什么时候不可用 |
| --- | --- | --- |
| 点圆环 | 弹出明细：百分比、`used / limit`、三段拆分、离自动压缩还剩多少、是否已有摘要 | 会话还没有快照时圆环不显示 |
| 明细里的「立即压缩」 | 等同于发 `/compact`（走 `POST P/commands/run`） | agent 正在工作（“agent 正在工作，这一轮结束后再压缩”）；访客（“访客不能压缩”） |
| `/context` | 打开同一个明细 | 没有快照时提示“还没有上下文占用数据，agent 回复一次之后就能看到” |
| `/usage` | 跳到课题用量页 | 个人会话里不出现（用量按课题统计） |

`apps/web/src/features/harness/components/HarnessComposer.tsx`、`apps/web/src/features/harness/slash.ts`

压缩本身怎么做、手动压缩后快照为什么变灰，见 [上下文压缩](/engineering/compaction#上下文占用环与立即压缩)。

:::note 圆环是近似值
自动压缩的判断（见上文“每一轮的预算检查”）在 turn 开始时用**估算**的历史大小和 `room` 比较；圆环用的是**上一步实际**的 prompt tokens 和 `limit` 比较。两者口径不同：圆环到 100% 不保证下一轮一定压缩，没到也可能压缩（例如下一轮的唤醒特别长）。它的用途是让成员看到趋势和大头，不是精确预报。
:::

## 取舍

| 选择 | 放弃了什么 | 理由 |
| --- | --- | --- |
| 字符比例估算，不跑分词器 | 精度 | 不同 provider 分词器不同；估算只用于“放不放得下”，偏保守即可 |
| 历史用“剩余量”而非固定比例 | 历史长度不可预知 | 记忆和摘要可能很小，固定比例会浪费空间 |
| `systemBase` 超了只告警 | 理论上 system 可以挤占历史 | 协议和角色文件不能截；截了 agent 行为不可预期 |
| 唤醒截断保留开头 | 末尾内容要用工具读 | 信封开头是 reason、时间和最早的消息，截尾比截头更容易补读 |
| 轮内裁剪从最早开始 | 早期的检索结果要重新调用 | 最近的结果最可能正在被使用；早的结果被换一次后保持稳定，利于缓存 |

## 相关代码

- `apps/server/src/agents/runtime/budget.ts`：估算、预算、`turnsToKeep`、`shrinkToolResults`、`clipToTokens`、`contextSnapshot`
- `apps/web/src/features/harness/context-meter.ts`、`components/ContextMeter.tsx`：占用环的读数与明细
- `apps/server/src/agents/runtime/context.ts`：system 组装、session-context、`renderMemory`
- `apps/server/src/agents/runtime/turn.ts`：一轮的预算检查、历史重放、工具结果截断
- `apps/server/src/agents/runtime/wake.ts`：唤醒信封
- `apps/server/prompts/README.md`：提示词组装顺序说明
