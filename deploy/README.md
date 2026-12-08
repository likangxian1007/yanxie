# 部署（自托管，单台 Linux 服务器）

脚本按 Ubuntu / Debian（apt、ufw、systemd）编写；其他发行版可手动安装 Docker 与反向代理后直接用 `docker compose`。`APP_ROOT` 默认 `/opt/yanxie`，可通过环境变量改成任意目录（下文路径相应替换）。

## 最快的方式：一键安装（install.sh）

装好 Docker（或让脚本代装）的任意 Linux / macOS / Windows（Docker Desktop + Git Bash 或 WSL）上执行：

```bash
curl -fsSL https://raw.githubusercontent.com/likangxian1007/yanxie/main/install.sh | bash
# 已经克隆了仓库：在仓库根目录 bash install.sh
```

脚本会检查 Docker 与内存、磁盘，逐项问：大模型 key（可跳过，之后在「设置 → 模型」添加）、管理员邮箱、访问方式（仅本机 / 局域网 IP / 域名自动 HTTPS）、是否轻量模式（不跑 GROBID，适合 8 GB 以下内存）、是否开算力网络和接入本机模型、是否构建 Notebook 计算环境；然后生成 `.env`（随机密钥）、构建、启动并等待就绪，最后打印访问地址。计费、充值、群通知、云主机租用在自部署里默认关闭。

之后在安装目录里可以用 `bash install.sh update` 更新到最新版本，也可执行 `status`、`logs`、`stop`、`start`、`backup`、`uninstall`。不想交互时用环境变量预先填好并设 `YANXIE_YES=1`，变量见脚本开头注释。已有旧版安装首次启用加密恢复点时，先设置离机公钥并取得已核对的新版安装脚本。在原安装目录执行 `bash -s -- update < "$NEW_INSTALLER"`，使新版脚本在此轮升级中先备份。

## 保护档位

| `YANXIE_SECURITY`  | 入口与数据存储                                                                                       | 备份                                                                      |
| ------------------ | ---------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------- |
| `standard`（默认） | 保留本机、局域网和 HTTPS 三种入口，沿用现有 Docker 数据卷                                            | 首次试用可先启动。备份及升级已有数据前须安装 age、Python 3 并配置离机公钥 |
| `protected`        | 使用 HTTPS 域名，应用端口仅监听宿主机回环地址。使用本机原生 Linux Docker，并由 root 验证实际加密挂载 | 首装和升级前均需配置离机公钥，已有数据只在完整加密恢复点成功后升级        |

保护档的宿主机需使用 `overlay2` 驱动，停用 containerd image store。将 Docker 实际数据目录放在 dm-crypt（例如 LUKS）上的 ext4 或 XFS。预检会用 Docker 实际卷和挂载的块设备验证数据库、上传、所有现存 Notebook 卷，以及新卷和容器临时层所在目录。Notebook 和排版服务的内存临时目录依赖禁用 swap 或使用可验证的加密 swap。预检会检查所有启用的 swap。密钥环文件也须位于可验证的加密挂载中，并放在 Docker 数据目录之外。给 Docker 服务设置正确的 systemd 挂载依赖（例如 Docker 数据根在 `/mnt/yanxie` 时配置 `RequiresMountsFor=/mnt/yanxie`），保证开机时先挂载再启动 Docker。预检不会移动数据或格式化磁盘。

一键安装的保护档由 Compose 内的 Caddy 提供 HTTPS。将域名指向宿主机并开放 80/443，使 Caddy 能获取公开证书。正式部署的保护档由管理员预先配置现有 HTTPS 反代，设置 `PROXY=external`。至少代理公开路径下的 `/api/health`、WebSocket 和正常页面路由，保留 `X-Forwarded-Proto: https`，关闭旧的 HTTP 业务入口或设为 HTTPS 跳转。公开地址填 `PUBLIC_URL`，使用子路径时同时填 `WEB_BASE_PATH`，并在反代剥掉前缀。脚本验证 TLS 证书和公开健康检查。

