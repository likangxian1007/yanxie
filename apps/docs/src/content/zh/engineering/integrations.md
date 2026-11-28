---
title: 外部接入：令牌、入站 MCP、通知
description: 个人访问令牌的生成、校验、范围、日额度与审计；操作目录如何决定令牌能调哪些接口；入站 MCP 的传输、鉴权和工具；群机器人通知的入队、投递、重试与安全约束
group: 安全与部署
order: 710
updated: 2026-11-25
---

研协对外开放三条路，都是可选功能，部署者按需打开：

- **API 令牌**：给脚本、CI、个人 agent 用的个人访问令牌，`Authorization: Bearer srh_pat_…`；
- **入站 MCP**：外部 agent（Cursor、Claude 这类 MCP 客户端）用同一张令牌接进来；
- **群机器人通知**：项目里发生事情时，往用户自己的飞书、企业微信、钉钉群推一条文字消息。

三者共同的原则：令牌代表的就是令牌主人本人，权限按他的角色和成员身份计算，**不额外放大**。用户侧的配置步骤见 [接入指南](/guide/integrations)，通用的安全底线见 [安全边界](/engineering/security)。

::diagram[integrations]

## 开关

三个开关代码默认值都是 `false`，部署者在 `.env` 里打开后重启（`apps/server/src/config.ts`）。

| 开关 | 依赖 | 关闭时的行为 |
| --- | --- | --- |
| `API_TOKENS_ENABLED` | 无 | 带 Bearer 的请求一律 401；令牌列表和撤销照常可用，方便收拾残局；新建返回 403（`modules/integrations/index.ts`） |
| `MCP_ENABLED` | 同时要求 `API_TOKENS_ENABLED` | `/api/v1/mcp` 返回 403（`modules/mcp/index.ts`） |
| `NOTIFY_ENABLED` | 无 | 不启动投递器；订阅列表可看可删，新建、修改、测试返回 403（`modules/notify/index.ts`） |

相关数值配置：

| 配置 | 默认 | 范围 | 含义 |
| --- | --- | --- | --- |
| `API_TOKENS_RATE_PER_MINUTE` | 120 | 1–10000 | 每张令牌每分钟调用上限，超出返回 429 和 `Retry-After` |
| `MCP_WRITE_PER_DAY` | 200 | 1–10000 | 每张令牌每个 UTC 日的业务写入次数，REST 和 MCP 共用 |
| `NOTIFY_MAX_PER_USER` | 3 | 1–20 | 每人最多几个通知订阅 |

回滚只需把开关改回 `false` 再部署：所有令牌立即失效，表和代码可以保留。

## API 令牌

### 生成与存储

```ts
secret = randomBytes(32).toString('base64url')   // 43 个字符
token  = 'srh_pat_' + secret                      // 原文只在创建响应里返回一次
hash   = sha256(token)                             // 库里只存这个，唯一索引
hint   = secret.slice(0, 8)                        // 列表里用来认人，泄露了也拼不出原文
```

来源：`apps/server/src/modules/integrations/service.ts`。

表 `api_tokens`（`apps/server/src/db/schema/integrations.ts`）：

| 字段 | 内容 |
| --- | --- |
| `user_id` | 令牌主人；删除用户时级联删除令牌 |
| `name` | 1–60 字，只给本人看 |
| `token_hash` | SHA-256，唯一索引 `api_tokens_hash_uq` |
| `token_hint` | 原文随机部分的前 8 位 |
| `scopes` | `read` / `write`，默认 `['read']` |
| `project_ids` | 空数组表示本人能访问的全部项目；非空时最多 200 个，且必须都是本人所在的项目 |
| `expires_at` | 1–365 天，或 `null`（永不过期）；网页提供 30、90、365 天和永不过期四档 |
| `last_used_at` | 每张令牌最多每 60 秒写一次库 |
| `revoked_at` | 非空即失效 |

每人最多同时保留 20 个未撤销的令牌（`API_TOKEN_MAX_PER_USER`）。约束定义在 `packages/shared/src/integrations.ts`。

### 管理接口只认网页会话

| 接口 | 作用 |
| --- | --- |
| `GET /auth/me/tokens` | 列表（只有 hint）和开关状态 |
| `POST /auth/me/tokens` | 新建，响应里带一次原文 |
| `DELETE /auth/me/tokens/:id` | 撤销，幂等 |

