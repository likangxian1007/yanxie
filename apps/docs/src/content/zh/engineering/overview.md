---
title: 系统总览
description: 研协由哪几个进程组成、一次写操作怎样经过事件总线推给所有人，以及工程文档各页之间的关系
group: 总览
order: 10
updated: 2026-11-24
---

这一页讲研协（Thinkloft）在服务器上由哪些部分组成，以及一条消息、一次文档编辑、一个 agent 动作怎样在这些部分之间流动。具体机制在各专题页展开，本页只给出整体图景和阅读路线。

::diagram[architecture]

## 组成

线上站点是 `https://co.thinkloft.io/app/`。浏览器只和一个入口打交道：宿主机上的反向代理（Caddy）。代理后面是一个 Node 进程，它同时提供接口、实时通道和前端静态文件；数据库是 PostgreSQL 16。其余服务都只在 Docker Compose 的内网里给 Node 用，不对外开放端口。

| 部分 | 做什么 | 在哪里定义 |
| --- | --- | --- |
| 反向代理 | 终止 HTTPS，把 `/app/` 下的请求和 WebSocket 升级转给应用 | `deploy/Caddyfile`、`deploy/proxy.sh` |
| `app` 容器 | Fastify 服务：REST、`/ws`、`/collab`、前端产物、agent 运行时 | `Dockerfile`、`apps/server/src/app.ts` |
| `db` 容器 | PostgreSQL 16，数据在命名卷 `pgdata` | `docker-compose.yml` |
| `searxng` | 自托管元搜索，给 agent 的联网搜索用 | `docker-compose.yml`、`deploy/searxng/` |
| `grobid` | 论文版面解析（文献库） | `docker-compose.yml` |
| `press-renderer` | 投稿稿件排版，无网络、只读文件系统 | `deploy/press-renderer/` |
| `docker-proxy` + 内核容器 | 按项目起 Notebook 内核，内核只能经 `pypi-proxy` 访问 PyPI | `apps/server/src/sandbox/`、`deploy/kernel/` |

`app` 是唯一的业务进程。它不依赖任何外部队列或缓存：事件总线、在线状态、限流计数都在这个进程里。这让部署很简单，代价是目前只能单实例运行，见 [实时同步](/engineering/realtime#单实例边界)。

## 一次写操作的路径

不管写入来自浏览器、agent 还是 API 令牌，都走同一条路：

:::steps
1. **鉴权**：REST 请求先经过 `requireProject`（`apps/server/src/modules/auth/guard.ts`），按角色判断能不能做这件事。规则见 [角色与权限](/engineering/permissions)。
2. **事务内写业务表和事件**：业务代码在同一个数据库事务里改业务表，再调用 `bus.record` 往 `events` 表追加一条事件。事件在项目内有连续递增的 `seq`。
3. **提交后广播**：事务提交成功才调用 `bus.emit`，回滚则什么也不推。
4. **三类订阅者各取所需**：`/ws` 把事件推给在线的项目成员；agent 运行时的路由器决定唤醒哪个会话；协同服务据此断开失权的编辑连接。
:::

这条路径的细节在 [实时同步](/engineering/realtime)。agent 怎样被唤醒见 [角色、唤醒与路由](/engineering/agent-roles)。

## 三条通道

浏览器和服务器之间有三条通道，各管一类数据：

| 通道 | 协议 | 承载 | 一致性 |
| --- | --- | --- | --- |
| REST `/api/v1/...` | HTTP + JSON | 读取列表、创建对象、提交表单 | 写入在事务里完成 |
| `/ws` | 自定义 JSON 帧 | 项目事件、agent 流式输出、在线状态 | 按 `seq` 断线补发 |
| `/collab/:documentId` | Hocuspocus（Yjs） | 文档、表格、幻灯片、LaTeX、Notebook 正文 | CRDT 合并，无锁 |

健康检查 `GET /api/health` 不带 `/v1` 前缀（`apps/server/src/modules/health/index.ts`）。数据库可用时返回 200，否则返回 503 和 `status: degraded`。

## 协作怎样不打架

多人加多个 agent 同时干活，研协用三层机制避免互相覆盖：

| 层 | 对象 | 机制 | 页面 |
| --- | --- | --- | --- |
| 正文 | 协同文档 | Yjs CRDT 自动合并，人和 agent 的光标都可见 | [协同编辑](/engineering/collab) |
| 意图 | 章节、文件、研究空间 | agent 动手前先认领，重叠时后到者被拒并发出冲突预警 | [认领与冲突预警](/engineering/claims) |
| 结构化对象 | 记忆、汇报等 | 写入带版本号，过期返回 `409 version_conflict` | [协同编辑](/engineering/collab#乐观并发) |

人从来不会被认领挡住。认领只约束 agent，对人只是提示：谁的 agent 正在改哪一节。

## 外部接入

研协对外有三个可选入口，默认全部关闭，由部署者在 `.env` 里打开：

- **API 令牌**（`API_TOKENS_ENABLED`）：脚本或外部 agent 用 `Authorization: Bearer srh_pat_…` 调 REST。
- **入站 MCP**（`MCP_ENABLED`）：外部 AI 客户端把研协当作 MCP 服务器接入。
- **群机器人通知**（`NOTIFY_ENABLED`）：把项目里的事推到飞书、企业微信或钉钉群。

三者共用一套身份与审计，见 [令牌、入站 MCP 与通知](/engineering/integrations)。

## 安全边界

几条底线贯穿整个系统，[安全](/engineering/security) 一页逐条给出实现位置：

- 不是项目成员一律返回 404，不泄露项目是否存在。
- 所有写请求校验来源（Origin），`/ws`、`/collab`、`/mcp` 用同一套规则。
- agent 抓取网页时，域名解析到的每个地址都必须是公网地址。
- 用户代码只在隔离容器里运行，容器默认没有网络。
- 每次调用云端模型前，本地先做一遍隐私预扫描并脱敏，见 [混合路由](/engineering/hybrid)。

## 阅读路线

| 你想了解 | 从这里开始 |
| --- | --- |
| 用了哪些技术、为什么 | [技术栈与取舍](/engineering/stack) |
| 一轮 agent 怎么跑 | [一轮 turn](/engineering/turn) |
| 多人同时编辑 | [协同编辑](/engineering/collab) |
| agent 之间如何避免冲突 | [认领与冲突预警](/engineering/claims) |
| 谁能做什么 | [角色与权限](/engineering/permissions) |
| 部署和备份 | [部署、迁移与运维](/engineering/deployment) |
| 模型和计费 | [模型](/engineering/models)、[计费](/engineering/billing) |

:::note 关于 ARCHITECTURE.md
仓库根目录的 `ARCHITECTURE.md` 是开发者的设计记录，其中有些段落描述的是已经下线的功能。本站的工程页只写当前代码里存在的机制，数字和路径都以代码为准。
:::
