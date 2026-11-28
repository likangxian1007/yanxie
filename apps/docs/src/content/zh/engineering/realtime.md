---
title: 事件总线与实时推送
description: 写操作怎样在同一事务里落库并编上项目内连续的 seq，/ws 怎样鉴权、补发、去重、心跳，以及目前只能单实例运行的原因
group: 协同与一致性
order: 400
updated: 2026-11-25
---

研协里所有“发生了什么”都经过同一条通道：业务代码改完数据库，顺手往 `events` 表追加一条事件，提交后在进程内广播。浏览器的 `/ws` 连接、agent 的唤醒路由、协同服务、自动快照、群通知，都是这条广播的订阅者。本页讲这条通道的数据结构、顺序保证、`/ws` 帧协议和断线补发算法，以及它目前为什么只能单实例运行。协同文档正文走另一条通道（Yjs），见 [协同文档（CRDT）](/engineering/collab)。

::diagram[event-bus]

## 设计目标

| 目标 | 做法 |
| --- | --- |
| 不推“幽灵事件” | 事件和业务表在同一个事务里写，事务提交后才广播；回滚则什么也不推 |
| 消费者不漏事件 | 事件在项目内有连续递增、无空洞的 `seq`，客户端和服务端都按 `seq` 记账 |
| 断线后能补齐 | 重连时带上“我处理到哪了”（`afterSeq`），服务端从表里补发 |
| 客户端只做替换 | payload 是变更后的完整对象，不是 diff，客户端按 id 整体替换缓存 |
| 不额外引入组件 | 广播在进程内存里完成，不依赖 Redis 或消息队列 |

