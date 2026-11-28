---
title: 一轮 turn 的执行
description: 从拿到运行锁到收尾：上下文组装、24 步工具循环、收尾与目标提醒、可见工具收尾判定、自动续跑与失败处理
group: Agent 编排
order: 110
updated: 2026-11-24
---

一轮（turn）是 agent 的最小执行单位。它从调度器拿到会话开始，到会话状态写回 idle、queued、failed 或 stopped 结束。实现集中在 `apps/server/src/agents/runtime/turn.ts`。唤醒如何产生、如何排队见 [角色、唤醒与路由](/engineering/agent-roles)。

::diagram[turn-loop]

## 关键常量

| 常量 | 值 | 含义 |
| --- | --- | --- |
| `MAX_ROUNDS` | 24 | 一轮最多调几次模型（每次叫一“步”） |
| `MAX_CONTINUATIONS` | 2 | 步数用满后最多自动续跑几次 |
| `WRAP_UP_AT` | 4 | 剩几步时插入收尾提醒 |
| `GOAL_REMINDER_EVERY` | 8 | 每隔几步重放一次任务目标 |
| `LOCK_MS` | 10 分钟 | 运行锁时长，每一步开始前续期 |
| `TOOL_RESULT_CHARS` | 12000 | 单条工具结果交给模型前的截断长度 |
| `STEP_CONTENT_CHARS` | 60000 | 单条步骤记录落库的截断长度 |

以上均出自 `apps/server/src/agents/runtime/turn.ts`。

所以一次“连续工作”最多是 1 轮加 2 次自动续跑，合计 3 × 24 = 72 步。持续目标的自动推进另有上限（见下文），两者独立计数。

## 准备阶段

### 1. 拿锁、消费唤醒

```ts
runTurn(sessionId):
  if (!acquireLock()) return 'locked'          // 条件 UPDATE，见运行锁
  turnId = 'trn_' + ulid()
  rows = pendingWakeups(sessionId)
  if (!rows.some(r => r.wakes)) return 'skipped'   // 只有知情条目：不跑
  consumeWakeups(rows, turnId)                 // fyi 条目也一起消费
  status = 'running'; activity = '正在阅读新消息'
  try { return executeTurn(...) } finally { releaseLock() }
```

只有知情条目（`wakes = false`）时不跑这一轮，这些条目留到下一次真正的唤醒时一起送达。

### 2. 渲染信封与 harness

- `renderWake` 把消费掉的行渲染成 `<wake>` 信封，同时算出本轮请求人和交付来源。
- `prepareHarness` 算出模型路由，以及 profile、skills 目录、持续目标、MCP 说明几个 system 段和额外工具。见 [模型与路由](/engineering/models)。

### 3. 计费主体

这一轮的模型调用记在谁的账上：项目会话先扣团队积分（前提是成员本月没超上限），否则扣本轮请求人；没有请求人时（定时任务、后台唤醒）扣项目创建者。个人会话只扣个人积分。详见 [计费](/engineering/billing)。

### 4. 工具清单

```ts
builtin = toolsFor(ctx, session.role)          // 按角色 + enabled() 过滤
tools   = [...builtin, ...harness.tools.filter(t => !builtin.has(t.name))]
```

内置工具与 MCP 或 harness 工具重名时内置优先。工具名单会写进 session-context 的「本轮可用的工具」。权限模型见 [工具体系与权限](/engineering/tools)。

### 5. 组装上下文与预算

system 消息的拼接顺序是固定的：

1. `shared-protocol.md`
2. 角色文件
3. `<session-context nonce>`
4. `<memory>`
5. `<context-summary>`
6. harness 段

前两块字节稳定，用来命中前缀缓存。之后重放摘要以后的历史轮次，最后是本轮信封。各块的构造见 [上下文组装](/engineering/context)。

预算按整条 prompt 估算：

- 信封先按 `budget.wake` 截断，并提示“需要时读原文”。
- 历史超出剩余空间时，先用 `turnsToKeep` 算出保留几个最近的轮次，再 `safeCompact` 压缩更早的部分。
- 压缩失败或压缩后仍超时，用 `truncateHistory` 只带放得下的最近整轮，至少保留一轮。

压缩算法见 [上下文压缩](/engineering/compaction)。

### 6. 任务锚点

