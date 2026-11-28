---
title: 协调者如何派活、跟进与收口
description: start_thread 与 message_thread 的服务端语义、单写者约束、交付后唤醒、上游变更同步、停滞看守与久无进展提醒、分支出新线程
group: Agent 编排
order: 120
updated: 2026-11-25
---

协调者是每个项目唯一的调度中枢。它不做具体工作，而是把成员的请求拆成线程、把跟进转给线程，并在线程交付或卡住时推进下一步。本页只讲**服务端强制执行的部分**。协调者“应该怎么判断”写在提示词 `apps/server/prompts/coordinator.md` 里，产品用法见 [协调者](/guide/coordinator)。

::diagram[coordinator-dispatch]

## 单写者

线程里只有一个声音。这条规则不靠提示词约束，而是由工具层的签名保证（`apps/server/src/agents/tools/messaging.ts`）：

| 约束 | 实现方式 |
| --- | --- |
| 线程 agent 只能写自己的线程 | `reply` 没有 `thread_id` 参数，目标固定为 `tc.thread` |
| 协调者不能在线程里发言 | 协调者没有 `reply`；它的 `post_message` 写死 `threadId: null`，只能发在协作台 |
| 协调者影响线程只能经由转达 | `message_thread` 只写一条唤醒，不产生线程消息 |
| 只能改自己发的消息 | `update_message` 要求作者是 agent 且作者 id 等于本会话 id |
| 线程 agent 只能解决自己的线程 | `set_thread_resolved` 对线程角色校验 `thread_id` 等于自己；协调者必须显式传 `thread_id` |
| 决策卡只由干活的一方发 | `ask_decision`、`close_decision` 只给线程和个人角色 |

成员之外唯一能在线程里写消息的是**系统**作者，例如禁言说明、上游变更提示、停工说明。路由器会忽略系统消息，所以这些消息不会唤醒任何 agent。

::diagram[coordination]

## 开线程：start_thread

```
start_thread(anchor_message_id, title, label?, brief, context_message_ids ≤ 8, working_for_user_id?)
```

服务端处理顺序：

