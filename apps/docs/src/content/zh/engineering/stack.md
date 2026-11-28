---
title: 技术选型与取舍
description: 研协前后端、数据库、实时通道、agent 运行时各用了什么技术，为什么这样选，代价是什么
group: 总览
order: 20
updated: 2026-11-25
---

这一页回答两个问题：研协（Thinkloft）的每一层用了什么技术，以及为什么。总的思路是「一个 TypeScript 单体 + 一个 PostgreSQL」：能在一个进程里做完的事不拆服务，能用数据库保证的一致性不引入第二个存储。下面每一节先给结论，再给理由和代价，数字后面标出处文件。

::diagram[stack]

## 一张表看全貌

| 层 | 选型 | 版本（`package.json`） | 代码位置 |
| --- | --- | --- | --- |
| 语言 | TypeScript，前后端与契约同一种语言 | `typescript ~6.0.3` | 根目录 `package.json` |
| 运行时 | Node.js | `engines.node >=22.12`；镜像 `node:24-alpine` | `package.json`、`Dockerfile` |
| 包管理 | pnpm workspace（monorepo） | `pnpm@11.21.0` | `pnpm-workspace.yaml` |
| HTTP 服务 | Fastify | `fastify ^5.12.7` | `apps/server/src/app.ts` |
| 实时事件 | `@fastify/websocket` + 自定义 JSON 帧 | `^11.3.4` | `apps/server/src/realtime/ws.ts` |
| 协同编辑 | Yjs CRDT + Hocuspocus | `yjs ^13.6.33`、`@hocuspocus/server ^4.7.1` | `apps/server/src/realtime/collab.ts` |
| 数据库 | PostgreSQL 16（生产）/ PGlite（开发、测试） | `pg ^8.23.1`、`@electric-sql/pglite ^0.5.11` | `apps/server/src/db/client.ts` |
| ORM 与迁移 | Drizzle ORM + drizzle-kit | `drizzle-orm ^0.45.4` | `apps/server/drizzle/`、`drizzle.config.ts` |
| 校验与契约 | zod，放在共享包 | `zod ^4.6.7` | `packages/shared/src/` |
| 模型调用 | OpenAI 兼容协议（官方 SDK） | `openai ^7.43.0` | `apps/server/src/agents/llm/` |
| MCP | 官方 MCP SDK（入站服务端 + 出站客户端） | `@modelcontextprotocol/sdk ^1.32.2` | `modules/mcp/`、`agents/mcp/` |
| 前端框架 | React + React Router | `react ^19.3.1`、`react-router ^8.5.0` | `apps/web/src/app/` |
| 前端数据 | TanStack Query（服务端状态）+ zustand（本地状态） | `^5.104.5`、`^5.0.16` | `apps/web/src/lib/`、`components/layout/layout-store.ts` |
| 样式与构建 | Tailwind CSS 4 + Vite 8（Rolldown） | `tailwindcss ^4.3.3`、`vite ^8.3.5` | `apps/web/vite.config.ts` |
| 测试 | Vitest | `vitest ^5.0.5` | 各包 `*.test.ts` |

## 仓库结构

一个 pnpm monorepo，五个包：

| 包 | 内容 | 产物 |
| --- | --- | --- |
| `apps/server`（`@srh/server`） | Fastify 服务、agent 运行时、迁移 | `dist/index.js`（服务）、`dist/migrate.js`（独立迁移） |
| `apps/web`（`@srh/web`） | 平台前端 SPA | `apps/web/dist`，由服务端同进程托管 |
| `packages/shared`（`@srh/shared`） | 实体类型、zod 校验、REST 输入、WS 事件与协议、错误码、ID 规则、i18n | 不单独构建，被前后端直接引用 |
| `apps/landing` | 落地页 | 静态站，不进应用镜像 |
| `apps/docs` | 本使用说明站 | 静态站，托管在 `/docs/` |

服务端用 tsup 打包：入口 `src/index.ts` 和 `src/db/migrate-cli.ts`，目标 `node22`、ESM，`@srh/shared` 打进产物（`noExternal`），第三方依赖保持 external，由镜像里的 `node_modules` 提供（`apps/server/tsup.config.ts`）。

