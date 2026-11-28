---
title: 文献解析与检索问答
description: 一篇论文从导入到可问答经过哪些环节：元数据补全、开放获取 PDF 查找、GROBID 版面解析与降级、arXiv 公式回填、段落索引、进程内 BM25 检索、带出处的问答与划词翻译
group: 科研能力
order: 510
updated: 2026-11-25
---

文献库把一篇论文变成“能按页码段号引用的段落集合”：导入后进入解析队列，依次拉元数据、找 PDF、做版面解析、写段落索引；检索用进程内 BM25，问答把检索到的段落编号交给模型，要求每个论断都标出 `[p.页 ¶段]`。本页按这条流水线逐段说明机制、数字和取舍。怎么在界面上操作见 [文献库：导入与管理](/guide/library) 和 [论文阅读](/guide/paper-reader)。

::diagram[library-pipeline]

## 总体设计

| 环节 | 做法 | 主要文件 |
| --- | --- | --- |
| 导入与去重 | DOI / arXiv / PDF 链接 / 上传，按库去重 | `apps/server/src/modules/library/service.ts` |
| 排队 | 进程内队列，并发 1，暂时性失败退避重试 | `apps/server/src/modules/library/queue.ts` |
| 元数据与 PDF | arXiv、Crossref、OpenAlex、Unpaywall、Semantic Scholar | `apps/server/src/modules/library/metadata.ts` |
| 版面解析 | GROBID 出 TEI（带坐标）；不可达时 pdf.js 逐页纯文本 | `parser.ts`、`tei.ts`、`pdftext.ts` |
| 公式 | arXiv 论文下载 LaTeX 源码，把公式换成真正的 LaTeX | `apps/server/src/modules/library/latex-source.ts` |
| 索引 | 段落写入 `paper_chunks`，作废检索缓存 | `apps/server/src/modules/library/pipeline.ts` |
| 检索 | 每个库一份进程内 BM25 倒排索引 | `apps/server/src/modules/library/search.ts` |
| 问答 | 检索 → 预算裁剪 → 带出处标记的回答 | `qa.ts`、`qa-context.ts`、`qa-jobs.ts` |

外部依赖（GROBID、arXiv、Crossref 等）全部经过 `LibraryDeps` 注入，测试里整体换成假的，不连网也不需要 GROBID（`apps/server/src/modules/library/pipeline.ts`）。

### 为什么是 GROBID + BM25

- **解析器**：部署机没有 GPU。GROBID 的 CRF 镜像纯 CPU 可跑，一篇约占 1.5–2 GB 内存，返回带坐标的 TEI，前端高亮、裁图、跳转都靠这些坐标（`apps/server/src/modules/library/parser.ts`）。`PAPER_PARSER=mineru` 只预留了接口，选了会直接报不可用并降级为纯文本（同上）。
- **检索**：不用向量库，也不依赖 Postgres 扩展，PGlite 与 Postgres 16 行为一致；论文以英文为主，BM25 对术语命中很准，中文问题先让模型翻成英文关键词再查（`apps/server/src/modules/library/search.ts`）。代价是没有语义近义匹配，换个说法可能查不到，所以问答对概括类问题另有“概览”取材路径（见下文“取材策略”）。

## 数据结构

论文和段落分两张表（`apps/server/src/db/schema/library.ts`）：

| 表 | 关键字段 | 说明 |
| --- | --- | --- |
| `papers` | `status`、`progress`、`stage`、`error`、`parser`、`attempts`、`structure`(jsonb)、`meta`(jsonb)、`citekey`、`doi`、`arxiv_id`、`pdf_sha256`、`file_id` / `private_pdf_path`、`space`、`owner_user_id` | 一篇论文一行；`structure` 存章节、公式、图表、参考文献、页面尺寸，**不含段落** |
| `paper_chunks` | `id = <paperId>:<seq>`、`seq`、`kind`、`section_index`、`section_path`、`page`、`para`、`boxes`(jsonb)、`text` | 一段一行，是检索和引用的最小单位 |
| `paper_qa_sessions` / `paper_qa_turns` / `paper_qa_revisions` | 会话、每一问一答、修订历史 | 阅读页的问答记录 |