:::steps
1. **校验锚点**：锚点必须是协作台顶层消息，不能是线程里的回复。
2. **确定“为谁工作”**：取 `working_for_user_id`；没有就取锚点的成员作者；再没有就取本轮请求人。
3. **幂等创建**（`createProjectThread`）：`threads.root_message_id` 上有唯一索引 `threads_root_uq`。同一锚点已有线程时返回 `already_running`，这次什么也不送达。两个 `start_thread` 并发时，后插入的一方撞上唯一约束，捕获后同样返回 `already_running`。
4. **同事务写两行**：线程行（`status_bucket = working`，`label` 经 `normalizeThreadLabel` 规范化：按「/」切段、去空白、最多 3 段、每段 16 字、总长 40）和线程会话行（`status = queued`，模型取课题默认，`model_pinned = false`）。
5. **自动记待办**：锚点是成员消息或转发卡片时，以标题为文字记一条 `auto = true` 的项目待办，失败不影响开线程。见 [Goal、项目待办与禁言的运行时实现](/engineering/goal-todos#项目待办)。
6. **写 spawn 唤醒**：`relay { reason:'spawn', note: brief, citedIds, fromSessionId }`。`citedIds` = 锚点（是成员消息或转发卡片时）加上 `context_message_ids`，去重后最多 9 条。
7. **刷新根消息**：重新发布锚点消息的 `message.updated`，前端在原问题下显示线程卡片。
:::

线程 agent 的第一轮读到的信封里，`<cited author="user">` 是服务器逐字取出的成员原话，`<note>` 是 brief，带 `role="initiator"`。提示词要求“brief 与原话不一致时以原话为准”。原话转发的机制见 [角色、唤醒与路由](/engineering/agent-roles#原话转发)。

协调者提示词要求每个新线程都给 `label`，先看 `list_threads` 里已有的标签原文照用，需要细分才用「父/子」，不起和已有标签近义的新标签。线程会话上下文里会显示「线程标签：…」，已经有标签的线程 agent 不再调 `set_thread_label`。`list_threads(label)` 按前缀过滤（`label === x || label.startsWith(x + '/')`），并返回 `idle_days`。

## 整理线程：propose_tidy

对标 DSH 的 tidy。整理分成**提议**和**应用**两步，中间必须有成员确认：

:::steps
1. **触发**：成员在线程面板点「整理标签」→ `POST /projects/:id/threads/tidy`，给协调者写一条 `tidy-request` 唤醒；成员在协作台直接说也行。
2. **提议**（`propose_tidy`，仅协调者）：参数是 `labels[]`（补 / 改标签）、`merges[]`（`from → to`，`from` 的子标签一起挪：`文献调研/预印本 → 文献/预印本`）、`resolve[]`。服务端逐项校验：找不到的线程、要合并但没人用的标签、不满足收起条件的线程都进 `rejected` 返回给协调者，不上卡。
3. **收起条件**（`resolvableReason`）：未解决、`status_bucket` 不是 `working / blocked / failed`、`last_activity_at` 早于 3 天前。
4. **发卡**：同一线程的多项改动合并成一行，写成一条 `kind = widget` 的协作台消息，`meta.tidy = { state:'open', summary, changes[] }`；`body` 是纯文字版，给 agent 读。没有可改的就不发。
5. **应用**（`POST /projects/:id/tidy/:messageId { accept, skip[] }`，仅成员）：逐项重读线程，**提议之后被改过的跳过**（标签已不是 `fromLabel`、已解决、又活跃起来），记进 `stale`；其余走 `updateThread`，照常发 `thread.updated`。卡片状态改为 `applied / dismissed` 并 `message.updated`，前端折叠成一行结果。重复确认返回 409。
6. **回告**：结果以一条不唤醒的说明送给协调者（应用了几项、跳过几项），并提示没勾选的近期不要再提。
:::

## 转达跟进：message_thread

```
message_thread(thread_id, note, context_message_ids ≤ 8)
```

:::steps
1. 目标必须是本项目的项目线程，且有会话。
2. **禁言检查**：线程处于禁言状态时，只有 `context_message_ids` 里含有**禁言之后**发出、对 agent 可见、未删除的成员消息才放行。否则返回 `{ok:false, delivered:false, coordinator_muted:true}` 和一段说明，这次什么都没发出去。见 [禁言](/engineering/goal-todos#禁言协调者)。
3. **自动重开**：线程已解决，且引用里有成员消息时，先把线程改回未解决，返回 `reopened: true`。
4. 写一条 `mention` 唤醒：`relay { reason:'followup', note, citedIds }`。
:::

转达不在线程里产生任何消息。成员能看到的只有线程 agent 之后的反应或回复。

## 协调者能看到什么

协调者的输入有三类，权重不同：

| 来源 | reason | wakes | 用途 |
| --- | --- | --- | --- |
| 协作台上的成员消息、转发卡片 | `mention` / `forward` | true | 分诊对象 |
| 线程里成员和 agent 的发言 | `thread-activity` | false | 只为知情，随下一次唤醒一起送到 |
| 线程或个人 agent 的备注 | `cross-session` | true | 同事信息，`trust = relay`。个人会话只给“某成员的个人会话”这个标题，不给线程 id |
| 平台生成的跟进 | `thread-delivered` / `upstream-changed` / `stalled-thread` / `member-joined` / `routine` | true | 见下文 |

`thread-activity` 不单独触发 turn，是为了避免协调者在线程每说一句话时就醒一次、重复转述。代价是协调者对线程进展的感知会延后到它下一次因别的事醒来。真正需要它行动的时刻由下面几种平台唤醒补上。

## 交付后唤醒协调者

线程 agent 一轮以 `reply` 收尾（自然结束，或续跑用尽但已回复）后，运行时调用 `notifyDelivered`（`apps/server/src/agents/runtime/followups.ts`）：

```
if 会话不是项目线程: return
if 线程已禁言协调者: return                    // 交付由成员自己看
if 协调者队列里已有这条线程未消费的 thread-delivered: return   // 合并
if 过去 1 小时内这条线程已发过 ≥ 6 次: return   // 防来回互相唤醒
enqueueWake(coord, 'thread-delivered', {threadId, title, bucket, statusText[:1500]})
```

`bucket` 在线程已解决时取 `completed`，否则取当前分栏。协调者信封里的 `<thread-delivered>` 附带这几种处理指引：

- 计划里等它的下一阶段条件齐了，就开始；
- 下一阶段要等人，就在协作台说清等谁、等什么；
- 新结论和别的线程已交付的产出对不上，就让对应线程同步；
- 都不需要，就 `no_reply_needed`。

有了这个唤醒，协调者可以在计划里写“等这两条线出结果我接着安排”，不需要成员来推。

:::note 为什么限流
线程交付会唤醒协调者，协调者转达又会唤醒线程。如果双方的提示词判断不够稳，可能形成乒乓。每条线程每小时 6 次（`DELIVERY_WAKES_PER_HOUR`）是一个保守的硬上限，正常的多阶段计划远用不到。
:::

## 上游变更同步

依赖看守 `createDepsWatcher` 处理“一份文档改了，依据它写的东西可能过期”的情况。

### 依赖关系怎么来

依赖关系不靠 agent 声明，而是从 `agent_steps` 推断，所以重启不丢：

- **上游**：会话调用过 `read_document` 的文档。
- **下游**：会话用 `edit_document` 改过（参数里的 `doc_id`），或用 `create_document` 建过（结果里的 id）的文档。下游要去掉上游本身，并且只算未归档的。

### 触发流程

:::steps
1. 只处理 `document.updated` 事件。忽略已归档的文档，也忽略 `updatedAt` 与当前时间相差超过 15 秒的事件：重命名、移动、改图标这类事件带的是旧的正文更新时间。
2. 按 `项目:文档` 防抖，默认 2 分钟。连续编辑只在停下后算一次。如果改动者本身是一个正在跑或排队的 agent，等它这一轮结束再检查：以 `min(防抖, 30 秒)` 为间隔重试。
3. 找出项目里读过这份文档的线程会话和个人会话，排除改动者本人。没有下游产出的会话跳过。
4. 去重：自它最后一次读取之后，已经为同一文档发过 `upstream-changed` 的跳过。
5. 线程会话：先在线程里发一条系统消息，标出“「某文档」刚被某人修改，这条线程依据它写的「…」可能已经过期，agent 正在核对并同步”（`meta.upstreamChanged`），再写 `upstream-changed` 唤醒，带上下游文档列表。
:::

信封里的指引要求 agent 重读、逐项核对引文和数字，在原文档上修改而不是另起一份。没有变化就 `no_reply_needed`。

## 停滞看守

运行时每 30 秒跑一次 tick（`apps/server/src/agents/runtime/index.ts`），其中一项是找“卡住的线程”：

| 触发 | 条件 | 去重 |
| --- | --- | --- |
| 长时间无步骤 | 线程会话 `status = running`，且 `last_activity_at` 早于 20 分钟前（`stallMs` 默认 20 分钟） | 按 `会话id:last_activity_at` 记在进程内，同一次卡住只通知一次 |
| 一轮失败 | 调度器拿到 `failed` 结果 | 每次失败一次 |

两者都调用 `notifyStalled`，给协调者写 `stalled-thread` 唤醒，原因分别是“已经 20 分钟没有新步骤”“上一轮出错失败了”。以下情况不发：

- 项目没有协调者；
- 线程已解决；
- 线程已禁言协调者。

协调者的处理规则在提示词里：

- 在等人（决策卡未答）时不发言，因为这些事已经在那个人的「待我处理」里。
- 执行失败或停在半路时用 `message_thread` 推一次。
- 推过仍不动，或缺的东西只有人能给，就在协作台点名请求人。

协调者不能释放别人的认领。

### 前端的“已 N 分钟没有新进展”

服务端 20 分钟的看守是给协调者用的。成员这边，PR #104 在右栏线程列表上加了一个更早、更轻的提示：状态为“在跑”的线程，如果它的 agent 会话 `lastActivityAt` 已经过去 10 分钟以上，行内多一行黄字“已 N 分钟没有新进展”。`apps/web/src/features/coordinator/thread-panel.ts`、`components/StaleHint.tsx`

```ts
STALE_AFTER_MIN = 10
staleMinutes(since, now) = (min = floor((now − since) / 60000)) >= 10 ? min : null
```

- `lastActivityAt` 由 `updateSession` 在每次写会话时刷新（`apps/server/src/modules/agents/service.ts`）。turn 循环里每一步模型调用后都会写一次用量和上下文快照，所以“10 分钟没变”基本等于“10 分钟没有完成任何一步”。
- 组件每 60 秒用本地时钟重算一次，不另发请求；会话有了新活动、`lastActivityAt` 更新后，提示自动消失。
- 只是展示，不唤醒任何人、不改状态。

| | 前端提示 | 服务端停滞看守 |
| --- | --- | --- |
| 阈值 | 10 分钟（`STALE_AFTER_MIN`） | 20 分钟（`stallMs`） |
| 给谁 | 看右栏的成员 | 协调者（`stalled-thread` 唤醒） |
| 动作 | 显示一行字 | 协调者决定是否推一次、点名请求人 |
| 禁言线程 | 照常显示 | 不通知 |

两级阈值的用意：长工具调用（编译、跑 Notebook、长文献检索）偶尔会超过 10 分钟，这时先让成员知情、自己判断；到 20 分钟才让协调者介入，减少误报带来的打扰。

同一版本还把右栏“等你”的状态细分成「等你拍板」（线程有未答的决策卡）、「等你审阅」（交付待审）和「等你回复」（其余情况），顶部“N 个线程在等你”在多于一类时附上细分，例如“1 个拍板 · 1 个审阅”（`waitKindOf`、`waitBreakdown`）。

## 分支出新线程

线程菜单里的「分支出新线程」（PR #104）让成员从一条线程的当前进度另开一条线：新线程带着原线程到现在为止的上下文和同一套模型设置接着做，原线程不动。典型用法是“这条思路先停在这，另一条换个基线试试”，或一个线程话题已经漂移、想带着背景重新开始。接口是 `POST P/threads/:threadId/fork { title?, note? }`，实现在 `apps/server/src/modules/threads/fork.ts`。

### 前置条件

| 条件 | 不满足时 |
| --- | --- |
| 调用者是成员（`actor.kind = 'user'`），且有 write 权限、能看到该线程 | 403“只有成员能分支线程” |
| 源线程是项目线程 | 400“只有项目线程能分支”（个人会话不能分支） |
| 源线程已有线程 agent 会话 | 400“这个线程还没有 agent 对话，不能分支” |
| `title` ≤ 80 字，`note` ≤ 8,000 字 | 校验失败（`ThreadForkInput`） |

### 服务端步骤

:::steps
1. **标题**：用成员给的标题，否则为“原标题（分支）”，截到 80 字。
2. **根消息**：在协作台发一条**系统**消息“某某 从「原标题」分支出新线程「新标题」”。路由器忽略系统消息，所以这一步不会唤醒协调者。
3. **建线程**：复用 `createProjectThread`（和 `start_thread` 同一条路径）：同一事务写线程行和线程会话行，`working_for` 是发起分支的成员。和 `start_thread` 不同，这里不写 spawn 唤醒，也不自动记待办。
4. **选要复制的 turn**：按 turn id 升序取出源会话的全部 turn。源会话 `status = running` 时去掉最后一个（它还没跑完）；剩下的最后一个就是复制的终点 `through`。
5. **复制步骤**（一个事务内）：把 `agent_steps` 里 `turn_id ≤ through` 的行按 `(turn_id, index)` 顺序复制到新会话，每行换新 id，其余字段（包括 `turn_id`）原样保留；每批 500 行插入。
6. **复制会话设置**：`model`、`effort`、`profile`、`model_pinned`、`context_summary`、`summary_through_turn_id` 照抄；`token_usage` 归零。
7. **状态**：写了 `note` 时为 `queued`，否则为 `idle`。
8. **第一条消息**：写了 `note` 时，以成员身份把它作为新线程里的第一条消息发出。这是普通的成员消息，路由器据此唤醒新线程的 agent。
:::

返回新线程，前端跳转过去（`apps/web/src/features/threads/components/ForkDialog.tsx`）。

### 为什么这样复制

- **摘要和步骤一起搬，`turn_id` 不换**：新会话重放历史时按 `summary_through_turn_id` 只取摘要之后的步骤（见 [上下文压缩](/engineering/compaction#数据结构)）。步骤保留原 `turn_id`，这个指针在新会话里依然有效：已经压进摘要的 turn 不会重复出现，摘要之后的 turn 原样重放。新线程的上下文和原线程分支那一刻完全一致。
- **不复制进行中的 turn**：那一轮的步骤可能停在一个没有结果的工具调用上，带过去只能补“未完成”占位；只带已完成的轮次更干净。
- **原线程原封不动**：只读源数据，不加锁、不改状态，原线程正在跑也照常继续。之后两边各写各的步骤，互不影响。
- **不带 `note` 就先停着**：分支常常只是先占个位置，等成员想好再说。如果自动开跑，新线程第一轮没有新指令，只会重复原线程最后在做的事。
- **用量归零**：复制过去的是历史步骤，不是新的模型调用；新会话的 `token_usage` 从零开始记，只反映分支之后它自己花的 tokens。

### 没有带过去的东西

| 不复制 | 说明 |
| --- | --- |
| 线程里的消息（时间线） | 新线程有自己的根消息；上下文已经由步骤和摘要承载 |
| 持续目标（`goal`） | 目标属于会话；分支通常是换方向，沿用旧目标会触发自动推进 |
| 项目待办 | 待办记的是成员被欠的结果，挂在原线程上；新线程的要求由 `note` 或之后的消息提出 |
| 认领 | 认领属于原会话，两个会话持有同一份认领会破坏单写者 |
| 进度清单（`status_text`） | 新线程第一轮会按自己的任务重写 |

常驻规则不需要复制：课题级规则对新线程自动生效；原线程的线程级规则挂在原 `threadId` 上，不会跟过去，需要时成员在新线程的「规则」里再加一条。

## 定时任务

同一个 tick 读出到期的定时任务（`listDueRoutines`）：

- 任务指定了线程时，唤醒那个线程的会话；否则唤醒协调者。
- 先写 `markRoutineRan`，再写 `routine` 唤醒。
- 信封里写明“这是一个存储的定时任务，不是成员此刻的授权”，正文放在 `<stored-prompt>` 里。

删除个人会话时，指向它的定时任务改为唤醒协调者（`deletePersonalThread`）。

## 成员加入

`member.joined` 事件到来时（负责人建项目、访客加入除外），路由器做两件事：

- 给协调者写一条 `member-joined` 系统说明。
- 未解决线程中，进度清单里出现“加入”“入组”“进项目”或新成员名字的，也收到一条，提醒它先 `list_members` 核对再继续。

这对“等导师加入才能送审”这类计划很有用：线程不需要轮询成员列表。
