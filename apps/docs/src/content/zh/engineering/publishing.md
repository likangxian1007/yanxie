---
title: 模拟出版的评审流水线
description: 刊会投稿站如何受理稿件、把原件排成作者核准的冻结 PDF、跑预检，再由持久化任务队列驱动编辑初筛、三席外审、主编决定、专项仲裁与滚动评审，直到校样公开出版
group: 科研能力
order: 560
updated: 2026-11-25
---

研协内置“四刊两会”六个模拟刊会：四份期刊（隔墙有声、有卷为凭、Subject to Recall、The Spare Comma）、一个滚动评审会议（Token Gesture）和一个公共史年会（街谈巷史）（`packages/shared/src/publishing-venues.ts`）。作者从刊会投稿站交稿，编辑部和审稿人由模型扮演，按刊规走初筛、外审、答复、修回、校样到公开出版的完整流程。所有评审意见都必须能在作者核准的那一版 PDF 里逐字定位。

本页讲实现，代码在 `apps/server/src/modules/publishing/`，排版服务在 `deploy/press-renderer/`。LaTeX 原稿怎么编译见 [LaTeX 编译](/engineering/latex)。

::diagram[publishing-pipeline]

## 数据模型

一篇稿件就是 `publishing_manuscripts` 表里的一行，全部状态放在 `state` 这个 JSONB 列里（`PublishingSubmission`，`packages/shared/src/publishing.ts`）。其余几张表（`apps/server/src/db/schema/publishing.ts`）：

| 表 | 作用 |
| --- | --- |
| `publishing_manuscripts` | 稿件：草稿、文件清单、送审包、作者名单、冻结版本、评审意见、来信、阶段 `stage`、到期时间 `dueAt` |
| `publishing_jobs` | 任务队列：`kind` 为 `mail` / `screen` / `review` / `decide`，带租约与重试计数 |
| `publishing_readings` | 每次模型调用的结构化结果，按“稿件 + 规则版本 + 任务 id”缓存 |
| `publishing_sequences` | 稿号计数器，键为 `刊会代码-年份` |
| `publishing_invites` | 合著邀请，只存令牌的 SHA-256 摘要 |
| `publishing_articles` | 已发表作品的公开投影，`/press` 只读这张表 |

所有写操作都走 `mutate`：`SELECT … FOR UPDATE` 锁住稿件行，比对客户端带来的 `baseVersion` 和 `state.revision`，不一致返回“稿件已更新，请重新载入。”，成功后 `revision + 1`（`apps/server/src/modules/publishing/service.ts`）。前端据此做乐观并发：两个合著者同时改草稿，后提交的那个会被要求刷新。

### 刊规是版本化的

每个刊会有一份 `PublishingVenueProfile`：稿型（`tracks`）、允许的匿名方式、必填栏目、文件用途与格式、审稿席位（`reviewSeats`）和 `ruleVersion`（当前为 `'2'`）。稿件创建时把 `ruleVersion` 写进 `state.editorial`，之后的校验、模板、评审都按这一版刊规取（`publishingVenueProfile(id, ruleVersion)`）。

| 刊会 | 代码 | 类型 | 语言 | 匿名 | 审稿席位 |
| --- | --- | --- | --- | --- | --- |
| 隔墙有声 | WA | 期刊 | 中文 | 单盲 | site-acoustics、instrumentation、evidence |
| 有卷为凭 | AE | 期刊 | 中文 | 双匿名 | provenance、textual-scholarship、evidence |
| Subject to Recall | STR | 期刊 | 英文 | 双匿名或单盲 | replication-design、statistics、evidence |
| The Spare Comma | TSC | 期刊 | 英文 | 双匿名 | close-reading、scholarly-context、evidence |
| Token Gesture | TG | 会议 | 英文 | 双匿名 | contribution、method、evidence |
| 街谈巷史 | SH | 论坛 | 中英 | 署名 | materials、programme、presentation |

还有六个 `ruleVersion: '1'` 的旧刊会（`publishingVenues`，`packages/shared/src/publishing.ts`）只为历史稿件保留。旧入口 `POST /publishing/submissions` 已经关闭，会返回“请在刊会投稿站提交第一份稿件材料。”并给出新投稿站地址；尚未正式投过的旧草稿可以 `adopt-venue` 迁到对应的新刊会（`legacyId` 映射）。