三个接口都走 `requireInteractiveUser`（`modules/auth/guard.ts`）：请求里只要带了 Bearer 就返回 403。理由是不能让一张泄露的令牌给自己续命。

### 校验链

`bearerAuthFor(req)` 每个请求只解析一次，REST 守卫、协作守卫和实时握手共用它的结果：

```ts
raw = bearerFromHeader(req.headers.authorization)
if (!raw) return null                        // 没带 Bearer：走 Cookie 会话
if (!API_TOKENS_ENABLED) throw 401
row = select by token_hash = sha256(raw)    // 哈希没命中 → 401
if (row.revoked_at) throw 401
if (row.expires_at <= now) throw 401
checkApiTokenRate(tokenId)                   // WindowCounter(RATE_PER_MINUTE, 60s, 5000 个 key)
touchApiToken(tokenId)                       // last_used_at 节流写
```

- 带了 Bearer 但无效时直接 401，**不会退回 Cookie**，避免用户以为在用令牌、实际在用登录态。
- 「哈希未命中」和「已撤销」的报错文案相同，不给调用方探测令牌是否存在的线索。

### 令牌的限制落在哪里

| 限制 | 执行点 |
| --- | --- |
| 只读令牌不能写 | `assertTokenCanWrite` 按 HTTP 方法判断，在两条 REST 身份链上各调一次：`modules/auth/guard.ts`、`modules/collab-common/guard.ts` |
| 限定项目 | `requireProject` 两处、`assertTokenProject`、`realtime/access.ts` 的 `canAccessProject`；范围外一律 404 |
| 协同文档 | `/collab` 握手时，只读令牌当只读连接，能看不能落改动（`realtime/collab.ts`） |
| 长连接 | `watchApiTokenSocket` 登记 `/ws` 和 `/collab` 连接；令牌撤销或到期时以 4401 关闭（`service.ts`） |
| 发言留痕 | 用令牌发的消息在 `meta.viaToken` 里记令牌 id、名字和 hint（`modules/timeline/index.ts`、`modules/threads/index.ts`） |

### 操作目录

令牌不能调用全部接口，只能调用**操作目录**里登记为开放的接口。目录由 `createOperationCatalog()` 生成（`modules/integrations/catalog.ts`），过程如下：

1. Fastify 的 `onRoute` 钩子收集 `/api/v1` 下每个真实注册的路由（HEAD、OPTIONS 除外），为每个 `METHOD path` 生成一条 `Operation`。
2. 输入的 JSON Schema 尽量从共享的 Zod 契约直接转换（`z.toJSONSchema`），响应也一样。
3. 每条操作带分类和效果。

| 字段 | 内容 |
| --- | --- |
| `id` | `METHOD path`，如 `GET /projects/:projectId/docs` |
| `access` | `open`（令牌可用）/ `interactive`（只能网页）/ `unclassified`（未登记，关闭） |
| `effect` | `read` / `write` / `execute` |
| `input` | 路径参数、query 和 body 的 schema |
| `response` | 响应 schema；`null` 表示契约尚未登记 |
| `pagination`、`conditions` | 续读方式和使用条件的说明文字 |

分类规则：

- 不在已审阅清单（`catalog-routes.ts` 等）里的路由一律 `unclassified`，也就是未知入口默认关闭。
- 以下操作固定为 `interactive`，需要人在场，或者会影响别人和凭证：
  - 登录相关接口和令牌管理；
  - 邀请、成员变更、删除项目；
  - 模型供应商和出站 MCP 的修改；
  - GitHub 版本设置；
  - 回答决策卡、合并或关闭提案、确认研究运行步骤；
  - 计费、反馈、混合 AI 看板等网页专用接口。
- 效果判定：GET/HEAD 为 `read`（notebook 的 complete/inspect 虽是 POST 也算读）；路径以 execute、run、retry、compile 等结尾的 POST 为 `execute`；其余为 `write`。

`GET /integrations/operations` 返回开放的操作清单，并附覆盖报告 `coverage()`：未分类的路由、缺输入契约的路由、缺响应契约的路由。

### 统一运行时

`installIntegrationRuntime`（`modules/integrations/runtime.ts`）在 `preValidation` 钩子里，对每个带 Bearer 的 `/api/v1/*` 请求执行令牌策略：