### 共享契约包

`packages/shared` 是前后端之间唯一的「接口文件」。同一份 zod schema 在前端做表单校验、在后端做请求校验，事件类型和 WebSocket 帧也定义在这里，所以改了字段两边会同时报类型错误，不会出现「前端以为有、后端早删了」。

几条贯穿全站的约定都在这个包里：

- **ID**：`<前缀>_<26 位 ULID>`，例如项目 `prj_…`、线程 `thr_…`、认领 `clm_…`。ULID 按时间可排序，可直接当分页游标；前缀让日志和链接一眼看出对象类型（`packages/shared/src/ids.ts`）。
- **错误形状**：所有 4xx/5xx 都是 `{ "error": { "code", "message", "details"? } }`，`message` 是给用户看的中文，`code` 给程序判断（`packages/shared/src/errors.ts`）。
- **接口前缀**：业务接口统一在 `/api/v1`（`packages/shared/src/api.ts`），健康检查 `/api/health` 例外。

常见错误码与 HTTP 状态（`packages/shared/src/errors.ts`）：

| code | 状态 | 什么时候出现 |
| --- | --- | --- |
| `validation_failed` | 422 | 请求不符合 zod schema；`details.issues` 带逐字段原因 |
| `not_found` | 404 | 对象不存在，或你不是该项目成员（不区分两者） |
| `version_conflict` | 409 | 乐观并发：基于的版本已过期，`details.current` 带最新对象 |
| `claim_conflict` | 409 | agent 认领的资源已被独占，`details.claims` 带冲突认领 |
| `rate_limited` | 429 | 触发限流 |
| `insufficient_credits` | 402 | 余额不足，需先充值 |
| `llm_unavailable` | 503 | 模型未配置或上游不可用 |

校验失败时，如果第一条原因是中文就直接显示它，多条时注明「另有 N 处要修改」；zod 默认的英文提示不直接给用户看，退回「提交的内容不符合要求」（`apps/server/src/lib/http.ts`）。

## 后端：Fastify 单体

服务端是一个 Fastify 应用，`buildApp` 组装、`index.ts` 监听（`apps/server/src/app.ts`、`apps/server/src/index.ts`）。业务按模块组织：一个模块一个目录，导出 `ModuleDef`，`register` 里注册的路由自动挂到 `/api/v1` 下（`apps/server/src/modules/types.ts`）。当前注册了 30 个业务模块，外加不带版本前缀的健康检查（`apps/server/src/modules/index.ts`）。

模块之间的约定（`apps/server/src/modules/types.ts`）：

- 只通过 `app.ctx` 拿 `db`、`bus`、`config`，不直接读环境变量；环境变量只在 `config.ts` 读一次并用 zod 校验（`apps/server/src/config.ts`）。
- 写操作之后必须发对应事件，见 [事件总线与实时推送](/engineering/realtime)。
- 模块之间不互相 import 路由，需要复用的逻辑放 `service.ts` 显式导出。

几个全局参数：

| 参数 | 值 | 出处 |
| --- | --- | --- |
| REST 请求体上限 | 20 MB | `apps/server/src/app.ts`（`bodyLimit`） |
| WebSocket 单帧上限 | 5 MB | `apps/server/src/app.ts`（`maxPayload`） |
| 项目共享文件单个上限 | 20 MB | `apps/server/src/modules/files/service.ts`（`MAX_FILE_BYTES`） |
| 反向代理请求体上限 | 200 MB | `deploy/Caddyfile`、`deploy/nginx/srh.conf.template` |

启动顺序固定为五步：读配置 → 连数据库 →（可选）迁移 → 注册接口与协作服务 → 监听端口，之后才启动 agent 运行时；收到 `SIGINT`/`SIGTERM` 时先停运行时，再关 HTTP，最后关数据库（`apps/server/src/index.ts`）。

**为什么选 Fastify**：它原生支持 WebSocket 插件、请求生命周期钩子和 `inject` 测试（不开端口就能跑完整请求），而且 REST、`/ws`、`/collab`、`/mcp` 可以挂在同一个实例上共用鉴权代码。测试直接 `buildApp` 再 `app.inject` / `injectWS`（`apps/server/src/app.ts` 注释）。

