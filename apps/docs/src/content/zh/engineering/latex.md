---
title: LaTeX 编译
description: LaTeX 工程在 Y.Doc 里怎么存、怎样写进临时目录交给 Tectonic 编译、哪些路径被拒绝、超时与并发限流、结果缓存、日志怎么变成带行号的问题列表，以及 agent 如何用同一个编译器自检
group: 科研能力
order: 530
updated: 2026-11-25
---

研协的 LaTeX 文档是“真编译”：服务端把工程写进临时目录，调用 TeX 引擎生成 PDF，排版结果与本地或 Overleaf 编译一致。编辑器里的预览、「下载 PDF」和 agent 的 `compile_latex` 工具用的是同一个编译器、同一份缓存。

使用方法见 [LaTeX 论文](/guide/latex)。本页讲实现，代码在 `apps/server/src/modules/documents/latex/`。

::diagram[latex-compile]

## 工程在 Y.Doc 里的结构

一篇 LaTeX 文档就是一个 Yjs 文档，多人和 agent 协同编辑走 [协同文档（CRDT）](/engineering/collab) 的同一套机制。工程文件都在这一个 Y.Doc 里（`LATEX_YDOC`，`packages/shared/src/entities-collab.ts`）：

| 字段 | 类型 | 内容 |
| --- | --- | --- |
| `source` | `Y.Text` | 主文件 `main.tex` |
| `files` | `Y.Map<路径, Y.Text>` | 其他文本文件：`references.bib`、`sections/intro.tex`、自定义 `.sty`… |
| `assets` | `Y.Map<路径, { fileId, mime, size }>` | 图片；本体存在项目文件夹里，这里只存引用 |

把整个工程放进同一个 Y.Doc，而不是每个文件一个文档，好处是：一次协同连接就能同步整个工程，编译时也能拿到一个一致的快照，不会出现 `main.tex` 是新的、`intro.tex` 是旧的。

工程约束（`LATEX_LIMITS`、`latexFileKind`，同上）：

| 项 | 限制 |
| --- | --- |
| 文件数 | 60 |
| 单个文本文件 | 500000 字符 |
| 单张图片 | 20 MB |
| 文本扩展名 | `tex` `bib` `sty` `cls` `bst` `txt` `csv` `dat` |
| 图片扩展名 | `png` `jpg` `jpeg` `pdf` |
| 路径 | 最多三级目录；每段以字母、数字、`_`、`-` 开头，只含字母数字和 `._-`，不能含 `..`，总长 ≤120 |

## 编译器

部署镜像里装的是 Tectonic 0.17.0（静态 musl 版），并设 `LATEX_COMPILER=tectonic`（`Dockerfile`）。Tectonic 是 XeTeX 内核，自动跑 BibTeX 和多遍编译，宏包按需从 TeX Live 镜像下载并缓存，`ctex` 中文可用。代码也支持 `latexmk` + XeLaTeX（需要完整 TeX Live），`auto` 模式下先找 Tectonic 再找 latexmk（`resolveRunner`，`apps/server/src/modules/documents/latex/service.ts`）。

两种引擎的命令行（`apps/server/src/modules/documents/latex/runner.ts`）：

```bash
tectonic -X compile main.tex --keep-logs --untrusted -Z continue-on-errors [--only-cached]
latexmk -xelatex -bibtex -f -interaction=nonstopmode -file-line-error \
        -no-shell-escape -latexoption=-no-shell-escape main.tex
```

`continue-on-errors` / `-f` 让有错误时也尽量出 PDF，行为和 Overleaf 一致：一个未定义的命令不应该让整篇论文看不到。

选型理由：Tectonic 是单个可执行文件，镜像里不用装几 GB 的 TeX Live；宏包缓存挂在持久卷（`LATEX_CACHE_DIR=/data/latex-cache`）上，第一次用到某个宏包时下载，之后命中缓存。代价是首次编译可能因为下载而变慢，这也是超时提示里专门提到“第一次用到某些宏包时需要下载”的原因。

能力探测结果缓存 60 秒（`CAPABILITY_TTL`）；前端据此决定显示「编译」还是退回浏览器打印（“服务器不能编译：打开打印页，选择“另存为 PDF””）。

### 配置

全部来自环境变量（`apps/server/src/modules/documents/latex/config.ts`）：

