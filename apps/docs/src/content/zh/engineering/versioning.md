---
title: 改动提案与三方合入
description: 版本表怎么存、自动快照怎样节流去重；agent 的修改怎样变成改动提案、改动块怎么切、逐块决定后如何三方合入正文、冲突如何判定；以及回滚和 GitHub PR 的边界
group: 协同与一致性
order: 440
updated: 2026-11-25
---

CRDT 只保证“大家看到的是同一份”，不回答两个问题：昨天下午这一节长什么样？agent 改的东西能不能先让人看一眼再进正文？版本模块（`apps/server/src/modules/versioning/`）负责这两件事：

- **历史版本**：文档（富文本、表格、幻灯片、LaTeX）、Notebook、项目文件的快照，可对比、可回滚。
- **改动提案**：agent 改别人的文档或 Notebook 时，默认不直接写正文，而是写在一份草稿上，切成一块块改动，由成员逐块「接受 / 拒绝」后合入。

使用方法见 [改动提案、评论与版本历史](/guide/proposals)。本页讲实现。协同层本身见 [协同文档（CRDT）](/engineering/collab)。

::diagram[proposal-merge]

## 数据结构

三张表都在 `apps/server/src/db/schema/versioning.ts`：

| 表 | 关键列 | 说明 |
| --- | --- | --- |
| `versions` | `target_kind`（document / notebook / file）、`kind`、`state`、`blob`、`content`、`content_hash`、`size` | 一行一个版本。Yjs 对象存整份状态（`Y.encodeStateAsUpdate`），文件存原始字节；`content` 是可读表示的 JSON，对比和预览不用再解 Yjs |
| `change_proposals` | `base_state`、`draft_state`、`hunks`、`status`、`merge_result` | 一行一份提案：提出时正文的状态、agent 写完的草稿、两者之间的改动块和每块的决定 |
| `versioning_settings` | `agent_direct_write`、`github_repo`、`github_branch`、`github_token` | 每个项目一行；没有行时用默认值：agent 走提案、不关联仓库（`apps/server/src/modules/versioning/settings.ts`） |

`versions` 上有索引 `(project_id, target_kind, target_id, created_at)`，列表按时间倒序直接走索引。列表接口只取元信息，不带 `state` / `blob` / `content`（`listVersions`，`apps/server/src/modules/versioning/service.ts`）。

### 版本从哪来

`kind` 字段记录来源（`packages/shared/src/versioning.ts`）：

| `kind` | 界面标签 | 何时产生 |
| --- | --- | --- |
| `manual` | 手动保存 | 成员点「存为版本」，可写最多 200 字的说明（`VersionCreateInput`） |
| `auto` | 自动快照 | 编辑事件触发，按对象节流，见下节 |
| `pre_restore` / `restore` | 回滚前备份 / 回滚 | 回滚时前后各存一版 |
| `pre_merge` / `merge` | 合入前备份 / 合入提案 | 合入提案时前后各存一版 |

### 可读表示

`content` 是 `VersionContent`，按对象类型选对比粒度（`ydocContent`，`apps/server/src/modules/versioning/content.ts`）：

| 对象 | `format` | 对比单位 |
| --- | --- | --- |
| 富文本、幻灯片 | `text`，`unit: block`，Markdown | 段落（顶层块） |
| LaTeX | `text`，`unit: line`，latex | 行 |
| 表格 | `sheet` | 每张工作表的非空单元格（A1 → 原始输入，公式保留 `=`） |
| Notebook | `notebook` | 单元格（按单元格 id 配对） |
| 文本类文件 | `text`，`unit: line` | 行；超过 1 MB 不展开对比（`MAX_TEXT_DIFF_BYTES`） |
| 其他文件 | `binary` | 只记大小与 MIME |

文件版本最多存 5 MB 原始字节（`MAX_FILE_VERSION_BYTES`，同上），更大的文件只记元数据，界面上这种版本不能回滚，接口返回“这个版本只记录了大小，没有保存内容，不能回滚”（`restoreVersion`，`apps/server/src/modules/versioning/service.ts`）。