## 数据库：PostgreSQL + Drizzle，开发用 PGlite

生产用 PostgreSQL 16（`docker-compose.yml` 的 `postgres:16-alpine`）。连接池上限 10、建连超时 3000 ms；空闲连接出错（例如 Postgres 重启）只记日志不让进程崩，下一次查询自动重连（`apps/server/src/db/client.ts`）。

开发和测试用 PGlite：一个编译成 WASM 的 PostgreSQL，`DATABASE_URL` 留空就用本地目录，`pglite:memory` 用内存库。两种驱动共用同一套 schema 和查询代码，业务代码只依赖 `Db` 类型（`apps/server/src/db/client.ts`）。CI 的镜像冒烟测试也是用 PGlite 在容器里启动后探 `/api/health`（`.github/workflows/ci.yml`）。

| 事实 | 值 | 出处 |
| --- | --- | --- |
| 表定义 | 84 张（`pgTable`） | `apps/server/src/db/schema/*.ts` |
| 迁移文件 | 34 个（`0000_init` 到 `0033_agent_context_usage`） | `apps/server/drizzle/` |
| 健康检查数据库超时 | 3 s | `apps/server/src/db/client.ts`（`timed`） |

**为什么只用一个 Postgres**：研协里最关键的一致性要求是「业务数据和事件同时写入或同时不写」，这只需要一个数据库事务就能保证（见 [实时同步](/engineering/realtime)）。认领、积分账本、乐观并发版本号也都靠行级约束和事务。再引入 Redis 或消息队列，就要处理两个存储之间的不一致，对一个课题组规模的部署不划算。半结构化的数据（研究空间实体、事件负载、设置）用 `jsonb` 列，避免频繁加表。

**为什么开发用 PGlite**：新人克隆仓库后不用装 Postgres 就能跑起后端和全部测试，而且跑的是真的 PostgreSQL 方言，不会出现「SQLite 上能过、线上挂」。

## 实时：进程内事件总线 + 两条 WebSocket

- `/ws`：项目事件、agent 流式输出、在线状态。帧格式和断线补发见 [事件总线与实时推送](/engineering/realtime)。
- `/collab/:documentId`：Hocuspocus 协议，承载富文本、表格、幻灯片、LaTeX、Notebook 的 Yjs 文档，见 [协同文档](/engineering/collab)。

事件总线是进程内的内存广播，事件本身持久化在 `events` 表。总线代码的注释写明了扩展方向：多实例部署时在 `bus.ts` 内部换成 Postgres `LISTEN/NOTIFY`，调用方不变（`apps/server/src/realtime/bus.ts`）。

**为什么协同编辑用 CRDT（Yjs）而不是 OT 或加锁**：研协的协同对象里有 agent。agent 一次可能改几百字、耗时几十秒，用锁会让人等，用 OT 需要一个中心服务器严格排序每个操作。CRDT 的合并与到达顺序无关，人和 agent 各写各的，断网的修改回来后也能合并。浏览器端还用 `y-indexeddb` 把每篇文档缓存在本机，库名按「用户 + 文档」区分，断网时的修改刷新后仍在，连上后由 Yjs 自动补发（`apps/web/src/features/docs/collab/localCache.ts`）。代价是 CRDT 只解决「字符级不丢」，解决不了「两个 agent 想法冲突」，所以另有 [认领与冲突预警](/engineering/claims) 和 [改动提案](/engineering/versioning) 两层。

## agent 运行时：同进程调度

agent 运行时不是独立服务，而是在 HTTP 服务监听之后由 `startAgentRuntime` 在同一进程里启动：订阅总线事件、决定唤醒谁、调度 turn（`apps/server/src/index.ts`、`apps/server/src/agents/runtime/index.ts`）。

