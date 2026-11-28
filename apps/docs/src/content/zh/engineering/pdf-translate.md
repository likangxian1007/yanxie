---
title: 整篇 PDF 保版式翻译
description: 「翻译 PDF」怎么实现：独立的 pdf2zh-next 服务负责版式，研协服务端负责本地 / 云端分流、整篇回退、按内容缓存、轮询与权限
group: 混合 AI 与隐私
order: 610
updated: 2026-11-25
---

论文阅读页的「翻译 PDF」把整篇论文译成中文，并保留原来的排版、公式和图表，输出两份 PDF：仅译文（mono）和双语对照（dual）。真正处理版式的是开源的 PDFMathTranslate-next（`pdf2zh-next`），它以独立进程运行；研协服务端只通过 HTTP 调它，自己负责决定用本地模型还是云端模型、本地失败时整篇改用云端、按 PDF 内容缓存结果，以及权限检查。和划词翻译（只翻选中的一段）的区别见 [文献解析与检索问答](/engineering/library)，界面操作见 [论文阅读](/guide/paper-reader)。

::diagram[pdf-translate]

## 为什么拆成独立服务

| 选项 | 问题 | 结论 |
| --- | --- | --- |
| 把 pdf2zh-next 并进服务端 | pdf2zh-next 及其依赖 BabelDOC 是 AGPL-3.0，研协仓库是 Apache-2.0 | 不采用 |
| 自己做版式还原 | 要处理版面分析、公式保护、字体回填，工作量大 | 不采用 |
| **独立进程 + HTTP** | 研协不包含、不链接、不分发它的代码 | 采用 |

`tools/pdf-translate/` 是包在 pdf2zh-next 外面的一个小 FastAPI 服务（`tools/pdf-translate/app.py`），依赖版本固定为 `pdf2zh-next==2.9.0`（`tools/pdf-translate/requirements.txt`）。部署方如果把这个服务开放给网络上的其他用户，需要按 AGPL-3.0 提供源代码（`tools/pdf-translate/README.md`）。

功能开关是 `PDF_TRANSLATE_URL`，默认空（`apps/server/src/config.ts`）：

- 为空时，三个路由都返回 404“PDF 翻译服务没有配置”（`apps/server/src/modules/pdf-translate/index.ts`）。
- `GET /api/hybrid/status` 里的 `pdfTranslate` 字段随之为 `false`（`packages/shared/src/hybrid.ts`），前端据此不显示「翻译 PDF」按钮；论文没有 PDF 时按钮也不显示（`apps/web/src/features/library/pdf/PdfTranslateDialog.tsx`）。

## 版式是怎么保住的

保版式完全由 pdf2zh-next 完成，研协服务端不解析、不改写 PDF。服务端只把整份 PDF 原样上传，再把生成的 PDF 原样取回（`apps/server/src/modules/pdf-translate/service.ts`）。翻译服务对 pdf2zh-next 的设置（`build_settings`，`tools/pdf-translate/app.py`）：

| 设置 | 值 | 原因 |
| --- | --- | --- |
| 翻译接口 | OpenAI 兼容（`openaicompatible`），地址、模型、密钥由服务端每次传入 | 本地模型和云端模型共用一条路径 |
| 语言 | `en` → `zh` | 译成中文 |
| 系统提示 | “You are a professional academic translator. Translate into Simplified Chinese.” | — |
| `qps` / 工作线程 | 同一个值，由服务端传入 | 见下文“并发” |
| `ignore_cache` | 开 | pdf2zh 自带的段落缓存实测会缓存“原文照抄”的失败结果，导致整篇不翻译；研协服务端已按整份 PDF 缓存 |
| 自动术语表 | 关（`no_auto_extract_glossary`） | — |
| 水印 | 无 | — |
| 输出 | `mode = mono` 时不生成双语版，`dual` 时不生成仅译文版 | 按需输出 |

第一次翻译时，pdf2zh-next 会下载版面分析模型和字体，约 200 MB，之后可以离线使用（`tools/pdf-translate/README.md`）。

## 流程