保护档的模型端点由部署者统一配置。组内原文处理可以用 `LOCAL_LLM_BASE_URL`、`LOCAL_LLM_MODEL`，组内视觉可通过同一地址配置 `LOCAL_VISION_MODEL`。云端脱敏请求使用部署侧 `LLM_BASE_URL`、`LLM_MODEL`、`LLM_API_KEY`。没有组内模型而且课题允许外送原文时，可在一键向导或部署配置中将 `TRUSTED_PROCESSOR_BASE_URL`、`TRUSTED_PROCESSOR_MODEL` 及按需提供的 `TRUSTED_PROCESSOR_API_KEY` 指向明确获准接收原文的 HTTPS 服务。正常保护路径按当前任务构造公开的方法与条件问题；图片在受托侧解读。固定方法和固定示例图保留为受信实验对照。参见[科研数据与意图保护使用手册](../docs/security/research-privacy.md)。保护档 PDF 排版翻译引擎通过内部回调访问应用，Compose 默认 `PROTECTED_PDF_CALLBACK_URL=http://app:8787/api/v1/internal/pdf-engine`。外置引擎部署时配置为它可达的私网地址。验收时以实际结果和所用处理端点为准。

保护档需把 `CREDENTIAL_KEYRING_FILE` 指向宿主机密钥环绝对路径。用本版本应用镜像内的 `node dist/credentials.js keyring-create <绝对路径>` 在受控的加密目录中生成，设置文件属主 UID 1000、权限 0600。部署脚本通过只读文件挂载交给应用。标准档会自动生成独立密钥环，容器内路径为 `/data/credentials/keyring.json`，由独立 Docker 卷持久化。通过独立的受控渠道离机保管完整密钥环及旧版本仍需使用的密钥，并为对应恢复点记录保管位置。轮换时停止所有写入应用，对宿主机密钥环运行 `keyring-add` 保留旧键，重新部署使容器挂载新文件。启动后执行 `node dist/credentials.js check`，确认没有遗留明文旧值或旧键活动记录。

首次配置保护档可以先生成部署配置，然后从该版本构建镜像并运行密钥工具。以下命令只构建镜像并生成密钥环。先创建加密卷上的私有目录 `KEY_DIR`，生成后将部署配置中的路径指向其中的文件，再重跑安装或部署。

```bash
docker compose --env-file "$ENV_FILE" -f docker-compose.yml build app
docker run --rm --network none --user 0:0 \
  --mount "type=bind,src=$KEY_DIR,dst=/keys" --entrypoint node srh-app:latest \
  dist/credentials.js keyring-create /keys/keyring.json
chown 1000 "$KEY_DIR/keyring.json"
chmod 600 "$KEY_DIR/keyring.json"
```

下面是宿主机反向代理、每日备份和按提交部署的服务器方式。

链路：反向代理（对外 `PUBLIC_PORT`）→ `127.0.0.1:APP_PORT` 上的 `app` 容器（Node 后端，同时托管前端构建产物；WebSocket 路径 `/ws`、`/collab`）→ `db` 容器（PostgreSQL 16，命名卷 `pgdata`）。上传文件在命名卷 `storage`（容器内 `/data/storage`）。

反向代理由 `proxy.sh` 自动选择：机器上 nginx 在运行就新增一个独立站点 `/etc/nginx/sites-available/srh.conf`（只监听 `PUBLIC_PORT`，变量名带 `srh_` 前缀，`nginx -t` 失败自动回滚），否则安装 Caddy。所以这套脚本可以放在已经跑着其他服务的机器上，不会改动别的站点。

| 文件                                   | 作用                                                         |
| -------------------------------------- | ------------------------------------------------------------ |
| `bootstrap-server.sh`                  | 初始化服务器，可重复执行                                     |
| `deploy.sh`                            | 部署 / 更新，可重复执行                                      |
| `proxy.sh`                             | 安装 / 刷新反向代理配置（deploy.sh 会自动调用）              |
| `backup.sh`                            | 将数据库、文件和动态 Notebook 卷写入同一份加密恢复点         |
| `restore.sh`                           | 先验证解密和清单，再恢复到空数据库及空卷                     |
| `nginx/srh.conf.template`、`Caddyfile` | 反向代理模板，`__PUBLIC_PORT__`、`__APP_PORT__` 由 .env 填入 |

服务器上的目录：

| 路径                          | 用途                                                            |
| ----------------------------- | --------------------------------------------------------------- |
| `/opt/yanxie/app`                | 仓库检出（由 `deploy.sh` 管理，不要手改）                       |
| `/opt/yanxie/.env`               | 生产环境变量，只在服务器上，权限 600；`app/.env` 是指向它的软链 |
| `/opt/yanxie/backups`            | 加密恢复点，默认保留 14 天                                      |
| `/opt/yanxie/deploy-history.log` | 每次成功部署的时间和提交                                        |

