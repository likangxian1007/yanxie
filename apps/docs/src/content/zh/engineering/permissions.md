---
title: 角色与权限
description: 四种项目角色各能做什么（按代码整理的矩阵）、团队空间与个人空间的资源级权限、非成员一律 404 的实现、角色变更与移出如何即时断开实时连接，以及 API 令牌、MCP 和 agent 与人类角色的关系
group: 协同与一致性
order: 440
updated: 2026-11-25
---

研协的权限分两层：**项目角色**决定一个人在项目里能做哪类事（看、改、管、删）；**资源级权限**决定他能不能碰某一篇个人空间里的文档或文献。所有入口（网页、API 令牌、入站 MCP、`/ws`、`/collab`）都落到同一套判定上，没有哪条通道能绕开。

::diagram[permissions]

本页讲人这一侧。agent 用什么工具、代表谁读写资料见 [工具体系与权限](/engineering/tools)；成员怎样在界面里邀请和调整角色见 [成员、角色与邀请](/guide/members)；整体安全边界见 [安全边界](/engineering/security)。

## 四种角色

角色存在 `project_members.role`（主键 `(project_id, user_id)`，`apps/server/src/db/schema/core.ts`），取值见 `ProjectRole`（`packages/shared/src/enums.ts`）。界面上的中文名以 `apps/web/src/lib/project.ts` 的 `ROLE_LABEL` 为准：

| 代码值 | 界面名称 | 典型对象 |
| --- | --- | --- |
| `owner` | 负责人 | 建项目的人自动成为负责人；一个项目可以有多位 |
| `advisor` | 导师 / 师兄 | 带组的老师、高年级同学 |
| `member` | 成员 | 课题组同学 |
| `guest` | 访客 | 只需要看进展的人 |

角色先折算成四种**能力**，各模块只问能力，不直接比较角色（`apps/server/src/modules/auth/guard.ts`）：

```ts
const CAPS = {
  owner:   ['view', 'write', 'manage', 'delete'],
  advisor: ['view', 'write', 'manage'],
  member:  ['view', 'write'],
  guest:   ['view'],
}
```

协作模块（文档、版本、分享等）用的是同一张表的另一份写法 `ALLOWED`（`apps/server/src/modules/collab-common/guard.ts`），两者内容一致。前端的 `canManage`、`canWrite`（`apps/web/src/lib/project.ts`）只用来隐藏按钮，真正的拦截都在服务端。

## 能力矩阵

下表按路由里实际调用的能力整理。✓ 表示可以，— 表示不行，带括号的是附加条件。