读“当前内容”时，对象如果正被人在线编辑，取 Hocuspocus 内存里的最新 Y.Doc；否则读库（`currentYState`，`apps/server/src/modules/versioning/content.ts`）。所以版本和提案看到的永远是包括未落库输入在内的最新正文。

## 自动快照

版本模块启动时订阅事件总线（`startAutoSnapshots`，`apps/server/src/modules/versioning/service.ts`），只关心 `document.*`、`notebook.*`、`file.*` 的 created / updated 事件：

```ts
onEvent(ev):
  key = kind:id
  if inflight.has(key): return            // 同一对象正在存，丢掉这次触发
  autoSnapshot(key):
    if kind != 'file':
      last = 内存里记的上次自动快照时间
      if last 存在 且 now - last < 5 分钟: return
      if last 不存在:                      // 进程刚重启
        latest = 库里该对象最新一版
        if now - latest.createdAt < 5 分钟: 记下它的时间; return
    记下 now
    if 对象已删除或已归档: return
    saveVersion(kind='auto', reuseIfSame=true)
```

要点：

- **节流 5 分钟**（`autoIntervalMs = 5 * 60_000`）。连续编辑一小时大约留 12 个自动版本，而不是每次防抖落库都存一版（正文防抖 2 秒、连续编辑最长 10 秒就落一次库，`apps/server/src/realtime/collab.ts`，见 [持久化](/engineering/collab#持久化)）。
- **重启不丢节流状态**：内存表为空时用库里最新一版的时间兜底，避免每次部署后所有被编辑的对象都立刻多出一版。
- **内容没变不存**：`reuseIfSame` 时比较可读表示的 SHA-1（`hashOf`，`apps/server/src/modules/versioning/content.ts`），与最新一版相同就直接返回那一版。只改了格式、可读表示不变的编辑因此不会产生新版本。
- **文件不节流**：项目文件每写一次就是一个完整的新内容，每次都存（仍按哈希去重）。

同一毫秒内连存两版（回滚前备份 → 回滚）时，`createdAt` 被强制递增 1 毫秒，保证列表顺序和创建顺序一致（`nextVersionTime`）。

## 回滚

回滚不删除任何版本，而是“往前追加”（`restoreVersion`，`apps/server/src/modules/versioning/service.ts`）：

:::steps
1. **检查**：对象已归档时拒绝（“文档已归档，恢复后才能回滚”）；目标版本没存内容时拒绝。
2. **备份当前**：存一版 `pre_restore`，说明形如“回滚到 11月24日 15:30「投稿前定稿」之前的内容”；与最新版相同就复用。
3. **写回**：用目标版本的 Yjs 状态整体替换在线对象的内容（`writeBackState` → `withLiveDocument`），在线编辑者实时看到；文件则直接覆盖磁盘。
4. **记结果**：再存一版 `restore`。
:::

所以“回滚”本身也可以被回滚：在列表里找到那条「回滚前备份」再回滚一次即可。写回走的是 CRDT 的一次普通事务，不会让正在输入的人掉线或丢字，只是他们看到内容被整体换掉。

## 改动提案

### 什么时候生成提案

agent 每次调用 `edit_document` / `edit_notebook`，版本模块包装过的写入端口先判断要不要转成提案（`shouldPropose`，`apps/server/src/modules/versioning/proposals.ts`）。全部满足才走提案：

| 条件 | 不满足时 |
| --- | --- |
| 写入者是 agent | 成员自己的编辑直接进正文 |
| 对象不是项目文件 | 文件直接写 |
| 类型支持提案：富文本、LaTeX、表格、Notebook | 幻灯片不支持，直接写（`proposalFormat`，`apps/server/src/modules/versioning/merge.ts`） |
| 对象不是这个 agent 自己新建的 | agent 自己起草的新文档直接写，不用审自己的草稿 |
| 项目没开「允许 agent 直接写入」 | 开了就直接写；默认关（`agent_direct_write` 默认 `false`） |

在判断之前，还要按 agent 代表的人检查文档权限：没有访问权返回“文档不存在，或你没有访问权限”，只有阅读或评论权限返回“只有阅读或评论权限，不能修改这篇文档”（`agentDocumentEdit`，`apps/server/src/modules/versioning/index.ts`）。提案也是一种写入，不能借它绕过个人空间的权限。认领检查同样照常进行，见 [认领与冲突预警](/engineering/claims)。

### 叠加到同一份提案

同一个 agent 线程对同一个对象的多次修改，叠加进同一份开放的提案，而不是每次开一份（`proposeEdit`）：

```ts
existing = 找 status='open' 且 同项目、同对象、同作者 的最新提案
   // 同作者：有线程时按 thread_id + 作者是 agent；没有线程时按 agent id
baseState  = existing?.baseState ?? 正文当前状态      // base 固定在第一次提出时
draft      = Y.Doc(existing?.draftState ?? baseState)
draft.transact(() => 本次编辑(draft))                  // 编辑抛错则什么都不存
hunks      = computeHunks(base, draft, existing?.hunks) // 保留已做的决定
explanation = 旧说明 + 本次说明，截到 4000 字
```

`base` 固定在第一次提出的那一刻，后续修改只改草稿。因此提案始终表示“相对 agent 开始改时的正文，它想改成什么”；正文在此期间被别人改了什么，由合入时的三方比较处理。

工具返回给 agent 的提示会明确说明正文没变：“这次修改已存为一份新的改动提案（…，共 N 处改动），正文暂未改变……读文档 / notebook 读到的是正文当前内容，不含提案里的改动”（`proposalNotice`）。这一句很重要：否则 agent 读回正文发现没变，会以为写入失败而反复重写。

提案创建或更新时发 `proposal.created` / `proposal.updated` 事件，payload 带算好的冲突列表，文档顶部的提醒条（「有 N 处改动待确认」）和右栏实时刷新。

### 改动块怎么切

`computeHunks`（`apps/server/src/modules/versioning/proposals.ts`）按对象类型切：

| 类型 | 序列 | 一块是什么 |
| --- | --- | --- |
| 富文本 | 非空顶层块，每块转成一段 Markdown | 相邻的增删段落合成一块 |
| LaTeX | 源码按 `\n` 切行 | 相邻的增删行合成一块 |
| 表格 | 按工作表名配对、逐单元格比较 | 一个值不同的单元格 |
| Notebook | 按单元格 id 配对 | 一个新增 / 删除 / 修改的单元格（类型变化也算修改） |

文本类的 diff 在 `packages/shared/src/versioning.ts`，前后端共用（服务端切块，前端画版本对比）：

```ts
diffSeq(a, b):
  剥掉公共前缀和公共后缀
  if 中间部分 (n+1)*(m+1) <= 4_000_000:  LCS 动态规划（Uint32Array 表）
  else:                                   退化为“整段删 + 整段加”
seqHunks(a, b):
  连续的 del/add 合成一块 { old[], new[], at, atNew, before, after }
  before / after 各带 1 段相邻未改动的上下文
```

LCS 表格子上限 400 万（`MAX_CELLS`）大约对应两边各 2000 段 / 行的中间差异区。先剥前后缀是关键：agent 通常只改几段，剥完后中间区很小，几乎不会触到上限。

**改动块 id 是内容哈希。** id = FNV-1a 32 位哈希（`shortHash`）作用在 `[before, old, new]`（单元格是 `[sheet, ref, old, new]`）上，同一份提案内重复的加 `-1`、`-2` 后缀。agent 在同一提案上继续改时会重算全部改动块，内容没变的块 id 不变，成员已经做的「接受 / 拒绝」就能保留；被 agent 改过的块 id 变化，回到待定，需要重新看。

### 逐块决定

`PATCH P/proposals/:id/decisions`，body 为 `{ decisions: { hunkId: 'accepted' | 'rejected' | 'pending' } }`，只改传了的（`setDecisions`）。传了不存在的 id 返回“没有这些改动：…，请刷新后重试”——通常是 agent 刚刚又改了提案，id 已经变了。

决定、合入、关闭对同一份提案串行执行：进程内按提案 id 排队（`withLock`，`apps/server/src/modules/versioning/proposals.ts`），避免两个人同时点「合入」导致合入两次。已合入或已关闭的提案再操作返回“这份提案已经合入或关闭了”。

## 三方合入

三方指：**base**（提出时的正文）、**draft**（agent 的草稿）、**current**（正文现在的样子）。改动块描述的是 base → draft；合入要做的是把选中的改动块“搬”到 current 上（`apps/server/src/modules/versioning/merge.ts`）。

### 文本：段落与行

先对 base 和 current 做一次 `diffSeq`，得到映射 `map[i]`：base 第 i 段在 current 里的下标；被人改过或删掉的段为 -1。然后逐块定位：

```ts
placeSeqHunk(h):
  if h.old 非空:                                   // 替换或删除
    if map[h.at .. h.at+len-1] 在 current 里连续存在:
        → 替换 current[first, first+len)
    elif h.old 在 current 里原样出现且只出现一次:
        → 替换那一处                                // 位置移动了但内容没变
    elif h.new 在 current 里原样出现且只出现一次:
        → already（别人已经手动改成一样的了）
    else → 冲突
  else:                                            // 纯插入
    插在 base 前一段（h.at-1）在 current 里的位置之后；
    前一段被改了就插在后一段（h.at）之前；
    两边都找不到 → 冲突
    该位置已经是 h.new → already
两块落到 current 的重叠区间 → 后一块算冲突
```

这个规则的含义：**只要 agent 要改的那几段，在正文里还是原样，就能合入**；别人改的是其他段落不影响。agent 要改的段落被人改过了，就判冲突，这一块不动，而不是猜一个合并结果。对科研文稿而言，宁可让人看一眼，也不能静默合出一段两边都没写过的话。

应用时按 `start` 从后往前改，前面的位置不变。LaTeX 拼回整篇后用“公共前后缀之外替换”写入 `Y.Text`，只产生最小的一段 CRDT 操作；富文本把 `new` 的 Markdown 转成 ProseMirror 节点再插入 `XmlFragment`，脚注定义沿用正文现有的（`applyMerge`）。

### 表格与 Notebook

单元格类的判定更直接（`cellState`、`nbState`）：

| 改动 | current 状态 | 结果 |
| --- | --- | --- |
| 单元格 old → new | 等于 new | already |
| | 等于 old | 合入 |
| | 其他 | 冲突 |
| Notebook 新增 | 同 id 单元格不存在 | 插在 `afterCellId` 之后（找不到就放末尾） |
| | 已存在且内容相同 | already；不同则冲突 |
| Notebook 删除 | 已不存在 | already |
| | 内容仍是 old | 删除；否则冲突 |
| Notebook 修改 | 等于 new / old / 其他 | already / 合入 / 冲突（单元格不存在也算冲突） |

Notebook 先处理删除和修改、再处理新增，新增按草稿顺序插入；合完如果一个单元格都不剩，补一个空代码单元格。表格判定会就地迁移旧的单表结构，所以计划阶段在 current 的副本上算。

### 合入流程

`POST P/proposals/:id/merge`，body `{ acceptPending, skipConflicts }`（`mergeLocked`，`apps/server/src/modules/versioning/proposals.ts`）：

:::steps
1. **选块**：已接受的块；`acceptPending=true` 时连同待定的一起（界面「全部接受并合入」）。其余记为未采纳。
2. **试算**：在 current 的副本上 `planMerge`。有冲突且没选跳过，返回 409，提示“有 N 处改动和正文里别人的修改冲突。可以拒绝这几处，或选择跳过冲突后合入其余部分”，**什么都不写**。
3. **备份**：存一版 `pre_merge`（“合入「…」之前”，内容没变就复用）。
4. **写入**：在 `withLiveDocument` 里一次 Yjs 事务执行 `applyMerge`。在线编辑者实时看到，与他们同一时刻的输入由 CRDT 合并。
5. **记结果**：存一版 `merge`，说明“合入「…」：接受 X 处，未采纳 Y 处”；提案改为 `merged`，`merge_result` 记 `applied / rejected / conflicted` 三组 id。
:::

试算和真正写入之间正文可能又被改了，所以 `applyMerge` 会重新定位一遍，此时新出现的冲突块被跳过并记入 `conflicted`，不会写坏正文。文档已归档时合入被拒（“文档已归档，恢复后才能合入”）。

不想要整份提案就「关闭提案」（`POST …/close`），状态变 `closed`，正文不变，提案仍可查看。

### 冲突在界面上的样子

打开提案详情时服务端按正文当前内容现算冲突（`getProposal` → `toDto({ conflicts: true })`），冲突块标「冲突」，顶部提示「有改动和正文冲突」。处理方式二选一：拒绝冲突的那几块后「合入已接受的」，或点「跳过冲突并合入」。合入后提示「已合入 N 处改动，因冲突跳过 M 处」。

## 权限

版本和提案的权限跟着它的对象走（`guardTarget`，`apps/server/src/modules/versioning/index.ts`）：

| 操作 | 文档 | Notebook / 文件 |
| --- | --- | --- |
| 看版本列表、版本内容、提案 | 文档 `view` 权限 | 项目 `view` |
| 存版本、回滚、决定、合入、关闭提案 | 文档 `edit` 权限 | 项目 `write`（访客不行） |
| 改「版本与提案」设置、测试仓库连接 | 项目 `manage`（负责人 / 导师，`apps/server/src/modules/auth/guard.ts`） | 同左 |

项目级的提案列表会过滤掉当前用户看不到的个人空间文档的提案（`visibleProposals`）。角色体系见 [角色与权限](/engineering/permissions)。

## GitHub：只开 PR

代码类课题可以在 设置 →「版本与提案」→「代码仓库」里关联一个 GitHub 仓库（`owner/name`）、目标分支（默认 `main`）和访问令牌。令牌只写不读，接口只返回“有没有设置”（`githubTokenSet`，`packages/shared/src/versioning.ts`）。「测试连接」会报告仓库是否私有、默认分支，以及令牌有没有写权限（`testGithub`，`apps/server/src/modules/versioning/github.ts`）。

agent 有两个工具（`apps/server/src/agents/tools/github.ts`）：

| 工具 | 能做什么 | 上限 |
| --- | --- | --- |
| `github_read_file` | 读一个文件或列目录，默认读设置里的分支 | 返回正文截到 60000 字符；接口读不了超过 1 MB 的文件 |
| `github_open_pr` | 把一组整文件改动提交到**新分支**，对目标分支开 PR | 一次最多 30 个文件、每个 ≤1 MB（`GITHUB_MAX_FILES`、`GITHUB_MAX_FILE_BYTES`） |

开 PR 用 Git Data API：取目标分支头 → 逐文件建 blob → 基于原树建新树 → 建提交 → 建分支 ref → 开 PR。分支名被占用时加 `-2`…`-6` 后缀重试，仍失败就报错（`openGithubPullRequest`）。每次请求超时 20 秒。

刻意不做的事：不合并 PR、不推送到已有分支、不做行级补丁、不把仓库内容同步成项目文件、不跑 CI。合并、review 和冲突处理都留在 GitHub 上由人完成——这与文档里“agent 提案、人来合入”是同一个原则。

## 常见问题

**agent 说改好了，正文没变。** 修改在改动提案里。文档顶部会出现「有 N 处改动待确认」，点「查看改动」逐块处理。想让 agent 直接写，由负责人在 设置 →「版本与提案」里打开「允许 agent 直接写入」。

**合入时提示有冲突。** agent 提出之后，有人改了它要改的那几段。拒绝冲突块或「跳过冲突并合入」，然后让 agent 基于新正文再改一次。

**我已经接受的改动又变回待定了。** agent 在同一份提案上又改了那一块，块的内容变了，id 也变了，需要重新确认。没被改动的块会保留你的决定。

**回滚后想撤回。** 列表里找到刚生成的「回滚前备份」，对它再回滚一次。

**提示“项目还没有关联 GitHub 仓库”。** 负责人在 设置 →「版本与提案」里填写仓库和访问令牌；令牌没有写权限时「测试连接」会提示 agent 开不了 PR。