| 变量 | 默认 | 范围 | 作用 |
| --- | --- | --- | --- |
| `LATEX_COMPILER` | `auto` | auto / tectonic / latexmk / none | `none` 关闭编译 |
| `LATEX_TIMEOUT_MS` | 90000 | 5000–600000 | 单次编译超时 |
| `LATEX_MAX_CONCURRENCY` | 2 | 1–16 | 全站同时运行的编译进程数 |
| `LATEX_RATE_PER_MIN` | 20 | 1–1000 | 每个项目每分钟最多真正运行几次编译（命中缓存不算） |
| `LATEX_OFFLINE` | 关 | — | 只用缓存里的宏包，不联网下载 |
| `LATEX_SANDBOX` | `none` | none / bwrap | 用 bubblewrap 隔离编译进程 |
| `LATEX_CACHE_DIR` | `<STORAGE_DIR>/../latex-cache` | — | Tectonic 宏包缓存 |

固定上限（同文件）：源码总量 4 MB、图片总量 60 MB、生成的 PDF 50 MB、保留日志 800000 字符、内存里缓存的 PDF 总量 256 MB。

## 一次编译的流程

入口 `POST P/docs/:docId/latex/compile`（`apps/server/src/modules/documents/latex/routes.ts`），body 可带 `force`。编译只读文档、不改内容，所以**能看到文档就能编译**，访客和只读分享也可以。

```ts
compileLatex(docId, doc, { force }):
  runner  = 当前可用的编译器（没有 → 报错，说明原因）
  project = 读 Y.Doc：main.tex + files + assets
  hash    = sha256(engine + 每个文本文件的名字和内容 + 每张图片的 fileId/size/mime)
  if !force && 上次结果.hash == hash && 上次不是超时:
      return 上次结果（cached = true）               // 不占限流名额
  if 工程不合法: return rejected（原因写进日志）
  if 这篇文档正在编译:
      输入相同且不强制 → 等它结束，共用结果
      输入不同       → 等它结束后再跑
  checkRate(projectId)                               // 每分钟 20 次
  runCompile()
```

文档来源是“在线的那份 Y.Doc”：有人正在编辑时直接用 Hocuspocus 内存里的最新状态，否则从库里载入（`withDocumentSnapshot`，`apps/server/src/modules/documents/service.ts`）。前端点编译前会先等本地未确认的修改被服务端确认，最多等 4 秒（`waitSynced`，`apps/web/src/features/docs/editors/latex/compile/useLatexCompile.ts`），保证编译的是你刚刚敲进去的内容。

`runCompile` 的步骤（`apps/server/src/modules/documents/latex/service.ts`）：

:::steps
1. **排队**：拿全局编译槽位，满了就排队；排队的已有 12 个时直接返回“编译服务正忙，请稍后再试”（`MAX_WAITERS`）。
2. **建临时目录**：`mkdtemp` 一个 `srh-latex-*` 目录，写入全部文本文件；图片从项目文件夹按 `fileId` 复制进来。图片对应的项目文件被删掉或丢失时不中断，在日志末尾加一条说明。
3. **查参考文献库**：`\bibliography{…}` / `\addbibresource{…}` 引用了工程里没有的 `.bib` 时，在日志里写清楚在哪一行、后果是什么、怎么补（`missingBibNotes`）。见下文。
4. **运行编译器**：带超时、最小环境变量，可选沙箱。
5. **收结果**：读 `main.pdf`（超过 50 MB 丢弃；开头不是 `%PDF-` 也丢弃）、`main.log`、`main.blg`，拼上编译器输出和研协的提示。
6. **判定状态**：超时 → `timeout`；TeX 日志里有错误行、没生成 PDF、或退出码非 0 → `error`；否则 `success`。
7. **清理**：释放槽位，删除临时目录。
:::

结果里的 `pdfId` 是 PDF 内容 SHA-1 的前 20 位，前端拿它取 PDF：`GET P/docs/:docId/latex/pdf/:pdfId`。`pdfId` 没变时前端不重新下载。

## 隔离与安全

TeX 是图灵完备的语言，能读写文件、能（在开了 shell-escape 时）执行命令。编译用户提交的 TeX 源码要防的是两件事：读到服务器上的文件，以及拖垮服务器。研协设了几道关：