| 操作 | 负责人 | 导师 / 师兄 | 成员 | 访客 | 出处 |
| --- | --- | --- | --- | --- | --- |
| 查看项目、成员、时间线、项目线程、agent 思路 | ✓ | ✓ | ✓ | ✓ | 各模块 `view` |
| 查看团队空间的文档、文献、Notebook、研究空间 | ✓ | ✓ | ✓ | ✓（只读） | `apps/server/src/modules/sharing/access.ts` |
| 查看项目记忆、认领、课题用量、项目待办 | ✓ | ✓ | ✓ | ✓ | `memory`、`claims`、`billing`、`project-todos` |
| 在协作台 / 线程发言、开线程、驱动 agent | ✓ | ✓ | ✓ | — | `apps/server/src/modules/threads/index.ts` |
| 回答决策卡 | ✓ | ✓ | ✓ | — | 同上 |
| 编辑团队空间内容（REST 与协同编辑） | ✓ | ✓ | ✓ | — | `write`；`/collab` 对访客只读 |
| 处理改动提案（逐块接受、合入、关闭） | ✓ | ✓ | ✓ | — | 需要对目标有编辑权，`apps/server/src/modules/versioning/index.ts` |
| 项目待办新增、修改、删除 | ✓ | ✓ | ✓ | — | `apps/server/src/modules/project-todos/index.ts` |
| 新建定时任务 | ✓ | ✓ | ✓ | — | `apps/server/src/modules/routines/index.ts` |
| 修改、删除别人建的定时任务 | ✓ | ✓ | — | — | 同上 |
| 添加 / 删除常驻规则 | ✓ | ✓ | ✓ | — | `apps/server/src/modules/harness/index.ts` |
| 个人级 MCP 服务器、Skill、斜杠指令、profile | ✓ | ✓ | ✓ | — | `apps/server/src/modules/harness/service.ts` |
| 项目级 MCP 服务器、Skill、斜杠指令、profile | ✓ | ✓ | — | — | 同上 |
| 添加本机（stdio）MCP 服务器 | ✓ | ✓ | — | — | 同上，另需部署者开启 `MCP_ALLOW_STDIO` |
| 删除别人写的评论 | ✓ | ✓ | — | — | `apps/server/src/modules/documents/comments.ts` |
| 把别人建的团队文档 / 文献移到个人空间 | ✓ | ✓ | （只能移自己建的） | — | `apps/server/src/modules/documents/service.ts`、`library/service.ts` |
| 释放 / 续期别人的认领 | ✓ | ✓ | — | — | `apps/server/src/modules/claims/index.ts` |
| 修改项目名称、说明等设置 | ✓ | ✓ | — | — | `apps/server/src/modules/projects/index.ts` |
| 课题默认模型、模型服务商 | ✓ | ✓ | — | — | `apps/server/src/modules/harness/index.ts` |
| 版本设置与 GitHub 关联 | ✓ | ✓ | — | — | `apps/server/src/modules/versioning/index.ts` |
| 直接编辑 / 删除项目记忆文件 | ✓ | ✓ | — | — | `apps/server/src/modules/memory/index.ts` |
| 生成、查看、撤销邀请链接 | ✓ | ✓ | — | — | `apps/server/src/modules/projects/index.ts` |
| 调整成员角色、移出成员 | ✓ | ✓（不能动负责人） | — | — | 同上 |
| 把人设为负责人、降级或移出负责人 | ✓ | — | — | — | 同上 |
| 自己退出项目 | ✓（不能是最后一位负责人） | ✓ | ✓ | ✓ | 同上 |
| 团队积分充值、转入、设成员月度上限、查看各成员用量 | ✓ | ✓ | — | — | `apps/server/src/modules/billing/index.ts` |
| 删除（归档）项目 | ✓ | — | — | — | `apps/server/src/modules/projects/index.ts` |

几点说明：

- **访客能看不能动**。访客在协作模块里被拦时，错误信息是「访客只能查看，不能修改。可以请项目负责人调整你的角色。」（`apps/server/src/modules/collab-common/guard.ts`）；其余模块是「你的角色没有编辑权限」。
- **记忆**：成员不能在设置里直接改记忆文件，但成员驱动的 agent 可以用 `memory_write` 维护记忆（三种 agent 角色都有这个工具），见 [项目记忆的注入与维护](/engineering/memory)。
- **常驻规则**只接受人添加和删除：接口要求 `actor.kind === 'user'`，agent 自己的工具 `record_boundary` 也只认成员发的消息。规则就是用来约束 agent 的，不能让它自己删掉。
- **项目的 `visibility` 字段**（`private` / `team`）目前只被存储和返回，不参与任何权限判定；能不能进项目只看成员关系。

## 资源级权限：团队空间与个人空间

文档和文献各自属于一个空间（`packages/shared/src/sharing.ts`）：`team`（团队空间）或 `personal`（某位成员的个人空间）。判定在 `accessOf`（`apps/server/src/modules/sharing/access.ts`），结果是访问级别 `none < view < comment < edit < manage`：

```ts
accessOf(res, viewer):
  if res.space == 'team':
    return 非成员 ? 'none' : (访客 ? 'view' : 'edit')
  if viewer 没有 userId:               return 'none'     // 协调者、团队线程的视角
  if 是所有者:                          return 仍是成员 ? 'manage' : 'none'
  grant = share_grants 里给他的级别
  link  = share_links ⋈ share_visits（他打开过、且 token 仍是当前 token）
  viaLink = link 且 链接范围仍允许他 ? link.level : null
  return max(grant, viaLink)
```

| 链接范围（`LinkScope`） | 界面名称 | 谁能通过链接进来 |
| --- | --- | --- |
| `invited` | 仅邀请的人 | 链接不起作用，只看按人邀请 |
| `project` | 课题成员 | 当前是项目成员的人 |
| `anyone` | 知道链接的人 | 任何已登录账号，包括项目外的人 |

分享级别是「可阅读 / 可评论 / 可编辑」（`view` / `comment` / `edit`）。几条设计：