```ts
op = catalog.getByRoute(method, routeUrl)
if (!op || op.access !== 'open') throw 403 '这个操作需要在网页中完成'
if (op.effect === 'read') markSemanticRead(req)    // 例如 POST inspect 也按读放行
else if (!token.scopes.includes('write')) throw 403
assertTokenProject(token, params.projectId)
if (idempotencyKey) checkReceipt()                  // 见下表
if (billable(op)) consumeDailyWrite()               // api_token_write_usage
```

| 机制 | 实现 |
| --- | --- |
| 幂等 | `Idempotency-Key` 头或 body 的 `idempotencyKey`，8–128 位 `[A-Za-z0-9_-]`。收据存在 `api_operation_requests`，按 `(token, operation, key)` 唯一。请求指纹是对 params、query、body 做稳定序列化后取 SHA-256，multipart 的文件部分用内容哈希代替 |
| 重放 | 同键同指纹：重新授权后原样返回上次响应，并带 `Idempotency-Replayed: true`。同键不同指纹：409。上次还是 `pending`（含进程中断）：409，提示先查询目标状态，不要换键重试 |
| 日额度 | `INSERT … ON CONFLICT DO UPDATE SET used = used + 1 WHERE used < MCP_WRITE_PER_DAY`，用一条原子 SQL 完成计数。超额返回 429，读操作不受影响。分块上传只有 `complete` 一步计费 |
| 审计 | `onResponse` 写 `api_operation_audit`：requestId、令牌、用户、操作 id、目标、状态码、错误码、耗时。不存正文、Authorization 和分享凭证；目标里会过滤名字含 token、secret、key 的参数。每小时清理一次 30 天前的记录 |

重放和分段结果每次都按**当前**的成员身份、角色和分享权限重新检查（`authorizeOperationResultTarget`），历史上的成功不能当作永久授权。

### 文件和大结果

| 场景 | 参数 |
| --- | --- |
| 分块上传 `integrations/transfers` | 块大小 256 KiB，总大小 ≤ 20 MiB，完成时校验 SHA-256；暂存 24 小时，属于实例私有状态，重启后要重传（`transfers.ts`） |
| MCP 内联传文件 | base64 或引用已有 `fileId`，≤ 20 MiB（`runtime.ts` 的 `invokeOperation`） |
| 大响应分段 | MCP 调用的结果超过 64 KiB 时改为分段：暂存于实例缓存（总量 64 MiB，15 分钟过期，只对创建它的令牌可见），用 `GET /integrations/results/:id/chunks` 续读，单次最多 256 KiB（`results.ts`） |

## 入站 MCP

和出站 MCP 是两个方向：出站是研协的 agent 去连别人的 MCP 服务器（见 [安全边界](/engineering/security) 的出站请求一节）；入站是别人来连研协。

### 传输

| 项 | 内容 |
| --- | --- |
| 端点 | `/api/v1/mcp`（模块内注册为 `/mcp`，挂在 `/api/v1` 前缀下） |
| 方法 | 只支持 POST（JSON-RPC）；GET、DELETE 返回 405 和 `Allow: POST` |
| 传输实现 | `@modelcontextprotocol/sdk` 的 `StreamableHTTPServerTransport` |
| 会话 | 无状态：`sessionIdGenerator: undefined`，不签发 `Mcp-Session-Id` |
| 响应 | `enableJsonResponse: true`，返回 application/json，不开 SSE |

每个请求新建一对 `McpServer` 和 transport，用完就关。开关、Origin、令牌三项校验都在 `reply.hijack()` **之前**完成，否则出错时没法回正常的 HTTP 响应。

取舍：多一层会话状态，就多一个被人串号的面；入站工具都是短请求，用不上长连接。

```ts
serve(req):
  if (method !== 'POST') return 405
  if (!MCP_ENABLED) throw 403
  if (!isAllowedOrigin(req, PUBLIC_URL)) throw 403      // 防 DNS rebinding
  raw = bearerFromHeader(...)                            // 只认 Bearer，不认 Cookie
  if (!raw) { WWW-Authenticate: Bearer realm="srh"; throw 401 }
  auth = authenticateBearer(raw)                         // 失败再加 error="invalid_token"
  hijack(); new McpServer + transport; handleRequest
```