## 第一次

```bash
# root 登录服务器，下载初始化脚本；先把域名 A 记录指向这台服务器
curl -fsSLO https://raw.githubusercontent.com/likangxian1007/yanxie/main/deploy/bootstrap-server.sh
DOMAIN=lab.example.com bash bootstrap-server.sh
# 默认克隆公开仓库；用自己的 fork 时加 REPO_URL=https://github.com/<your-org>/yanxie.git
# 暂时没有域名：去掉 DOMAIN，按 http://服务器IP 访问；端口被占时加 PUBLIC_PORT=8088 APP_PORT=18787
# 私有仓库：REPO_URL 用 SSH 地址，并先为 root 配好对该仓库有只读权限的 SSH key（如 GitHub Deploy key）
nano /opt/yanxie/.env          # 填 LLM_API_KEY（DeepSeek）
bash /opt/yanxie/tools/deploy/deploy.sh
```

`bootstrap-server.sh` 做的事：缺 Docker/Compose 才装；没有 swap 才建；ufw 未启用时放行 22/80/443 并启用，已启用时追加 22 和对外端口（`PUBLIC_PORT=80` 时为 80/443）；设置了 `REPO_URL` 时克隆仓库到 `/opt/yanxie/app`；生成 `.env`（随机 `SESSION_SECRET` 和数据库密码）；配置反向代理；写入每日 03:30 备份的 cron。已经存在的 `.env` 不会被覆盖。

## 更新

```bash
bash /opt/yanxie/tools/deploy/deploy.sh            # 部署 origin/main 最新提交
bash /opt/yanxie/tools/deploy/deploy.sh <分支或提交>
```

入口用 `tools/deploy` 下的副本。本次部署健康检查通过后更新副本，定时备份也从该副本运行。

脚本先锁定实例、检查档位、拉取及构建指定提交。已有数据库时等 PostgreSQL 就绪，暂停应用和 Notebook 写入并生成完整 age 恢复点，然后启动应用并执行数据库迁移。备份失败即终止升级，原来运行的应用及 Notebook 容器会尝试恢复运行。迁移或健康检查失败后应用会停止写入，使用恢复点核对下一步。包含迁移时用数据对应的应用版本恢复，见下文。

## 文献库的论文解析（GROBID）

`docker-compose.yml` 里的 `grobid` 服务（`grobid/grobid:0.9.1-crf`，纯 CPU，镜像约 510 MB 压缩 / 1.7 GB 解压）负责论文版面解析，`deploy.sh` 会和 app 一起拉起，第一次部署要多下载一次镜像。应用通过 `http://grobid:8070` 访问它，不对外暴露端口。

- 内存：CRF 模型启动时全部预加载（主要是堆外内存，`-Xmx` 只管 768 MB 的堆），空闲时就占约 2.9 GB。默认 `mem_limit` 4g、`memswap_limit` 5g。在一台 7.4 GB 的机器上实测过 3g 硬上限：容器空闲时贴着 2.99/3 GiB 反复换页，整机 load 到 8、iowait 50%，所以默认值改成了 4g。2g 加 swap 余量也能跑，但常驻会有约 1.2 GB 被换出。**2.5 GB 硬上限且不允许 swap 会在启动时被 OOM 杀掉**。内存紧时在 `.env` 里设 `GROBID_MEM_LIMIT=2g`、`GROBID_MEMSWAP_LIMIT=4g`（机器上要有 swap）。
- 速度：15 页论文冷启动后第一篇约 45 s，之后每篇约 6 s。应用的解析队列一次只送一篇，所以调低 GROBID 自身的并发并不能省内存。
- 可选：不想跑 GROBID 时，删掉 compose 里的 `grobid` 服务（或把 `GROBID_URL` 指向别处）。连不上时论文会降级为逐页纯文本，界面上有提示，服务恢复后在论文页点“重新解析”。
- 建议在 `.env` 里填 `CROSSREF_MAILTO=你的邮箱`，这样访问 Crossref、OpenAlex 和 arXiv 时会走礼貌通道。

## 备份与恢复

在独立保管设备运行 `age-keygen -o recovery-identity.txt`，只将打印的 `age1…` 公钥配置为 `YANXIE_BACKUP_RECIPIENT`。日常备份服务器只需公钥。开启定时备份前保存并验证离机身份私钥。