- **负责人和导师也看不到别人的个人空间**。项目角色只作用于团队空间；个人空间只认所有者、邀请和链接。
- **重置链接立即生效**：访问记录 `share_visits` 存的是当时的 token，判定时要求它等于当前 token，所以重置后所有通过旧链接进来的人同时失权。
- **所有者离开项目后**，他的个人资源对他本人也变成 `none`。
- 只有所有者能改分享设置；团队空间的内容不需要分享，试图设置会返回 409（`apps/server/src/modules/sharing/index.ts`）。

用户侧的操作见 [我的工作区与分享](/guide/workspace)。

## 非成员一律 404

不是成员时返回 404 而不是 403，这样从外面无法探测某个项目 id 是否存在。实现是 `requireProject`（`apps/server/src/modules/auth/guard.ts`）：

```ts
requireProject(req, projectId, cap = 'view'):
  user = requireUser(req)                         // 未登录 401；写请求先做来源校验
  if 令牌限定了项目 且 projectId 不在其中:  404 「项目不存在或你不是成员」
  m = select role, project
        from project_members join projects
       where project_id = ? and user_id = ? and projects.archived_at is null
  if !m:                                  404 「项目不存在或你不是成员」
  if !can(m.role, cap):                   403 「你的角色没有{查看/编辑/管理/删除}权限」, details {role, need}
  return {user, role, actor, project}
```

要点：

- 项目不存在、已归档、不是成员、令牌范围外，四种情况返回**同一个** 404，响应里没有可区分的信息。
- 已归档的项目对所有人都是 404，包括负责人。
- 角色在**每次请求**时从数据库查，没有缓存。调整角色、移出成员对 REST 立即生效。
- 资源级接口（`requireResource`，`apps/server/src/modules/sharing/service.ts`）沿用同一原则：看不到的个人资源返回「文档不存在，或你没有访问权限」的 404，不暴露它的存在；能看但级别不够才是 403。agent 侧同样把看不到的资源当作不存在。

平台管理员（`users.is_admin`）只能进管理后台和反馈中心，`requireProject` 不读这个字段，管理员身份**不能**进入自己不是成员的项目。

## 邀请、角色变更与移出

规则全部在 `apps/server/src/modules/projects/`：

| 规则 | 实现 |
| --- | --- |
| 邀请链接有效期 7 天 | `INVITE_TTL_MS`，`apps/server/src/modules/projects/service.ts` |
| 邀请不能直接给负责人角色 | `InviteCreateInput.role` 排除 `owner`，`packages/shared/src/api.ts` |
| 填了邮箱的定向邀请只能被该邮箱使用一次；不填邮箱的通用链接在有效期内可多人使用 | `acceptInvite` |
| 被移出过的人不能用移出前生成的旧链接自己回来 | 查事件日志里该用户在邀请创建之后的 `member.removed`（`removedSince`） |
| 撤销邀请即删除该行，之后用链接得到 404「邀请链接无效」 | `DELETE …/invites/:inviteId` |
| 导师不能调整负责人，也不能把人升为负责人 | 返回 403「只有项目所有者可以调整所有者」 |
| 项目至少保留一位负责人 | 降级或移出最后一位负责人返回 409「项目至少要保留一位所有者」 |
| 任何人都能自己退出；移出别人需要管理权 | `DELETE …/members/:userId` |

角色变更发布 `member.updated`，移出发布 `member.removed`，归档发布带 `archivedAt` 的 `project.updated`。这三类事件驱动下面的实时断开。

## 实时通道的权限

REST 每次请求都重新鉴权，长连接则在握手时鉴权一次，所以权限变化时要主动断开。两条通道的规则：

### `/ws`

- 订阅项目前调用 `canAccessProject`：必须是成员、项目未归档、令牌范围内（`apps/server/src/realtime/access.ts`）。
- 推送前逐条过滤：个人会话的事件只给主人；收件箱事件只给条目所属的人；个人空间资源的事件只给所有者和分享到的人；已被移出的成员此后收不到这个项目的任何事件。
- 成员被移出时（`apps/server/src/realtime/ws.ts`）：如果这条连接只订阅了这一个项目，服务端先发一帧「项目访问权限已变更，请重新进入项目」，再以 `4403` 关闭连接；订阅了多个项目时只退订这一个，并发一帧「没有该项目的访问权限」。项目归档时同样退订。
- REST 补拉 `GET …/events` 复用同一套过滤（`filterEventsFor`）。

### `/collab`

握手判定（`apps/server/src/realtime/collab.ts`）：

