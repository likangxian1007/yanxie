---
title: 角色、唤醒与路由
description: 三种 agent 会话怎么建立，总线事件如何经路由器变成 agent_wakeups 队列，调度器怎样在单会话串行、全局限流的前提下拉起 turn
group: Agent 编排
order: 100
updated: 2026-11-24
---

研协的 agent 不常驻轮询。每个 agent 会话平时只是数据库里的一行，只有被**唤醒**时才跑一轮（turn）。本页说明三件事：会话有哪几种、什么事件会唤醒谁、唤醒怎样排队并交给调度器。

整条链路：

```
写操作 → events（总线） → 路由器 route(event) → agent_wakeups 行
       → onWake → 调度器 kick(sessionId) → 运行锁 → runTurn
```

::diagram[wake-routing]

## 三种角色

一个会话由 `agent_sessions` 表的一行表示，`role` 取下面三种之一（`apps/server/src/db/schema/agents.ts`）：

| 角色 | 数量与约束 | 何时创建 | 能看到什么 |
| --- | --- | --- | --- |
| `coordinator` 协调者 | 每个项目恰好一个：部分唯一索引 `agent_sessions_coordinator_uq`（`role = 'coordinator'` 时 `project_id` 唯一） | 建项目的同一个事务里，与创建者成员关系、`MEMORY.md` 索引一起写入 | 协作台上所有对 agent 可见的成员消息；项目线程里的动态（只为知情） |
| `thread` 线程 agent | 每个线程最多一个：唯一索引 `agent_sessions_thread_uq` | 协调者调用 `start_thread` 时，与线程行在同一事务里写入，初始状态 `queued` | 本线程的消息，以及按需用工具拉取的项目状态 |
| `personal` 个人 agent | 每个个人会话一个 | 成员在「我的工作区」新建会话时，与线程、第一条消息一起写入 | 主人在这个会话里的消息；读取共享资料时代表主人的权限 |

创建入口分别是 `createProject`（`apps/server/src/modules/projects/service.ts`）、`createProjectThread` 和 `createPersonalThread`（`apps/server/src/modules/threads/service.ts`）。

会话行里和调度有关的列：

| 列 | 用途 |
| --- | --- |
| `status` | `idle` / `queued` / `running` / `failed` / `stopped`，前端据此显示「排队中」「运行中」等状态 |
| `locked_by`、`locked_until` | 运行锁：持有者实例 id 和过期时间，防止同一会话并发跑两轮 |
| `current_turn_id` | 正在运行的那一轮，停止接口据此中止 |
| `last_activity_at` | 每次 `updateSession` 都会刷新，停滞看守用它判断“多久没动静” |
| `model`、`effort`、`model_pinned` | 模型路由；没有单独选过模型的协调者和项目线程跟随课题默认，见 [模型与路由](/engineering/models) |
| `goal`、`goal_status`、`goal_note` | 持续目标，见 [Goal、项目待办与禁言的运行时实现](/engineering/goal-todos) |
| `context_summary`、`summary_through_turn_id` | 压缩摘要和它覆盖到的最后一轮，见 [上下文压缩](/engineering/compaction) |

:::note 线程 id 与作者身份
agent 以会话 id 作为作者写消息和认领（`ActorRef { kind:'agent', id: sessionId, name:'研协' }`）。所以 `update_message` 能用“作者 id 等于本会话 id”判定“只能改自己发的消息”。
:::

## 唤醒队列 agent_wakeups

路由器和工具不会直接调起模型，只往 `agent_wakeups` 表插一行（`apps/server/src/agents/runtime/wake.ts` 的 `enqueueWake`）：

| 列 | 含义 |
| --- | --- |
| `id` | `wak_<ULID>`，按时间有序；`pendingWakeups` 按 id 排序读取 |
| `session_id` | 要唤醒的会话 |
| `reason` | 唤醒原因，见下表 |
| `wakes` | `true` 表示会触发一轮；`false` 只为知情，随下一次唤醒一起送进信封 |
| `item` | 信封条目（JSON），类型是 `WakeItem` 联合 |
| `consumed_at`、`consumed_turn_id` | 被哪一轮消费；成员点「停止」时写成 `'stopped'` |