| 参数 | 默认值 | 出处 |
| --- | --- | --- |
| 全局并发 turn 上限 | 4 | `apps/server/src/agents/runtime/index.ts`（`maxConcurrent`） |
| 每会话串行，会话锁时长 | 10 分钟 | `apps/server/src/agents/runtime/turn.ts`（`LOCK_MS`） |
| 停滞判定 | 20 分钟 | `apps/server/src/agents/runtime/index.ts`（`stallMs`） |
| 看守与定时任务检查间隔 | 30 秒 | `apps/server/src/agents/runtime/index.ts`（`tickMs`） |
| 模型 SDK 自动重试 | 2 次 | `apps/server/src/agents/llm/client.ts`（`maxRetries`） |

会话锁记在 `agent_sessions.locked_by` / `locked_until` 两列里，而不是进程内存：即使进程意外重启，过期的锁也会被看守回收，会话重新排队（`apps/server/src/agents/runtime/index.ts`）。一轮 turn 的完整流程见 [一轮 turn 的执行](/engineering/turn)。

**为什么用 OpenAI 兼容协议**：DeepSeek、OpenRouter（通义千问、智谱 GLM、Kimi、Claude、GPT、Gemini）、本机的 OpenVINO Model Server 或 Ollama 都提供 OpenAI 兼容接口，一个 SDK 就能接所有服务商，换模型只改配置。推理强度在不同模型上的翻译、重试和回退见 [模型路由与选择考量](/engineering/models)。

**为什么 prompt 放文件而不是写死在代码里**：所有角色的 system prompt 是 `apps/server/prompts/` 下的 Markdown 文件，运行时读取，镜像里放在 `/app/prompts`（`Dockerfile`、`apps/server/prompts/README.md`）。这样改 prompt 的 diff 可读，也能单独审阅和标版本号。

## 前端：React SPA

前端是一个 React 19 单页应用，路由用 React Router，服务端数据用 TanStack Query 缓存，纯前端状态（布局、输入框草稿、附件、提示条）用 zustand。

几个与体验直接相关的做法：

- **按页面懒加载**：编辑器等大依赖跟着各自页面加载；列表页的查询定义静态引入，进入页面前先用同一个查询键预取首屏数据，进入后不再显示骨架屏（`apps/web/src/app/lazy-routes.ts`）。
- **分块策略**：React、motion、首屏图标各合成一块，懒加载页面的图标另成一块（`apps/web/vite.config.ts`）。
- **部署子路径**：前端在构建时通过 `VITE_BASE_PATH` 知道自己挂在哪个前缀下（线上是 `/app/`），资源、路由、API、WebSocket 地址都带上它（`apps/web/vite.config.ts`、`Dockerfile`）。
- **缓存**：`/assets/` 下是带内容哈希的文件，`Cache-Control: public, max-age=31536000, immutable`；`index.html` 每次重新验证（`no-cache`），否则部署后旧页面会引用已经不存在的分块（`apps/server/src/app.ts`）。找不到的带扩展名路径返回 404 而不是回退成 `index.html`，前端据此识别「需要刷新」。
- **界面语言**：界面文案以中文原文为键（`tr('…')`），英文词典在 `apps/web/src/i18n/en/`。

各类编辑器用的库：

| 对象 | 编辑器 / 引擎 | 协同绑定 |
| --- | --- | --- |
| 富文本文档 | Tiptap 3（ProseMirror） | `@tiptap/extension-collaboration`、`collaboration-caret` |
| LaTeX 源码、Notebook 单元格 | CodeMirror 6 | `y-codemirror.next` |
| 表格 | 自研表格引擎 + `fast-formula-parser` + `@formulajs/formulajs`，`exceljs` 导入导出 | Yjs |
| 幻灯片 | 自研，页序用 `fractional-indexing`，`pptxgenjs` 导出、`pptxtojson` 导入 | Yjs |
| 研究空间画布 | `@xyflow/react` | — |
| PDF 阅读、LaTeX 预览 | `pdfjs-dist` | — |

渲染外部或模型生成的 HTML 前一律经 DOMPurify 清洗（`apps/web/src/features/docs/editors/rich/lib/markdown.ts` 等）。

## 服务端依赖的外部能力

这些能力都在应用镜像里或 Compose 内网中，不对公网开放端口：