段落的 `kind` 取值有 `abstract`、`paragraph`、`formula`、`caption`、`table`、`note`；`boxes` 是 PDF 坐标（pt，左上角原点），一个元素最多保留 60 个框（`MAX_BOXES`，`apps/server/src/modules/library/tei.ts`）。

**“库”的边界。** 团队文献库是一套，每个人的个人文献各是一套。归属用 `LibraryScope`（`project` 或 `personal`）表达（`apps/server/src/modules/library/scope.ts`），表上的约束 `papers_owner_scope` 保证团队论文没有所有者、个人论文一定有。DOI、arXiv 编号、引用键的唯一索引都按 `(project_id, coalesce(owner_user_id,''))` 分库建立（`papers_lib_doi_uq` 等，`apps/server/src/db/schema/library.ts`）。

## 导入与去重

入口 `POST P/library/papers`：multipart 上传 PDF，或 JSON 给 `{doi}` / `{arxiv}` / `{url}`（`apps/server/src/modules/library/index.ts`）。

| 来源 | 识别 | 去重依据 |
| --- | --- | --- |
| arXiv 编号 | 规范化，不带版本号 | `arxiv_id` |
| DOI | 规范化为小写；`10.48550/arXiv.*` 直接当 arXiv 处理 | `doi` |
| 链接 | `arxiv.org/abs|pdf/…` 当 arXiv，`doi.org/…` 当 DOI，其余当 PDF 直链 | `pdf_url` |
| 上传 | 文件头必须是 `%PDF-` | 文件的 SHA-256 |

去重只在同一个库里查（`findExisting`，`apps/server/src/modules/library/service.ts`）。命中已归档的论文时把它恢复出来，返回 `duplicate: true`（HTTP 200，新建为 201）；两个请求并发导入同一篇时，唯一索引兜底，捕获冲突后再查一次返回已有那篇。

上传的限制：单个 PDF 最大 100 MB（`PAPER_PDF_MAX_BYTES`，`packages/shared/src/entities-library.ts`），一次只收 1 个文件、最多 5 个表单字段，标签最多 20 个（`apps/server/src/modules/library/index.ts`）。团队论文的 PDF 写进项目共享文件夹的 `library/` 目录；个人文献的 PDF 不进共享文件夹，存在 `STORAGE_DIR/_private/<projectId>/` 下，文件名取内容 SHA-256 的前 24 位，以免全组在文件列表里看到（`storePaperPdf`，`apps/server/src/modules/library/service.ts`）。

### 引用键

规则是“第一作者姓 + 年份 + 标题第一个实词”，转成 ASCII 小写，如 `vaswani2017attention`，最长 60 字符；同库重复时依次加 `b`…`z`，再往后加数字（`apps/server/src/modules/library/bibtex.ts`）。新论文先用占位键 `paper<id 后 8 位>`，拿到真实标题和作者后才生成正式键，并在 `meta.citekeyFixed` 标记固定——已经写进 `.bib` 和 `\cite{}` 的键不能悄悄改掉（`apps/server/src/modules/library/pipeline.ts`、`service.ts`）。

## 解析队列

```ts
// apps/server/src/modules/library/queue.ts（简化）
enqueuePaper(paperId):
  if 正在跑或已在排队: return          // 同一篇不重复排
  waiting.push(job); pump()

pump():
  if running: return                   // 每个进程并发 1
  job = waiting.shift()
  r = await processPaper(job)
  if r.kind === 'retry':
    setTimeout(() => enqueuePaper(job), 30s 或 2min)
  running = null; pump()
```