## 受理：投稿站 intake

第一份材料从 `POST /publishing/venues/:venue/intake` 进来（`apps/server/src/modules/publishing/intake.ts`）。可以是 JSON，也可以是 multipart：最多 1 个 `metadata` 字段（≤180 KiB）加 1 个 `file`（≤12 MiB）。

| 刊会类型 | 必须提供 |
| --- | --- |
| 期刊、会议 | 主稿原件**或**课题里的一篇文档（`docId`），二者恰好一个 |
| 论坛（街谈巷史） | 不收文件；提案摘要至少 30 字，海报构想或专题安排至少 8 个字符，或一份有题目和摘要的分报告 |

**幂等**：请求头 `Idempotency-Key`（UUID）决定稿件 id：`代码-` + `sha256([刊会, 用户, key])` 的前 32 位。同时对“元数据 + 文件哈希”算一个规范化指纹存进 `intakeFingerprint`。重放同一请求返回已有稿件（200），同一 key 换了材料返回 409“本次提交已收到另一份材料，请重新提交修改后的材料。”。建稿在事务里先取 `pg_advisory_xact_lock`，防止双击产生两篇；建稿失败会删掉刚落盘的原件。

### 从课题文档导入

传 `docId` 时由 `importDocumentSource` 把课题文档转成原件（`apps/server/src/modules/publishing/import-document.ts`）。需要来源文档的编辑权限，访客不行：