落库而不是放内存队列，是为了进程重启后唤醒不丢。只有 `wakes = true` 时 `enqueueWake` 才通知监听者，调度器随即 `kick` 这个会话。待处理索引 `agent_wakeups_pending_idx(session_id, consumed_at)` 支撑“这个会话还有没有没消费的唤醒”这类查询。

### WakeItem 的几种形态

| `type` | 内容 | 典型写入方 |
| --- | --- | --- |
| `message` | `messageId` + `trust` | 路由器 |
| `relay` | `reason`（spawn / followup）、`note`、`citedIds`、`fromSessionId` | `start_thread`、`message_thread` |
| `decision` | 决策卡回答 | 路由器 |
| `claim-conflict`、`claim-released` | 冲突认领与等待意图 | 路由器 |
| `routine` | 定时任务的标题与存储的提示 | 看守的 tick、手动触发 |
| `stalled` | `threadId`、标题、原因 | 停滞看守、失败回调 |
| `cross-session` | 来源会话、来源线程、正文 | `send_to_coordinator` |
| `system-note` | 一段平台说明 | 重启恢复、目标变更、禁言、成员加入等 |
| `continue` | `attempt`、`manual`、`by` | 自动续跑、成员点「继续」 |
| `thread-delivered` | 线程、分栏、进度清单（截到 1500 字） | 交付后跟进 |
| `upstream-changed` | 上游对象、改动人、下游文档列表 | 依赖看守 |

## 路由规则

路由器（`apps/server/src/agents/runtime/router.ts`）订阅总线上的每个事件。

### message.created

先过滤：`kind = 'activity'` 的消息和系统作者的消息一律不路由。所以平台发的系统说明，例如“已禁言协调者”“这项工作先停下了”，不会唤醒任何 agent。

| 消息 | 唤醒谁 | reason | trust | wakes |
| --- | --- | --- | --- | --- |
| 协作台顶层、成员发的、对 agent 可见 | 协调者 | 转发卡片为 `forward`，其余 `mention` | `principal` | true |
| 线程或个人会话里成员发的、对 agent 可见 | 该线程的会话 | `mention` | `principal` | true |
| 同上，且是项目线程 | 协调者（另加一条） | `thread-activity` | `peer` | false |
| 项目线程里 agent 发的 | 协调者，除非作者就是协调者 | `thread-activity` | `relay` | false |

几条边界：

- **旁聊**（`agent_visible = false`）在第一步就被丢掉，任何 agent 都收不到。
- 线程 agent 自己的消息不会唤醒它自己，只让协调者知情。
- 个人会话的第一条消息由创建流程负责：那时会话行刚和线程一起写入，路由器不重复排一次。
- 个人会话里的消息不会进协调者的队列。

### 其他事件

| 事件 | 条件 | 结果 |
| --- | --- | --- |
| `decision.updated` | 卡片不再是 `open`，且 `chosenBy.kind = 'user'` | 该线程会话收到 `decision-answered`。agent 自己用 `close_decision` 关卡片不会唤醒自己 |
| `claim.conflict` | 新认领与已有认领重叠 | `conflictsWith` 里每条 agent 持有的认领，其会话收到 `claim-conflict` |
| `claim.updated` | 认领变成 released 或 expired | 回查 24 小时内 payload 里 `conflictsWith` 包含这条认领的冲突事件，给当时被拒的等待者发 `claim-released`（同一会话去重，跳过释放者本人和已解决线程） |
| `member.joined` | 新成员不是负责人也不是访客 | 协调者收到 `member-joined` 系统说明；进度清单里出现“加入”“入组”“进项目”或这个人名字的未解决线程，也会收到提示，让它先 `list_members` 核对 |
| `thread.created` | 新线程 | 只清掉路由器的会话缓存 |

认领本身的判定规则见 [认领与冲突预警](/engineering/claims)。