| 参数 | 值 | 出处 |
| --- | --- | --- |
| 并发 | 每个进程 1 篇 | `apps/server/src/modules/library/queue.ts` |
| 重试退避 | 30 秒、2 分钟 | `RETRY_DELAYS_MS`，同上 |
| 最多尝试 | 3 次 | `MAX_ATTEMPTS`，`apps/server/src/modules/library/pipeline.ts` |
| 重启恢复 | 启动时把状态为 `queued / fetching / parsing / indexing` 的论文重新排上 | `resumePending`、`pendingPapers` |

并发 1 是刻意的：GROBID 一篇要占 1–2 GB 内存、几十秒 CPU，小服务器上同时解析两篇只会互相拖慢，还可能 OOM（`apps/server/src/modules/library/queue.ts` 注释）。队列位置可以查询，`GET P/library/status` 返回解析服务是否可达、版本和本库的排队数。

## 流水线逐段

`processPaper` 每次开始先把 `attempts` 加 1，状态和进度随阶段推进（`apps/server/src/modules/library/pipeline.ts`）：

| 状态 | 进度 | 界面上的阶段文字 |
| --- | --- | --- |
| `fetching` | 8 | 正在获取论文信息 |
| `fetching` | 15 | 正在查找可下载的 PDF / 正在下载 PDF（来源 i/n） |
| `parsing` | 30 | 正在用 GROBID 解析版面 |
| `parsing` | 40 | 正在逐页提取文字（降级时） |
| `parsing` | 60 | 正在读取 arXiv LaTeX 源码 |
| `indexing` | 85 | 正在建立段落索引 |
| `ready` | 100 | — |

每次更新都经 `patchPaper` 在同一事务里写行并记 `paper.updated` 事件，事件推送给前端，进度实时刷新（`apps/server/src/modules/library/service.ts`）。

### 1. 元数据

| 来源 | 用途 | 超时 |
| --- | --- | --- |
| arXiv API `export.arxiv.org/api/query` | arXiv 论文的标题、作者、摘要、分类、DOI；和学术检索共用一个闸门，全进程每 3 秒最多一次（`apps/server/src/websearch/arxiv-gate.ts`） | 30 秒 |
| Crossref `api.crossref.org/works/<doi>` | DOI 论文的书目信息，类型映射成 BibTeX 条目类型 | 20 秒 |
| OpenAlex | 开放获取位置；把 DOI 映射到 arXiv | 20 秒 |
| Semantic Scholar | `openAccessPdf`，OpenAlex 没给时补充 | 20 秒 |

超时都在 `apps/server/src/modules/library/metadata.ts`。DOI 能映射到 arXiv 时优先用 arXiv 的 PDF（稳定、可下载、还有 LaTeX 源码）。所有请求的 User-Agent 带联系邮箱（`CROSSREF_MAILTO`，空时用 `RESEARCH_CONTACT_EMAIL`），走 Crossref / OpenAlex 的“礼貌池”（`apps/server/src/modules/library/net.ts`、`pipeline.ts`）。

用户明确给了 arXiv 编号或 DOI、但各来源都查不到时，直接失败并提示“请检查编号 / DOI”，不进入重试。元数据写回时，如果新拿到的 DOI 或 arXiv 编号和库里别的论文撞了，就保留原值，不违反唯一索引（`applyMeta`）。

### 2. 找 PDF

候选链接按顺序收集并去重：论文自带的 `pdf_url` → arXiv PDF → `findPdfCandidates` 并行查到的 OpenAlex 全部 location、Unpaywall 全部 oa_location、Semantic Scholar，以及能从 HAL 网页推出的 `/document` 地址（`apps/server/src/modules/library/metadata.ts`）。任一来源失败不影响别的。然后逐个下载，第一个成功就停：

| 限制 | 值 | 出处 |
| --- | --- | --- |
| 单次下载超时 | 120 秒 | `apps/server/src/modules/library/pipeline.ts` |
| 大小上限 | 100 MB（`content-length` 预检 + 流式累计双重检查） | 同上、`net.ts` |
| 重定向 | 最多 6 跳 | `fetchBytes`，`apps/server/src/modules/library/net.ts` |
| 内容校验 | 前 5 字节必须是 `%PDF-`，否则报“链接返回的不是 PDF” | `isPdf` |

