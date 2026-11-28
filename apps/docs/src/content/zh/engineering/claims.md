---
title: 认领与冲突预警
description: agent 动手前先认领资源：认领的数据结构、重叠判定算法、原子写入、TTL 与续期释放，以及冲突预警推给谁；人为什么不会被认领挡住
group: 协同与一致性
order: 420
updated: 2026-11-25
---

协同文档用 CRDT 保证“同时打字不会丢字”，但它不管“两个 agent 同时把同一节重写一遍”这种意图层面的冲突：合并后的文字没有丢，却可能是两份互相矛盾的稿子拼在一起。认领（claim）解决的就是这一层：agent 在改共享资源之前先登记“我要改什么、为什么改”，和别人登记的范围重叠时，后到者被拒绝，双方和相关成员收到冲突预警。冲突在发生之前就被看见，而不是事后在正文里才发现。

::diagram[claim-conflict]

本页讲认领本身：数据结构、判定算法、生命周期和预警的推送对象。agent 写入时怎样被强制检查认领（写入守卫）见 [工具体系与权限](/engineering/tools#写入守卫)；正文合并见 [协同文档（CRDT）](/engineering/collab)；事件怎样推到浏览器见 [事件总线与实时推送](/engineering/realtime)。

## 一句话规则

- 认领只约束 agent。成员在界面里编辑从不检查认领，界面只做提示。
- 两条**有效**认领在资源上**重叠**，且**至少一方是独占**（`exclusive`），才算冲突；两条共享（`shared`）认领可以共存。
- 同一个持有者、或同一个线程里的认领之间永远不冲突。
- 认领有有效期，默认 30 分钟；agent 的一轮结束时自动全部释放。

## 数据结构

认领存在 `work_claims` 表（`apps/server/src/db/schema/agents.ts`），一行一条：

| 列 | 含义 |
| --- | --- |
| `id` | `claim_…` |
| `project_id` | 所属项目，项目删除时级联删除 |
| `thread_id` | 认领发生在哪个线程（协调者没有线程，为空） |
| `holder` | 持有者 `ActorRef`：`{kind:'agent', id: 会话 id, name:'研协'}`，或经 REST 认领的成员 `{kind:'user', …}` |
| `on_behalf_of_user_id` | 代表哪位成员：agent 认领时取会话的 `working_for_user_id`，REST 认领时是调用者本人 |
| `resource_kind` / `resource_ref` | 认领的对象，见下表 |
| `mode` | `exclusive`（默认）或 `shared` |
| `intent` | 一句话意图，例如“补全第 3 节的实验设置”，给人和其他 agent 看 |
| `status` | `active` / `released` / `expired` |
| `expires_at` | 到期时间 |

索引 `claims_active_idx(project_id, status, resource_kind)` 支撑“查本项目所有有效认领”这一最常见的查询。

### 资源类型与 `resource_ref` 格式

| `resource_kind` | `resource_ref` | 比较方式 |
| --- | --- | --- |
| `document` | `doc_xxx` | 去首尾空白后相等 |
| `doc_section` | `doc_xxx#<标题原文>`，标题取 `read_document` 大纲里的原文 | 文档 id 和标题都相等 |
| `file` | 项目共享文件夹里的路径或 glob，如 `data/raw/**` | 规范化后做 glob 相交，见下文 |
| `research` | 研究空间 id；新建研究空间时用 `new` | 相等 |
| `topic` | 自由文本主题，如 `baseline-复现` | 去空白、不区分大小写后相等 |

枚举里还留着 `experiment` 和 `card` 两个值（`packages/shared/src/enums.ts`），那是已下线的实验记录和看板留下的；`createClaim` 遇到它们直接返回 `validation_failed`（`apps/server/src/modules/claims/service.ts`），agent 工具的 schema 也把它们排除在外。

### 输入上限

| 字段 | 限制 | 出处 |
| --- | --- | --- |
| `resource_ref` | 1–500 字 | `packages/shared/src/api.ts` |
| `intent` | 最多 300 字；agent 的 `claim` 工具要求至少 1 字 | `packages/shared/src/api.ts`、`apps/server/src/agents/tools/project.ts` |
| `ttl_sec` | 60–86400 秒，默认 1800 | `packages/shared/src/api.ts`、`apps/server/src/modules/claims/service.ts` |
| `check_conflicts` 一次检查的资源 | 1–20 项 | `apps/server/src/agents/tools/project.ts` |

## 谁能认领、谁能放开

| 入口 | 谁 | 说明 |
| --- | --- | --- |
| agent 工具 `claim`、`renew_claim`、`release_claim` | 线程 agent、个人 agent | 协调者没有这三个工具，它不直接改任何东西 |
| agent 工具 `list_claims`、`check_conflicts` | 三种角色都有 | 只读 |
| `GET /projects/:id/claims` | 所有成员（含访客） | 可按 `status`、`resourceKind`、`resourceRef`、`threadId` 过滤 |
| `POST /projects/:id/claims` | 有编辑权的成员（负责人、导师、成员） | 冲突返回 `409 claim_conflict` |
| `POST …/claims/:claimId/renew`、`DELETE …/claims/:claimId` | 持有者本人、被代表的成员，或负责人 / 导师 | 其他人返回 403「只有认领者本人或项目管理者可以操作这条认领」 |

路由在 `apps/server/src/modules/claims/index.ts`。网页界面只读取认领、不创建认领：成员在界面里不需要认领，REST 的创建接口主要留给 API 令牌这类外部调用方。

给 `resourceRef` 传了值时，列表接口返回的是与该资源**重叠**的认领，而不只是字面相等的那几条。这样“这一节现在有没有人在改”可以一次问清，父文档上的认领也会一起返回。

## 重叠判定

判定是纯函数，全部在 `apps/server/src/modules/claims/service.ts`，不查库，便于单测。

### 文件路径的规范化与 glob

```ts
normalizeClaimPath(p):
  反斜杠转 /；反复去掉开头的 ./ 和 /；连续的 / 合成一个
  末尾是 / 时补成 /**        // "data/raw/" 视为整个目录

globToRegExp(glob):
  **/  → (?:.*/)?            // 可以匹配零层目录
  **   → .*                  // 跨目录
  *    → [^/]*               // 不跨目录
  ?    → [^/]                // 单个字符
  其余字符按字面转义

globsIntersect(a, b):
  x, y = normalize(a), normalize(b)
  都没有通配符     → x === y
  只有一方有通配符 → 用它的正则去匹配另一方
  双方都有通配符   → 取各自第一个通配符之前的字面前缀，一方是另一方的前缀即视为相交
```

双方都是 glob 时，精确求两个正则语言的交集代价高，这里取保守近似：`data/**` 与 `data/raw/*.csv` 前缀互为前缀，判为相交；`data/**` 与 `figs/*.png` 不相交。宁可多报一次冲突，也不漏报。

### 资源是否重叠

```ts
overlap(a, b):
  同类型          → sameRef(kind, a.ref, b.ref)    // 上表的比较方式
  document vs doc_section → 章节所属文档 === 该文档   // 文档包含它的所有章节
  其余跨类型      → false
```

### 双方是否冲突

```ts
partiesConflict(a, b):
  a.mode == shared 且 b.mode == shared → false
  同一 holder.id                       → false   // 自己不和自己冲突
  同一 threadId（非空）                 → false   // 同一线程里的认领视为一伙
  否则                                 → true

conflicts = 所有有效认领.filter(c => overlap(c, 新认领) && partiesConflict(c, 新认领))
```

“有效”指 `status = active` 且 `expires_at > now()`。同一线程豁免是因为一个线程里的认领都服务于同一件事；写入守卫找“覆盖本次写入的认领”时也同时接受本会话和本线程持有的认领（`findCoveringClaim`），两边口径一致。

### 章节层级不在认领时判断

`doc_section` 的重叠只比较标题字符串：`doc_x#2 方法` 和 `doc_x#2.1 数据集` 在认领时**不算**重叠，因为认领服务不读文档大纲。层级关系由 `edit_document` 的写入守卫在写入时补上（`apps/server/src/agents/tools/collab.ts`）：

- 改某一节时，祖先标题上的本会话认领也算“覆盖”（`coverAlternatives`），祖先标题上别人的认领算冲突（`related`）。
- `replace_section`、`delete_section` 还会检查所有子标题上别人的认领。

这样认领本身保持纯字符串比较、可以在一个事务里快速完成，而“改父节会不会覆盖别人正在改的子节”在真正写入时按最新大纲判断。

## 原子写入

`createClaim` 在一个数据库事务里完成全部步骤：

```ts
transaction:
  pg_advisory_xact_lock(hashtext(projectId))   // 同一项目的认领串行化
  把本项目已到期仍为 active 的认领置为 expired（各发一条 claim.updated）
  rows = 本项目全部有效认领
  hits = conflictsAmong(rows, 新认领, {holder, threadId})
  if hits 非空: return 冲突（不写入）
  mine = rows 中同一持有者、同类型、同 ref 的认领
  if mine: 续期到 max(原到期, now+ttl)，更新 intent / mode，发 claim.updated   // 幂等
  else:    插入新行，发 claim.created
提交后广播事件
```

项目级 advisory 锁是关键：没有它，两个 agent 可能同时读到“没人认领”，然后各自插入成功。锁的粒度是项目而不是资源，因为重叠判定涉及 glob 和父子关系，没法简单地按某个键加行锁；一个项目里同时认领的 agent 数量有限，串行化的代价可以忽略。

同一持有者对同一资源重复调用 `claim` 不会报错，而是续期并更新意图，所以 agent 不需要先查再认领。冲突时事务里什么都不写，之后的预警事件和收件箱在事务外完成，最后抛出 `ApiError('claim_conflict', '该资源已被他人认领', {claims})`。

## 生命周期

| 时机 | 发生什么 | 出处 |
| --- | --- | --- |
| 认领成功 | `status=active`，`expires_at = now + ttl`，默认 1800 秒 | `apps/server/src/modules/claims/service.ts` |
| agent 显式续期 `renew_claim` | 延到 `now + ttl`；已过期或已释放的返回 409「认领已过期 / 已释放，请重新认领」 | 同上 |
| 一轮结束但要自动续跑（步数用满） | 本线程所有有效认领延到 `max(当前, now + 1800 秒)`；变化不超过 60 秒的不写库、不发事件，避免刷屏 | `renewThreadClaims`，由 `apps/server/src/agents/runtime/turn.ts` 调用 |
| 一轮结束（做完、出错、被中止） | 本线程所有有效认领置为 `released` | `releaseThreadClaims`，同上 |
| 线程被标记为已解决 | 同样释放本线程全部认领 | `apps/server/src/modules/threads/service.ts` |
| `release_claim` / `DELETE` | 置为 `released`；对已释放或已过期的认领重复释放是空操作 | `apps/server/src/modules/claims/service.ts` |
| 到期 | 置为 `expired`，发 `claim.updated`，执行者记为“系统” | 同上 |

“一轮结束就全部释放”是刻意的：认领表达的是“我此刻正在改”，agent 停下来就不再改了。早期版本只在线程结束时释放，结果线程交付完之后还残留几条“研协正在改”，要等 TTL 过期才消失。现在下一轮需要时重新认领即可，认领成功后 agent 会被要求重读最新内容再编辑。

### 过期是惰性的

没有定时任务扫描过期认领。到期的认领在以下任一操作时被批量置为 `expired`：列出认领、认领、派活前检查、续期。在这之前，它在库里仍是 `active`，但所有判定都带 `expires_at > now()` 条件，所以**不会**再挡住任何人。唯一的影响是“过期唤醒”（见下文）要等到项目里下一次发生上述操作时才发出。

## 冲突预警推给谁

认领被拒时，`createClaim` 发布一条 `claim.conflict` 事件，载荷是 `{claim: 被拒的那条（未入库）, conflictsWith: 与之冲突的现有认领}`。之后分四路送达：

| 对象 | 通道 | 看到什么 |
| --- | --- | --- |
| 在线的项目成员 | `/ws` 推送 `claim.conflict` | 右栏「认领与冲突预警」里出现一张冲突卡片：「冲突预警：… 的「意图」和 … 重叠了。」，带「协调」和「忽略」两个按钮。「协调」会在协作台输入框里预填一句“请协调一下：A 和 B 都在改 X，看怎么分工。” |
| 双方代表的成员 | 收件箱 `inbox_items(kind='conflict')` | 标题「「意图」与 研协 的认领重叠」，点进去是持有者所在的线程。只有认领带 `on_behalf_of_user_id` 的一方会收到，同一人同一条认领只发一次 |
| 被撞上的持有者 agent | 唤醒原因 `claim-conflict` | 下一轮 `<wake>` 里出现 `<claim-conflict your-claim=… resource=… by=… thread=…>对方意图</claim-conflict>`，它会知道谁想改它手里的东西 |
| 被拒的 agent 自己 | 工具结果 | `{ok:false, claim_conflict:true, claims:[…]}`，附说明“不要动这个资源……你已登记为等待者” |

收件箱条目按 `INBOX_PRIORITY` 排在决策卡和审阅之后（`packages/shared/src/enums.ts`）。如果成员开了群机器人通知，默认推送的「收件箱」类事件里就包括认领冲突，见 [外部接入](/engineering/integrations)。

路由规则写在 `apps/server/src/agents/runtime/router.ts`。注意持有者是成员（经 REST 认领）时没有 agent 可唤醒，只有收件箱和右栏卡片。

### 放开后唤醒等待者

被拒的 agent 不需要轮询。认领变为 `released` 或 `expired` 时，路由器在 `events` 表里查最近 **24 小时**内 `conflictsWith` 含这条认领的 `claim.conflict` 事件（`apps/server/src/agents/runtime/router.ts`），对每个当时被拒的 agent 会话发一次 `claim-released` 唤醒：

```xml
<claim-released claim="claim_…" resource="doc_section doc_x#3 实验" by="研协">
你之前在等这个资源（你当时的打算：补全实验设置）。现在可以认领并继续；做完在线程里告诉成员。
</claim-released>
```

几条过滤：同一会话只唤醒一次；放开者自己不唤醒；等待者所在线程已解决的不唤醒。查询用 JSONB 包含运算 `payload->'conflictsWith' @> '[{"id": …}]'`，“谁在等”不需要单独建表，事件日志本身就是等待队列。

## 实时可见性

认领事件（`claim.created`、`claim.updated`、`claim.conflict`）都带 `thread_id`，经过 `/ws` 推送时与其他事件走同一套过滤（`apps/server/src/realtime/access.ts`）：

- 项目成员（含访客）都能收到项目线程里的认领事件。
- 发生在个人会话里的认领，事件只推给会话主人。

前端收到 `claim.created` / `claim.updated` 后直接改写本地认领列表的缓存，收到 `claim.conflict` 时把卡片压进右栏（`apps/web/src/lib/apply-event.ts`）。

:::note
`GET /projects/:id/claims` 目前不按线程可见性过滤，会返回包括个人 agent 在内的全部认领（持有者、意图、到期时间）。如果你在审查隐私边界，这一点和实时推送的过滤口径不同。
:::

## 人不会被认领挡住

这是整个设计里最重要的一条取舍。

- 成员在编辑器里的输入走 `/collab` 通道，由 Yjs 合并，服务端从不检查认领。
- 文档页顶部的认领条（`apps/web/src/features/docs/detail/DocClaims.tsx`）逐条显示“谁 正在改：哪一节（为 某成员）”和「跳到这一节」，agent 正在写入时还显示“研协 正在编辑这篇文档”。它只是提示，不锁任何东西。
- 写入守卫只挂在 agent 工具上：`edit_document`、研究空间写入、覆盖已存在文件的 `write_file`（`apps/server/src/agents/tools/collab.ts`、`files.ts`）。

为什么这样做：认领是 agent 之间的协调机制，人是最终决策者。如果人也要先认领，一个忘了放开的 agent 就能把导师挡在自己的论文外面；反过来，人改了 agent 正在改的段落，最坏结果是 agent 下一轮读到新内容、在新内容上继续，CRDT 保证谁的字都不会丢。需要 agent 停手时，成员直接停止线程，一轮结束认领就会释放。

## 协调者的派活前检查

协调者没有 `claim`，但有 `check_conflicts`。它开线程之前把计划要碰的资源（最多 20 项）交给 `findConflicts`，以“局外人”身份判定（不传 holder 和 thread，所以任何重叠认领都会报出来），不创建认领。有冲突时，工具结果附带提示：把活派给线程，并在派活说明里写明“先 claim，失败就把草稿写成文件，等 `<claim-released>` 唤醒后再并入”，不要承诺由协调者自己并入。派活流程见 [协调者如何派活、跟进与收口](/engineering/coordination)。

## 常见情况

| 现象 | 原因 | 怎么办 |
| --- | --- | --- |
| 右栏出现冲突卡片，但正文没有乱 | 正常：后到的 agent 被拒，没有写入 | 看两边意图，必要时点「协调」让协调者分工 |
| agent 说“这一节正被研协认领，不能编辑” | 另一个线程的 agent 正持有独占认领 | 等它这一轮结束（会自动释放）；被拒的 agent 已登记等待，会被唤醒 |
| 线程已经停了，右栏还显示“正在改” | 认领在一轮结束时才释放，或页面缓存未刷新 | 刷新页面；仍在的话是另一个线程的认领，看卡片上的线程 |
| 经 API 令牌 `DELETE` 别人的认领返回 403 | 只有持有者、被代表的成员或负责人 / 导师能释放 | 用有管理权的账号操作 |
| `POST …/claims` 返回 409 | 与现有认领冲突，响应 `details.claims` 列出对方 | 换不重叠的范围，或等对方释放 |

## 取舍与边界

- **预警而不是锁**：认领只对 agent 的写入工具生效，人和 CRDT 通道不受影响。代价是 agent 之间的协作依赖它们遵守提示词去认领；守卫在服务端兜底，没认领的写入会被拒并告诉它怎么认领。
- **保守的 glob 相交**：双方都是 glob 时按字面前缀判断，可能多报，不会漏报。
- **项目级串行**：一把 advisory 锁让判定简单可靠；单个项目里并发认领的量不足以让它成为瓶颈。
- **单实例前提**：唤醒和推送都在同一进程的总线上完成，和整个实时系统一样只支持单实例，见 [事件总线与实时推送](/engineering/realtime)。