**一键安装（install.sh）的自部署**：全新安装还没有数据时不需要公钥，可以先装好试用。之后执行 `bash install.sh backup`，或已有数据时执行 `bash install.sh update`（升级前会先写加密恢复点）时，如果 `.env` 里还没有 `YANXIE_BACKUP_RECIPIENT`：本机装了 age（`apt install age` / `brew install age`）就自动生成一对密钥，公钥写进 `.env`，私钥保存在安装目录的 `.data/backup-identity.txt`（权限 600）；没装 age 会提示安装后重跑。**恢复必须用这把私钥**，请尽快把它复制到另一台设备保管，再从服务器上删掉；留在同一台机器上时，备份只能防误删、不能防机器被入侵。想一开始就用离机密钥，在安装前设置 `YANXIE_BACKUP_RECIPIENT=age1…` 或写进 `.env` 即可。

服务器每天 03:30 由 `/etc/cron.d/srh-backup` 运行 `backup.sh`，日志见 `/var/log/srh-backup.log`。手动运行 `bash /opt/yanxie/tools/deploy/backup.sh`。一键安装实例执行 `bash install.sh backup`，输出在安装目录下的 `.data/backups`。备份使用该实例的 Compose PostgreSQL，Notebook 全局卷命名要求该实例使用独占 Docker 引擎。选择没有在运行关键 Notebook 的窗口，正在运行的进程会退出，内存变量不会跨重启保留。

恢复点是整体发布的 `recovery-YYYYMMDDTHHMMSSZ` 目录。备份短暂停止应用和内核写入，将 `pg_dump`、上传归档、每个动态 Notebook 数据卷流式加密，最后写入密封清单并一次性发布整组密文。脚本失败不发布不完整的恢复点。复制到另一台独立设备时搬运整个目录。密钥环、运行时配置和 age 身份私钥需单独保管。旧脚本生成的 `db-*.dump` 和 `files-*.tar.gz` 仍是明文。先独立保存和验证对应数据，由管理员按原保留要求处理。旧恢复点没有同一时刻的动态 Notebook 卷。

先准备与恢复点兼容版本的应用镜像和空白目标，在隔离 Docker 引擎上使用专门的环境配置。使用该环境的 Compose 项目启动空 PostgreSQL，创建文件卷，保持应用未启动。标准档恢复加密过的数据库时须给应用配回原凭据密钥环。可以还原独立凭据卷，或通过 `CREDENTIAL_KEYRING_FILE` 配置原密钥环。绕过安装和部署脚本直接启动 Compose 时，外部密钥文件需要附加 `-f docker-compose.yml -f deploy/compose.credentials.yml`。恢复旧凭据格式可能还需要原 `SESSION_SECRET`，接回运行时配置时保持原值。

```bash
# 在目标的候选版本仓库中，避免启动 app 或触发应用迁移
docker compose -p srh --env-file "$TARGET_ROOT/.env" up -d --wait db
docker volume create --label com.docker.compose.project=srh --label com.docker.compose.volume=storage srh_storage
APP_ROOT="$TARGET_ROOT" COMPOSE_PROJECT_NAME=srh bash deploy/restore.sh --empty-target "$RECOVERY_POINT" "$OFFLINE_IDENTITY"
```

如果 Compose 使用自定义命名卷，数据库卷仍挂在 `/var/lib/postgresql/data`，上传卷仍挂在 `/data/storage`。升级会核对实际挂载并检测预先创建的外部卷是否含数据。恢复到自定义上传卷时，先按照目标 Compose 配置创建空卷。没有 app 容器可供识别时，在恢复命令中用 `YANXIE_STORAGE_VOLUME` 指定实际 Docker 卷名。保护档支持后端加密可验证的本地命名卷。这里的备份与恢复依赖命名卷，使用宿主机目录直接 bind 的旧实例应先由管理员迁移到命名卷。

恢复脚本校验清单、全部密文摘要和 age 解密，再确认目标 PostgreSQL 未迁移、文件卷和目标 Notebook 卷为空。恢复使用已核实由本实例生成并保管的备份，age 公钥本身不提供发送者身份认证。文件和 Notebook 卷先恢复，数据库最后以单事务导入。中途失败时保留源实例，重新准备空目标后开始下一次恢复。启动目标应用前确认所用密钥环及配置，启动后核对数据库健康、历史文件下载、存量 Notebook 文件、原文处理允许范围和登录。