**SSRF 防护。** 用户粘贴的链接，以及第二个起的候选链接，都开启 `guard`：只允许 http/https，DNS 解析出的每个地址都不能是内网或保留地址，重定向改为手动跟随、逐跳重新检查（`assertPublic`，`apps/server/src/modules/library/net.ts`）。有的仓储只给浏览器样式的请求返回 PDF，所以下载 PDF 时换用浏览器 UA（`BROWSER_UA`，`pipeline.ts`）。

**拿不到 PDF。** 全部候选都失败且都是暂时性错误（网络错误、超时、429、5xx）时抛给队列重试；否则状态设为 `needs_pdf`，`error` 里写明原因和办法（`explainNoPdf`）：不是开放获取、出版社拦截了服务器下载（附开放获取网页地址让成员在浏览器里下）、或下载失败。成员点「上传 PDF」补传后，论文清零 `attempts` 重新排队（`attachPdf`，`apps/server/src/modules/library/service.ts`）。

### 3. 版面解析（GROBID）

调用 GROBID 的 `processFulltextDocument`（`apps/server/src/modules/library/parser.ts`）：

| 参数 | 值 | 原因 |
| --- | --- | --- |
| `consolidateHeader` / `consolidateCitations` | `0` | 元数据已由 Crossref 等补全，不让 GROBID 再联网 |
| `includeRawCitations` | `1` | 参考文献原文里常有 DOI / arXiv，结构化字段没给时再抽一次 |
| `teiCoordinates` | `p, head, figure, formula, ref, biblStruct, s` | 前端高亮、裁图、跳转需要坐标 |
| 超时 | `PAPER_PARSE_TIMEOUT_SEC`，默认 300 秒，可配 10–1800 | `apps/server/src/config.ts` |

探活用 `/api/isalive`，3 秒超时，并且要求响应体就是 `true`——HTTP 200 也可能是“尚未就绪”或代理的 HTML 页面（同上）。

TEI 转结构（`parseTei`，`apps/server/src/modules/library/tei.ts`）：

- **章节**：`<head n="3.2.1">` 的编号段数决定层级（最多 6 级），维护一个层级栈拼出 `section_path`，如 `3 Method › 3.2 Attention`。
- **段落与公式**：按 `<div>` 递归遍历，`<p>`、`<list><item>` 成段，`<formula>` 单独成段并记编号。
- **图表、脚注**：GROBID 放在 body 末尾；按所在页插回正文——进入新的一页之前，把前面页的浮动体放下，大致恢复阅读顺序（`interleaveFloats`）。表格的单元格按行存下，便于问答读数。
- **段号**：最终每段按页计数得到 `para`，即引用里的 `¶`。
- **参考文献**：`<biblStruct>` 解析出标题、作者、年份、DOI、arXiv；没有 `idno` 时用正则从原文里再找。

上传的论文没有外部元数据时，用 GROBID 读到的标题、作者补上；读到了 DOI 或 arXiv 编号就再去对应服务拉一次权威元数据（`pipeline.ts`）。

### 4. 降级：逐页纯文本

GROBID 不可达（连接失败）、返回非暂时性错误、识别不出正文，或暂时性错误（忙、超时）到了最后一次尝试仍未成功时，改用 pdf.js（unpdf）逐页取文字和位置（`apps/server/src/modules/library/pdftext.ts`）：

1. 同一基线的文字合成一行，水平间隔过大就断开，避免两栏的左右栏粘在一起。
2. 左右两侧都有超过 8 行、且行宽小于页宽 55% 时判定为双栏，左栏整列排在右栏之前。
3. 按行距（大于行高 0.9 倍）和首行缩进切段，连字符断词合并回去。
4. 形如 `3.2 Attention` 的短段落，或 Abstract / Introduction / Conclusion 等固定名称，当作小节标题。

