---
title: 部署、迁移与运维
description: 研协的容器拓扑、镜像构建、一次部署的完整流程、数据库迁移策略、备份恢复和日常运维
group: 安全与部署
order: 790
updated: 2026-11-25
---

研协（Thinkloft）按「单台 Linux 服务器 + Docker Compose」自托管，线上实例是 `https://co.thinkloft.io/app/`。这一页写清楚服务器上跑着哪些容器、镜像怎么构建、`deploy.sh` 每一步做了什么、数据库结构怎样升级，以及出问题时怎么查、怎么恢复。部署脚本都在仓库的 `deploy/` 目录，Compose 定义在根目录 `docker-compose.yml`。

::diagram[deployment]

## 拓扑

浏览器只连宿主机上的反向代理。代理把请求转给只绑在 `127.0.0.1` 上的 `app` 容器；其余容器都在 Compose 内网里，不发布端口（`docker-compose.yml`）。

| 服务 | 镜像 | 网络 | 持久化 | 资源限制 |
| --- | --- | --- | --- | --- |
| `app` | `srh-app:latest`（本仓库 `Dockerfile`） | `default` + `dockerapi` | 卷 `storage`、`latex-cache`、`ocr-lang`；只读挂 `press-socket` | — |
| `db` | `postgres:16-alpine` | `default` | 卷 `pgdata` | — |
| `press-renderer` | `deploy/press-renderer` | `network_mode: none` | 卷 `press-socket` | 内存 900m、1.5 CPU、128 进程 |
| `pypi-proxy` | `deploy/pypi-proxy`（tinyproxy） | `default` | — | 内存 64m |
| `searxng` | `searxng/searxng:2026.10.25-54ca1d9cf` | `default` | 只读挂 `deploy/searxng/settings.yml` | 内存 512m、1 CPU |
| `docker-proxy` | `tecnativa/docker-socket-proxy` | 仅 `dockerapi`（`internal: true`） | 只读挂宿主机 `docker.sock` | — |
| `grobid` | `grobid/grobid:0.9.1-crf` | `default` | — | 内存 4g、内存+swap 5g（可在 `.env` 调） |

几点设计：

- **`app` 不直接挂 `docker.sock`**。它要按项目起 Notebook 内核容器，但只能经 `docker-proxy` 调用 Docker API；`docker-proxy` 所在的 `dockerapi` 网络是 `internal`，只有 `app` 连得到（`docker-compose.yml`）。
- **排版容器完全断网**：`press-renderer` 用 `network_mode: none`、只读根文件系统、`cap_drop: [ALL]`、`no-new-privileges`，`/tmp` 是 300 MB 的 tmpfs；它和 `app` 之间只通过共享卷里的 Unix socket 通信（`PRESS_RENDER_SOCKET=/run/press/render.sock`）。
- **内核镜像不由 Compose 运行**：`deploy.sh` 单独构建 `srh-kernel:latest`，`app` 运行时按需起容器，每个项目一个 internal 网络。隔离细节见 [Notebook 内核与隔离](/engineering/notebooks) 和 [安全边界](/engineering/security)。

服务器上的目录（`deploy/README.md`）：

| 路径 | 用途 |
| --- | --- |
| `/opt/yanxie/app` | 仓库检出，由 `deploy.sh` 管理，不要手改 |
| `/opt/yanxie/.env` | 生产环境变量，权限 600；`app/.env` 是指向它的软链 |
| `/opt/yanxie/tools/deploy` | 部署工具副本，每次部署刷新 |
| `/opt/yanxie/backups` | 数据库和文件备份，保留 14 天 |
| `/opt/yanxie/deploy-history.log` | 每次成功部署的时间和提交 |
| `/opt/yanxie/docs` | 本说明站的静态产物，反向代理按 `/docs/*` 托管（`apps/docs/CONTENT.md`） |

## 镜像构建

`Dockerfile` 是多阶段构建，最终只有一个应用镜像，Node 进程同时托管前端产物：