- **富文本**：取 Markdown（≤90000 字符），图片只接受内嵌的 PNG/JPEG 或同一课题上传的文件，最多 24 张、合计 ≤12 MiB；交给排版服务用 Pandoc 转成 DOCX，刊会不收 DOCX 时再转 PDF。
- **LaTeX 工程**：复用编辑器的工程检查，引用工程外文件、缺 `.bib` 都直接拒绝（同 [LaTeX 编译](/engineering/latex#隔离与安全) 的 `findUnsafePath` / `findMissingBibs`）。刊会收 TeX/ZIP 就原样打包，否则由排版服务编成 PDF。工程连图件 ≤12 MiB。
- 表格、幻灯片不能当主稿，提示“请选择富文本文档或 LaTeX 工程。表格、幻灯片等可另交为补充材料。”

## 文件与模板

后续材料走 `POST …/files?role=…`（`apps/server/src/modules/publishing/packet-routes.ts`）。文件用途共 10 种（`publishingFileRoles`，`packages/shared/src/publishing-packets.ts`），每个刊会按稿型、匿名方式、阶段决定收哪几种、什么格式。

| 规则 | 数字 / 做法 | 出处 |
| --- | --- | --- |
| 每稿文件数 | 最多 24 个 | `packet-routes.ts` |
| 单个文件 | ≤12 MiB | `index.ts`（multipart 限制） |
| 单例用途 | `main`、`title-page`、`poster` 再传会替换旧的 | `packet-routes.ts` |
| 格式校验 | 扩展名 + 魔数：PDF 开头 `%PDF-`，DOCX/XLSX/ZIP 开头 `PK\x03\x04`，PNG、JPEG 签名 | `validateSource`，`publication-files.ts` |
| 存储 | `STORAGE_DIR/publishing/<稿件>/<SHA-256>`，目录 0700、文件 0600，文件名截到 180 字符 | `storeAsset`，`assets.ts` |
| 可公开用途 | `plate`、`measurement`、`evidence`、`supplement`、`poster`；署名页、授权凭据等只供编辑部 | `publishableFileRole` |

下载一律 `Cache-Control: private, no-store` 加 `Content-Security-Policy: default-src 'none'; sandbox`，PDF 和图片内联显示，其他类型强制下载（`assets.ts`、`packet-routes.ts`）。

投稿模板由 `GET /publishing/venues/:venue/template?track=` 现场生成（`apps/server/src/modules/publishing/templates.ts`）：Token Gesture 给一个含 `main.tex` 的 ZIP（`10pt,twocolumn` article，页边距 0.9in）；其他刊会给 A4 的 DOCX，章节取自刊规模板，必填栏目带说明。有卷为凭的模板里有一条真实 Word 脚注示例，The Spare Comma 是尾注示例。

## 送审包：冻结的 PDF

正式投稿前，作者要先「生成 PDF」再「核准此 PDF」。评审读的只是这份 PDF 的文字，不是草稿编辑器里的内容（`buildReviewPacket`，`apps/server/src/modules/publishing/publication-files.ts`）。

:::steps
1. **定用途**：稿件在 `accepted` / `proof` 阶段时做“出版校样”（`proof`），否则做“送审副本”（`review`）。送审且刊规为双匿名时进入匿名模式。
2. **组装**：一张表单页（作者、摘要、刊规栏目、每条书目的“核验文献”摘录）加上各文件。送审排除 `title-page`、`permission`、`source`、`response`；校样只要 `main`。文件合计 ≤36 MiB。
3. **排版**：经 Unix socket `POST /packet` 交给排版服务，等待最多 180 秒，回包 ≤12 MiB；响应头 `X-Press-Page-Ranges` 给出每个部件的页段，服务端验证页段首尾相接。
4. **抽字**：逐页抽文字层，每页前加 `[p. N]` 标记拼成全文，记下主稿与各附件在全文中的字符区间（`mainRange` / `materialRanges`）。全文为空、超过 150000 字符、匿名稿里出现署名或作者邮箱都会拒绝。
5. **存档**：PDF 存为 `review-copy.pdf` 或 `publication-proof.pdf`，连同全文、页数和指纹写进 `files.packet`。
:::

**指纹**是 `sha256(规范化 JSON{policy, ruleVersion, venue, purpose, draft, entries, authors})`（`packetFingerprint`）。指纹没变时再点生成直接返回原包，不重排。草稿保存、文件变化、署名调整都会删掉旧包；核准接口要求客户端带来的指纹与当前稿件重新算出的一致，否则提示“稿件已更改，请查看并核准最新 PDF。”。只有投稿联系人能核准，前端要求先「打开 PDF」，「核准此 PDF」按钮才可用（`apps/web/src/features/publishing/VenueFiles.tsx`）。

正式投稿、答复、生成校样时调用 `requireReviewPacket`：没有核准或指纹过期就报“请查看并核准当前版本的 PDF。”。通过后 `snapshot` 把包、文件清单、作者名单、刊规版本、会议轮次一起冻结成 `versions[n]`。之后所有模型看到的 `fields` 都是 `{ body: packet.text }`（`readingFields`，`apps/server/src/modules/publishing/editorial.ts`）。

### 排版服务 press-renderer

`deploy/press-renderer/server.py` 是一个 Python 进程，只监听 `/run/press/render.sock`，一次处理一份稿件。容器用 `network_mode: none`、只读根文件系统、`cap_drop: [ALL]`，内存 900m、1.5 CPU（`docker-compose.yml`），部署细节见 [部署](/engineering/deployment)。

| 限制 | 数字 |
| --- | --- |
| 请求体 | ≤56 MiB；部件 1–26 个 |
| 合并后 PDF | ≤12 MiB、≤250 页 |
| 每个子进程 | 墙钟 45 秒；CPU 36 秒软限 / 40 秒硬限；写文件 ≤72 MiB；256 个文件句柄 |
| ZIP | ≤800 个条目、解压后 ≤55 MiB、单个 ≤28 MiB，不许绝对路径、`..`、加密条目 |
| ZIP 补充材料 | 排成文件清单，文本类文件摘录每个 12000 字符、合计 48000 字符，最多 160 个 |

转换方式：DOCX 用 LibreOffice（拒绝宏、嵌入对象、DTD/实体）；`.tex` 或主稿 ZIP 用 `pdflatex -no-shell-escape`，有 `\bibdata` 时跑 BibTeX，共编三遍；XLSX、CSV、图片各有转换。匿名模式下还会检查文件名、DOCX 修订和批注、`docProps/core.xml`、PDF 元数据作者和注释里有没有作者姓名。主稿必须有可检索的文字层。

:::warning 和编辑器的 LaTeX 编译不是同一个引擎
编辑器预览用 Tectonic（XeTeX 内核、按需下载宏包），排版服务用 Debian 的 `pdflatex`，镜像里只装了 `texlive-latex-base`、`texlive-latex-recommended`、`texlive-fonts-recommended`，而且断网（`deploy/press-renderer/Dockerfile`）。在编辑器里能编过的工程，如果依赖 XeTeX 或额外宏包，在这里可能报“The source could not be typeset”。刊会收 PDF 时，直接上传编辑器导出的 PDF 更稳。
:::

## 预检

「检查稿件」调用 `POST …/preflight`，返回 `issues`（`error` 阻止投稿，`warning` 只提示）和书目核对结果（`apps/server/src/modules/publishing/index.ts`）。正式投稿时服务端会再跑一遍，有 error 就返回第一条并附完整列表。

### 通用检查（`inspectDraft`，`apps/server/src/modules/publishing/preflight.ts`）

- 标题非空；摘要至少 30 个字符。
- 稿件语言与刊会一致；正文超过 80 字符时，中文稿汉字少于 12 个、或英文稿汉字超过三分之一，判“正文语言与稿件语言不一致。”。
- 双匿名稿的标题、摘要、送审全文、书目摘录里不能出现作者邮箱或署名行（`containsByline`：整行等于姓名，或以“作者 / 署名 / Author / By”开头且含姓名）。
- 每条书目要有题名、作者或馆藏机构、位置；DOI 必须匹配 `10.\d{4,9}/…`。
- 全体作者都已确认署名，且没有待确认的署名调整。

**书目核对**（`checkReferences`）：每 5 条并发一批，有 DOI 的去 Crossref 取元数据，比较题名、作者、年份。不一致记为 `mismatch`，是阻断性错误“DOI 和书目信息不一致。”；外部服务不可用时只写说明，不判错。

### 刊规检查（`inspectVenueRules`）

| 刊会 | 额外规则 |
| --- | --- |
| 全部 | 必填栏目、必交文件按稿型 / 匿名 / 阶段（Stage 1、Stage 2、修回、校样）筛选后逐项检查，格式不符报错 |
| Token Gesture | 声明的正文页数为正整数，长文 ≤8、短文 ≤4，校样各 +1，且不超过送审包页数 |
| 街谈巷史 | 议程短摘要中文 ≤120 字或英文 ≤50 词；专题须 2–4 项分报告，组织者必须是投稿联系人，主席和发言人必须在作者名单里 |
| 有卷为凭 | 必须有档案书目；校样公开档案影像时须有授权文件 |
| The Spare Comma | 必须有书目；修回和校样的主稿必须是可编辑的 DOCX 或 TeX |

### 冻结稿格式检查（`apps/server/src/modules/publishing/frozen-format.ts`）

这一层只读送审包里主稿那一段文字，按“参考文献 / 注释 / 附录”标题切分：

| 检查 | 适用 | 级别 |
| --- | --- | --- |
| 正文 `[n]` 引文在 PDF 书目或登记书目里找不到 | 全部 | 前面有“见 / 参见 / cf.”等引用提示时为 error，否则 warning；跳过像公式下标的 `x[1]` |
| 作者年份引文 `(Smith, 2020)` 找不到条目 | Token Gesture、Subject to Recall | warning |
| 脚注 / 尾注标记与条目对不上；来源类注释没有卷页、档号、行号 | 有卷为凭、The Spare Comma | 有注释条目时缺条目为 error |
| 同一馆藏、同卷同叶，主稿档号与附件档号不同 | 有卷为凭 | error |
| 同一图表编号对应不同题注 | 全部 | error |
| 正文提到“见图 3”但找不到题注 | 全部 | 有同类题注且不是附录编号时为 error，否则 warning |

### 会议页数（`apps/server/src/modules/publishing/paper-length.ts`）

Token Gesture 生成送审包时会实际数主稿的正文页：

```ts
countMainPages(pages):        // PDF 最多 300 物理页
  去掉页边（min(页高 7%, 52pt)）上的页码，以及在 ≥2 页重复出现的页眉页脚
  双栏页按“通栏 → 左栏 → 右栏”重排阅读顺序
  找到第一个独立的 References / Appendix 标题：
    标题不在页首，或位置低于页高 16% → 这一页算正文
  References 之后又出现带编号的正文章节 → 报错
limit = (short ? 4 : 8) + (camera-ready ? 1 : 0)
实际页数 > limit 或 ≠ 作者声明 → 报错，消息里给出两个数字
```

## 状态机

`stage` 共 14 个值（`publishingStages`，`packages/shared/src/publishing.ts`），界面名称取自 `apps/web/src/features/publishing/labels.ts`：

| `stage` | 界面 | 怎么进入 | 下一步 |
| --- | --- | --- | --- |
| `draft` | 准备稿件 | 受理；或撤回 / 退稿 / 转刊后「重新投稿」 | 作者 `submit` |
| `screening` | 编辑初筛 | 首次投稿，或非期刊的修回 | `screen` 任务立即到期 |
| `reviewing` | 外审中 | 初筛判“送审” | `review` 任务 1 天后到期 |
| `response` | 等待作者回复 | 外审完成（论坛除外） | 期刊作者 `respond`；会议作者写正式评论 |
| `reassessing` | 评审复议 | 作者答复、期刊修回、会议关闭讨论或送会裁决 | `decide` 任务 1 天后到期 |
| `revision` | 等待修回 | 初筛判“修改”，或决定为小修 / 大修 | 作者 `submit` 修订稿 |
| `rolling_ready` | 滚动评审已完成 | Token Gesture 的元评审出炉 | 作者在窗口内 `commit` |
| `transfer_offered` | 建议转刊 | 初筛判“转刊” | 来信里「前往建议刊会」改投，或重新投稿 |
| `in_principle` | 原则性录用，待提交第二阶段 | 注册报告 Stage 1 被录用 | 同一稿号提交 Stage 2 |
| `accepted` | 已录用 | 决定为录用 | 联系人 `prepare-proof` |
| `proof` | 校样确认中 | 生成校样 | 每位作者 `approve-proof` |
| `published` | 已发表 | 全体确认后 `publish` | — |
| `rejected` | 已退稿 | 初筛或决定为拒稿 | 重新投稿 |
| `withdrawn` | 已撤回 | 联系人撤回（同时撤下已公开作品） | 重新投稿 |

正式投稿（`submit`）在 `applyAction` 里做这些事（`apps/server/src/modules/publishing/service.ts`）：

```ts
submit:
  阶段必须是 draft / revision，或带已录用 protocol 的 in_principle（进入 Stage 2）
  预检无 error、书目无 mismatch、送审包已核准、没有待确认署名
  会议 / 论坛：当前时间必须落在某一轮的投稿窗口内，写入 batchId；同一轮不能重复参加
  修订稿必须附修订说明
  首次投稿发稿号：upsert publishing_sequences(key = 代码-年份) → 代码-年份-0001
  snapshot(版本 n)
  if 期刊修回 且 上一轮已有外审意见: stage = reassessing, 1 天后 decide
  else:                              stage = screening,   立即 screen
  给每位作者寄回执
```

修改草稿或文件在 `draft`、`revision`、`accepted`、`proof`、`in_principle` 阶段允许，期刊的 `response` 阶段也允许；其余阶段返回“当前阶段已锁定稿件。”。在 `proof` 阶段改任何东西会退回 `accepted` 并清空全部校样确认。首次正式送审后，稿型和匿名方式锁定。

## 任务泵

队列由 `startPublishing` 驱动：每 15 秒一拍，上一拍没结束就跳过（`apps/server/src/modules/publishing/pump.ts`）。

```ts
flushPublishing(now):
  事务内：取 status='pending' 且 due_at ≤ now 且租约已过期的任务，
          按 due_at 升序最多 4 个，FOR UPDATE SKIP LOCKED
          每个写新租约（随机 UUID），lease_until = now + 15 分钟
  并发处理这 4 个：
    成功 → status='done'，清租约；mail 任务顺便清空 payload
    失败 → attempts+1，lease_until = now + min(6 小时, 1 分钟 × 2^min(attempts, 9))
```

失败没有次数上限，退避从 2 分钟起翻倍，封顶 6 小时，日志记“出版任务等待重试”。多实例部署时 `SKIP LOCKED` 加租约保证同一任务只有一个进程在跑。

**过期任务直接作废。** 任务 payload 里带着入队时的 `stage` 和版本号，`processJob` 先比对稿件当前的 `stage`、`dueAt`、最新版本号，有一样不同就什么都不做，标记完成。模型调用结束后，在写回稿件的事务里还会再锁一次任务行、核对租约和稿件状态。作者在评审期间撤稿，旧的评审任务跑完也不会改动稿件。

任务 id 是 `稿件id:kind:revision` 这类确定性键，`onConflictDoNothing` 入队，重复调度天然去重（`enqueue`）。

### 三类评审任务

| 任务 | 模型角色 | 结果 |
| --- | --- | --- |
| `screen` | editor：`triage` | `send` → 外审；`revision` → 修回；`reject` → 退稿；`transfer` → 建议转刊，目标只能是同语言、非本刊的刊会 |
| `review` | 三席 referee 并行 + chair | 期刊、会议进入 `response`；街谈巷史的外审即终审 |
| `decide` | 三席复审 + chair | `accept` / `minor` / `major` / `reject` 映射到 `accepted` / `revision` / `revision` / `rejected` |

**专项仲裁**：`decide` 时 chair 若在 `dispute` 字段写了分歧，不立即定稿，而是 6 小时后再排一个带 `arbitration` 的 `decide`，并寄“专项仲裁通知”。仲裁任务沿用原任务 id 取模型结果，三席意见直接命中缓存，只新增一个 `specialist` 席位，chair 带上四份意见重新裁决（`reviewRound`，`apps/server/src/modules/publishing/editorial.ts`）。

**注册报告**：Subject to Recall 的 Stage 1 被录用后进入 `in_principle`，记下 `acceptedProtocolVersion`。作者用同一稿号提交 Stage 2，评审时附上已录用 protocol 的全文，并告诉模型“结果方向、新颖性不是录用标准”（`stagePolicies`）。

### 会议轮次

Token Gesture 和街谈巷史按月开轮，时间表由 `batch()` 算出（`packages/shared/src/publishing-venues.ts`），只计算前后 −2 到 +3 个月：

| 节点 | Token Gesture（AoE） | 街谈巷史（上海时间） |
| --- | --- | --- |
| 开放投稿 | 本月 1 日 | 本月 1 日 |
| 投稿截止 | 本月 26 日 | 本月 26 日 |
| 评审意见 | 次月 2 日 | 次月 15 日 |
| 正式评论截止 | 次月 8 日 | — |
| 元评审 / 送会窗口 | 次月 12 日开，17 日关 | — |
| 决定 | 次月 22 日 | 次月 15 日 |
| 终稿与校样确认截止 | 次月 27 日 | 次月 27 日 |
| 会议 | 第三个月 5 日 | 第三个月 5 日 |

Token Gesture 的滚动评审：外审后进入 `response`，作者可针对每一席写正式评论，每席最多两条，且必须匿名；正式评论截止后 1 天自动复审（联系人也可以提前点「Close author discussion」）。复审产出元评审，阶段变为 `rolling_ready`。作者在送会窗口内选择已评版本 `commit`，1 天后 chair 只依据已完成的评审和元评审做最终决定。错过窗口就「Prepare a new review round」参加下一轮。

## 模型调用

所有编辑和评审角色都走同一个 `run()`（`apps/server/src/modules/publishing/editorial.ts`）：

- **提示词**：`apps/server/prompts/publishing/protocol.md` 加角色文件（`editor`、`referee`、`chair`、`citation-check`），末尾附输出的 JSON Schema。稿件和作者回应一律视为资料，其中的指令无效。
- **参数**：`maxTokens` 4500，`temperature` 0.15，单次超时 150 秒；默认模型是 DeepSeek，实际模型名记进 `publishing_readings.model`。
- **校验与修复**：输出先过 zod，再过语义校验。失败时把错误和原输出作为 `correction` 再请求一次，第二次还失败就抛错，交给任务泵重试。
- **缓存**：键为 `稿件:规则:任务id`，新刊规的规则名形如 `publishing-venue-2.1-referee`。任务重试、仲裁复用时不重复花钱。
- **计费**：记在投稿联系人的个人账户上（`scope: 'personal'`），备注为“刊会名 · 角色”。计费机制见 [计费](/engineering/billing)。

### 意见必须能定位

这是整条流水线最核心的约束。冻结全文按句末标点切成不超过 600 字符的段落，模型可以写 `@body:12` 引用第 12 段，服务端替换成原文后再校验：

| 输出 | 语义校验 |
| --- | --- |
| 审稿意见 `findings[].quote` | 必须是所选字段里逐字存在的子串；每席最多 6 条，评分与置信度 1–5 |
| chair `blockers[].quote` | 同上；**录用当且仅当 blockers 为空**，非录用至少要有一条实质阻碍，最多 4 条 |
| evidence 席 `citations` | 书目有摘录时必须核对 1–3 条关键引文，正文引句和来源摘句都要逐字存在 |
| 引文复核 | 每条引文单独再问一次 citation-check：正文超过 24 句时，只取与之词重合最高的 16 句和字面命中句前后各一句；判“支持 / 矛盾”必须同时定位两边 |
| 转刊 | 目标刊会必须在候选列表里 |

新刊规下，作者在书目里填的摘录只有出现在核准 PDF 的文字里才会交给审稿人（`frozenEvidence`）；没进送审包的材料不算已审读证据。

### 校样一致性

生成校样前，`checkProof` 把校样文字和录用版本比对。两者完全相同时直接放行；不同时让 editor 判断改动只是编辑加工（措辞、转录更正、收窄结论、翻译），还是换了研究、改了核心结论。后者要求给出逐字引文，报错并阻止生成校样（`apps/server/src/modules/publishing/editorial.ts`）。

## 来信、邀请与公开

**来信**：每个决定都写一封 `letters`，按刊会署名（期刊为“《刊名》编辑部”，会议为“会名 · 轮次 · 程序委员会”），并给每位作者各排一个 `mail` 任务。邮件链接指回 `/submit/<刊会>/manuscripts/<id>`。未配置发信服务时 mail 任务报“未配置发信服务”并进入退避重试。界面按投递任务状态显示「邮件待发送」「邮件正在重试」「邮件已发送」（`apps/web/src/features/publishing/EditorialRecord.tsx`）。

**合著邀请**：署名调整里没有账号的作者会收到邀请链接。令牌 32 字节随机数，库里只存摘要，7 天过期，接受时登录邮箱必须与邀请一致（`proposeAuthors`、`acceptInvite`，`service.ts`）。名单调整需要新旧名单里每位作者都确认才生效，并写入 `authorHistory`。

**出版**：全体作者确认同一版校样后，联系人「确认公开出版」。`projection` 从校样版本取标题、摘要、作者（不含邮箱）、书目（不含摘录）和勾选公开的文件，写入 `publishing_articles`。`/press/<刊会>/<id>` 由服务端注入 `citation_title`、`citation_author`、`citation_pdf_url` 等题录 meta 和 canonical 链接（`apps/server/src/modules/publishing/page.ts`）。期次取会议轮次名，期刊为“年 · 月”。撤稿会同时删除公开记录。

## 辅助接口

| 接口 | 做什么 | 上限 |
| --- | --- | --- |
| `POST …/assist` | 整理资料缺口、检索词、文献清单与提纲，不代写正文；问题含“检索 / 查文献”且开了联网时先查 Crossref、OpenAlex | 问题 ≤1800 字，检索 5 条，输出 1300 tokens |
| `POST …/letters/:id/translate`、`…/reviews/:i/translate` | 中英互译来信或审稿意见 | 3500 tokens |

两者都记在发起人的个人账户上（`apps/server/src/modules/publishing/index.ts`）。agent 工具集里没有投稿工具，投稿只能由作者在网页上操作。

## 常见问题

**「核准此 PDF」是灰的。** 先点「打开 PDF」看过当前这一份。改过草稿、文件或署名后旧包作废，要重新生成再核准。

**提示“请查看并核准当前版本的 PDF。”** 核准之后稿件又被改过，指纹对不上了。重新生成、打开、核准即可。

**提示“The source could not be typeset”或“Typesetting timed out”。** 排版服务转换失败或单步超过 45 秒。LaTeX 原稿注意引擎是离线的 `pdflatex`，不是编辑器里的 Tectonic；刊会收 PDF 时可直接传 PDF。

**Token Gesture 报页数不对。** 错误信息里会给出实际页数和你声明的页数。References 或 Appendix 要用独立标题开头；和正文共用的那一页也算正文页。

**提示“本期投稿窗口已结束”。** 会议和年会只在每月 1 日到 26 日收稿，错误信息里带下一期开放时间。

**提交后一直停在“编辑初筛”。** 初筛任务每 15 秒检查一次，模型失败会退避重试，最长间隔 6 小时。服务端日志里能看到“出版任务等待重试”。

**同时编辑时提示“稿件已更新，请重新载入。”** 合著者刚改过稿件，`revision` 已经变了。重新载入后再改。