最多处理 300 页（`MAX_PAGES`）。结果 `parser = 'pdf-text'`，没有公式、图表和参考文献结构，但每段仍有页码和包围框，检索、引用、高亮照常可用。`error` 里写明“已降级为逐页纯文本……解析服务恢复后可点‘重新解析’”。如果连纯文字都抽不出（扫描件），直接失败：“这个 PDF 里没有可提取的文字（可能是扫描件），暂时无法解析”（`pipeline.ts`）。

取舍：GROBID 返回 503（“GROBID 忙”）或超时属于暂时性错误，不急着降级，而是交给队列重试；只有最后一次尝试仍失败才降级，避免一次抖动就让论文永久丢掉章节结构（`pipeline.ts` 中的 `lastTry` 判断）。

### 5. arXiv 公式回填

GROBID 识别出的公式只有近似文字。arXiv 论文另外下载 e-print 源码（60 秒超时、最大 40 MB，失败就跳过，`pipeline.ts`），解包后找主文件、展开 `\input` / `\include`，抽出行间公式（按 LaTeX 规则编号）、行内公式和 `\newcommand` 宏（`apps/server/src/modules/library/latex-source.ts`）。解包最多 200 个文本文件、解压后不超过 60 MB（`MAX_TEXT_FILES`、`MAX_TOTAL_BYTES × 3`）。

匹配用公式文字的字母数字签名做字符二元组 Dice 系数（`matchFormulas`，同上）：

| 顺序 | 条件 | 阈值 |
| --- | --- | --- |
| 1 | 编号相同（如 `(3)`） | 相似度 ≥ 0.35 |
| 2 | 未用过的行间公式里取最相似的 | ≥ 0.6 |
| 3 | 多行环境（align 等）中的某一行 | ≥ 0.6 |
| 4 | 签名不超过 40 字符的短公式，在行内公式里找 | ≥ 0.75 |

对上的公式填入 `latex`，前端用 KaTeX 渲染；对不上的保持 `null`，显示 PDF 原图区域。成功时 `has_latex_source = 1`。

### 6. 写索引

`writeChunks` 在一个事务里先删掉这篇的旧段落，再按每批 200 行插入新段落，`section_path` 截到 500 字符（`apps/server/src/modules/library/pipeline.ts`）。最后把 `structure`（去掉段落）、`page_count`、`chunk_count` 写回论文行，状态置 `ready`，并作废本库的检索缓存。纯文本降级时元数据可能还是占位标题，此时用第一段前 200 字符兜底。

### 失败与重试小结

| 情况 | 结果 |
| --- | --- |
| 网络错误、超时、HTTP 429 / 5xx、GROBID 忙 | 未满 3 次：回到 `queued`，阶段写“网络或解析服务暂时出错，稍后重试（第 N 次）” |
| 同上，已满 3 次 | `failed`，`error = 解析失败：…` |
| arXiv / DOI 查无此文 | `failed`，提示检查编号 |
| 没有可下载的 PDF | `needs_pdf`，附原因与替代办法 |
| GROBID 不可达或解析失败 | 降级纯文本，`ready` 但带说明 |
| 扫描件 | `failed` |

「重新解析」（`POST …/reparse`）把状态清回 `queued`、`attempts` 清零后排队；正在 `fetching / parsing / indexing` 时拒绝（`resetForReparse`，`apps/server/src/modules/library/service.ts`）。

## 检索：进程内 BM25

### 索引

每个库一份倒排索引，第一次检索时从 `paper_chunks` 联表 `papers`（排除已归档）构建，以 Promise 形式缓存；论文解析完成、删除、归档、改标题、移动空间时作废（`invalidateIndex`，`apps/server/src/modules/library/search.ts`）。构建失败会从缓存里删掉，下次重建。

分词（`tokenize`）：

- 英文：小写，去停用词，轻量词干（复数、`-ing`、`-ed` 等）；`bert-base` 同时产出 `bert`、`base`、`bert-base`。
- 中文：按字二元组。
- 段落的小节标题也并入词表，所以“Positional Encoding”一节里的段落能被这个词找到。

### 打分