维护者可运行 `bash deploy/test-recovery.sh` 复验加密和恢复流程。测试需要 age、BusyBox、Python 3 及 PostgreSQL 16 的命令行工具。存在多个 PostgreSQL 版本时，用 `PG_BINDIR` 指定 16 的工具目录。脚本在临时目录用 Unix socket 启动两个 PostgreSQL 实例，不使用共享 Docker 守护进程。覆盖自定义卷和旧版数据识别、age 失败恢复旧服务、拒绝错误私钥和受损密文、空目标完整恢复。实际 Docker 挂载与 HTTPS 另按部署环境验收。

## 从现有主站切换到保护档

1. 保留现运行提交、镜像及配置的独立副本，先在隔离的加密目标演练一次完整恢复。验证真实 HTTPS、存量上传和 Notebook、凭据迁移及访问权限。记录演练使用的版本和恢复点时间。
2. 安排维护窗口并暂停旧的明文备份任务。首次启用加密备份时从已检出的新版工具目录执行 `APP_ROOT="$SOURCE_ROOT" bash deploy/backup.sh --hold`，避免旧部署脚本在备份失败后继续。仍在明文盘上的源站沿用标准档完成这一阶段。成功后旧站保持停写，保留源卷及刚得到的最终恢复点。
3. 在独立加密目标使用上文的空目标流程恢复。正式目标的环境配置先准备好 `protected`、HTTPS 入口、密钥环，可用解析覆盖或受控入口先验证目标。首启从新版本工具运行 `deploy/deploy.sh`，校验公开健康和关键操作后将主站入口切到目标，并恢复新版定时任务。源实例在整个切换和验收期间保持停写。
4. 主站承诺保护策略后，回退仍使用加密存储、HTTPS 和保护档应用。目标启用写入前失败时，保留维护页，在兼容的保护版本上恢复同一批数据库、上传和 Notebook 后再放行。普通顾问暂不可用时可关闭顾问配置，仅使用组内推理；受托云亦须关闭时同步移除受托处理端配置。目标已接收写入时先停写并保全新的加密恢复点，核对数据与凭据格式、合并新增写入后再恢复。保留源卷及双方恢复点至回退窗口结束。

## 常用

```bash
cd /opt/yanxie/app
docker compose -p srh --env-file /opt/yanxie/.env ps
docker compose -p srh --env-file /opt/yanxie/.env logs -f app
tail -f /var/log/nginx/srh.error.log
```

## 绑定域名

nginx：在 `nginx/srh.conf.template` 旁边加一个带 `server_name 域名;` 的 server 块（经 Cloudflare 时可只监听 80，由 Cloudflare 提供 HTTPS）；Caddy：在 `.env` 里设 `DOMAIN=域名`，`proxy.sh` 会把它作为站点地址，自动签发 HTTPS。然后把 `.env` 的 `PUBLIC_URL` 改为 `https://域名`，再跑一次 `deploy.sh`。

### 挂在子路径下（可选，默认根路径）

和别的站点共用一个域名、把平台放在 `https://域名/app/` 时，前端要在构建时知道这个前缀（资源、路由、API、WebSocket 都会带上它），服务端不用改：

```bash
# /opt/yanxie/.env
WEB_BASE_PATH=/app/
PUBLIC_URL=https://域名/app
```

也可以临时用环境变量覆盖：`WEB_BASE_PATH=/app/ bash deploy.sh`（优先于 `.env`）。它经 `docker-compose.yml` 作为构建参数 `VITE_BASE_PATH` 传给 `Dockerfile`，改了要重新跑 `deploy.sh` 才会生效。

反向代理负责剥掉前缀再转给应用，Caddy 示例：

```caddyfile
域名 {
	redir /app /app/
	handle_path /app/* {
		reverse_proxy 127.0.0.1:8787
	}
	# 其他站点的 handle …
}
```

`PUBLIC_URL` 要写成带前缀的 `https://域名/app`（结尾不加斜杠），通知里的链接和 WebSocket 来源检查都靠它。

## Notebook 内核隔离

云电脑功能已移除，不再构建桌面镜像或启用 DESKTOP 配置。Docker 代理仍供 Notebook 内核使用。历史桌面容器与卷的清理由管理员在独立维护操作中处理。