不接受 Cookie 的原因：MCP 是机器入口，不能让浏览器登录态在这里被顺带使用，这样不会扩大 CSRF 的攻击面。来源：`apps/server/src/modules/mcp/index.ts`。

### 通用操作工具

`registerOperationTools`（`modules/mcp/operation-tools.ts`）在操作目录上提供 4 个工具：

| 工具 | 作用 | 只读令牌 |
| --- | --- | --- |
| `list_operations` | 按业务域、关键词、效果查找开放操作，分页，每页最多 100 条 | 可用，只列出 `read` 操作 |
| `describe_operation` | 返回操作的路径、参数 schema、分页方式和使用条件 | 可用 |
| `read_operation` | 调用 `effect = read` 的操作 | 可用 |
| `write_operation` | 调用 `write` / `execute` 操作 | 不注册，`tools/list` 里根本看不到 |

调用走 `invokeOperation`：按目录拼出 URL 和请求体，用 `app.inject` 在**同一进程**里重放成一个 REST 请求，所以会经过全部业务守卫。

已鉴权的身份通过私有的 AsyncLocalStorage（`invocation-context`）传给这个内部请求：不能用请求头伪造，也不会重复扣分钟限流。

### 兼容工具

`modules/mcp/tools.ts` 保留了 8 个早期工具，供只认固定工具名的客户端使用：

| 工具 | 读/写 | 说明 |
| --- | --- | --- |
| `list_projects` | 读 | 按令牌限定的项目过滤 |
| `get_project` | 读 | 概况、成员、文档清单、最近 10 个线程；个人线程只给主人 |
| `get_timeline` | 读 | 顶层消息，分页，每页 ≤ 50 |
| `get_thread` | 读 | 先过 `requireVisibleThread` |
| `read_document` | 读 | 按资源分享权限检查，每段 20 000 字，用 `nextOffset` 续读 |
| `list_inbox` | 读 | 本人、仍是成员、未归档项目，每次 ≤ 100 条 |
| `post_message` | 写 | 转成时间线或线程的 POST 操作 |
| `mark_inbox_done` | 写 | 转成 `PATCH /inbox/:itemId` |

- 只读令牌的 `toolsFor` 只返回读工具。
- 写工具不直接写库，而是映射到目录里对应的操作再走 `invokeOperation`，所以同样受幂等、日额度和审计约束。
- 读工具直接调 service，并单独往 `api_operation_audit` 补一条审计。
- 每次调用还会打一条结构化日志（工具名、令牌 id、用户、耗时、成败）。
- 工具出错返回 MCP 的 `isError` 结果，不抛 500。

### 运维工具

入站 MCP **不提供**运维或管理类工具：

- 改设置、改成员、删项目、管理令牌、配置出站 MCP 都被目录归为 `interactive`；
- 端点 `/mcp` 自身也是 `interactive`，不能经由 `write_operation` 递归调用。

部署者能看的运维信号有两个：`GET /integrations/operations` 的覆盖报告，以及 `api_operation_audit` 表。

## 群机器人通知

### 数据

| 表 | 关键字段 |
| --- | --- |
| `notify_subscriptions` | `user_id`；`project_id`（`null` 表示本人参与的全部项目）；`provider`（feishu / wecom / dingtalk）；`url`（含密钥，只写不读）；`url_hint`（打码）；`event_types`（空表示默认集合）；`enabled`；`failure_streak`；`disabled_reason` |
| `notify_deliveries` | `subscription_id`、`project_id`、`event_seq`、`event_type`、`payload`、`text`；`status`（pending / success / failed / dropped）；`attempts`、`next_attempt_at`；`response_status`、`response_snippet`（前 500 字）、`error` |

幂等靠唯一索引 `notify_deliv_idem_uq (subscription_id, project_id, event_seq)`：同一条事件对同一个订阅只写一条。来源：`apps/server/src/db/schema/notify.ts`。

### 地址校验与打码

`assertAllowedUrl` 只接受 https，并要求域名和路径前缀与官方一致（`modules/notify/service.ts`、`packages/shared/src/notify.ts`）：

| 平台 | 域名 | 路径前缀 |
| --- | --- | --- |
| 飞书 | `open.feishu.cn` | `/open-apis/bot/v2/hook/` |
| 企业微信 | `qyapi.weixin.qq.com` | `/cgi-bin/webhook/send` |
| 钉钉 | `oapi.dingtalk.com` | `/robot/send` |