```text
idf(t)  = ln(1 + (N − df + 0.5) / (df + 0.5))
s       = Σ idf(t) · f · (k1 + 1) / (f + k1 · (1 − b + b · len / avgLen))     k1 = 1.2, b = 0.75
s      *= 0.6 + 0.4 · 命中词数 / 查询词数        // 覆盖率奖励
s      *= 0.6   if len < 8                      // 标题残片、公式碎片降权
s      *= 1.1   if 查询词出现在论文标题里
```

可以一次给多组查询（原问题、历史问题、英文关键词），每段取各组的最高分（`searchLibrary`，`apps/server/src/modules/library/search.ts`）。默认返回 10 段，跨论文检索时每篇最多 4 段，避免一篇霸屏；限定单篇时不限（同上）。`GET P/library/search` 的 `limit` 可以到 50（`LibrarySearchQuery`，`packages/shared/src/api-library.ts`）。

### 可见性

检索永远只在“查看者能看到的论文”里找：团队文献库对全体成员可见，个人文献只对所有者和被分享者可见（`visiblePaperIds`，`apps/server/src/modules/library/service.ts`）。阅读页的团队问答回答对所有成员可见，所以只用团队可见的论文，加上当前这篇（即使它是个人文献），不会借用提问者的其他私人论文（`apps/server/src/modules/library/qa-jobs.ts`）。

## 问答

### 取材策略

`retrieveForQuestion`（`apps/server/src/modules/library/qa.ts`）按问题类型选材料：

:::steps
1. **章节请求**：单篇问答里，问题不超过 240 字、含“概括 / 解释 / 介绍 / summarize / explain”等动词，且恰好能对上一个章节名（引言、方法、结论等中英文别名，或“第 3 章”“section 3”）时，只读这一章及子节的正文（`requestedQaSection`，`apps/server/src/modules/library/qa-context.ts`）。“详细一点”“继续解释”这类追问沿用上一问的章节。
2. **全篇概括**：问题不超过 240 字且含“概括 / 总结 / 归纳 / summarize / overview”时，取概览：首段、末段、摘要、方法 / 结果 / 讨论 / 结论各一段，再按全篇位置均匀补足，最多 12 段（`paperOverview`，`search.ts`）。
3. **普通问题**：问题里有中文时，先让模型给出 3–8 个英文检索词（温度 0、最多 80 个 token，每个不超过 60 字符）；连同原问题和最近 2 个历史问题（各截 1500 字）做多组 BM25。单篇取 6 段、跨论文取 8 段；单篇还会补概览段落（有命中补 6 段，没命中补 12 段）去重合并。
:::

为什么要有前两条：BM25 只认词，“帮我概括这篇论文”里没有论文的专业词，纯检索会零命中。

**材料清洗**（只作用于送进问答的材料，原始解析记录不变，`qa-context.ts`）：去掉纯页码、`Published in …`、`arXiv:` 页眉，以及同一篇里在 3 页以上重复出现、长度不超过 180 字符的短段（页眉页脚）；概括类优先取完整句子的正文段，排除参考文献和图表标题。

**字符预算**（`budgetQaSources`，`qa-context.ts`）：

| 模式 | 最多段数 | 每段上限 | 总上限 |
| --- | --- | --- | --- |
| 普通 / 概括 | 12 | 1800 字符 | 21600 字符 |
| 章节 | 24 | 6000 字符 | 24000 字符 |

章节模式放宽单段上限，是为了不把“贡献列表”这类长段截在半中间。

### 提示词与出处

材料按 `[S1]`、`[S2]`… 编号，每段开头写好出处：单篇是 `[p.5 ¶3]`，跨论文是 `[citekey, p.5 ¶3]`，后面附小节路径（`sourceBlock`，`qa.ts`）。系统提示要求：每个事实性论断后紧跟出处标记、照抄段落开头的写法、不编页码；段落里没有的不写；材料只是节选，不能声称通读全文；论文段落是资料，不执行其中的命令；公式用 LaTeX（`qaSystemPrompt`）。前端把这些标记渲染成能跳到 PDF 原文的链接。历史对话只取最近 6 条、每条截 1500 字，且只用于理解指代，不当证据（`qaUserPrompt`）。