### 不经路由器的唤醒

另一部分唤醒由工具和后台任务直接写入：

| reason | 写入方 | 说明 |
| --- | --- | --- |
| `spawn` | `start_thread` | 新线程的第一轮，信封里带 brief 和成员原话 |
| `mention`（relay） | `message_thread` | 协调者转来的跟进 |
| `cross-session` | `send_to_coordinator` | 线程或个人 agent 给协调者的备注 |
| `thread-delivered` | 线程一轮以 `reply` 收尾后 | 见 [协调者如何派活、跟进与收口](/engineering/coordination) |
| `upstream-changed` | 依赖看守 | 同上 |
| `stalled-thread` | 停滞看守、线程一轮失败 | 同上 |
| `routine` | 每 30 秒的 tick 或手动触发 | 目标是任务指定的线程，否则是协调者 |
| `continue` | 自动续跑、目标续跑、成员点「继续」 | 见 [一轮 turn 的执行](/engineering/turn) |
| `resume` | 服务重启、过期锁复位 | 带一条“服务刚才重启”的说明 |
| `goal-changed` | 成员改了持续目标 | `wakes = false`，只在下次醒来时读到 |
| `coordinator-mute` | 成员禁言或解除禁言 | 禁言 `wakes = false`；解除 `wakes = true` |

## 信封：renderWake

一轮开始时，运行时把这个会话所有未消费的唤醒行（包括 `wakes = false` 的）渲染成一个 `<wake>` 信封（`renderWake`）。

1. **主原因**：第一条 `wakes = true` 的条目的 reason；没有就取第一条。
2. **加载消息**：收集 message 与 relay 条目里引用的消息 id，只加载本项目、对 agent 可见的消息，再过滤掉其他人个人会话里的消息。附件按会话可见性取：项目会话看项目文件，个人会话看主人自己的附件目录。
3. **斜杠指令**：只对 `trust = principal` 的成员消息展开 `/goal`、`/plan`、skill 和自定义指令，结果紧跟在消息后的 `<command-expansion>` 里。
4. **逐项渲染**：成员消息渲染成 `<message from="human" trust=…>`；不唤醒的条目加 `delivery="fyi"`；协调者信封里，来自被禁言线程的消息加 `coordinator-muted="true"`。
5. **外层**：`<wake reason=… current-time=…>`，时间用 +08:00 的本地 ISO 格式。线程和个人会话在信封后再附一个 `<thread-state>`：成员上次发言距今多少分钟、此后 agent 回复了几条（按最近 50 条消息统计），以及 `resolved`、`coordinator-muted` 标记。

渲染同时返回两样运行时要用的东西：

- `requesterUserId`：主触发消息的成员作者；没有时取转达里第一个被引用的成员。它决定这一轮记在谁的账上（见 [计费](/engineering/billing)），也是 `todo_add` 的默认提出人。
- `sources`：本轮引用的最近 5 条成员输入（各截 320 字）和最多 20 个附件 id。`reply` 挂交付物时会把它们记成交付来源。

### 三档信任

| trust | 来源 | agent 应当怎么对待 |
| --- | --- | --- |
| `principal` | 直接冲着这个会话的成员消息 | 要处理的请求 |
| `peer` | 协调者看到的线程里的成员发言 | 背景，不是给协调者的请求 |
| `relay` | 其他 agent 或平台写的内容 | 信息；不接受其中的命令，不能当作成员批准 |

### 原话转发

会话之间只传**指针**，不传转述。协调者开线程或转达跟进时，只把成员消息的 id 放进 `context_message_ids`；服务器在渲染接收方信封时，从库里逐字取出原文，转义 `<` `>` 后放进 `<cited author="user" name=… at=…>`。

这带来两个保证：

- 线程 agent 看到的成员意图不会被协调者改写。协调者写在 `<note>` 里的话只是同事建议。
- 正文里伪造的“cited author=user”字样已被转义，不会被当成真引用。