| 阶段 | 基础镜像 | 做什么 |
| --- | --- | --- |
| `base` | `node:24-alpine` | 装 `pnpm@11.21.0` |
| `deps` | `base` | 只拷各包 `package.json` 和 lockfile，`pnpm install --frozen-lockfile`，利用层缓存 |
| `build` | `deps` | 带 `VITE_BASE_PATH` 构建前端 → tsup 打包后端 → `pnpm deploy --prod` 抽出生产依赖 |
| `tectonic` | `alpine:3.22` | 下载 Tectonic 0.17.0 静态 musl 版（支持 amd64 / arm64） |
| `runtime` | `node:24-alpine` | 装 Chromium、Noto CJK 字体；拷入 `dist/`、`drizzle/`、`prompts/`、`web/`；以 `node` 用户运行 |

运行时镜像的关键环境变量写死在 `Dockerfile` 里：端口 8787、`WEB_DIST_DIR=/app/web`、`STORAGE_DIR=/data/storage`、`MIGRATIONS_DIR=/app/drizzle`、`PROMPTS_DIR=/app/prompts`、`LATEX_CACHE_DIR=/data/latex-cache`、`OCR_LANG_DIR=/data/ocr-lang`。

镜像自带健康检查：每 15 秒、超时 5 秒、启动宽限 20 秒、连续 5 次失败判为不健康，探测的是 `http://127.0.0.1:8787/api/health`（`Dockerfile`）。

:::note 为什么前端子路径要在构建时定
前端的资源地址、路由、API 和 WebSocket 地址都要带上部署前缀（线上是 `/app/`），这些在 Vite 构建时写进产物。所以 `.env` 里的 `WEB_BASE_PATH` 经 Compose 作为构建参数 `VITE_BASE_PATH` 传进 `Dockerfile`，改了必须重新部署才生效（`docker-compose.yml`、`deploy/README.md`）。服务端不需要知道前缀：反向代理剥掉前缀再转发。
:::

## 第一次部署

:::steps
1. **初始化服务器**：以 root 运行 `deploy/bootstrap-server.sh`（可重复执行）。它只在缺失时安装 Docker 和 Compose；没有 swap 才建（默认 4G）；ufw 未启用时放行 22/80/443 并启用，已启用时只追加规则；生成只读的 GitHub deploy key；生成 `.env`（随机的 `SESSION_SECRET` 和数据库密码）；配置反向代理；写入每天 03:30 的备份任务。已有的 `.env` 和 key 不会被覆盖（`deploy/bootstrap-server.sh`）。
2. **加 deploy key**：仓库是私有的，把脚本打印的公钥加到仓库的只读 Deploy keys，再跑一次 bootstrap 完成克隆。
3. **填配置**：编辑 `/opt/yanxie/.env`，至少填模型服务商的 key；对外地址 `PUBLIC_URL` 改成域名形式（例如 `https://域名/app`，结尾不带斜杠）。
4. **部署**：`bash /opt/yanxie/tools/deploy/deploy.sh`。
:::

`bootstrap-server.sh` 生成 Docker 的 `daemon.json` 时把容器日志限制为单文件 20 MB、保留 5 个（只在文件不存在时写）。

:::warning 生产环境必须换掉 SESSION_SECRET
`NODE_ENV=production` 时，如果 `SESSION_SECRET` 以 `dev-insecure` 开头、是示例占位值或短于 32 位，进程启动即报错退出（`apps/server/src/config.ts`）。bootstrap 生成的是 `openssl rand -hex 32`，满足要求。
:::

## 一次部署做了什么

`deploy.sh` 可重复执行，默认部署 `origin/main`，也可以传分支或提交：`deploy.sh <分支或提交>`（`deploy/deploy.sh`）。