:::steps
1. **发起**：`POST P/library/papers/:paperId/pdf-translate`，参数 `{pages?, mode, localOnly}`。服务端核对权限、找到这篇论文的 PDF 文件（个人文献在私有目录，团队论文在共享文件夹），文件丢失时报“PDF 文件已丢失”（`apps/server/src/modules/pdf-translate/index.ts`）。
2. **查缓存**：算出缓存键；同一个键已完成或正在进行，就直接返回那个任务，不重复翻译（`startPdfTranslate`，`service.ts`）。
3. **分流**：调用混合 AI 的 `decide()`，决定这次用本地还是云端（见下文）。
4. **提交**：把 PDF 和选项（页码、模式、翻译引擎）以 multipart 发到翻译服务的 `POST /jobs`，拿到任务 id。
5. **轮询**：每 1.5 秒查一次 `GET /jobs/{id}`，把进度（0–100）和阶段文字（截到 200 字符）同步到任务上。
6. **取回**：完成后下载 `mono` / `dual` 两份 PDF，先写 `.tmp` 再改名，存进磁盘缓存，再写 `meta.json`。
7. **展示**：前端在任务进行中每 2 秒刷新状态（`apps/web/src/features/library/pdf-translate-api.ts`），完成后在对话框里预览，并提供「下载双语对照」「下载译文」。
:::

发起接口立即返回，翻译在后台进行（`void run(...)`，`service.ts`）。

### 接口

研协服务端（个人文献库和项目文献库各一套，`P` 为 `/library` 或 `/projects/:projectId/library`）：

| 方法 | 路径 | 作用 |
| --- | --- | --- |
| POST | `P/library/papers/:paperId/pdf-translate` | 发起或复用任务 |
| GET | `P/library/papers/:paperId/pdf-translate` | 任务状态：进度、阶段、本地 / 云端、是否回退、是否命中缓存 |
| GET | `P/library/papers/:paperId/pdf-translate/file?kind=mono\|dual` | 取译文 PDF；`download=1` 时作为附件下载，文件名 `<citekey>.zh.<kind>.pdf` |

翻译服务（`tools/pdf-translate/app.py`）：`POST /jobs`、`GET /jobs/{id}`、`GET /jobs/{id}/mono`、`GET /jobs/{id}/dual`、`GET /health`。

### 参数

| 参数 | 规则 | 出处 |
| --- | --- | --- |
| `pages` | 形如 `1-4,7`，最长 200 字符；留空 = 全文 | `PdfTranslateInput`，`packages/shared/src/hybrid.ts` |
| `mode` | `both`（默认）、`mono`、`dual` | 同上 |
| `localOnly` | 默认 `false` | 同上 |

界面上的「输出」只提供「双语对照」（`both`，同时生成两份）和「仅译文」（`mono`）；页码输入框「页码范围（留空 = 全文）」会先在前端校验格式（`PdfTranslateDialog.tsx`）。

## 本地 / 云端分流与回退

分流复用 [混合 AI](/engineering/hybrid) 的 `decide()`，任务类型 `pdf-translate`，默认规则 `auto`，可用 `HYBRID_ROUTES` 覆盖（`DEFAULT_ROUTES`，`apps/server/src/agents/llm/hybrid.ts`）。调用时输入长度传 0（`service.ts`），所以 `LOCAL_LLM_MAX_INPUT_CHARS` 不会把整篇 PDF 挤到云端。

| 情况 | 结果 |
| --- | --- |
| 没配本地模型（`LOCAL_LLM_BASE_URL`、`LOCAL_LLM_MODEL` 缺一） | 走云端，不算回退 |
| 没配本地模型 + 「仅本地」 | 失败：“这台服务器没有配置本地模型，不能使用「仅本地」” |
| 本地在线 | 走本地 |
| 本地探活不通 | 走云端，标记回退 |
| 本地探活不通 + 「仅本地」 | 失败：“本地模型现在不可用，内容设为仅本地处理，没有发往云端” |
| 本地翻到一半引擎失败，且不是「仅本地」、云端已配置 | 标记本地不可用，进度清零，**整篇**改由云端重做，标记回退 |
| 需要走云端但云端没配（`LLM_API_KEY` 为空或是占位值） | 失败：“本地模型和云端模型都不可用，无法翻译 PDF” |

`decide()` 的规则和失败文字在 `apps/server/src/agents/llm/hybrid.ts`；回退逻辑在 `run()`（`apps/server/src/modules/pdf-translate/service.ts`）。本地探活结果缓存 30 秒（在线）或 10 秒（不通），本地中途失败会立刻标为不可用，后续请求直接走云端，等下一次探活再恢复（`localHealth`、`markLocalDown`，`hybrid.ts`）。

