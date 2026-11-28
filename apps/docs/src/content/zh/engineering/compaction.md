---
title: 上下文压缩
description: 历史超出预算时，较早的 turn 如何被分块并入摘要、保留哪些最近的 turn、压缩失败怎么兜底、为什么优先在本机模型上做
group: 上下文工程
order: 210
updated: 2026-11-25
---

协调者是每个项目一个、长期存在的会话，线程和个人会话也可能来回几十轮。对话历史迟早会超过窗口。研协的做法是：把较早的 turn 交给模型写成一份有上限的中文摘要，存进会话；之后每轮只重放摘要之后的 turn。本页讲触发条件、算法、失败兜底和取舍。

预算的来源（`prompt`、`historyBudget` 等）见 [上下文组装与 token 预算](/engineering/context)。

::diagram[compaction]

## 数据结构

压缩状态只有两列，都在 `agent_sessions` 上：`apps/server/src/agents/runtime/turn.ts`

| 列 | 含义 |
| --- | --- |
| `context_summary` | 摘要正文，最多 3,000 字（`SUMMARY_MAX_CHARS`） |
| `summary_through_turn_id` | 摘要覆盖到哪个 turn（含）。重放历史时只取这个 turn 之后的步骤 |

原始记录一条不删：每一步的模型输出和工具调用都在 `agent_steps` 里，思路面板照常可以回看。压缩只改变“下一轮送进模型的是什么”。

## 何时触发

### 自动触发

每个 turn 开始时检查一次：`apps/server/src/agents/runtime/turn.ts`

```text
room = prompt − tokens(system) − tokens(wakeText) − specTokens
if tokens(摘要之后的全部历史) > room:
    触发压缩
```

判断依据是整条 prompt，不是历史本身的长度。同样长的历史，在记忆更大、唤醒更长、工具更多（例如接了 MCP 服务器）的会话里会更早触发。