Notebook 内核的网络规则在 `deploy/kernel-firewall.sh`：内核只能被 app 连到 :8888，不能主动连 app、别的容器或宿主机端口（内核网络本身是 internal，没有外网）。`deploy.sh` 每次部署后自动执行；需要开机持久化时，使用在 Docker 启动后运行的 oneshot 服务，单元名 `srh-kernel-firewall`，`ExecStart=/bin/bash /opt/yanxie/tools/deploy/kernel-firewall.sh`。查看：`bash deploy/kernel-firewall.sh --status`。

内核里的 `pip install` 走 Compose 服务 `pypi-proxy`（`deploy/pypi-proxy`，tinyproxy 白名单只有 `pypi.org`、`files.pythonhosted.org`，其他域名返回 403）。app 起内核时把它接入该项目的 internal 内核网络（别名 `pypi-proxy`）并注入 `HTTP(S)_PROXY`；内核网络本身仍没有外网。要加镜像或别的域名，改 `deploy/pypi-proxy/filter` 后重新部署。想完全断网：`.env` 里设 `KERNEL_PIP_PROXY_CONTAINER=`（空）。
## 接入：API 令牌（可选，默认关）

给外部 agent / 脚本用的「门禁卡」（API.md §2.21）。代码默认关闭，打开后在「设置 → 接入」里生成令牌：

```bash
# /opt/yanxie/.env
API_TOKENS_ENABLED=true
# 每张令牌每分钟的调用上限（默认 120）
API_TOKENS_RATE_PER_MINUTE=120
bash /opt/yanxie/tools/deploy/deploy.sh
```

用法：

```bash
curl -s https://你的站点/api/v1/projects -H "Authorization: Bearer srh_pat_…"
```

令牌和本人登录等效（权限仍按角色 / 项目成员计算），可以限项目、设过期、只给只读。库里只存 SHA-256，原文只在生成时显示一次，丢了只能重新生成。关闭：`API_TOKENS_ENABLED=false` 再部署，所有令牌立刻失效，网页登录不受影响；已生成的令牌仍可在设置里撤销。

### 让 AI agent 用 MCP 接进来（可选，默认关）

上面那张令牌也能当 MCP 凭证用（API.md §2.22）：外部 agent 填「地址 + 令牌」就能读写，不用自己写命令。**需要同时打开两个开关**：

```bash
# /opt/yanxie/.env
API_TOKENS_ENABLED=true
MCP_ENABLED=true
# 每张令牌每天的写操作上限（默认 200），防 agent 死循环刷屏
MCP_WRITE_PER_DAY=200
bash /opt/yanxie/tools/deploy/deploy.sh
```

客户端（dots / Cursor 这类）填：

```json
{
  "mcpServers": {
    "研协": {
      "type": "http",
      "url": "https://你的站点/api/v1/mcp",
      "headers": { "Authorization": "Bearer srh_pat_…" }
    }
  }
}
```

「设置 → 接入」里有一段同样内容、带复制按钮（开关打开后才显示）。只读令牌接进去只能看；写操作有每日上限。关闭：`MCP_ENABLED=false` 再部署，`/api/v1/mcp` 全部 403，REST 与网页不受影响。

### 通知群机器人（可选，默认关）

把项目里的事推到自己的飞书 / 企业微信 / 钉钉群（API.md §2.23）。代码默认关闭：

```bash
# /opt/yanxie/.env
NOTIFY_ENABLED=true
# 每人最多几个订阅（默认 3）
NOTIFY_MAX_PER_USER=3
bash /opt/yanxie/tools/deploy/deploy.sh
```

用法：群设置 → 群机器人 → 添加 → **自定义机器人** → 复制它给的 webhook 地址 → 填进「设置 → 通知」。

**支持范围**：本版只支持**自定义机器人（群 Webhook）**，即"往机器人所在的那一个群推送"。**不支持**应用机器人（企业自建应用：单聊、按 `open_id`/`chat_id` 定向发送，需要 `app_id`+`app_secret` 换令牌）——**按当前范围不做**。三家都只验证过请求格式，**真机验证只有飞书**（企业微信、钉钉缺可用凭据，未验证）。