| 能力 | 实现 | 说明 |
| --- | --- | --- |
| LaTeX 编译 | Tectonic 0.17.0（XeTeX），宏包按需下载到持久卷 | `Dockerfile`；见 [LaTeX 编译](/engineering/latex) |
| Notebook 导出 PDF | 镜像内无头 Chromium + Noto CJK 字体 | `Dockerfile`（`PDF_CHROMIUM_PATH`） |
| 图片 OCR | tesseract.js（WASM），语言包 `chi_sim` + `eng`，首次使用时下载并缓存 | `apps/server/src/agents/vision/ocr.ts` |
| 网页正文抽取 | `@mozilla/readability` + `linkedom` | `apps/server/src/websearch/extract.ts` |
| 联网搜索 | 自托管 SearXNG，不可用时退回 DuckDuckGo | `apps/server/src/config.ts`；见 [联网搜索与抓取](/engineering/web-search) |
| 论文版面解析 | GROBID 0.9.1（CRF，纯 CPU），连不上时降级为逐页纯文本 | `docker-compose.yml`；见 [文献解析](/engineering/library) |
| 投稿稿件排版 | `press-renderer` 容器（无网络、只读文件系统） | `docker-compose.yml`；见 [模拟出版](/engineering/publishing) |
| Notebook 内核 | 按项目起的隔离容器，只能经 `pypi-proxy` 访问 PyPI | `apps/server/src/sandbox/`；见 [Notebook 内核与隔离](/engineering/notebooks) |
| 定时任务 | `croner` 解析 cron 表达式 | `apps/server/src/modules/routines/service.ts` |
| 找回密码邮件 | Resend HTTP API 或 SMTP（nodemailer） | `apps/server/src/config.ts`、`apps/server/src/mail/` |

## 取舍与已知代价

| 决定 | 换来了什么 | 代价 | 缓解 |
| --- | --- | --- | --- |
| 单进程单体，不拆微服务 | 一个镜像、一条 `docker compose up` 就能部署；鉴权和事件只有一份实现 | 只能单实例运行，水平扩展需要先改总线和在线状态 | 总线接口已为 `LISTEN/NOTIFY` 预留；见 [单实例边界](/engineering/realtime#单实例边界) |
| 只用 Postgres，不加 Redis / 队列 | 业务写入和事件在同一事务里，没有双写不一致 | 限流计数、在线状态在进程内存，重启即清零 | 这些都是可丢的软状态；会话锁等关键状态在数据库 |
| CRDT 而不是锁 | 人和 agent 同时写不阻塞，离线可合并 | 合并结果可能语义不通（两段话各自通顺、拼起来重复） | 认领与冲突预警、改动提案逐块审阅 |
| 前后端同语言 + 共享 zod 契约 | 字段改动两端同时报错，校验规则只写一次 | 前端打包时要避免把整个契约包拉进首屏 | 构建时把 `packages/shared` 标为无副作用，未用到的 schema 不执行（`apps/web/vite.config.ts`） |
| OpenAI 兼容协议 | 一个 SDK 接所有服务商，含本机模型 | 各家对推理强度、工具调用的细节不一致 | 按模型格式翻译参数，见 [模型路由](/engineering/models) |
| agent 运行时与 HTTP 同进程 | 运行时直接复用数据库连接、总线和鉴权 | 一个长 turn 占用的是同一个进程的事件循环和内存 | 全局并发上限 4，模型调用是异步 I/O，不阻塞请求处理 |

## 构建与检查

CI 在每个 PR 和 `main` 推送上跑两个任务（`.github/workflows/ci.yml`）：

:::steps
1. **check**：Node 24 + pnpm，依次 `format:check`（Prettier）→ `lint`（ESLint）→ `typecheck`（每个包 `tsc --noEmit`）→ `test`（Vitest）→ `build`。
2. **docker**：构建应用镜像，用 PGlite 在容器里启动，30 次、每次间隔 2 秒探测 `/api/health`，任一次成功即通过。
:::

本地一条命令跑同样的检查：`pnpm check`（lint + typecheck + test，见根目录 `package.json`）。镜像怎样构建和上线见 [部署、迁移与运维](/engineering/deployment)。