:::steps
1. **自我复制再执行**：脚本位于会被 `git checkout` 改写的目录里，所以先拷到临时文件再 `exec`，避免运行中途被替换。
2. **加锁**：`flock` 锁 `/opt/yanxie/.deploy.lock`，同一时间只允许一个部署，否则报「已有部署在进行」。
3. **拉代码**：`git fetch --prune`，切到目标提交（detached），`reset --hard` 并清理未跟踪文件（保留 `.env`）。
4. **备份**：如果 `db` 容器在运行，先跑 `backup.sh`；备份失败只告警，继续部署。
5. **构建**：`docker compose build --pull`；再单独构建 Notebook 内核镜像。
6. **启动**：`docker compose up -d --remove-orphans`。`DB_AUTO_MIGRATE=true`（Compose 默认）时应用启动自动迁移；也可以设 `MIGRATE_CMD="node dist/migrate.js"` 显式执行。
7. **等健康**：每 3 秒探一次 `/api/health`，最多 60 次（约 3 分钟）。
8. **收尾**：刷新反向代理配置 → 重装内核防火墙规则 → 往 `deploy-history.log` 记一行 → 只清理本项目（Compose 标签过滤）的悬空镜像，不碰同机其他服务。
:::

健康检查一直不通过时，脚本打印 `docker compose ps` 和最近 80 行日志，以非 0 退出。

部署工具保留一份副本在 `/opt/yanxie/tools/deploy`：如果目标提交里没有 `deploy/` 目录（例如临时试部署一个应用分支），脚本自动改用副本里的 `proxy.sh` 和 `backup.sh`。

### 健康检查返回什么

`GET /api/health`（不带 `/v1`）返回 `status`、`version`、`uptimeSec`、`db`（驱动、是否可用、往返毫秒数）和 `llm`（是否配置、默认模型）。数据库 3 秒内有响应返回 200 `status: ok`，否则 503 `status: degraded`（`apps/server/src/modules/health/index.ts`、`apps/server/src/db/client.ts`）。注意它不检查模型服务商是否可达：模型 key 失效时健康检查仍是 200，问题会在 agent 调用时以 `llm_unavailable` 暴露。

## 反向代理

`deploy/proxy.sh` 自动选择：机器上 nginx 在运行就新增一个独立站点 `srh.conf`（只监听 `PUBLIC_PORT`，变量名带 `srh_` 前缀），否则安装 Caddy。两种模板做的事一样（`deploy/Caddyfile`、`deploy/nginx/srh.conf.template`）：

| 项 | 设置 |
| --- | --- |
| WebSocket | `/ws`、`/collab` 透传 Upgrade，读超时 1 小时 |
| 请求体上限 | 200 MB |
| 压缩 | Caddy zstd/gzip；nginx gzip |
| 安全响应头 | `X-Content-Type-Options: nosniff`、`Referrer-Policy: strict-origin-when-cross-origin`、`X-Frame-Options: SAMEORIGIN`、CSP `frame-ancestors 'self'; base-uri 'self'; object-src 'none'; form-action 'self'` |
| 静态资源缓存 | `/assets/*` 覆盖为 `public, max-age=31536000, immutable` |
| 访问日志 | Caddy 按 20 MiB 滚动、保留 5 份 |

配置有变化才重载；`nginx -t` 或 `caddy validate` 失败时自动回滚到上一份，不让坏配置影响同机其他站点（`deploy/proxy.sh`）。域名、子路径这类服务器本地的站点配置放在 `/etc/caddy/conf.d/*.caddy`，部署不会覆盖。

挂在子路径下时，代理用 `handle_path /app/*` 剥掉前缀再转发，同时 `PUBLIC_URL` 要写成带前缀的形式，因为通知里的链接和 WebSocket 的来源检查都靠它（`deploy/README.md`）。在代理后面时 `TRUST_PROXY` 要为 true，应用才信任 `X-Forwarded-*` 头（`apps/server/src/config.ts`，Compose 默认 true）。

## 数据库迁移

### 怎样产生迁移