| 层 | 做法 | 出处 |
| --- | --- | --- |
| 源码检查 | 编译前扫描所有 `.tex`/`.sty` 等文件：带路径参数的命令（`\input`、`\include`、`\includegraphics`、`\usepackage`、`\openin`、`\XeTeXpicfile` 等 30 个）参数里不能有绝对路径、`~/`、盘符或 `..`；任何一行出现 `/proc/`、`/etc/`、`/home/` 等系统目录直接拒绝 | `findUnsafePath`，`apps/server/src/modules/documents/latex/project.ts` |
| 关闭 shell-escape | Tectonic 用 `--untrusted`；latexmk 用 `-no-shell-escape`，并设 `shell_escape=f` | `runner.ts` |
| 限制文件访问 | 设 `openin_any=p`、`openout_any=p`，TeX Live 只能读写工作目录内的文件 | `childEnv`，`runner.ts` |
| 最小环境变量 | 只传白名单（PATH、代理、证书、字体配置等），服务端的密钥不会进入 TeX 进程；`HOME`、`TMPDIR` 指向临时目录 | `ENV_PASSTHROUGH`，`runner.ts` |
| 进程组与超时 | 编译器在独立进程组里启动，超时或取消时连同 BibTeX、xdvipdfmx 子进程一起 `SIGKILL` | `execLimited`，`runner.ts` |
| 输出上限 | 编译器标准输出只收前 256 KiB；PDF ≤50 MB；日志 ≤800000 字符 | `MAX_OUTPUT_CHARS`、`config.ts` |
| 可选沙箱 | `LATEX_SANDBOX=bwrap` 时用 bubblewrap：`--unshare-all` 只保留网络，系统目录只读挂载，只有工作目录和宏包缓存可写，看不到服务端的文件和进程 | `wrapSandbox`，`runner.ts` |

源码检查的注释里写明了它“只是第一道防线”。部署镜像默认没有开 `LATEX_SANDBOX`，编译进程与服务端同在一个以非 root 用户（`node`）运行的容器里，容器本身是第二道边界（`Dockerfile`）。整体安全边界见 [安全边界](/engineering/security)。

被拒绝的工程不会运行编译器，返回 `status: rejected`，日志里是 `file:line:` 格式的原因，前端照样能定位到行：

```text
main.tex:12: 不能引用工程以外的文件（绝对路径或 ..）：\input{../secret}
请把需要的文件加到工程里，用相对路径引用。
```

## 限流、排队与缓存

| 机制 | 数字 | 触发时的提示 |
| --- | --- | --- |
| 全站并发 | 2 个编译进程 | — |
| 排队上限 | 12 个等待者 | “编译服务正忙，请稍后再试”（429） |
| 每项目频率 | 每分钟 20 次真正的编译，滑动窗口 | “编译太频繁了，请稍等一分钟再试”（429，带 `retryAfterMs`） |
| 同一文档 | 同时只跑一个；相同输入合并成一次 | — |
| 结果缓存 | 每篇文档保留最近一次结果；PDF 总量 256 MB，按文档 LRU 淘汰 | PDF 被淘汰后取 PDF 返回“PDF 已过期，请重新编译” |

数字来自 `apps/server/src/modules/documents/latex/config.ts` 与 `service.ts`。

缓存命中不占频率名额，所以“停止输入后自动编译”在你没改内容时几乎是免费的。超时的结果不缓存，下次会重试（宏包可能已经下载完了）。PDF 缓存只在进程内存里，服务重启后需要重新编译——这是刻意的：编译结果可以随时从源码重建，不值得占数据库或磁盘。

PDF 响应头按文档所在空间区分缓存策略：个人空间文档 `private, no-store`（分享随时可能收回），团队文档 `private, max-age=3600, immutable`（`pdfId` 就是内容哈希，内容变了 URL 也变）（`routes.ts`）。

### 前端的编译时机

`useLatexCompile`（`apps/web/src/features/docs/editors/latex/compile/useLatexCompile.ts`）：

- 点「编译」或按 <kbd>Ctrl</kbd>+<kbd>S</kbd>。
- 开着自动编译、PDF 视图可见时，停止输入 2.5 秒后自动编译（`AUTO_COMPILE_IDLE_MS = 2500`）；开关存在浏览器里。
- 编译进行中又有改动：当前这次结束后自动再编一次，中途的改动不会丢。
- 「强制重新编译」带 `force`，忽略缓存。