### 哪些失败值得换云端重做

服务端把翻译服务的错误分成两类（`RemoteFailure.engine`，`service.ts`）：

| 类别 | 例子 | 换云端重做？ |
| --- | --- | --- |
| 翻译引擎（模型）失败 | 翻译服务报任务失败、整体超时、完成了却没有生成 PDF | 是 |
| 翻译服务本身出问题 | 连不上、HTTP 非 2xx、任务丢失（翻译服务返回 404） | 否，直接失败 |

取舍：服务本身坏了，换个模型重做也一样会失败，只会白白再上传一次整篇 PDF；只有模型侧的失败才值得换引擎。重做是整篇重来，而不是从断点续翻——翻译服务是一次性任务，没有可续的中间状态（`service.ts` 中的 `translateOnce`）。

### 交给翻译服务的引擎

`engineFor`（`service.ts`）：

| | 本地 | 云端 |
| --- | --- | --- |
| 地址 / 模型 / 密钥 | `LOCAL_LLM_BASE_URL` / `LOCAL_LLM_MODEL` / `LOCAL_LLM_API_KEY`（空时 `none`） | `LLM_BASE_URL` / `LLM_MODEL` / `LLM_API_KEY`（默认 DeepSeek 的 `deepseek-chat`，`apps/server/src/config.ts`） |
| qps | 4 | 8 |
| 关闭思考 | 模型名含 `qwen3` 时开启：提示词前加 `/no_think`，否则整篇翻译慢好几倍 | 否 |

云端用的是部署方在环境变量里配置的模型，不是项目“设置 → 模型”里的服务商。

## 并发、超时与限制

| 项 | 值 | 出处 |
| --- | --- | --- |
| 轮询间隔（服务端 → 翻译服务） | 1.5 秒 | `pdfTranslateTiming.pollMs`，`apps/server/src/modules/pdf-translate/service.ts` |
| 整体超时 | 3 小时 | `pdfTranslateTiming.timeoutMs`，同上 |
| 单次 HTTP 请求超时 | 60 秒 | `remote()`，同上 |
| 前端刷新状态 | 进行中每 2 秒 | `apps/web/src/features/library/pdf-translate-api.ts` |
| 每次调模型的超时 | 默认 300 秒（可设 10–3600） | `Engine.timeout`，`tools/pdf-translate/app.py` |
| qps 允许范围 | 1–32；服务端实际传本地 4、云端 8 | 同上；`service.ts` |
| PDF 大小 | 最大 100 MB，且必须以 `%PDF` 开头 | `MAX_BYTES`，`tools/pdf-translate/app.py` |
| 翻译服务保留已完成任务的文件 | 3600 秒（`PDF_TRANSLATE_KEEP_SECONDS`），每次新建任务时清理过期的 | `gc_jobs`，同上 |
| 翻译服务监听 | 默认 `127.0.0.1:8090` | `tools/pdf-translate/app.py`、`README.md` |

页内的并行度由 qps 控制：翻译服务把 `qps` 同时设为 pdf2zh-next 的工作线程数（`pool_max_workers`）。服务端不限制同时进行的任务数量；同一份 PDF、同样参数的重复请求会合并到一个任务上（见下文“缓存”）。

## 缓存与重启

```ts
// apps/server/src/modules/pdf-translate/service.ts（简化）
key = sha256(`${sha256(pdf)}|${pages ?? 'all'}|${mode}`)
writePointer(paperId → key)                       // STORAGE_DIR/.pdf-translate/papers/<sha256(paperId)>.json
job = jobs.get(key) ?? loadCached(key)             // STORAGE_DIR/.pdf-translate/<key>/meta.json + mono.pdf / dual.pdf
if job 已完成或进行中: return job（已完成时标 cached）
否则新建任务，后台运行
```