迁移由 drizzle-kit 从 TypeScript schema 生成：改完 `apps/server/src/db/schema/*.ts` 后运行 `pnpm db:generate`，产物是 `apps/server/drizzle/NNNN_名字.sql` 加 `meta/` 下的快照（`apps/server/drizzle.config.ts`）。多人并行开发时先 rebase 到最新 `main` 再生成，保证编号连续。当前共 34 个迁移，从 `0000_init` 到 `0033_agent_context_usage`。

### 怎样执行

| 方式 | 命令 | 什么时候用 |
| --- | --- | --- |
| 启动时自动 | `DB_AUTO_MIGRATE=true`（默认） | 正常部署 |
| 镜像内独立执行 | `node dist/migrate.js` | `DB_AUTO_MIGRATE=false` 时，由 `deploy.sh` 的 `MIGRATE_CMD` 调用 |
| 开发机 | `pnpm db:migrate` | 本地 |

迁移目录按顺序查找：`MIGRATIONS_DIR` 环境变量 → 源码相对路径 → 构建产物相对路径 → 当前目录下的 `drizzle/`，以存在 `meta/_journal.json` 为准（`apps/server/src/db/migrate.ts`）。迁移在「连上数据库之后、注册接口之前」执行，迁移失败进程直接退出，不会带着半升级的结构对外服务（`apps/server/src/index.ts`）。

### 迁移策略

- **只向前，不写回滚脚本**。出了问题的恢复手段是部署前自动做的那份备份（见下文），而不是 down 迁移。
- **下线功能时数据迁移和删表分开**。例如下线实验记录时，`0017_retire_feature_data.sql` 先删除实验专属的 Notebook，但保留研究空间内容和历史里仍引用的那些；`0018_retire_features.sql` 再删表删列。2026-11-19 的精简（`0027_streamline_workspace.sql`）同样先把旧看板、审阅相关的收件箱条目和事件挑进临时表再删除。
- **加列优先可空**。例如 `0033_agent_context_usage.sql` 只给 `agent_sessions` 加一个可空的 `jsonb` 列，旧数据不需要回填。

:::tip 迁移失败时
部署日志停在「等待健康检查」，最后打印的容器日志里有 SQL 报错。此时数据库要么停在迁移前（迁移整体失败），要么需要用部署前的备份恢复。先 `deploy.sh <上一个提交>` 回到旧代码；如果旧代码不认新结构，再按下文恢复数据库。上一个成功的提交可以在 `/opt/yanxie/deploy-history.log` 里查到。
:::

## 备份与恢复

`backup.sh` 每天 03:30 由 `/etc/cron.d/srh-backup` 运行，每次部署前也会运行一次，日志在 `/var/log/srh-backup.log`（`deploy/README.md`）。

| 备份内容 | 方式 | 文件名 |
| --- | --- | --- |
| PostgreSQL | `pg_dump -Fc`（自定义格式） | `db-YYYYMMDD-HHMMSS.dump` |
| 上传文件等 | 打包 `app` 容器的整个 `/data` 目录 | `files-YYYYMMDD-HHMMSS.tar.gz` |

写入时先写 `.partial` 再改名，中途失败不会留下看似完整的半截文件；备份目录权限 700、`umask 077`；超过 14 天的备份自动删除，可用 `KEEP_DAYS` 调整（`deploy/backup.sh`）。

`/data` 里有什么（`apps/server/src/db/schema/*.ts` 注释、`Dockerfile`）：

| 路径 | 内容 |
| --- | --- |
| `/data/storage/<projectId>/…` | 项目共享文件夹里的文件 |
| `/data/storage/_private/<projectId>/` | 个人文献库的私有文件 |
| `/data/storage/research-snapshots/…` | 研究空间快照 |
| `/data/storage/feedback/…`、`_avatars/` | 反馈附件、自定义头像 |
| `/data/latex-cache` | Tectonic 宏包缓存（可重新下载） |
| `/data/ocr-lang` | OCR 语言包（可重新下载） |

恢复命令（在 `/opt/yanxie/app` 下执行）：