## 日志与问题定位

服务端把这些拼成一份日志返回：TeX 的 `main.log`、BibTeX 的 `main.blg`（`---- BibTeX（main.blg）----` 段）、编译器输出（去掉 ANSI 颜色和无害的 Fontconfig 报错），以及以「研协：」开头的说明（超时、图片丢失、PDF 过大、缺参考文献库）。超过 800000 字符时保留开头 30%、结尾 70%，中间写明省略了多少字符（`truncateLog`）——错误通常在开头，汇总和警告在结尾。

前端的 `parseTexLog`（`apps/web/src/features/docs/editors/latex/compile/texLog.ts`）把日志变成问题列表：

| 步骤 | 做法 |
| --- | --- |
| 拼回折行 | TeX 每 79 个字符折一行，正好 79 个字符的行与下一行拼起来 |
| 推断文件 | 按日志里的 `(文件名` 和 `)` 维护一个文件栈，得到每条错误所在的工程文件 |
| 识别错误 | 经典格式 `! 信息` + 后面的 `l.<行号>`；`-file-line-error` 格式 `./main.tex:12: 信息` |
| 识别警告 | `LaTeX Warning:`、`Package … Warning:`、未定义的引用与参考文献、Overfull / Underfull |
| 翻译 | 常见错误给出中文说明，例如“未定义的命令 \foo（拼写错误，或者忘了加载宏包）” |
| 标记可修 | 源码里的真错误标为可交给 AI 修复；缺参考文献、缺文件、排版提示不算 |

点问题跳到对应文件的对应行。AI 修复（`latex_fix`）会把出错片段连同行号、主文件导言区结构一起交给模型，要求只输出替换这几行的内容、导言区原样保留（`latexFixUserPrompt`，`apps/server/src/modules/documents/ai.ts`）；修完自动重新编译，并提示“已重新编译，还有 N 个错误”之类的结果。

### 缺参考文献库为什么单独查

`\bibliography{refs}` 指向的 `refs.bib` 不在工程里时，Tectonic 只给一句 “errors were ignored”，PDF 照样生成，只是所有 `\cite` 都显示成 `[?]`，很容易被当成编译成功。所以编译前单独扫一遍（`findMissingBibs`，`apps/server/src/modules/documents/latex/project.ts`），在日志里写一条以「研协：参考文献库缺失」开头的说明：在哪个文件第几行、后果是什么、怎么补；项目文件夹里恰好有同名文件时还会点明“它不属于这个 LaTeX 工程，编译时看不到”。

## agent 自检：compile_latex

agent 改完论文后用 `compile_latex` 工具编译（`apps/server/src/agents/tools/latex.ts`），走的就是上面同一个 `compileLatex`，有同样的缓存与限流。工具返回：

- `status`（success / error / timeout / rejected）；
- 错误列表：每个 `! …` 行配上随后的 `l.<行号>`，最多 12 条；
- 警告：未定义的引用和参考文献、缺失文件，最多 12 条；
- PDF 页数（数 `/Type /Page`）和日志最后 25 行。

工具描述要求 agent 在对人说“编译通过”“PDF 已验证”之前必须用它编一次，结论以它为准。编译器不可用时工具报错，并要求 agent 如实告诉用户没能在平台里验证。

## 常见问题

**第一次编译超时。** 新用到的宏包需要从网上下载，超过 90 秒会被终止。再编一次通常就好，已下载的宏包留在缓存里。

**PDF 出来了但引用全是 [?]。** 看日志里「研协：参考文献库缺失」那一行：`.bib` 文件要在编辑器文件栏里新建到工程中，放在项目文件夹里编译看不到。

**提示“不能引用工程以外的文件”。** 源码里用了绝对路径或 `..`。把文件加进工程，用相对路径引用。

**提示“编译太频繁了”或“编译服务正忙”。** 同一课题每分钟最多真正编译 20 次，全站同时只跑 2 个编译。稍等再试；内容没变时点「编译」直接返回缓存，不受限制。

**打开文档时显示“PDF 已过期，请重新编译”。** 服务重启过，或内存缓存淘汰了这篇的 PDF。重新编译即可。