| 情况 | 结果 |
| --- | --- |
| 未登录 | 关闭 `4401` |
| 浏览器 Origin 不被允许 | 关闭 `4403` |
| 文档不存在、项目已归档、令牌范围外、无权访问 | 关闭 `4404` |
| 访客、只有阅读 / 评论权限、文档已归档、只读令牌 | 连接成功但只读，服务端不接收任何修改 |
| 其余 | 可写 |

读写权限是握手时定的，所以以下事件会让服务端以 `4205 Reset Connection` 关掉相关连接，客户端重连时按新权限重新握手：成员被移出或角色变化（`member.removed` / `member.updated`，断开该用户在这个项目里的所有协同连接）、项目归档（断开整个项目）、分享设置变化（`share.updated`）、文档或文献被删除 / 归档。还在握手中、尚未进入文档表的连接也会被检查。个人空间文档在每条消息处理前还会重查一次资源级权限，失权时立即以 `4404` 关闭。

效果是：把某人从成员降为访客，他正开着的编辑器会断开一下，重连后变成只读；把他移出，重连得到 `4404`。

## API 令牌与入站 MCP

令牌和入站 MCP **不引入新的角色**，它们继承令牌主人在项目里的角色，再叠加两道收窄（`apps/server/src/modules/auth/guard.ts`、`apps/server/src/modules/integrations/service.ts`）：

- **项目范围**：令牌可以限定只能访问哪几个项目，范围外按“不是成员”返回 404，`/ws` 订阅和 `/collab` 握手同样拒绝。
- **只读**：没有 `write` 权限的令牌，任何非 GET/HEAD/OPTIONS 请求都返回 403「这个令牌只有只读权限，不能修改内容」；协同连接只读；经入站 MCP 调用写操作同样被拒（`apps/server/src/modules/mcp/`）。

令牌只能收窄、不能放大：一个访客的令牌即使有 `write` 权限，也改不了任何东西。管理令牌本身只能用网页登录（`requireInteractiveUser`），防止泄露的令牌给自己续命；令牌撤销或到期时，用它建立的 `/ws` 和 `/collab` 连接会被关闭。细节见 [外部接入：令牌、入站 MCP、通知](/engineering/integrations)。

## agent 与人类角色的关系

agent 不是项目成员，没有角色。它的能力由两件事决定：

1. **谁能驱动它**。唤醒 agent 的入口（在协作台或线程发言、回答决策卡、建定时任务、运行 `/clear` `/compact` 等指令）都要求编辑权，所以访客无法驱动 agent。
2. **它代表谁读写资料**（`apps/server/src/agents/tools/viewer.ts`）：协调者和项目线程按团队视角，只看团队空间；个人 agent 代表会话主人，并且按主人**当前**的角色计算。主人被降为访客后，他的个人 agent 对团队空间也只剩只读；主人被移出后退回团队视角。

agent 能用哪些工具按 agent 角色（协调者 / 线程 / 个人）筛选，与触发它的人是什么项目角色无关；对共享资源的写入另外受认领约束，见 [工具体系与权限](/engineering/tools) 和 [认领与冲突预警](/engineering/claims)。

## 常见报错

| 看到的 | 状态码 | 原因 | 怎么办 |
| --- | --- | --- | --- |
| 「项目不存在或你不是成员」/「项目不存在，或你不是它的成员」 | 404 | 不是成员、项目已归档，或令牌没包含这个项目 | 向负责人或导师要邀请链接；用令牌时检查它的项目范围 |
| 「你的角色没有编辑权限」/「访客只能查看，不能修改……」 | 403 | 访客执行写操作 | 请负责人或导师调整角色 |
| 「你的角色没有管理权限」 | 403 | 成员执行设置、邀请、记忆编辑等操作 | 找负责人或导师 |
| 「只有项目所有者可以调整所有者」 | 403 | 导师试图改动负责人 | 由负责人操作 |
| 「项目至少要保留一位所有者」 | 409 | 降级或移出最后一位负责人 | 先把另一位成员设为负责人 |
| 「你已被移出这个项目，请向管理员要新的邀请链接」 | 403 | 用移出前的旧邀请链接 | 请管理者生成新链接 |
| 「这个邀请是发给另一个邮箱的」 | 403 | 定向邀请的邮箱和登录账号不一致 | 换账号登录，或请对方生成通用链接 |
| 「项目访问权限已变更，请重新进入项目」 | — | 你被移出了这个项目 | 刷新页面 |
| 编辑器突然变成只读 | — | 角色被降为访客、分享级别被调低，或文档已归档 | 刷新后看页面提示 |