线程 agent 有一个任务锚点 `taskAnchor`，内容是：

- 线程标题；
- 发起这条线程的原始消息（超过 400 字截断）；
- 持续目标（如果有）。

协调者和个人会话没有单一任务，锚点为空，因此也不会收到目标提醒。

## 步循环

```
for round in 1..24:
  检查中止信号
  if round > 1: 注入运行中新到的唤醒
  续期运行锁；shrinkToolResults（轮内裁剪）
  res = model.chat(messages, tools)      // 流式推 agent.delta，记用量、思考与文字步骤
  if res 没有工具调用:
     if 本轮还没有可见工具调用 且 没提醒过: 插入 nudge，continue
     自然结束; break
  逐个执行工具调用（顺序执行）
  if 这一步全是 no_reply_needed: 自然结束; break
  if round == 20: 插入收尾提醒
  elif 有锚点 且 round % 8 == 0: 插入目标提醒
```

### 运行中到达的唤醒

第 2 步起，每一步开始前都会重新读一次这个会话的待处理唤醒。新到的 `wakes = true` 条目当场消费、渲染成新的 `<wake>`，作为一条 user 消息插在两步之间，并记为一条 `wake` 步骤。

所以成员在 agent 干活时补充的话通常在下一步就能读到，不必等这一轮结束。

### 工具执行

每个工具调用依次经过：

1. 记一条 `tool_call` 步骤。
2. 参数 JSON 解析后用工具的 zod schema 做 `safeParse`。不合法时返回 `{error:'参数不合法', issues}`，不抛异常。
3. 执行工具。`ToolError` 和 `ApiError` 都转成 `{error, …details}` 交还模型，本轮继续。
4. 工具定义里 `visible: true` 的调用成功后，名字加入 `tc.visible`。
5. 结果完整落库（`tool_result` 步骤，上限 60000 字），交给模型的副本截到 12000 字，并注明原长。

同一步里的多个调用是顺序执行的，不并发。这样前一个调用的副作用（例如认领成功）对后一个可见。

### 轮内裁剪

工具往返越积越多时，`shrinkToolResults` 把较早的工具结果换成一行占位“[已省略较早的工具输出 N 字，需要时重新调用]”，最近 4 条原样保留，直到整条 prompt 回到预算内（`apps/server/src/agents/runtime/budget.ts`）。已经换过的消息之后不再变化，所以前缀缓存只在被换掉的位置之后失效。

### 三种插入的提醒

| 步骤名 | 何时 | 文案要点 |
| --- | --- | --- |
| `nudge`（必须用工具结束） | 模型某一步没调工具，而本轮还没有任何可见工具调用；每轮只提醒一次 | 工具之外写的文字没有人能看到，请用 reply / post_message / update_status / react / no_reply_needed 之一结束本轮 |
| `nudge`（收尾） | 第 20 步执行完（`MAX_ROUNDS - WRAP_UP_AT`） | 不是最后一次续跑：还剩 4 步，之后会自动接着跑，先把结果落地、刷新清单，不要再开新检索。是最后一次续跑：只剩 4 步，之后会停下等成员，先 reply 交代已完成和未完成的部分，再 update_status |
| `goal_reminder` | 有锚点时，第 8、16、24 步（第 20 步被收尾提醒占用）；以及每次自动续跑的开头 | “提醒：你的任务只有这一件”，附锚点，要求对照工具结果检查是否跑偏 |

这三种提醒都以 `<system-note>` 形式写进 `agent_steps`。之后重放历史时原样带回，模型能看到自己当时被提醒过。

## 可见工具收尾

这是 agent 对外“说话”的唯一途径。共享协议要求每一轮以一个对外可见的工具调用结束：工具之外写的文字只进思路记录，任何人都收不到。

`visible: true` 的工具（`apps/server/src/agents/tools/messaging.ts`）：

| 工具 | 角色 |
| --- | --- |
| `reply` | 线程、个人 |
| `post_message` | 协调者 |
| `update_status` | 线程、个人 |
| `react` | 全部 |
| `no_reply_needed` | 全部 |
| `ask_decision` | 线程、个人 |
| `start_thread` | 协调者 |
| `message_thread` | 协调者 |

几个判定细节：