因为不接受任意地址，投递不走 `fetchPublic` 公网守卫，也就不存在「填内网地址让服务器去打」的 SSRF 面。代码注释明确要求：以后若放开任意地址，必须改走公网守卫。

`maskUrl` 的打码规则：

- `key`、`access_token`、`token`、`sign`、`signature`、`secret`、`hook`、`webhook_token` 这些敏感 query 参数全部打码；
- 飞书地址额外遮住路径最后一段；
- 每个敏感值只保留前 4 位，后面接 `****`。

### 入队

`startNotifyPump`（`modules/notify/pump.ts`）订阅事件总线：

```ts
bus.onEvent(event => {
  if (!SUBSCRIBABLE.has(event.type)) return
  // inbox.created / message.created / thread.updated
  // decision.updated / claim.conflict / report.updated
  audience = resolveAudience(event)
  if (audience.skip) return
  subs = 已启用 ∧ (项目匹配 ∨ 全部项目) ∧ 订阅人仍是该项目成员
         [∧ 订阅人 = audience.owner]
  for sub in subs where event.type ∈ (sub.eventTypes || ['inbox.created']):
    insert notify_deliveries ... onConflictDoNothing
  flushNow()
})
```

`resolveAudience` 是隐私红线：

- 旁聊（`agentVisible === false`）一律不发；
- 个人线程只发给线程主人；
- 收件箱事件只发给条目主人。@ 提醒还要按 `sourceId` 回查来源消息：来源是旁聊、个人线程或已删除的消息都不发，因为 @ 提醒的标题里嵌着正文片段。

消息正文由 `composeText` 用固定文案拼成：「【研协 Thinkloft】」+ 项目名 + 事件说明 + 链接。不读 `payload.body`，也不读收件箱标题。

### 投递与重试

`flushPending` 每轮最多取 20 条到期的 pending/failed 记录。新事件入队后立即触发一轮，另有每 15 秒一轮的定时器；同一时间只跑一轮（`flushing` 标记）。

```ts
for (d, sub) in due:
  if (!仍是成员 ∨ 项目已归档) → dropped '已失去项目访问权限'
  if (!sub.enabled)            → dropped '订阅已停用'
  r = postWebhook(sub.url, buildMessage(provider, d.text))   // 10 秒超时
  if r.ok → success；sub.failure_streak = 0
  else:
    attempts += 1
    status = attempts >= 5 ? 'dropped' : 'failed'
    next_attempt_at = now + [60, 300, 1800, 7200, 21600][attempts-1] 秒
    sub.failure_streak += 1
    if failure_streak >= 20 → 停用订阅，在主人收件箱留一条 recheck 提醒
```

重试节奏 `NOTIFY_RETRY_DELAYS_SEC` 是 1 分钟、5 分钟、30 分钟、2 小时、6 小时；连续失败 20 次停用（`NOTIFY_DISABLE_AFTER`）。

**成功判定**（`parsePlatformResponse`，`modules/notify/deliver.ts`）：三家平台在参数错误、限流、关键词不匹配、签名失败时照样返回 HTTP 200，所以判定条件是：

- HTTP 2xx；
- 响应能解析成 JSON 对象；
- 平台返回码（飞书 `code` / `StatusCode`，其余 `errcode` / `code`）明确为 0。

空响应、网关替换成的 HTML 页面、缺返回码，都按失败处理并继续重试。消息体三家都用纯文本格式。

### 限流与签名

| 项 | 现状 |
| --- | --- |
| 平台频率限制 | `NOTIFY_PROVIDERS` 里记了平台上限（飞书每分钟 100 次，企业微信、钉钉每分钟 20 次），但投递代码**没有读这些值做节流**。超限时平台会返回非 0 码，按普通失败退避重试 |
| 本地限制 | 每人最多 `NOTIFY_MAX_PER_USER` 个订阅、每轮最多 20 条、默认只订阅 `inbox.created` |
| 签名校验（加签） | **未实现**。设置页提示用户改用「自定义关键词 = 研协」或「IP 白名单」 |
| 测试消息 | `POST /auth/me/notify/:id/test` 直接发送、不进队列，成功时清零失败计数 |

管理接口都在 `/auth/me/notify` 下。用户可以查看最近 50 条投递记录，接口不返回完整地址。