- **按内容缓存**：键只看 PDF 字节、页码范围和输出模式，所以不同论文记录只要 PDF 相同就共用一份译文，界面显示「已完成（缓存）」（`PdfTranslateDialog.tsx`）。
- **改设置重翻**：完成后按钮变成「按新设置重新翻译」。换了页码或模式就是新键，旧结果仍留在磁盘上；设置不变则直接命中缓存。
- **重启**：任务状态只在进程内存里，但每篇论文最近一次任务的键落盘，完成的结果有 `meta.json`，重启后已完成的译文仍能取到。进行中或失败的任务不落盘，重启后这篇显示为未开始，需要重新发起。
- **翻译服务那一侧**的任务也只在它自己的内存里；它重启后，服务端再查任务会得到 404，报“PDF 翻译服务丢失了这个任务”。

## 权限与隐私

| 操作 | 要求 | 出处 |
| --- | --- | --- |
| 查看进度、下载译文 | 对这篇论文有查看权限 | `apps/server/src/modules/pdf-translate/index.ts` |
| 发起翻译 | 项目文献库还需要项目写权限：访客不能发起，和问答、划词翻译一致 | 同上 |
| 个人文献库 | 只有本人；限定了项目的 API 令牌不能访问个人文献库 | `requirePersonalLibraryUser`，`apps/server/src/modules/library/access.ts` |

:::warning 整篇 PDF 不做脱敏
文档 AI 发往云端前会把人名、数值等换成占位符，但整篇 PDF 翻译需要原文和原版式，**不做占位符脱敏**：走云端时，整份 PDF 的文字会交给云端模型（调用记录里脱敏数恒为 0，`callOf`，`service.ts`）。对隐私敏感的论文请打开「仅本地」：本地不可用时直接失败，内容不会发往云端。
:::

其他保护：

- 云端密钥随每个任务传给翻译服务；翻译服务的错误信息会先把密钥和 `sk-` 开头的字符串替换成 `***` 再返回，最长 2000 字符（`scrub`，`tools/pdf-translate/app.py`）。
- 翻译服务默认只监听本机，README 明确要求不要绑到公网。
- 下载接口带 `Cache-Control: private, no-store` 和 `X-Content-Type-Options: nosniff`（`index.ts`）。

## 计费与统计

当前代码里，整篇 PDF 翻译**不扣积分**：`apps/server/src/modules/pdf-translate/` 里没有额度检查和记账调用；云端路径直接使用部署方环境变量里的模型密钥，费用由部署方承担，不进入 [计费与积分账本](/engineering/billing)。本地模型本来就不计费（`apps/server/src/agents/llm/hybrid.ts` 注释）。

每次翻译在混合 AI 的调用统计里记一条（「混合 AI 运行诊断」页可见）：任务 `pdf-translate`、去向、模型、是否回退、耗时、成败（`recordCall`，`service.ts`）。整篇回退时记两条：一条本地失败，一条云端（标记回退）。token 数记为 0——用量在翻译服务里，研协服务端拿不到。

## 界面上的状态

对话框（`apps/web/src/features/library/pdf/PdfTranslateDialog.tsx`）：

| 显示 | 含义 |
| --- | --- |
| 翻译中 N% · 阶段 | 任务进行中，阶段文字来自 pdf2zh-next |
| 已完成 / 已完成（缓存） | 新翻译完成 / 命中缓存 |
| 翻译失败 + 错误原因 | 见上文各类失败 |
| 绿色「本地」 | 由本机模型处理，内容没有离开这台电脑 |
| 「云端」 | 由云端模型处理 |
| 「云端（本地不可用，已回退）」 | 本地不可用或中途失败，改由云端完成 |

## 常见问题

**看不到「翻译 PDF」按钮。** 部署方没有配置 `PDF_TRANSLATE_URL`，或这篇论文还没有 PDF。

**为什么第二次翻译瞬间完成。** 同一份 PDF、同样的页码和输出模式，直接返回磁盘缓存。

**本地翻到一半变成了云端。** 本地模型中途失败，且没有打开「仅本地」，服务端整篇改用云端重做，进度从 0 重新开始。不希望内容离开本机时，翻译前打开「仅本地」。

**提示“PDF 翻译服务连不上”或“丢失了这个任务”。** 翻译服务没有运行或重启过。这类错误不会换云端重做，服务恢复后重新点「开始翻译」即可。

**能翻成中文以外的语言吗。** 不能。翻译服务的输出语言固定为中文；需要其他语言时，用阅读页的划词翻译（支持简体中文、英语、日语、德语、法语）。