- 只接受三家官方域名（`open.feishu.cn` / `qyapi.weixin.qq.com` / `oapi.dingtalk.com`）的 `https` 地址，其它一律拒绝。
- 地址里的密钥只写不读，接口只显示打码版；日志里也不打印完整地址。
- 只发**「【研协】+ 事件说明 + 链接」**，**不发正文片段**（收件箱标题里的原文摘录也不会外发）；旁聊、个人线程、别人的收件箱不会外发；被移出项目后待发的记录会终止。
- 成功判定看平台返回码（`code`/`StatusCode`/`errcode` 必须为 0），HTTP 200 不等于成功；失败按 1m/5m/30m/2h/6h 重试，5 次后放弃；连续失败 20 次自动停用该订阅并在主人收件箱提醒。
- **平台安全设置**：自定义关键词填 `研协`（消息前缀「【研协】」）；IP 白名单填**服务器出站公网 IP**；**签名校验本版未实现，开了会全部失败**，请改用关键词或 IP 白名单。
- 关闭：`NOTIFY_ENABLED=false` 再部署，不再推送（REST 与网页不受影响）。

## 邮件（找回密码）

登录页「忘记密码？」会发一封重置邮件（API.md §2.1）。发信方式只看环境变量，按顺序选第一个配好的：

1. `RESEND_API_KEY` 有值 → 走 Resend HTTP API；
2. `SMTP_HOST`、`SMTP_PORT`、`SMTP_USER`、`SMTP_PASS` 都有值 → 走 SMTP（nodemailer）；
3. 都没配 → 不发信，只把重置链接写进服务端日志（接口照样返回同一句成功，方便本地调试）。

以任意支持 587 + STARTTLS 的 SMTP 中继为例：

```bash
# /opt/yanxie/.env
MAIL_FROM="研协 <no-reply@example.com>"
SMTP_HOST=smtp.example.com
SMTP_PORT=587
SMTP_USER=<SMTP 登录名>
SMTP_PASS=<SMTP 密码或 key>
# 默认值即可：587 强制 STARTTLS，服务器不支持就拒绝发送，不会降级成明文
# SMTP_SECURE=
# SMTP_STARTTLS=true
bash /opt/yanxie/tools/deploy/deploy.sh
```

| 变量             | 默认                         | 说明                                                                                         |
| ---------------- | ---------------------------- | -------------------------------------------------------------------------------------------- |
| `MAIL_FROM`      | `研协 <no-reply@example.com>` | 发件人；域名要在发信服务里验证过（SPF / DKIM）                                               |
| `RESEND_API_KEY` | 空                           | 设置后优先走 Resend，SMTP 配置被忽略                                                         |
| `SMTP_HOST`      | 空                           | 如 `smtp.example.com`                                                                    |
| `SMTP_PORT`      | `587`                        | 465 时默认直连 TLS                                                                           |
| `SMTP_USER`      | 空                           |                                                                                              |
| `SMTP_PASS`      | 空                           | 只放 `.env`，不要提交                                                                        |
| `SMTP_SECURE`    | 空（按端口推断）             | `true` 直连 TLS（通常 465），`false` 先明文连接再看 `SMTP_STARTTLS`                         |
| `SMTP_STARTTLS`  | `true`                       | 非直连 TLS 时是否强制 STARTTLS；`false` 不升级加密，只用于内网中继                           |

- 重置链接是 `${PUBLIC_URL}/reset-password?token=…`，**`PUBLIC_URL` 必须是对外域名**（例如 `https://yanxie.example.com`，挂子路径时为 `https://example.com/app`，不带结尾斜杠），不要填服务器 IP。
- 链接 30 分钟内有效、只能用一次；新的申请会作废之前的链接；重置成功后该账号所有登录会话失效。
- 限流：同一邮箱 15 分钟内最多 3 次、同一 IP 15 分钟内最多 20 次，超出 429。不管邮箱是否注册，响应都一样。
- 发信在后台进行、不阻塞接口；失败只写 warn 日志（`[mail] 发送失败`），可用 `docker compose logs server | grep mail` 排查。

### 投稿文件排版

Compose 会一并构建、启动 `press-renderer`。应用与排版服务通过 `press-socket` 卷交换本地请求。排版容器使用临时工作目录，以 Pandoc 导入已授权的课题文档，以 LibreOffice 和离线 TeX 宏包排出送审副本。作者在排版服务恢复后可打开原稿重新生成副本。单独运行 Node 服务时，需把排版进程的 socket 挂到 `PRESS_RENDER_SOCKET` 指定的位置，应用进程应有读写 socket 的权限。

上线前建议在隔离环境演练一次：LUKS 卷识别、age 整批恢复、HTTPS 证书正反对照，以及恢复后通过产品入口打开文档、下载附件和运行 Jupyter。