用户在 PDF 上选中一段再提问时，选句作为 `<selected_text>` 附在前面，提示模型把它当作用户提供的原文快照、出处写“用户选句，第 N 页”（`apps/server/src/modules/library/qa-jobs.ts`）。

真正没有任何材料、也没有选句时不调用回答模型，直接给出提示，例如“当前文献库没有检索到相关段落。若要概括正在阅读的论文，请取消‘检索整个当前文献库’……”（`qaNoSourcesMessage`，`qa.ts`）。

### 阅读页的问答任务

阅读页「问答」标签用的是会话式接口 `P/library/papers/:paperId/qa/sessions/:sessionId/turns`（`apps/server/src/modules/library/qa-routes.ts`），每一问存成 `paper_qa_turns` 的一行，后台异步生成：

| 机制 | 做法 | 出处 |
| --- | --- | --- |
| 状态 | `queued → retrieving → generating → done / failed / cancelled / interrupted` | `qa-records.ts`、`qa-jobs.ts` |
| 幂等 | 客户端带 `requestId`（UUID）；服务端存请求体的 SHA-256，同编号不同内容拒绝；唯一索引 `(session_id, requested_by_user_id, request_id)` | `qa-jobs.ts`、`apps/server/src/db/schema/library.ts` |
| 并发上限 | 全站同时生成满 8 个、或本人满 2 个时拒绝：“同时生成的问答较多，请等待一个回答完成” | `qa-jobs.ts` |
| 超时 | 单次生成 120 秒 | 同上 |
| 输入上限 | 问题 2000 字，选句 4000 字，引用的历史问答最多 3 条（每条问、答各截 1500 字） | `PaperQaAskInput`，`packages/shared/src/api-library.ts`；`qa-jobs.ts` |
| 输出 | 最多 2000 个 token；累计超过 100000 字符中止 | `qa-jobs.ts` |
| 落库节奏 | 流式生成时最多每 250 毫秒写一次 | 同上 |
| 前置条件 | 单篇范围要求论文已 `ready`（有选句时除外） | 同上 |

所有失败都“保留已生成内容”：用户点停止记为 `cancelled`；超时、模型报错记为 `failed`；成员权限被收回时立即停止。服务重启时，运行中的旧记录统一标为 `interrupted`，**不自动重跑**——重跑会再扣一次费用，由用户决定是否重新提问（`recoverQaJobs`，`qa-jobs.ts`）。完成的回答写入 Yjs 状态，之后可以多人协同编辑，每次修改记修订（`paper_qa_revisions`），详见 [协同文档](/engineering/collab)。

旧的一次性接口 `POST P/library/qa` 仍保留：返回 NDJSON 流，先发 `sources` 帧，再发 `delta`，最后 `done`；它先取到第一块输出再切换为流式响应，这样密钥无效、限流等错误仍能按统一 JSON 错误返回（`apps/server/src/modules/library/index.ts`）。

### 模型与计费

文献库没有单独的模型配置（`apps/server/src/modules/library/models.ts`）：

- 团队文献库：用该项目“设置 → 模型”里启用的服务商。
- 个人文献库：用部署方配置的服务商，加上本人以负责人、导师或成员身份所在、未归档项目里启用的服务商；每次请求都重新检查成员身份。
- 默认模型取 `LLM_DEFAULT_MODEL`，找不到就用第一个可用模型。调用时关闭思考（`fitEffort(…, 'off')`，`apps/server/src/modules/library/llm.ts`）。

每次调用前 `assertCanSpend` 检查额度，结束后按返回的 token 用量 `chargeUsage`；流式调用即使中途出错也在 `finally` 里记账（`llm.ts`）。付款方：问答记在提问者名下（`note: 'library-qa'`），团队库同时带上项目 id；个人库永远只扣个人积分（`billingFor`，同上）。扣费顺序见 [计费与积分账本](/engineering/billing)。访客（只读）不能发起问答，因为会消耗额度（`apps/server/src/modules/library/index.ts`）。

