---
title: 协同文档（CRDT）
description: 文档、表格、幻灯片、LaTeX 和 Notebook 正文如何用 Yjs 无锁合并、怎样持久化、agent 怎样写进同一份文档，幻灯片动画的模型与导出，以及结构化对象的乐观并发
group: 协同与一致性
order: 410
updated: 2026-11-30
---

研协里“正文类”的内容（富文本文档、表格、幻灯片、LaTeX 论文、Notebook，以及论文笔记、批注、问答记录）都是 Yjs 文档，经 `/collab/:documentId` 通道用 Hocuspocus 协议同步。多人和 agent 同时改同一段时不加锁，由 CRDT 自动合并，每个人的光标对其他人可见。记忆、组会汇报这类结构化对象不适合字符级合并，改用带版本号的乐观并发，见本页最后的 [乐观并发](#乐观并发)。

::diagram[crdt]

## 为什么是 CRDT

可选的方案有三种：

| 方案 | 问题 |
| --- | --- |
| 整篇加锁 | 一个人打开就挡住所有人，agent 长时间写作时尤其不可接受 |
| 最后写入者胜 | 并发编辑互相覆盖，丢字 |
| 操作转换（OT） | 需要中心化的变换服务器和严格的操作顺序，离线编辑难做 |
| **CRDT（Yjs）** | 任意顺序收到的更新都收敛到同一结果；离线修改联网后直接合并 |

研协选 Yjs，配套 Hocuspocus 做服务端（同步、awareness、持久化钩子），前端用 Tiptap / y-prosemirror（富文本）和 y-codemirror（LaTeX）的现成绑定。代价是文档状态是二进制、带历史元数据，体积比纯文本大；搜索和 agent 阅读因此另存一份纯文本快照（见 [持久化](#持久化)）。

“谁在改哪一节”这种意图层的协调不归 CRDT 管，由 agent 的认领机制负责，见 [认领机制](/engineering/claims)。

## 哪些对象走 /collab

`/collab` 本身不认识业务表。各模块启动时用 `setCollabStorage` 注册自己的读写实现，按文档 id 的前缀分派（`apps/server/src/realtime/collab.ts`）：

| id 前缀 | 对象 | 注册位置 |
| --- | --- | --- |
| `doc`（默认） | 文档：富文本、表格、幻灯片、LaTeX | `apps/server/src/modules/documents/index.ts` |
| `nb` | Notebook | `apps/server/src/modules/notebooks/index.ts` |
| `lnt` | 论文笔记 | `apps/server/src/modules/library/notes.ts` |
| `lan` | 论文批注（评论类） | `apps/server/src/modules/library/annotations.ts` |
| `lqt` | 文献问答记录 | `apps/server/src/modules/library/qa-records.ts` |

每个实现提供 `load`（读状态与所属项目）、`role`（成员角色）、可选的 `access`（资源级分享权限）、可选的 `validateUpdate`（写入前校验）、`persist`（写库并发事件）。

## Y.Doc 里的结构

四类文档的根字段在 `packages/shared/src/entities-collab.ts` 的 `YDOC_FIELD`，前后端共用：

| 类型 | 根字段 | 说明 |
| --- | --- | --- |
| 富文本 | `Y.XmlFragment default` | Tiptap Collaboration 的默认字段 |
| LaTeX | `Y.Text source` | 主文件 `main.tex` 的源码 |
| 幻灯片 | `Y.Array slides` + `Y.Map slidesMeta` | 每页一个 `Y.Map`，v2 用分数索引键 `order` 排页序 |
| 表格 | `sheetOrder`、`sheetInfo`、`cellStyles` 和每张表的 `sheet:<id>:<part>` | v2 多工作表结构 |

结构设计里有两处专门为并发考虑：

- **表格全部用根级共享类型**。Yjs 里两个客户端并发创建同名的根类型会合并成一个，而在 `Y.Map` 里并发写同一个键则只留一个。第一张表和迁移出来的表用确定的 id（`s1`，行列 id 为 `r0…`/`c0…`），并发创建时自然合并。行、列 id 序列读时去重（`packages/shared/src/entities-collab.ts`）。旧的单表结构在服务端载入时惰性迁移（`prepare` 钩子，`apps/server/src/modules/documents/index.ts`）。
- **幻灯片页序用分数索引**。插入一页只需在相邻两页的键之间生成一个新键，不用改动其他页，两人同时插页不会互相打乱顺序。

表格上限是 100000 行、1000 列（`SHEET_LIMITS`，`packages/shared/src/entities-collab.ts`）。

## 幻灯片的动画模型

幻灯片的切换和元素动画是每页 `Y.Map` 上的两个普通值，不是共享类型。数据模型、规整、排步骤、平滑配对和 Markdown 指令都在 `packages/shared/src/slides-motion.ts`，纯函数，编辑器、放映、导出 PPTX 和服务端 agent 写入共用。

::diagram[slides-motion]

### 存储

```ts
slide.get('transition')  // { type, dur, dir? }：进入这一页的切换
slide.get('anims')       // Array<{ id, el, kind, effect, trigger, dur, delay, dir?, by? }>，数组顺序就是播放顺序
```

| 字段 | 取值 |
| --- | --- |
| `transition.type` | `fade`、`push`、`wipe`、`cover`、`zoom`、`flip`、`blur`、`morph`；`none` 不存，直接删掉这个键 |
| `transition.dur` | 秒，规整到 0.1–5；默认 0.7（`DEFAULT_TRANSITION_DUR`），编辑器里选平滑时默认 1 |
| `kind` / `effect` | `in`：appear、fade、rise、fly、zoom、pop、wipe、blur、drop、spin-in；`emph`：pulse、grow、wobble、spin、flash；`out`：fade、sink、fly、zoom、wipe、blur（`ANIM_EFFECTS`） |
| `trigger` | `click` 单击开始；`with` 与上一个同时；`after` 上一个结束后 |
| `dur` / `delay` | 秒，规整到 0.05–10 / 0–30；默认时长 0.6（`DEFAULT_ANIM_DUR`） |
| `dir` | `left` / `right` / `up` / `down`，指运动方向；只有 fly、wipe 用（`DIRECTIONAL_EFFECTS`） |
| `by` | `para` 时按顶层段落逐个播放，只对文本框和形状有效 |

写入一律整体替换：`setSlideTransition` / `setSlideAnims`（`apps/web/src/features/docs/editors/slides/model/deck.ts`）在一次事务里 `set` 整个对象或数组。两人同时改同一页的动画时最后写入的生效，粒度是「一页的动画列表」，不做逐条合并；换来的是读的一方不用处理半条动画。读时 `normalizeAnims` 丢掉坏数据和指向已删除元素的动画，最多取 60 条（`MAX_ANIMS_PER_SLIDE`），重复的 `id` 加后缀去重。复制页面是 `Y.Map.clone()`，元素 id 原样保留，所以副本的动画仍然指向对应的元素。

### 排成放映步骤

`buildSteps(anims, paraCount)` 把列表变成步骤，规则和 PowerPoint 一致：

:::steps
1. **展开按段落**：`by: 'para'` 且段落数大于 1 的动画展开成逐段的目标。`click` 触发时每段各占一次单击；`with` / `after` 时后续段改为「同时」，每段错开 `min(0.25, dur × 0.5)` 秒。
2. **切步骤**：遇到 `click` 开新的一步。第一条不是 `click` 时，第 0 步标为 `auto`，进入页面自动播放。
3. **排时间**：`with` 从上一条的开始算，`after` 从上一条的结束算，再加上自己的 `delay`；每步记下全部播完的时间 `end`。
:::

`visibilityAt(steps, done)` 给出播完前 `done` 步后每个目标是否可见：第一个非强调动作是进入的目标初始隐藏，进入后显示、退出后隐藏，强调不改可见性。动画面板的序号、画布角标（`apps/web/src/features/docs/editors/slides/ui/animations.ts`）、放映和导出都从这两个函数取结果，所以编辑器里看到的第几次单击和 PowerPoint 里的一致。

### 放映：Web Animations API

放映的状态只有「页码 + 已播步数」（`Presenter.tsx`）。下一步先播这一页剩下的步骤，播完才翻页；上一步不播动画，`applyStatic` 直接按 `visibilityAt` 摆成目标状态。正在播的切换或步骤遇到新按键时先收尾到终态。协作者在放映中改了当前页，只按当前进度重摆，不重播。

播放器（`render/buildPlayer.ts`）是命令式的，绕开 React 状态，直接对 `[data-el]` 节点调 `element.animate()`。关键帧在 `render/motionFx.ts`，有两条约定：

- **只用独立的 `translate` / `scale` / `rotate` 属性，不写 `transform`**。元素自己的旋转写在内联 `transform` 里，独立属性先于它作用，两者自然叠加：旋转了 30° 的图片做「飞入」，仍沿屏幕方向飞进来，不会顺着自身角度斜着走，播完也不会把角度冲掉。长度单位都是 pt，整页的缩放由外层 `transform` 负责。
- **填充模式按类别**：进入 `fill: both`（等延迟时停在首帧，播完立即 `cancel`，终态就是元素原样）；退出 `forwards`，播完写 `visibility: hidden`；强调 `none`，播完回到原样。

每个页根节点登记自己发出的 `Animation`，`cancelAll` / `finishAll` 一起处理。系统开了 `prefers-reduced-motion` 时，所有效果换成透明度变化，时长封顶 0.2 秒（`REDUCED_MAX_S`）。没设切换的页用 0.35 秒的淡入（`DEFAULT_PAGE_TRANSITION`）。

### 平滑切换：配对 + FLIP

`matchMorph(from, to)` 按优先级配对前后两页的元素，每个旧元素最多用一次：

1. 名字以 `!!` 开头且相同（PowerPoint 的平滑命名约定）；
2. 同一个 id 且类型相同（复制页面得来的副本）；
3. 同一个图片地址；
4. 类型相同、去掉空白后文字相同（表格取全部单元格文字）。

`playMorph` 对配上的每一对做 FLIP：新页元素已经在终点，算出旧盒子相对它的中心位移、宽高比和角度差（归一到 ±180°），从 `{translate, scale, rotate}` 这组差值动画到零，`inOut` 曲线。新页其余元素在后 70% 时间里淡入，新页背景整体淡入盖住旧页；旧页配上的元素立即隐藏（由新页那份接着动），其余在前 60% 时间里淡出。任一侧不可见的元素不参与配对，位移和缩放都可以忽略的一对直接跳过。

### 导出 PPTX：改写 pptxgenjs 的输出

pptxgenjs 不支持切换、动画和渐变。`exportPptx`（`apps/web/src/features/docs/editors/slides/exportPptx.ts`）先让它生成文件，再交给 `injectMotion`（`pptxMotion.ts`）用 JSZip 打开，逐页改 `ppt/slides/slideN.xml`：

| 改什么 | 做法 |
| --- | --- |
| 形状对应 | pptxgenjs 每次 `add*` 调用写一个顶层对象，`buildPptx` 按顺序记下导出的元素 id，与 `p:spTree` 的顶层对象一一对应。顶层 `cNvPr` 的 id 统一重排成 2、3、4…（pptxgenjs 的表格 id 会和别的形状撞号）。数量对不上时这一页只做切换和背景 |
| 切换 | 删掉已有的切换和时间线，在 `p:clrMapOvr` 之后插入 `mc:AlternateContent`：`mc:Choice` 里是带 `p14:dur` 精确毫秒数的 `p:transition`，翻转用 `p14:flip`（`Requires="p14"`），平滑用 `p159:morph option="byObject"`（`Requires="p159"`）；`mc:Fallback` 里是 2007 规范的同类效果或 `p:fade`，`spd` 按 0.625 / 0.875 秒分成 fast / med / slow。模糊没有对应效果，两边都写淡入 |
| 平滑命名 | `planMorphNames` 对每个平滑页和上一页跑同一个 `matchMorph`，配上的一对起同一个名字 `!!m<k>`；连续几页平滑时沿用上一页的名字，一条链一个名字 |
| 动画 | `p:timing` 按 PowerPoint 自己的结构写：`tmRoot` › `mainSeq` › 每次单击一个 `p:par` › 按「之后」分组的 `p:par` › 每个效果一个带 `presetID` / `presetClass` / `nodeType` 的 `p:par`。步骤和时间直接取 `buildSteps`；自动的第 0 步挂在 `mainSeq` 的 `onBegin` 上。按段落的目标用 `p:txEl/p:pRg` 指段落范围 |
| `bldLst` | 每个文本形状上的每个动画一条 `p:bldP`：按段落播放写 `build="p"`，否则 `animBg="1"` |
| 渐变 | 页背景和文本框、形状的渐变填充改写成 `a:gradFill` |

整个文件处理是纯字符串操作，`transformSlideXml` 可以单独测。单页出错时那一页保留 pptxgenjs 的原样；`injectMotion` 整体失败时下载 pptxgenjs 的原始输出。

### 服务端与前端共用一套解析

agent 写幻灯片用 Markdown。分页、版式推断和元素规划在 `packages/shared/src/slides-collab.ts`（`parseSlideDrafts`、`planSlide`），动画指令在 `slides-motion.ts`：开头 front-matter 的 `transition` / `build` / `enter` 是全篇默认（`bg` 只给第一页，`theme` 写进 `slidesMeta`），单页 `<!-- transition: morph -->` 之类的注释覆盖，`applyMotionDirective` 认识的键不进演讲者备注。`planMotionAnims` 把 `build` 规划成正文逐段单击出现、`enter` 规划成其余元素以 0.12 秒间隔自动出现。服务端 `planInputs` / `plannedSlideMap`（`apps/server/src/modules/documents/slides.ts`）和前端 AI 生成用的 `draftToSlides`（`model/index.ts`）调的是同一套函数，同一段 Markdown 在两边生成的页一样；编辑器的「一键动画」也是同一个 `planMotionAnims`。

`edit_document` 的 `append_slides` / `replace_slides` 每页另有 `transition`、`build`、`enter`、`bg` 字符串字段，经 `motionFromFields` 走同一条路径（`apps/server/src/agents/tools/collab.ts`）。反方向，`slidesToMarkdown` 把每页的切换、动画、背景写回成注释，让 agent 读得到；元素动画只能概括成 `build` / `enter`，对不上的写 `<!-- anims: N -->`，提醒 agent 整页重写会丢掉它们。

## 握手与权限

`/collab/:documentId` 的握手（`apps/server/src/realtime/collab.ts`）：

:::steps
1. **来源校验**：与 `/ws` 同一个 `isAllowedOrigin`，不通过以 `4403` 关闭。
2. **身份**：API 令牌或会话 Cookie；本地调试用的匿名访客在这里不被接受。没有身份以 `4401` 关闭。
3. **找文档**：按前缀调对应模块的 `load`。文档不存在、所属项目已归档、令牌限定的项目不包含它、或没有访问权，一律以 `4404` 关闭，不区分原因。
4. **定读写**：有资源级权限（个人空间与分享）时按它算，`edit` / `manage` 可写，`view` / `comment` 只读；没有时按项目角色，访客（guest）只读。文档已归档、或令牌没有 `write` 权限时也是只读。
5. **交给 Hocuspocus**：鉴权期间到达的消息先排队，建好连接后依次处理。一条连接只能打开握手时校验过的那一篇文档。
:::

握手只是第一道关。之后每条消息进入前，`beforeHandleMessage` 会重新查一次资源级权限：变成 `none` 立刻以 `4404` 断开，降为阅读则把连接改成只读。可写连接发来的更新还要过模块的 `validateUpdate`，例如论文笔记和批注会在一份试算副本上应用更新，正文超过 100000 字符就拒绝（`apps/server/src/modules/library/notes.ts`、`annotations.ts`）。

### 权限变化时断开

协同服务订阅事件总线（`apps/server/src/realtime/collab.ts`）：

| 事件 | 断开范围 |
| --- | --- |
| `member.removed`、`member.updated` | 该用户在这个项目里的所有协同连接 |
| `project.updated` 且带 `archivedAt` | 该项目的所有协同连接 |
| `share.updated`、文档或论文被删除 / 归档 | 正在握手中的相关连接 |

断开用 `4205 Reset Connection`。客户端自动重连，重连时按新状态重新鉴权：被移出得到 `4404`，降为访客得到只读连接。文档被删除、归档、恢复时，文档模块调用 `closeDocumentConnections` 断开这篇文档的全部连接。

## 持久化

| 环节 | 做法 | 出处 |
| --- | --- | --- |
| 载入 | `onLoadDocument` 从 `documents.ydoc_state`（bytea，`Y.encodeStateAsUpdate` 的结果）读出并 `applyUpdate` | `apps/server/src/realtime/collab.ts`、`apps/server/src/db/schema/collab.ts` |
| 写回时机 | Hocuspocus 防抖 2 秒，连续编辑最长 10 秒必写一次 | `debounce: 2000`、`maxDebounce: 10_000`，`apps/server/src/realtime/collab.ts` |
| 去重 | 对整份状态取 SHA-1，与上次落库的哈希相同就跳过 | `hashState`，同上 |
| 写什么 | 同一事务里更新 `ydoc_state`、`content_text`（转成 Markdown 的纯文本快照）、`updated_by`，并记一条 `document.updated` 事件 | `persistDocument`，`apps/server/src/modules/documents/service.ts` |
| 关机 | 关闭所有连接、立即冲刷待写的文档，最多等 100 × 20 毫秒让文档卸载 | `apps/server/src/realtime/collab.ts` |

`content_text` 供搜索和 agent 的 `read_document` 使用；没人在线时读文档直接解析 `ydoc_state`，有人在线时用内存里的最新 Y.Doc（`currentYDoc`，`apps/server/src/modules/documents/service.ts`）。

`document.updated` 的 payload 是文档元数据，不含正文，所以正文变化不会撑大事件表；正文本身只通过 `/collab` 同步。这条事件会触发版本模块的自动快照，见 [与版本历史的关系](#与版本历史的关系)。

## 服务端写入同一份文档

agent 工具、REST 结构化编辑、版本回滚、提案合入都不直接改数据库里的 `ydoc_state`，而是改**在线的那份 Y.Doc**。`withLiveDocument`（`apps/server/src/realtime/collab.ts`）的流程：

```ts
withLiveDocument(docId, actor, fn):
  conn = hocuspocus.openDirectConnection(docId)   // 没人打开时临时从库里加载
  if actor 是 agent: 在 awareness 里显示它（头像）
  before = 本服务端客户端当前的时钟
  conn.transact(doc => fn(doc))                   // 一次 Yjs 事务
  if actor 是 agent: 光标放到本次最后写入的位置
  persist(doc)；记下这次的哈希                     // 立即落库，不等防抖
  conn.disconnect()
```

因为写入发生在 Hocuspocus 管理的同一份文档上，它就是一次普通的 Yjs 更新：在线编辑者实时看到，与他们同时的输入自然合并，不会出现“服务端写入覆盖了刚打的字”。

Notebook 执行时要持续写输出，用的是长持有版本 `openLiveDocument`：每次 `transact` 不落库，由调用方决定何时持久化。内核把输出攒批，每 50 毫秒写一次事务，单元格之间最多每 5 秒落一次库（`apps/server/src/modules/notebooks/kernel/manager.ts`）。

## agent 怎样写文档

agent 用 `edit_document` 工具（`apps/server/src/agents/tools/collab.ts`）提交结构化编辑，操作集合由 `DocumentEdit` 定义（`packages/shared/src/api-collab.ts`）：

| `op` | 适用 | 作用 | 上限 |
| --- | --- | --- | --- |
| `append` | 富文本、LaTeX | 末尾追加 | 200000 字符 |
| `insert_after_heading` | 富文本 | 插到某标题所在小节末尾 | 200000 字符 |
| `replace_section` | 富文本 | 替换某标题下的正文，保留标题行 | 200000 字符 |
| `replace_text` | 富文本、LaTeX | 替换第一处（或第 `occurrence` 处、或全部）精确匹配 | — |
| `replace_all` | 富文本、LaTeX | 整体替换 | 500000 字符 |
| `set_cells` | 表格 | 按 A1 记法写单元格，`=` 开头为公式 | 5000 格 |
| `append_slides` / `replace_slides` | 幻灯片 | 追加或整体替换页面 | 60 页 |

标题按 `read_document` 大纲里的原文精确匹配。一次写入要经过四道关：

:::steps
1. **权限**：按 agent 代表的人（个人会话）或团队（协调者、团队线程）检查资源权限，只有阅读或评论权限时拒绝（`apps/server/src/modules/documents/index.ts`）。
2. **重复标题检查**：写入会让文档出现重复标题时拒绝，并提示改用 `replace_section`。
3. **写入守卫**：改某一节必须持有覆盖这一节的认领，改整篇必须认领整篇；别人持有独占认领时被拒。见 [认领机制](/engineering/claims)。
4. **提案还是直写**：版本模块包装了写入端口。agent 改的不是自己新建的文档、项目没开「允许 agent 直接写入」、类型支持提案（幻灯片不支持）时，这次修改不进正文，而是存成改动提案等成员逐块审阅；否则经 `withLiveDocument` 直接写进在线文档（`apps/server/src/modules/versioning/proposals.ts`、`index.ts`）。项目默认不开直接写入（`apps/server/src/modules/versioning/settings.ts`）。
:::

工具返回改动附近约 1500 字符的摘录和最新大纲，方便 agent 下一次直接引用标题（`EDIT_EXCERPT_CHARS`，`apps/server/src/agents/tools/collab.ts`）。新出现在正文里的 `@成员` 会给对方发提醒，一次最多 20 人（`apps/server/src/modules/documents/service.ts`）。Notebook 的 `edit_notebook` 走同样的“提案或直写”分支（`apps/server/src/agents/tools/notebooks.ts`）。

## 光标与在场提示

awareness 是 Yjs 自带的、不落库的在线状态通道，随 `/collab` 一起同步。约定（`apps/web/src/features/docs/collab/useCollabDoc.ts`）：

```ts
awareness.user = { id, name, color: '#rrggbb', colorIndex, kind: 'user' | 'agent' }
awareness.cursor / selection   // y-prosemirror、y-codemirror 写入
awareness.cell = 'r:c'         // 表格当前单元格
awareness.slide = slideId      // 幻灯片当前页
```

颜色必须是十六进制，因为第三方光标绑定只认 `#rrggbb`；界面上再按 `colorIndex` 取主题色板。同一个人开多个标签页时只显示一次。

agent 没有浏览器，它的“光标”由服务端代为写入（`showAgentPresence`，`apps/server/src/realtime/collab.ts`）：

- 写入前先以「张三的 agent」的名字出现在 awareness 里（代表的成员查不到时用 agent 自己的名字），颜色 `#7c5cfa`，`kind: 'agent'`，前端渲染成 agent 渐变色。
- 写完后把光标放在**本次事务新插入、未被删除的最后一个字符之后**：从服务端客户端的结构体里倒序找时钟晚于写入前的条目，优先文字，其次块级元素，转成 `Y.RelativePosition`（`lastInsertCursor`）。
- 最后一次写入后再停留 6 秒自动消失（`AGENT_PRESENCE_MS = 6000`）。

所以在线的人能看到 agent 在哪里落笔。由于默认走改动提案，大多数 agent 修改不会直接出现在正文里，这时看到的是提案通知而不是光标。

## 浏览器端：离线与同步状态

客户端由 `useCollabDoc` 管理一条 `HocuspocusProvider` 连接（`apps/web/src/features/docs/collab/useCollabDoc.ts`），鉴权走同源 Cookie。

**本机缓存。** 每次本地修改都立即写进 IndexedDB（y-indexeddb），库名按“用户 + 文档”区分：`srh-doc:<userId>:<docId>`（`apps/web/src/features/docs/collab/localCache.ts`）。断网时的修改在刷新或关闭页面后仍在，下次打开先从本机载入，连上服务端后由 Yjs 自动补发、合并。离线打开且缓存里有内容时照样可以编辑。

**同步徽标。** 只看 WebSocket 状态不够：断网后连接要几十秒才判定断开。所以同时看浏览器的 online/offline、provider 的状态和“未被服务端确认的修改数”（`apps/web/src/features/docs/collab/syncState.ts`）：

| 徽标文字 | 条件 |
| --- | --- |
| 正在连接 | 还没和服务端完整同步过 |
| 已同步 | 所有修改都已被服务端确认 |
| 有未同步的修改 | 连着，但最早一条修改超过 1.5 秒仍未确认（`UNSYNCED_HINT_MS`） |
| 离线 | 浏览器离线 |
| 正在重连 | 曾经连上，现在断开 |

连着却 6 秒都收不到确认（`STALE_CONNECTION_MS`），客户端认定连接已失效，主动断开重连，而不是等 Hocuspocus 自己发现。有未确认的修改时离开页面会弹出确认。

**被拒。** 握手被拒的关闭码 `4401`、`4403`、`4404` 会让客户端停在拒绝状态、不再自动重连。`4403` / `4404` 同时删掉这篇文档的本机缓存；`4401`（登录过期）保留，本人重新登录后断网期间的修改还能补发。

## 行内评论的锚点

富文本的行内评论存在 `document_comments` 表，不写进文档内容。锚点是两端的 `Y.RelativePosition`（JSON），引用的原文另存一份（`apps/server/src/db/schema/collab.ts`）。并发编辑后各端按 Yjs 结构重新算出评论所在位置，所以别人在评论前面插了一段，评论仍然贴着原来的文字。

## 与版本历史的关系

CRDT 只保证“合并后一致”，不回答“昨天下午这一节长什么样”。这由版本模块负责（`apps/server/src/modules/versioning/`）：

- **自动快照**：监听 `document.updated`、`notebook.updated` 等事件，同一对象两次自动快照之间至少隔 5 分钟，内容没变则复用上一版（`apps/server/src/modules/versioning/service.ts`）。
- **回滚**：先存一个“回滚前”版本，再用 `withLiveDocument` 把目标版本的内容整体写回在线文档，在线编辑者实时看到。
- **改动提案合入**：先检查与正文里他人修改的冲突，有冲突且没选择跳过时什么都不写；否则存“合入前”版本，在一次 Yjs 事务里合入接受的改动块。

逐块审阅和三方合入的算法见 [版本管理](/engineering/versioning)。文档模块另有一组旧的 `P/docs/:docId/versions` 接口（`document_versions` 表），当前界面的版本历史用的是版本模块的 `P/versions`。

## 乐观并发

记忆文件、组会汇报、研究空间条目、论文笔记标题、批注删除等**结构化对象**不走 CRDT：它们的字段是整体替换的，字符级合并没有意义，而且常有业务规则（比如记忆文件一主题一文件）。这类对象每行带一个整数 `version`，写入时客户端带上它读到的版本 `baseVersion`。

### 服务端

共用的判断在 `assertVersion`（`apps/server/src/modules/collab-common/index.ts`）：

```ts
if (current.version !== baseVersion)
  throw ApiError('version_conflict', '内容已被他人修改，已为你载入最新版本', { current: dto })
```

错误码 `version_conflict` 映射为 HTTP 409（`packages/shared/src/errors.ts`），响应的 `details.current` 是服务端最新对象，客户端不用再查一次就能合并。

只在应用层比较还不够，两个请求可能同时通过检查。所以真正的写入是一条带版本条件的原子更新：

```sql
UPDATE memory_files SET content = $c, version = $base + 1, ...
 WHERE project_id = $p AND path = $path AND version = $base
RETURNING *;
-- 没有返回行：再读一次当前行，抛 409 并附上它
```

这是记忆文件的写法（`apps/server/src/modules/memory/service.ts`）：`baseVersion = 0` 表示新建，已存在时同样返回 409；删除也带 `baseVersion`。组会汇报用同样的比较并交换（`WHERE version = row.version`），并发的两次 PATCH 只有一次生效；为了兼容不带 `baseVersion` 的旧调用，这种情况下按最新版本重试一次（`apps/server/src/modules/reports/service.ts`）。研究空间、文献库的条目也各自按这一模式实现（`apps/server/src/modules/research/`、`apps/server/src/modules/library/`）。

成功写入后照常在同一事务里记事件，例如 `memory.updated`，其他人的页面经 `/ws` 收到最新对象。

### agent 遇到冲突

agent 的 `memory_write` 工具要求传 `base_version`（新文件为 0）。冲突时工具不抛错，而是返回 `ok: false`、最新版本号和最新内容，提示 agent 合并后用新版本号重写（`apps/server/src/agents/tools/project.ts`）。这样 agent 不会盲目覆盖成员刚改的记忆。

### 浏览器端的字段级合并

组会汇报编辑器用 `FieldSync`（`apps/web/src/features/collab-kit/conflict/field-sync.ts`）把 409 处理成按字段的三方比较：

:::steps
1. **记基线**：某字段第一次被改时，记下当时服务端的值 `base` 和版本 `baseVersion`。别人的实时更新只进缓存，不覆盖正在编辑的字段，界面提示对方刚更新过。
2. **防抖保存**：默认停手 800 毫秒后发 PATCH，只含改动字段，`baseVersion` 取这些字段基线中最早的那个，所以中间只要有人改过就一定 409。
3. **三方判断**：409 后逐字段比较 `details.current`：对方没动这个字段（等于 `base`）就换基线自动重发；对方改得和我一样就视为已保存；否则进入冲突，让用户选「保留我的 / 用对方的 / 手动合并」。
4. **兜底**：自动换基线最多 3 次，仍冲突就停下提示“这条记录一直在被别人修改，请稍后再保存。”冲突期间本人的输入始终保留，不静默丢弃。
:::

设置里编辑项目记忆时，409 也会取出 `details.current` 让用户基于最新版本重新编辑（`apps/web/src/features/settings/lib.ts`）。

## 常见问题

**徽标一直是「有未同步的修改」。** 修改已存在本机 IndexedDB，只是还没被服务端确认。客户端 6 秒收不到确认会自动重连；关闭页面前等它变成「已同步」，否则别人暂时看不到这些修改（下次在同一浏览器打开时会补发）。

**打开文档提示无法访问，或编辑器变成只读。** 被移出课题、分享权限被收回、文档或课题被归档时，服务端主动断开，重连后按新权限给只读或 `4404`。访客角色和只读 API 令牌始终只读。

**agent 说改好了，正文却没变。** 默认情况下 agent 的修改存成了改动提案，在提案里逐块接受后才进入正文。项目设置的「agent 的修改方式」里可以打开「允许 agent 直接写入」，打开后修改立即生效，仍会自动存版本。

**保存时提示内容已被他人修改。** 这是乐观并发的 409：页面已经载入最新版本，对方没动的字段会自动重发，真冲突的字段需要你选择保留哪一份。