轮内不再触发压缩。轮内的增长由 [工具输出裁剪](/engineering/context#轮内工具输出裁剪) 处理。

### 手动触发

成员可以在会话里发 `/clear` 或 `/compact`（会话类斜杠指令）：`apps/server/src/modules/harness/index.ts`、`apps/server/src/agents/runtime/index.ts`

| 指令 | 行为 | 会话正在运行时 |
| --- | --- | --- |
| `/compact` | 立即压缩，只保留最近 1 个 turn，强度固定为 off。历史不够长时回复“对话还很短，不需要压缩” | 拒绝，等这一轮结束 |
| `/clear` | 清空摘要，把 `summary_through_turn_id` 推到最新 turn。之前的对话不再进上下文，消息与步骤记录都保留 | 拒绝，先停止 |

输入框上下文占用环里的「立即压缩」按钮发的就是 `/compact`，见下文 [上下文占用环与立即压缩](#上下文占用环与立即压缩)。

## 保留几个最近的 turn

压缩不会把所有历史都变成摘要。刚刚发生的事细节最多，应该原样保留。`turnsToKeep` 决定保留几个：`apps/server/src/agents/runtime/budget.ts`

```ts
function turnsToKeep(turnTokens, historyTokens, b) {
  const cap = historyTokens * b.keepRecentShare;   // 0.5
  let keep = 0, sum = 0;
  for (let i = turnTokens.length - 1; i >= 0 && keep < b.keepRecentTurns; i--) {  // 最多 2 个
    sum += turnTokens[i];
    if (sum > cap) break;
    keep += 1;
  }
  return keep;
}
```

- 从最新的 turn 往回数，最多 2 个。
- 保留下来的 turn 合计不能超过历史预算（`room`）的一半，剩下一半留给摘要之后新产生的对话。
- 最新一个 turn 自己就超过一半时，返回 0：所有 turn 都并入摘要。

例：`room` 为 60,000，最近三个 turn 各 8,000、20,000、35,000（从新到旧）。上限 30,000：保留最新的 8,000；再加 20,000 是 28,000，仍在上限内，保留；已到 2 个，停止。

## 压缩算法

`compact(ctx, model, session, turns, keep)`：`apps/server/src/agents/runtime/turn.ts`

:::steps
1. **划分**：`turns.length <= keep` 时直接返回（没东西可压）。否则 `old = turns[0 .. length−keep)`。
2. **转录**：把 `old` 的消息渲染成纯文本行。assistant 行是 `[assistant] 正文` 加每个工具调用 `调用 name(参数前 600 字)`；其他角色（唤醒、工具结果）每条截到 3,000 字。
3. **分块**：按 `compactChunk`（默认 56,000 token）把行装进块；单行本身就超过一块时先截断并加“…（截断）”。
4. **逐块并入**：`summary` 从已有的 `context_summary` 开始。对第 i 块，发一次请求，user 消息是“已有摘要：…\n\n需要并入的对话（第 i/n 段）：…”，返回的文本截到 3,000 字作为新的 `summary`。
5. **落库**：写入 `context_summary = summary`，`summary_through_turn_id = old` 最后一个 turn 的 id。
6. **重建**：调用方重新读会话、重拼 system（新摘要进入 `<context-summary>`）、重新加载摘要之后的历史，并重算 `room`。
:::

### 为什么分块串行而不是并行

转录超过一块时，最直接的办法是并行总结每一块再拼起来，或只总结最后几块。研协选择串行滚动：每一块都带着上一块产出的摘要。

- 每次请求的输入有界：最多 3,000 字摘要 + 一块转录 + 压缩指令。
- 中间内容不会被静默丢弃：每一段都被模型看过一次，并与此前的摘要合并去重。
- 代价是串行延迟：n 块就要 n 次调用。压缩只在 turn 开始时发生，且摘要之后的历史有了余量，下一次触发通常要再过很多轮。

### 压缩指令

system 指令要求模型写中文摘要，并保留以下内容：`apps/server/src/agents/runtime/turn.ts`

- 成员的请求与原话要点，标明是谁说的
- 已作出的决定
- 已完成与未完成的工作
- 产出物的 id 和链接
- 持有的认领
- 待回答的问题

指令还要求只写事实、不写推测，整份不超过 3,000 字（“超出部分会被截掉”），并保留已有摘要里仍然有效的内容。

### 摘要如何进入下一轮

摘要放在 system 的第 5 块，前面固定加一句说明：

> 以下是你此前对话的压缩摘要（有损，承重事实请重新读取验证）

`apps/server/src/agents/runtime/context.ts`

这和共享协议里的“行动前重读”规则配合：摘要只用来让 agent 知道发生过什么，具体的文档内容、认领状态、记忆，agent 都要用工具重新读。项目待办、计划进度清单这类状态不靠摘要保存，每轮从账本重新读进 session-context（见 [上下文组装](/engineering/context#session-context)）。成员定下的常驻规则同理：它存在 `projects.settings.boundaries`，每轮写进 `<boundaries>` 块（位于记忆之后、摘要之前），压缩和 `/clear` 都碰不到它（见 [常驻规则](/engineering/goal-todos#常驻规则)）。

## 本机模型优先

每一块的并入请求先尝试本机模型：`apps/server/src/agents/runtime/turn.ts`、`apps/server/src/agents/llm/hybrid.ts`

```text
local = tryLocal(config, 'compact', COMPACT_SYSTEM, user, { maxTokens: 3000 })
if local != null: next = local
else:             next = 会话当前的模型(route, billing)
```

`tryLocal` 返回 null 的情况：没有配置本机模型（`LOCAL_LLM_BASE_URL` 与 `LOCAL_LLM_MODEL` 任一为空）、分流规则把 `compact` 设成 `cloud`、本机探活不通，或者输入超过 `LOCAL_LLM_MAX_INPUT_CHARS`（默认 24,000 字符）。`compact` 的默认规则是 `auto`。本机调用失败时立即标记本机不可用，这一块改由云端完成。

优先本机的理由有三条：

| 理由 | 说明 |
| --- | --- |
| 不计费 | 本机调用不经过计费层 |
| 数据不出本机 | 转录里有成员原话和项目材料 |
| 任务适合小模型 | 摘要是有明确格式要求的抽取任务，不需要长程推理 |

本机调用关掉思考：system 末尾追加 `/no_think`，输出里的 `<think>…</think>` 段会被去掉。

云端兜底时，用会话当前的模型和路由；计费上下文沿用这一轮的（付款人是本轮请求人）。`/compact` 手动触发时没有本轮，计费上下文默认 `note: 'agent-compact'`，付款人按 [计费规则](/engineering/billing#谁付钱) 落到项目创建者，个人会话只扣个人积分。

:::note 现在线上
线上没有配置本机模型，所以压缩全部走云端，按会话模型计费。
:::

## 失败兜底

压缩是一次模型调用，可能超时、报错或返回空。`safeCompact` 捕获所有异常，打日志“压缩历史失败，本轮改用截断的历史”，返回 false。返回空摘要也算失败（抛出“压缩模型返回了空摘要”）。`apps/server/src/agents/runtime/turn.ts`

无论压缩成功与否，接着都会跑一次 `truncateHistory(history, room)`：

1. 历史放得下就原样返回。
2. 否则从最新的 turn 往回累加，直到再加一个就超出 `room`。
3. 一个都放不下时仍保留最新一个 turn，交给轮内裁剪去缩工具输出。
4. 被丢掉的较早 turn **不写库**：不进摘要，也不改 `summary_through_turn_id`。只打一条告警，下一轮会再次尝试压缩。

这保证了两点：上游故障不会让 agent 停摆；也不会因为一次失败就永久丢掉中间的对话（它们仍在摘要之后，下一次压缩成功时会被并入）。

压缩成功但仍放不下（例如保留的两个 turn 太大）时，同样由 `truncateHistory` 和轮内裁剪兜底。

## 上下文占用环与立即压缩

PR #102（迁移 `0033_agent_context_usage.sql`）把“离自动压缩还有多远”做成了输入框工具栏上的圆环，成员不用等它自动触发，可以自己决定什么时候压。快照字段和圆环的算法写在 [上下文组装](/engineering/context#上下文占用环与立即压缩)，这里只讲它和压缩的关系。

### limit 就是自动压缩线

快照里的 `limit` 取 `budget.prompt = window − outputReserve`（默认 128,000 − 16,000 = 112,000），也就是本页“何时触发”里 `room` 的上界。`used` 是上一步模型调用实际送出的 prompt tokens（上游返回的 `prompt_tokens`）。`apps/server/src/agents/runtime/budget.ts` 的 `contextSnapshot`

| 读数 | 阈值 | 圆环 | 含义 |
| --- | --- | --- | --- |
| `used / limit` < 0.7 | — | 灰 | 正常 |
| ≥ 0.7 | `HIGH_AT` | 黄 | 提醒：离压缩线不远了 |
| ≥ 0.9 | `FULL_AT` | 红 | “快满了：下一轮开始前会自动把较早的对话压缩成摘要” |

阈值在 `apps/web/src/features/harness/context-meter.ts`。注意自动压缩本身不看这个读数：它在 turn 开始时用估算值比较 `tokens(历史)` 和 `room`。圆环只是让成员提前看到趋势。

### 立即压缩

明细弹层里的「立即压缩」调用 `runSession('compact', '')`，与成员发 `/compact` 走同一个 `POST P/commands/run`，效果见上文“手动触发”：只保留最近 1 个 turn，强度 off。`apps/web/src/features/harness/components/HarnessComposer.tsx`

按钮在两种情况下禁用，并在左侧写明原因：

| 条件 | 提示 |
| --- | --- |
| 会话 `status = running` | “agent 正在工作，这一轮结束后再压缩” |
| 当前成员没有写权限（访客） | “访客不能压缩” |

前端禁用之外，服务端对正在运行的会话同样拒绝 `/compact`，所以绕过界面也压不了一个跑到一半的 turn。

### stale：压缩或清空之后

手动 `/compact` 成功（返回“已把较早的对话压缩成摘要”）或 `/clear` 之后，旧快照已经不代表下一次的 prompt，但在 agent 下一次调用模型之前不会有新数据。服务端用 `markContextStale` 原地改写快照：`apps/server/src/modules/agents/service.ts`、`apps/server/src/modules/harness/index.ts`

| 操作 | `parts.messages` | `used` | `summarized` | `stale` |
| --- | --- | --- | --- | --- |
| `/compact`（真的压了） | 不变 | 不变 | `true` | `true` |
| `/clear` | 置 0 | `parts.system + parts.tools` | `false` | `true` |

`/compact` 返回“对话还很短，不需要压缩”时不改快照；会话还没有快照时 `markContextStale` 什么都不做。

前端看到 `stale: true` 时：圆环变灰（不按 70% / 90% 着色），不再显示“快满了”，并在明细里加一句“刚压缩或清空过，下一次回复后这里会更新”。下一次模型调用写入的新快照不带 `stale` 字段，标记自然消失。`apps/web/src/features/harness/components/ContextMeter.tsx`

为什么压缩后不立即重算：压缩后的真实 prompt 大小取决于下一轮的唤醒、记忆和工具，只有真正发出请求才知道；用估算重算一个“压缩后”的数字，会和下一步上游返回的真实值对不上，反而让成员困惑。标灰是如实地说“现在没有可信读数”。

## 取舍

| 选择 | 放弃了什么 | 理由 |
| --- | --- | --- |
| 有损摘要，不做向量检索召回 | 精确回忆旧对话的细节 | 承重事实（文档、认领、记忆、待办）都有实时工具和账本；摘要只需让 agent 知道“发生过什么、该去读什么” |
| 摘要固定 3,000 字上限 | 很长的会话后期细节会被挤掉 | 上限让 system 大小可预期；指令要求保留仍有效的内容，旧细节自然被新事实替换 |
| 保留最近 0–2 个 turn，且不超过历史预算一半 | 最近的大 turn 也可能被压掉 | 给压缩后的对话留出增长空间，避免下一轮又立刻触发 |
| 串行滚动分块 | 延迟 | 不静默丢中间内容 |
| 失败时只截断、不写库 | 本轮看不到最早的部分 | 不把失败变成永久的信息丢失 |
| 压缩只在 turn 开始时做 | 轮内无法压缩历史 | 轮内重写历史会破坏前缀缓存；轮内用一次性的工具输出占位代替 |

## 相关代码

- `apps/server/src/agents/runtime/turn.ts`：`compact`、`safeCompact`、`truncateHistory`、`COMPACT_SYSTEM`
- `apps/server/src/agents/runtime/budget.ts`：`turnsToKeep`、`SUMMARY_MAX_CHARS`、`compactChunk`
- `apps/server/src/agents/llm/hybrid.ts`：`tryLocal`、`compact` 的默认分流
- `apps/server/src/agents/runtime/index.ts`：`/compact` 的实现
- `apps/server/src/modules/harness/service.ts`：`/clear` 的实现
- `apps/server/src/modules/agents/service.ts`：`markContextStale`
- `apps/web/src/features/harness/context-meter.ts`：占用环阈值与读数