```bash
# 恢复数据库
docker compose -p srh --env-file /opt/yanxie/.env exec -T db \
  pg_restore -U srh -d srh --clean --if-exists < /opt/yanxie/backups/db-YYYYMMDD-HHMMSS.dump
# 恢复上传文件
docker compose -p srh --env-file /opt/yanxie/.env exec -T app \
  tar -C /data -xzf - < /opt/yanxie/backups/files-YYYYMMDD-HHMMSS.tar.gz
```

:::warning 数据库和文件要成对恢复
数据库里记着文件的路径，文件本体在 `/data`。只恢复其中一个，会出现「列表里有、点开 404」或「磁盘上有、界面看不到」。用同一时间戳的两份备份一起恢复。
:::

## 配置项分组

所有环境变量只在 `apps/server/src/config.ts` 里读取一次并用 zod 校验，其他模块不直接读 `process.env`；变量说明见根目录 `.env.example`。空字符串视为未设置。按用途分组：

| 组 | 主要变量 | 默认 |
| --- | --- | --- |
| 基础 | `PUBLIC_URL`、`SESSION_SECRET`、`TRUST_PROXY`、`LOG_LEVEL` | 生产必须设置 `SESSION_SECRET` |
| 数据库 | `DATABASE_URL`、`DB_AUTO_MIGRATE` | 空 = PGlite；自动迁移开 |
| 模型 | `LLM_BASE_URL`、`LLM_API_KEY`、`LLM_PROVIDERS`、`OPENROUTER_API_KEY`、`LLM_DEFAULT_EFFORT` | 主服务商 DeepSeek，默认强度 `high` |
| 上下文 | `AGENT_CONTEXT_TOKENS`、`AGENT_OUTPUT_RESERVE_TOKENS` | 128000 / 16000 |
| 本机模型 | `LOCAL_LLM_*`、`HYBRID_ROUTES`、`HYBRID_REDACT` | 不配则全部走云端；脱敏默认开 |
| 联网 | `AGENT_WEB`、`SEARXNG_URL`、`WEB_SEARCH_FALLBACK` | 代码默认关，Compose 默认开 |
| 内核 | `KERNEL_MODE`、`KERNEL_CPUS`、`KERNEL_MEMORY_MB`、`KERNEL_IDLE_MINUTES`、`KERNEL_MAX_RUNNING` | Compose：docker、2 核、2048 MB、60 分钟、3 个 |
| 文献 | `PAPER_PARSER`、`GROBID_URL`、`PAPER_PARSE_TIMEOUT_SEC` | grobid、300 秒 |
| 计费 | `BILLING_ENABLED`、`BILLING_MARKUP`、`BILLING_SIGNUP_CREDITS` | 关、1.6 倍、14000 积分 |
| 外部接入 | `API_TOKENS_ENABLED`、`MCP_ENABLED`、`NOTIFY_ENABLED` | 全部关，见 [外部接入](/engineering/integrations) |
| 邮件 | `RESEND_API_KEY` 或 `SMTP_*` | 都不配时只把重置链接写进服务端日志 |
| 运维后台 | `ADMIN_EMAILS` | 空 |

改了 `.env` 之后跑一次 `deploy.sh` 才生效。

## 日常运维

### 常用命令

```bash
cd /opt/yanxie/app
docker compose -p srh --env-file /opt/yanxie/.env ps
docker compose -p srh --env-file /opt/yanxie/.env logs -f app
bash deploy/kernel-firewall.sh --status      # 内核网络规则
tail -f /var/log/srh-backup.log              # 备份日志
```

应用启动时按「[启动 1/5] 读取配置 → … → [启动完成]」分阶段打印，卡在哪一步一眼可见，且不输出配置内容、数据库地址或模型凭据（`apps/server/src/index.ts`）。

### 运维后台

`ADMIN_EMAILS` 里列出的账号登录后自动成为站点管理员（只升不降），可以进入 `/admin`（`apps/server/src/config.ts`、`apps/web/src/app/router.tsx`）。后台的概览接口给出（`apps/server/src/modules/admin/index.ts`）：