最后一条换来了部署简单，代价见 [单实例边界](#单实例边界)。

## 数据结构

### `events` 表

定义在 `apps/server/src/db/schema/agents.ts`：

| 列 | 类型 | 含义 |
| --- | --- | --- |
| `id` | bigserial | 全局自增主键，只用于存储 |
| `seq` | bigint | **项目内**连续序号，消费者只认它 |
| `project_id` | text | 所属项目，项目删除时级联删除 |
| `thread_id` | text，可空 | 相关线程，用于把事件路由给线程 agent、做个人线程可见性过滤 |
| `type` | text | 事件类型，如 `message.created`、`document.updated` |
| `payload` | jsonb | 变更后的完整对象；删除类事件只带 `id` |
| `actor` | jsonb | 谁做的：成员、agent 或系统 |
| `created_at` | timestamptz | 写入时间 |

唯一索引 `events_project_seq_uq (project_id, seq)` 保证同一项目里不会出现重复序号。计数器是 `projects.event_seq`（`apps/server/src/db/schema/core.ts`），默认 0。

事件类型的清单在 `packages/shared/src/events.ts` 的 `EVENT_PAYLOADS`，由核心、协作、文献、版本、研究、分享、项目待办等几组合并而成，每种类型都有 zod 结构。约定是**只追加，不改名不删除**：老客户端收到不认识的类型直接忽略即可。

代码里没有定期清理 `events` 的任务，事件随项目一直保留。唯一一次批量删除发生在迁移 `apps/server/drizzle/0027_streamline_workspace.sql`，删掉的是已下线功能留下的旧类型事件。

### 瞬时事件

不需要补发的高频数据不落库，走 `bus.ephemeral`：没有 `seq`，只推给当时在线的连接。目前主要是 `agent.delta`，即 agent 流式输出的增量文字（`packages/shared/src/events.ts`），由 `apps/server/src/agents/runtime/turn.ts` 在每次模型返回一段文字时发出。完整回复在这一轮结束时作为消息和步骤落库，所以断线丢掉的只是“正在输入”的动画。

## 写入路径与 seq 分配

`EventBus`（`apps/server/src/realtime/bus.ts`）只有三个写方法：

```ts
// 事务里：先 record，提交后再 emit
const ev = await db.transaction(async (tx) => {
  ...写业务表...
  return bus.record(tx, { projectId, threadId, type, payload, actor });
});
bus.emit(ev);

// 不在事务里：publish = 自己开事务 record + 提交后 emit
await bus.publish({ projectId, type, payload, actor });
```

`record` 的核心是两条语句：

```sql
UPDATE projects SET event_seq = event_seq + 1 WHERE id = $project RETURNING event_seq;  -- 拿到 seq
INSERT INTO events (project_id, seq, thread_id, type, payload, actor) VALUES (...);
```

第一条 `UPDATE` 给这个项目的行加了行锁，锁一直持有到事务提交。所以同一项目的两个并发写事务会在这里排队：先拿到锁的先编号、先提交，后一个必须等它提交后才能拿到下一个号。这样就不会出现“seq 11 先提交、seq 10 后提交”，消费者看到 11 时 10 一定已经可读，按 `seq > afterSeq` 补发不会漏。

代价是同一项目内的写事务在这一行上串行化。项目之间互不影响；一个课题组的写入频率远低于这把锁的吞吐，所以这里选择了正确性。

`emit` 在内存里依次调用每个监听器，单个监听器抛错只记日志，不影响其他监听器（`apps/server/src/realtime/bus.ts`）。

## 订阅者

`bus.onEvent` 的调用方就是这条总线的全部消费者：

| 订阅者 | 位置 | 拿事件做什么 |
| --- | --- | --- |
| `/ws` 推送 | `apps/server/src/realtime/ws.ts` | 推给在线的项目成员；成员被移出或项目归档时断开 |
| 实时权限缓存 | `apps/server/src/realtime/access.ts` | 维护个人线程主人表、被移出成员表 |
| 协同服务 | `apps/server/src/realtime/collab.ts` | 成员被移出、角色变化、项目归档时断开 `/collab` 连接 |
| agent 路由 | `apps/server/src/agents/runtime/index.ts` | 决定唤醒哪个会话，写 `agent_wakeups`，见 [角色、唤醒与路由](/engineering/agent-roles) |
| 自动快照 | `apps/server/src/modules/versioning/service.ts` | 文档、Notebook、文件变化后按间隔存版本，见 [版本管理](/engineering/versioning) |
| 群通知 | `apps/server/src/modules/notify/pump.ts` | 打开 `NOTIFY_ENABLED` 时把事件转发到群机器人 |
| 研究空间、文献问答、外部接入 | `modules/research/hooks.ts`、`modules/library/qa-routes.ts`、`modules/integrations/results.ts` | 各自的后续处理 |

agent 唤醒不是靠重读 `events` 表：路由器在内存里收到事件后，把要送达的条目写进 `agent_wakeups` 表，进程重启后从那张表恢复（`apps/server/src/db/schema/agents.ts`）。

## /ws 协议

帧定义在 `packages/shared/src/ws.ts`，全部是 JSON 文本帧。

### 客户端 → 服务端

| `op` | 字段 | 作用 |
| --- | --- | --- |
| `ping` | — | 应用层心跳 |
| `subscribe` | `projectId`、`afterSeq`（默认 0）、`replay?` | 订阅项目，并要求补发 `seq > afterSeq` 的事件 |
| `unsubscribe` | `projectId` | 退订 |
| `presence` | `projectId`、`view`、`objectId`、`activity` | 上报自己在看哪个页面、在不在输入（`viewing` / `typing` / `editing`） |

`replay` 用来消除一个歧义：旧语义里 `afterSeq = 0` 表示“只要实时事件”，可一个刚建的项目最新 seq 本来就是 0。带 `replay: true` 时，0 也会被当作下界去补发。

### 服务端 → 客户端

| `op` | 字段 | 含义 |
| --- | --- | --- |
| `ready` | `userId`、`serverTime` | 鉴权通过 |
| `pong` | — | 回应 `ping` |
| `subscribed` | `projectId`、`latestSeq` | 补发完毕，此后是实时事件 |
| `event` | `event` | 一条已落库的项目事件（带 `seq`） |
| `ephemeral` | `projectId`、`type`、`payload` | 瞬时事件，如 `agent.delta` |
| `presence` | `projectId`、`members` | 该项目当前所有在线连接的状态 |
| `resync` | `projectId`、`latestSeq` | 缺口太大，请整体重拉 REST |
| `error` | `code`、`message` | 如 `forbidden`、`bad_frame`、`internal` |

关闭码（`packages/shared/src/ws.ts`）：`4401` 未登录或令牌失效，`4403` 无权限或来源不允许。浏览器客户端收到这两个码时停止重连（`apps/web/src/lib/ws.ts`）。

## 握手与鉴权

`/ws` 的处理函数（`apps/server/src/realtime/ws.ts`）按顺序做：

:::steps
1. **校验来源**：`isAllowedOrigin` 要求浏览器带来的 `Origin` 等于 `PUBLIC_URL` 的源，或与请求的 Host（经代理时取 `X-Forwarded-Host`）一致；不满足用 `4403` 关闭。没有 `Origin` 头的非浏览器客户端放行，交给后面的身份校验（`apps/server/src/realtime/access.ts`）。
2. **先挂监听再鉴权**：握手后客户端可能立刻发帧，所以先注册 `message` 监听，把鉴权完成前到达的帧排进队列，鉴权后再依次处理。
3. **识别身份**：API 令牌（`Authorization: Bearer …`）优先，其次是会话 Cookie `srh_session`；都没有就 `4401`。令牌连接还会被 `watchApiTokenSocket` 跟踪，令牌被撤销或到期时用 `4401` 主动断开（`apps/server/src/modules/integrations/service.ts`）。
4. **发 `ready`**，然后处理排队的帧。
:::

订阅时 `canAccessProject` 要求用户是项目成员且项目未归档；令牌限定了项目时，范围外的项目一律视为无权限。非生产环境且显式打开 `REALTIME_DEV_ANON` 时，未登录的 `/ws` 连接会以匿名访客放行，仅供本地调试前端；`/collab` 和 REST 不受这个开关影响，始终要登录（`apps/server/src/realtime/access.ts`、`apps/server/src/config.ts`）。

### 逐条过滤

能订阅项目不等于能看到项目里的每一条事件。`canSeeEvent` 在推送前同步判断（热路径，只查内存）：

- `inbox.*` 只推给条目的 `userId`。
- 个人线程（`kind = personal`）的一切事件只推给主人。
- 个人空间里的文档、论文及其评论、版本、提案，只推给所有者和被分享到的人（`apps/server/src/realtime/audience.ts`），规则 fail closed：登记为个人资源的一律过滤。
- 已被移出项目的成员此后收不到该项目任何事件。
- 已下线功能的旧事件类型（看板、待办旧表、审阅、方案等前缀）重连时也不再下发。

这些判断依赖的缓存在第一次订阅某项目时整批从库里加载，之后靠 `thread.created`、`thread.updated`、`member.removed`、`member.joined` 等事件增量维护。WebSocket 不可用时的补拉接口 `GET /api/v1/projects/:projectId/events` 复用同一套过滤（`apps/server/src/modules/projects/index.ts`），详细权限模型见 [权限模型](/engineering/permissions)。

## 补发与去重算法

订阅时有两个数据源会重叠：数据库里的历史事件，和订阅过程中实时到达的新事件。服务端的做法是“先缓冲，后补发，再按 seq 冲刷”：

```ts
on subscribe(projectId, afterSeq, replay):
  if (!canAccessProject) → error forbidden
  登记连接；buffering[projectId] = []          // 从现在起实时事件先进缓冲
  再查一次 canAccessProject                    // 覆盖鉴权与登记之间被移出/归档
  latest = projects.event_seq
  if replay && latest - afterSeq > 1000:
    send resync(latest); sentSeq = latest       // 缺口太大，让客户端整体重拉
  else if replay:
    history = events where seq > afterSeq order by seq limit 1000
    sentSeq = afterSeq; for e in history: sendEvent(e)
  for e in buffering: sendEvent(e)             // sendEvent 跳过 seq <= sentSeq 的事件
  删除缓冲；send subscribed(max(latest, sentSeq)); send presence
```

`sendEvent` 维护每个连接、每个项目已推送的最大 seq，`event.seq <= sentSeq` 的直接丢弃。因此同一项目的事件推给客户端时严格递增、不重不漏。阈值 1000 是 `WS_RESYNC_THRESHOLD`（`packages/shared/src/ws.ts`）。

REST 补拉接口默认每页 500 条、最多 1000 条（`packages/shared/src/api.ts`），响应头 `X-Next-Event-Seq` 给出下一页的游标。过滤后可能整页都看不到，所以游标按原始页前进，不能把空页当作结束（`apps/server/src/modules/projects/index.ts`）。

## 浏览器客户端

`RealtimeClient`（`apps/web/src/lib/ws.ts`）是全局单例，进入项目页时由 `useProjectRealtime`（`apps/web/src/lib/realtime.ts`）连接并订阅。

### 补发下界

首屏数据来自 REST，`/ws` 订阅要晚一点才建立。如果订阅时只要实时事件，中间这段时间的事件就丢了。所以订阅必须带一个“不晚于首屏数据”的下界，取以下两者的最小值（`apps/web/src/lib/realtime-cursor.ts`）：

- `/auth/me` 返回的该项目 `eventSeq`。应用外壳要等 `me` 返回才渲染页面，页面的 REST 数据一定不早于它。
- 本标签页上次退订这个项目时处理到的 seq。

多补几条没有副作用：事件里是完整对象，`applyEvent` 按 id 整体替换。客户端自己也按 seq 去重，重复的 `event` 帧不会分发给页面。收到 `subscribed` 或 `resync` 时把游标推进到 `latestSeq`；收到 `resync` 时把 `['p', projectId, …]` 下的所有查询缓存和收件箱整体失效重拉（`apps/web/src/lib/realtime.ts`）。

### 重连与心跳

| 参数 | 值 | 出处 |
| --- | --- | --- |
| 客户端发 `ping` 间隔 | 25 秒 | `WS_PING_INTERVAL_MS`，`packages/shared/src/ws.ts` |
| 看门狗 | 间隔 × 1.8 = 45 秒内没有收到任何帧，主动以 `4000` 关闭并重连 | `apps/web/src/lib/ws.ts` |
| 重连退避 | 0.5 秒起指数翻倍，上限 10 秒，乘以 0.85–1.15 的随机抖动 | `apps/web/src/lib/ws.ts` |
| 服务端协议层心跳 | 每 30 秒发 WebSocket ping，上一轮没回 pong 的连接直接终止 | `HEARTBEAT_MS`，`apps/server/src/realtime/ws.ts` |
| 单帧上限 | 5 MiB（`/ws` 与 `/collab` 共用） | `apps/server/src/app.ts` |

服务端终止死连接时会顺带清掉它的在线状态并广播。重连成功后客户端用每个项目已处理到的最大 seq 重新订阅，服务端从那里补发，这就是“断线按 afterSeq 补发”的全过程。

收到关闭码 `4401` / `4403`，或 `error` 帧里的 `forbidden`，客户端判定访问权变了：退订该项目、删掉它的全部查询缓存、重新拉 `/auth/me`（`apps/web/src/lib/realtime.ts`）。

## 在线状态

presence 不落库，只存在 `/ws` 进程内存里，按“项目 → 连接 id → 状态”组织（`apps/server/src/realtime/ws.ts`）。每条状态包含 `userId`、名字、头像色、`view`、`objectId`、`activity` 和 `lastSeenAt`；任何一条变化都向该项目的所有连接广播完整列表。

客户端从路由推出 `view` 和 `objectId`（例如 `/p/:pid/threads/:id` → `thread` + 线程 id），路由变化时重新上报。输入框的“正在输入”最多每 3 秒上报一次 `typing`，停手 4 秒后回到 `viewing`（`apps/web/src/lib/realtime.ts`）。

协同文档里的光标不走这里，而是走 Yjs 的 awareness，见 [协同文档（CRDT）](/engineering/collab#光标与在场提示)。

## 权限变化的实时生效

握手时的鉴权不能一劳永逸。以下事件到达时，`/ws` 立刻处理受影响的连接（`apps/server/src/realtime/ws.ts`）：

| 事件 | 处理 |
| --- | --- |
| `member.removed`（被移出的是本人） | 只订阅了这一个项目：发 `error forbidden` 后以 `4403` 关闭；否则只退出这个项目 |
| `project.updated` 且带 `archivedAt` | 退出该项目并发 `error forbidden` |

`/collab` 侧对应的断开逻辑见 [协同文档（CRDT）](/engineering/collab#权限变化时断开)。

## 单实例边界

`app` 容器是唯一的业务进程，以下状态都只存在这个进程的内存里：

| 状态 | 位置 | 多开实例会怎样 |
| --- | --- | --- |
| 事件监听器 | `EventBus.listeners`，`apps/server/src/realtime/bus.ts` | 实例 A 提交的事件，连在实例 B 上的浏览器和 B 上的 agent 路由收不到 |
| 在线状态 | `presence`，`apps/server/src/realtime/ws.ts` | 每个实例只看到连在自己身上的人 |
| 可见性缓存 | 个人线程主人、被移出成员、个人资源受众，`access.ts` / `audience.ts` | 靠事件增量维护，收不到别处的事件就会过期 |
| 令牌长连接表 | `apps/server/src/modules/integrations/service.ts` | 撤销令牌只能断开本实例上的连接 |
| 在线 Y.Doc | Hocuspocus 文档表，`apps/server/src/realtime/collab.ts` | 同一篇文档在两个实例各有一份内存副本，彼此看不到对方的编辑 |

因此目前只能单实例运行。`bus.ts` 的注释写明了扩展点：多实例时把内存广播换成 Postgres `LISTEN/NOTIFY`，`record` / `emit` / `publish` 的调用方不用改。事件本身已经在数据库里、带连续 seq，这部分天然支持多实例；需要补的是跨实例广播、presence 汇总，以及让同一篇协同文档的连接汇聚到同一实例或在实例间同步 Yjs 更新，代码里目前还没有这些。

对课题组规模的负载，单个 Node 进程足够；换来的是部署只需一个应用容器加一个数据库，不需要维护 Redis 或消息队列。

## 常见问题

**页面没有实时刷新，要手动刷新才看到别人的改动。** 先看连接状态：客户端在 `4401` / `4403` 后不会再重连，通常是登录过期或被移出项目，重新登录或进入项目即可。网络抖动时客户端会按退避自动重连并补发，最长等待约 10 秒一次。

**断网很久后回来，页面整体闪了一下。** 缺口超过 1000 条时服务端发 `resync`，客户端把项目数据整体重拉，这是预期行为。

**agent 的流式文字断线后没有续上。** `agent.delta` 是瞬时事件，不补发；这一轮结束时完整回复会作为消息落库，届时正常显示。

安全相关的统一规则（Origin 校验、不是成员一律 404 等）见 [安全](/engineering/security)。