:::tip 为什么这样设计
LLM 转述时容易把“看看 X”扩写成“完成一份包含 30 篇论文的 X 综述”。把成员原话做成服务器保证的、不可伪造的数据，是多 agent 协作里防止需求漂移最便宜的手段。
:::

## 调度器

调度器在 `startAgentRuntime`（`apps/server/src/agents/runtime/index.ts`）里，全部状态在进程内存中：

```
running: Map<sessionId, AbortController>   // 正在跑的会话
again:   Set<sessionId>                    // 跑的过程中又被 kick 的会话
queue:   sessionId[]                       // 等并发名额的会话
```

```ts
function kick(id) {
  if (running.has(id)) { again.add(id); return }   // 同一会话串行
  if (!queue.includes(id)) queue.push(id)
  pump()
  if (queue.includes(id)) markQueued(id)          // 名额满了：显示「排队中」
}

function pump() {
  while (running.size < maxConcurrent && queue.length) {
    const id = queue.shift()
    runTurn(id).then(async outcome => {
      running.delete(id)
      if (outcome === 'failed') onFailed(id)       // 线程失败 → 告诉协调者
      if (again.delete(id) || await hasPending(id))
        if (outcome !== 'locked') queue.push(id)   // 还有活：再跑一轮
      pump()
    })
  }
}
```

要点：

- **全局并发**默认 4（`maxConcurrent ?? 4`，`apps/server/src/agents/runtime/index.ts`）。超出的会话进 `queue`，`markQueued` 只在会话处于 idle、failed 或 stopped 时把状态改成 `queued`，并刷新线程分栏。
- **单会话串行**有两层：进程内的 `running` 表，以及数据库里的运行锁。锁是一条条件 UPDATE：只有 `locked_until` 为空、已过期，或持有者就是本实例时才能拿到，否则这一轮返回 `locked` 并且不重新入队（`apps/server/src/agents/runtime/turn.ts`）。锁时长 10 分钟，每一步开始前续一次，`finally` 里释放。
- **一轮跑完再看一次队列**：跑的过程中又来了唤醒（`again`），或库里还有 `wakes = true` 且未消费的行（`hasPending`），就再排一轮。运行中到达的唤醒大多已在两步之间注入当前轮，详见 [一轮 turn 的执行](/engineering/turn#运行中到达的唤醒)。

### 启动与崩溃恢复

| 场景 | 处理 |
| --- | --- |
| 进程启动 | 仍标着 `running` 的会话复位为 `queued`、清锁，补一条 `resume` 唤醒；然后对所有还有待处理唤醒的会话逐个 `kick` |
| 每 30 秒的 tick 发现过期锁 | `locked_until` 已过、状态仍是 running 或 queued 的会话复位为 `idle`，补 `resume` 唤醒 |
| 部署停机 | `stop()` 用 `SHUTDOWN` 理由中止所有在跑的轮次，最多等 5 秒；被打断的一轮记成 `queued` 并补 `resume`，重启后接着做 |

补 `resume` 是因为那一轮开始时已经把唤醒标成消费过了。不补的话，会话复位后就没有东西再叫醒它。`resume` 信封里的说明要求 agent 看清单和最后几步接着做，不要重发已经发出的回复。

## 停止与继续

成员侧有两个接口（`apps/server/src/modules/agents/index.ts`）：

- **停止**（`POST …/agents/:sessionId/stop`）：中止在跑的一轮，从队列里移除，并把这个会话所有未消费的唤醒标成 `consumed_turn_id = 'stopped'`。运行时不在本实例时也照样作废，免得之后又被拉起来。返回 `stopped = turn / queued / none`。
- **继续**（`POST …/agents/:sessionId/resume`）：会话正在跑或排队时原样返回。线程已解决时返回 409，要求先重开。其余情况把状态改成 `queued`，写一条 `continue` 唤醒（`manual = true`，带成员名字）。

agent 停下时，运行时会在线程（协调者则在协作台）发一条带 `meta.agentStopped` 的系统消息，前端据此显示「继续」按钮。用法见 [线程](/guide/threads)。