- 进程：版本、运行时长、Node 版本、CPU 数、负载、内存（RSS、堆）。
- 磁盘：`STORAGE_DIR` 所在分区的总量与剩余。
- 数据库：驱动、是否可用、延迟、库大小（`pg_database_size`）。
- 近 24 小时和 7 天的 agent 运行情况、用户数、近 7 天活跃人数、项目数、待处理反馈工单。

运行中的错误写进 `ops_events` 表：同一来源、同一规范化消息按指纹合并成一行累计次数，记录首次和最近一次时间，管理员可以一键把它转成反馈工单（`apps/server/src/db/schema/feedback.ts`、`apps/server/src/lib/ops-events.ts`）。HTTP 层未处理的异常和 agent turn 失败都会记进去（`apps/server/src/lib/http.ts`、`apps/server/src/agents/runtime/turn.ts`）。

### 资源与容量

| 组件 | 要注意什么 | 出处 |
| --- | --- | --- |
| GROBID | 空闲常驻约 2.9 GB（CRF 模型在堆外，`-Xmx` 管不到）；3g 硬上限会频繁换页拖垮整机，默认 4g + 1g swap；2.5 GB 且无 swap 会启动即被 OOM。冷启动后首篇 15 页论文约 45 秒，之后每篇约 6 秒 | `docker-compose.yml`、`deploy/README.md` |
| Notebook 内核 | 全服务器同时运行上限 3 个；满了先休眠最久没用的，都在忙时提示资源不足。空闲 60 分钟停容器（变量丢失，文件保留） | `apps/server/src/config.ts` |
| agent | 全局同时运行 4 个 turn，其余排队 | `apps/server/src/agents/runtime/index.ts` |
| 数据库连接 | 连接池上限 10 | `apps/server/src/db/client.ts` |

不想跑 GROBID 时删掉 Compose 里的 `grobid` 服务即可，论文会降级为逐页纯文本，服务恢复后在论文页点「重新解析」（`deploy/README.md`）。

### 单实例

`app` 只能跑一个实例：事件总线、在线状态、登录限流计数都在进程内存里（`apps/server/src/realtime/bus.ts`、`apps/server/src/modules/auth/rate-limit.ts`）。重启 `app` 的影响是：

- 浏览器的 `/ws` 和 `/collab` 断开后自动重连，事件按 `seq` 补发，协同文档由 Yjs 合并，用户一般只看到短暂的「重新连接中」。
- 登录限流计数清零。
- 正在跑的 agent turn 会被中断；会话锁存在数据库里，过期后由运行时回收并重新排队（`apps/server/src/agents/runtime/index.ts`）。

详见 [单实例边界](/engineering/realtime#单实例边界)。

## 常见问题

| 现象 | 原因 | 处理 |
| --- | --- | --- |
| `deploy.sh` 报「已有部署在进行」 | 另一个部署持有锁 | 等它结束；确认没有部署进程后锁会随进程释放 |
| 健康检查一直失败 | 迁移报错、`.env` 缺必填项、`SESSION_SECRET` 太短 | 看脚本最后打印的日志；`SESSION_SECRET` 至少 32 位 |
| 部署后页面白屏或报「需要刷新」 | 浏览器缓存的旧 `index.html` 引用了已不存在的分块 | 刷新页面；服务端对 `index.html` 已是 `no-cache` |
| 协同文档一直「连接中」 | 反向代理没透传 `/collab` 的 WebSocket 升级，或 `PUBLIC_URL` 与实际访问地址不一致导致来源检查不通过 | 检查代理模板；`PUBLIC_URL` 写成对外域名（含子路径、不带结尾斜杠） |
| 健康检查 200 但 AI 不回复 | 模型 key 未填或失效（健康检查不探测模型） | `deploy.sh` 启动时会警告 `LLM_API_KEY` 为空；检查 `.env` |
| 找回密码收不到邮件 | 没配 `RESEND_API_KEY` 或完整的 `SMTP_*` | 配好后重新部署；未配置时重置链接只写在服务端日志里 |