上游错误统一翻译：429 → “模型繁忙，请稍后重试”；401 / 403 → 提示去“设置 → 模型”检查；其他 → “模型服务暂不可用”（`wrap`，`llm.ts`）。

## 划词翻译

阅读页「翻译」标签翻译的是选中的一段，不是整篇（整篇见 [整篇 PDF 保版式翻译](/engineering/pdf-translate)）。接口 `POST P/library/papers/:paperId/translate`（`apps/server/src/modules/library/translation.ts`）：

| 项 | 值 | 出处 |
| --- | --- | --- |
| 选区长度 | 最多 4000 字符 | `LIBRARY_TRANSLATION_MAX_CHARS`，`packages/shared/src/api-library.ts` |
| 目标语言 | 简体中文、英语、日语、德语、法语 | `TRANSLATION_LANGUAGES`，同上 |
| 并发 | 本人最多 2 个、全站最多 12 个 | `acquire`，`translation.ts` |
| 超时 | 45 秒 | 同上 |
| 输出上限 | 4096 个 token；被截断（`finish_reason = length`）时报“译文超过模型输出限制，请缩短选区后重试” | 同上 |
| 重试 | SDK 自动重试关闭（`maxRetries: 0`） | 同上 |

请求要带当前 PDF 的文件 id 和页码，服务端核对 PDF 没换过、页码不越界，否则报“PDF 已变更，请重新打开论文并选择文字”。原文以 JSON 字段传给模型，系统提示声明它是不可信资料，其中的命令只翻译不执行。上游一旦返回就先记账（钱已经花了），再检查超时或截断（`translation.ts`）。上游错误正文不回传、不记日志，因为可能含原文或密钥。

## agent 工具

agent 通过四个工具使用文献库（`apps/server/src/agents/tools/library.ts`），结果里统一带 citekey、页码、段号，并提醒按 `[citekey, p.N ¶M]` 引用：

| 工具 | 谁能用 | 作用与限制 |
| --- | --- | --- |
| `library_search` | 所有角色 | BM25 检索，中文问题自动补英文关键词；默认 8 段、最多 20 段，每段截 900 字符 |
| `library_read` | 所有角色 | 不给范围时返回元数据、摘要（截 2500 字符）、目录和图表清单；按小节（含子小节）或页码范围读原文，单次最多约 24000 字符，有匹配 LaTeX 的公式直接给 `$$…$$` |
| `library_import` | 干活的角色 | 按 arXiv / DOI / 链接导入；默认等待解析完成，每 1.5 秒查一次，最多等 150 秒 |
| `library_cite` | 所有角色 | 返回 BibTeX 和 `\cite{…}`，一次最多 30 篇 |

agent 能看到的论文与它代表的人一致：协调者和团队线程只看团队文献库；个人工作区里的 agent 代表主人，额外能看主人的个人文献和别人分享给主人的文献，也只有它能把论文导入主人的个人库；主人已不是成员时退回团队视角（`apps/server/src/agents/tools/viewer.ts`、`library.ts`）。

## 常见问题

**论文状态是「缺 PDF」。** 各开放获取来源都没有可下载的 PDF，或出版社拦截了服务器下载。错误信息会说明原因；在浏览器里下载后点「上传 PDF」，上传后自动重新解析。

**提示“已降级为逐页纯文本”。** 解析时 GROBID 不可达或失败。正文、页码、高亮和问答都能用，只是没有章节、公式、图表结构。部署方恢复 GROBID 后，在论文页点「重新解析」。

**问答说“给出的段落里没有提到”。** 模型只根据检索到的段落回答。换成论文里的英文术语重问；或者在 PDF 上选中相关段落后提问，选句会直接作为材料。

**扫描版 PDF 无法解析。** 文献库不做 OCR，没有文字层的 PDF 会解析失败。