- 模型不再调工具时，只要本轮至少有过一次可见调用，就算自然结束。否则提醒一次，第二次仍不调就直接结束。
- 某一步的工具调用**全部**是 `no_reply_needed` 时立即结束本轮。和别的工具混在同一步里则不触发。
- `no_reply_needed` 的 `reason` 不在枚举里时（模型偶尔传中文）统一按 `other` 处理，避免为一个参数错误多跑一步。

## 收尾

```
自然结束:
  note = goalContinuation()        // 持续目标没完成？
  if note: finish('queued'); 写 continue 唤醒（system-note = note）
  else:    finish('idle'); if 本轮调用过 reply: notifyDelivered()

24 步用满:
  if attempt < 2: 记 round_limit 步骤 "自动续跑 n/2"; finish('queued'); 写 continue 唤醒(attempt=n)
  else:           记 "连续 3 轮都用满了步数"; finish('idle')
                  if 调用过 reply: notifyDelivered() else announceStop(...)
```

### 续跑计数从哪里来

`attempt` 从本轮消费的唤醒里算：只有当所有 `wakes = true` 的条目都是 `continue` 时，才取其中非手动续跑的最大 `attempt`，否则为 0。

因此成员在续跑期间发一条新消息，或点一次「继续」（`manual = true`，attempt 为 0），计数就清零。三轮用满后停下，不标失败，状态是 idle。只是在线程里发一条系统消息说明工作量较大、先停下了，点「继续」或回一句就接着做。

### finish 与认领

`finish(status)` 写回状态、清空 `activity` 和 `current_turn_id`、写入累计用量，然后处理这个线程持有的认领：

- 状态是 `queued`（自动续跑、目标续跑、停机打断）：工作还在进行，`renewThreadClaims` 续期。
- 其他状态（做完、出错、被中止）：`releaseThreadClaims` 全部放开，下一轮需要时重新认领。

所以认领实际上按轮生效。`claim` 工具的说明里也这样告诉模型。认领机制见 [认领与冲突预警](/engineering/claims)。

最后 `refreshThread` 重算线程分栏，分栏由服务端算，不靠 agent 自报：

| 条件 | 分栏 |
| --- | --- |
| 已解决 | completed |
| 会话 failed | failed |
| 会话 queued 或 running | working |
| 有未答决策卡 | blocked |
| 其他 | idle |

### 交付后唤醒协调者

线程 agent 这一轮自然结束（或续跑用尽）且调用过 `reply` 时，`notifyDelivered` 给协调者发一条 `thread-delivered` 唤醒，让它推进计划里的下一阶段。规则和限流见 [协调者如何派活、跟进与收口](/engineering/coordination#交付后唤醒协调者)。

## 异常路径

| 情况 | 步骤记录 | 会话状态 | 后续 |
| --- | --- | --- | --- |
| 部署停机（中止理由为 `SHUTDOWN`） | `interrupted` | queued | 写 `resume` 唤醒，重启后自动接着做；返回 `stopped` |
| 成员点「停止」 | `stopped`：“已被成员中止” | stopped | 待处理唤醒已被停止接口作废 |
| 模型接口或工具抛出未处理异常 | `error`，带错误码（例如余额不足，前端据此给出充值入口） | failed | 记一条运维事件；发系统消息“这一轮停下了…”；调度器对线程会话再发 `stalled-thread` 给协调者 |

上游接口的英文报错会被 `friendlyUpstreamError` 翻成中文后展示；平台自己的 `ApiError` 保留原码。

:::note 为什么步数用满不算失败
早期版本把“只差一条交付消息就用满步数”也显示成「失败」，成员会误以为结果丢了。现在步数用满只说明工作量大，已完成的部分都在进度清单和产出里；只有真正的异常才进 failed 分栏。
:::

## 历史重放

下一轮的历史来自 `agent_steps`，而不是单独保存的对话副本（`loadHistory`）：

- 从 `summary_through_turn_id` 之后的轮次开始，按 turn 分组重建 assistant / tool 往返。
- `wake`、`nudge`、`goal_reminder` 这几类 note 步骤作为 user 消息原样重放。
- `sanitize` 给没有结果的工具调用补一条 `{"error":"未完成"}`，保证消息序列对模型接口合法。中止或崩溃时可能留下这种调用。

这样做的好处是：思路面板里看到的，就是模型下一轮会读到的。
