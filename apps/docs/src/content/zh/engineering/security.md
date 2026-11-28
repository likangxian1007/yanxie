---
title: 安全边界
description: 研协的几条安全底线在代码里落在哪里：成员 404、来源校验、公网守卫、容器隔离、云端前脱敏，以及登录、会话、响应头、上传上限和凭证存储
group: 安全与部署
order: 700
updated: 2026-11-25
---

研协是多人共用的服务：同一个进程里同时有不同课题、不同角色的人，还有替他们干活的 agent。安全设计主要防四类事：

- **越权**：看到或改动自己不是成员的课题；
- **跨站**：别的网站借用户的浏览器登录态发请求；
- **借道打内网**：让服务器替攻击者访问内网或云元数据；
- **代码逃逸**：notebook、排版这类用户代码影响宿主机或其他课题。

本页逐条写出这些底线的实现位置和具体数字。权限模型本身见 [权限](/engineering/permissions)，令牌和外部接入见 [外部接入](/engineering/integrations)。

::diagram[security]

## 底线与代码位置

| 底线 | 实现 |
| --- | --- |
| 不是成员一律 404 | `requireProject`：`apps/server/src/modules/auth/guard.ts`；协作模块另一条链：`apps/server/src/modules/collab-common/guard.ts` |
| 写请求校验 Origin，`/ws`、`/collab`、`/mcp` 同规则 | `isAllowedOrigin`：`apps/server/src/realtime/access.ts`；REST 包装 `assertAllowedOrigin`：`modules/auth/guard.ts` |
| agent 抓网页只连公网地址 | `assertPublicUrl` + `publicDispatcher`：`apps/server/src/websearch/net.ts` |
| 用户代码在隔离容器里跑，默认无网 | `apps/server/src/sandbox/docker.ts`、`modules/notebooks/kernel/host.ts`、`deploy/kernel-firewall.sh`、`deploy/pypi-proxy/`、`deploy/press-renderer/` |
| 云端模型前先在本地脱敏 | `apps/server/src/agents/llm/hybrid.ts`、`modules/collab-common/llm.ts`，详见 [混合路由](/engineering/hybrid) |

## 身份与会话

### 密码

| 项 | 内容 |
| --- | --- |
| 算法 | scrypt，N=16384、r=8、p=1，16 字节随机盐，32 字节输出 |
| 存储格式 | `scrypt$<盐 base64>$<哈希 base64>` |
| 比较 | `timingSafeEqual`，长度不同直接判失败 |
| 规则 | 8–200 位，不能全是数字，不能全是同一个字符（注册和找回密码共用 `passwordProblem`） |

来源：`apps/server/src/modules/auth/service.ts`，`packages/shared/src/api.ts`。

邮箱不存在时，`authenticate` 也会拿一个假哈希跑一遍 scrypt。这样无论邮箱是否注册，响应耗时都一样，没法靠计时探测账号。

### 会话 Cookie

登录成功后生成 32 字节随机 token（base64url）。它只出现在 Cookie 里，库表 `auth_sessions` 只存它的 SHA-256。

| Cookie 属性 | 值 |
| --- | --- |
| 名字 | `srh_session` |
| `httpOnly` | 是 |
| `sameSite` | `lax` |
| `secure` | `PUBLIC_URL` 以 `https://` 开头时开启 |
| `path` | `/` |
| 有效期 | 30 天（`SESSION_TTL_MS`），库里同时记 `expires_at` |

来源：`modules/auth/index.ts` 的 `setSessionCookie`，`modules/auth/service.ts`。

`NODE_ENV=production` 时，`loadConfig` 强制 `SESSION_SECRET` 至少 32 位，且不能是示例占位值，否则进程拒绝启动（`apps/server/src/config.ts`）。

### 登录限流

计数器是进程内存里的滑动窗口 `WindowCounter`：每个 key 只保留窗口内最近 `limit` 个时间戳，key 总数上限 10 000，超出时先清过期项，再按最久未用淘汰。

| 场景 | 计数 key | 上限 |
| --- | --- | --- |
| 登录失败 | 规范化邮箱 + IP | 15 分钟 5 次 |
| 登录失败（防撒网） | IP | 15 分钟 100 次 |
| 注册 | IP | 1 小时 50 次 |
| 找回密码 | 邮箱 | 15 分钟 3 次 |
| 找回密码 | IP | 15 分钟 20 次 |

来源：`apps/server/src/modules/auth/rate-limit.ts`。

```ts
beginLogin(email, ip):
  wait = max(byEmailIp.blockedFor(email+ip), byIp.blockedFor(ip))
  if wait > 0: throw 429 { retryAfterSec: wait }  // 同时写 Retry-After 头
  byEmailIp.hit(email+ip); byIp.hit(ip)          // 先预记一次失败，并发请求也算
loginSucceeded(email, ip):
  byEmailIp.reset(email+ip); byIp.undo(ip)       // 成功后把预记的那次还回去
```

取舍：

- 不按 IP 单独卡 5 次，因为整个实验室常在同一个 NAT 后面，一个人输错不能把全组锁在门外。
- 也不按邮箱全局计数，否则任何人都能从别处把受害者锁住。

`req.ip` 只有在 `TRUST_PROXY=true` 时才取 `X-Forwarded-For`。Compose 部署默认打开这个开关，因为前面有 Caddy。

### 找回密码

| 项 | 内容 |
| --- | --- |
| 令牌 | 32 字节随机数（base64url），库里只存 SHA-256 |
| 有效期 | 30 分钟（`RESET_TOKEN_TTL_MS`） |
| 再次申请 | 删掉该用户的全部旧令牌 |
| 使用 | 事务里先 `DELETE … RETURNING`，删成功的那个请求才算用掉令牌，所以并发重复提交只有一个生效 |
| 重置成功 | 改密码，并删除该用户全部重置令牌和**全部登录会话** |

来源：`apps/server/src/modules/auth/password-reset.ts`。

申请接口不管邮箱是否注册，都返回 `202 { ok: true }`。邮件在后台异步发送，所以响应耗时也不暴露账号是否存在。

## 项目权限：404 而不是 403

所有项目内接口都先过 `requireProject(req, projectId, cap)`：

```ts
user = requireUser(req)                    // 写请求先做来源校验，未登录 401
if (!tokenAllowsProject(token, projectId)) throw 404   // 令牌限定范围外：当作不存在
m = membership(projectId, user.id)        // 项目已归档也查不到
if (!m) throw 404                         // 不是成员：不泄露项目是否存在
if (!can(m.role, cap)) throw 403          // 是成员但能力不够
```

能力表（`CAPS`）：

| 角色 | 能力 |
| --- | --- |
| owner | view、write、manage、delete |
| advisor | view、write、manage |
| member | view、write |
| guest | view |

实时通道沿用同一套规则。`createMemberAccessPolicy` 的 `canAccessProject` 要求用户是成员且项目未归档。推送前，`canSeeEvent` 还会逐条过滤：

- 个人线程的事件只给主人；
- `inbox.*` 只给条目主人；
- 被移出的成员此后收不到该项目的任何事件。

来源：`apps/server/src/realtime/access.ts`，详见 [实时同步](/engineering/realtime)。

开发开关 `REALTIME_DEV_ANON` 在生产环境被忽略。即使在开发环境，它也只放行 `/ws` 握手；REST 和 `/collab` 一律要登录。

## 来源校验

浏览器发出的跨站请求会自动带上 Cookie。CSRF 和跨站 WebSocket 劫持靠同一个函数挡。

```ts
isAllowedOrigin(req, PUBLIC_URL):
  if (!req.headers.origin) return true        // 非浏览器客户端，交给 Cookie / 令牌鉴权
  if (origin === new URL(PUBLIC_URL).origin) return true
  return origin.host === (X-Forwarded-Host ?? Host)   // 同源
```

| 入口 | 调用点 | 失败时 |
| --- | --- | --- |
| REST 写请求（非 GET/HEAD/OPTIONS） | `assertAllowedOrigin`，`requireUser` 自动调用；登录、注册、登出、找回密码各自显式调用 | 403 |
| REST 无 Origin 但 `Sec-Fetch-Site: cross-site` | `assertAllowedOrigin` | 403 |
| `/ws` | `apps/server/src/realtime/ws.ts` | 以 forbidden 码关闭连接 |
| `/collab/:documentId` | `apps/server/src/realtime/collab.ts` | 以 forbidden 码关闭连接 |
| `/api/v1/mcp` | `apps/server/src/modules/mcp/index.ts` | 403（MCP 规范要求的 DNS rebinding 防护） |

Cookie 的 `sameSite=lax` 是第二层：跨站的 POST 本来就不带 Cookie。

## 出站请求与 SSRF

### 公网守卫

`apps/server/src/websearch/net.ts` 设了两道关：

1. **请求前**：`assertPublicUrl` 只允许 http/https，网址里不能带用户名或密码，并拒绝 `localhost`、`*.local`、`*.internal`。然后解析域名，`dns.lookup({ all: true })` 返回的**每一个**地址都必须是公网地址。
2. **建连时**：`publicDispatcher` 的 `connect.lookup` 再校验一次实际要连的地址，堵住 DNS rebinding 的窗口（第一次解析给公网地址，建连时换成内网地址）。

`isBlockedAddress` 拒绝以下地址：

- IPv4：本网络、私有、CGNAT、回环、链路本地（含云元数据地址）、IETF 协议分配、文档示例、基准测试、组播、保留和广播段。
- IPv6：`::`、`::1`、ULA、链路本地、组播、文档示例。
- 映射或内嵌的地址：IPv4 映射/兼容地址、NAT64、6to4 都按内嵌的 IPv4 判断。

重定向手动跟随，最多 5 跳，每一跳都重新过两道关。除 307/308 外，跳转后改成 GET 并丢弃请求体。

| 参数 | 值 |
| --- | --- |
| 建连超时 | 10 秒 |
| 响应头超时 / 响应体超时 | 15 秒 / 20 秒 |
| `fetch_url` 总超时 | 25 秒 |
| 读取上限 | HTML 4 MB，PDF 25 MB（`agents/tools/web.ts`） |

### 其他出站入口

| 入口 | 地址来源 | 防护 |
| --- | --- | --- |
| `fetch_url`、DuckDuckGo 退路 | 模型 / 固定地址 | `fetchPublic`，见 [联网搜索](/engineering/web-search) |
| 出站 MCP（http/sse） | 项目管理者配置 | 三道关：保存时和每次请求前各跑一遍 `assertPublicUrl`，建连时用 `mcpDispatcher` 的守卫 lookup（`modules/harness/mcp-net.ts`） |
| 文献 PDF 链接 | 用户 | `guard: true` 时每跳检查地址，最多 6 跳（`modules/library/net.ts`） |
| SearXNG、OpenAlex、Crossref 等 | 部署配置 | `fetchApi` 不走守卫，只加超时和 4 MB 体积上限 |
| 群机器人 webhook | 用户 | 只接受三家官方域名和路径前缀，见 [外部接入](/engineering/integrations) |

stdio 类型的 MCP 会在服务器上起子进程，默认关闭（`MCP_ALLOW_STDIO=false`）。

## 用户代码的隔离

### Notebook 内核容器

`KERNEL_MODE=docker` 时，每个项目一个容器、一个专属网络、一个数据卷，由 `DockerHost.ensure` 创建（`modules/notebooks/kernel/host.ts`）。详见 [Notebook](/engineering/notebooks)。

| 项 | 值 |
| --- | --- |
| 网络 | 每项目一个 bridge 网络，`internal`（没有默认路由）。只有 `KERNEL_ALLOW_INTERNET=true` 才放开，默认关 |
| 网卡名 | `srhkn` + 项目 id 的 SHA-1 前 10 位，方便防火墙用通配匹配 |
| 用户 | `1000:100`，非 root |
| 能力 | `CapDrop: ALL`，`no-new-privileges` |
| 根文件系统 | 只读；`/tmp` 是 tmpfs（`nosuid,nodev`，512 MB） |
| 资源 | CPU 2 核、内存 2048 MB（不给 swap）、进程数 512、共享内存 256 MB（前两项可通过 `KERNEL_CPUS` / `KERNEL_MEMORY_MB` 调整） |
| 挂载 | 只允许具名卷，`assertNamedVolumeBind` 拒绝宿主机路径 |
| 内核网关 | 随机 24 字节 token（`KG_AUTH_TOKEN`），只暴露在内部网络的 8888 端口，不映射到宿主机 |
| 回收 | 空闲超过 `KERNEL_IDLE_MINUTES`（默认 60）回收；同时运行的内核最多 `KERNEL_MAX_RUNNING`（默认 3）个，满了先休眠最久没用、也没在执行的那个，项目没有内核后容器一起停（`modules/notebooks/kernel/manager.ts`） |

`DockerClient.createContainer` 本身就带安全默认值（`apps/server/src/sandbox/docker.ts`）：不传网络就是 `none`，默认 `CapDrop ALL`、`no-new-privileges`、`PidsLimit 512`、`Init: true`。

### 宿主机防火墙

光靠 internal 网络还不够：同一网络里还有 app 容器，网关 IP 又是宿主机本身。`deploy/kernel-firewall.sh` 用 iptables 的 `srhkn+` 通配把规则收紧为：

- 网桥内转发：只放行已建立的连接、到 8888 的新连接（app → 内核）和到 3128 的新连接（内核 → pip 代理），其余丢弃。所以内核不能主动连 app 或其他容器。
- 发往宿主机本身：只放行回包，内核连不到宿主机的任何端口。
- IPv6：对这些网卡的转发和入站全部丢弃。

脚本是幂等的，部署时自动执行；新建项目的网络不需要重跑。

### pip 白名单代理

`deploy/pypi-proxy/` 是一个 tinyproxy：`FilterDefaultDeny`，白名单只有 `pypi.org` 和 `files.pythonhosted.org`，HTTPS 只放行 443 端口。容器只读、`cap_drop ALL`、内存 64 MB。

启动内核时，app 把它接入该项目的内核网络（别名 `pypi-proxy`），并向内核注入 `HTTP(S)_PROXY`。没走代理的流量仍然出不去。

### 排版渲染器

`deploy/press-renderer/` 负责把投稿稿件转成 PDF（pandoc、LibreOffice、LaTeX）。Compose 里的配置：

- 网络：`network_mode: none`，只通过共享卷里的 Unix socket 收发；
- 文件系统：`read_only`；
- 权限：`cap_drop ALL`、`no-new-privileges`；
- 资源：内存 900 MB、CPU 1.5 核、进程数 128。

`server.py` 内还有一层限制：

- 单包最大 12 MiB；
- 压缩包最多 800 个条目、解压后最多 55 MiB；
- 子进程用 `setrlimit` 限制：写文件 72 MiB、CPU 36 秒、文件描述符 256；
- 单次排版 45 秒超时，超时后杀掉整个进程组；
- TeX 的 `openin_any/openout_any=p`、`shell_escape=f`。

### LaTeX 编译

文档模块的 LaTeX 编译**不在独立容器里**，而是 app 进程起的子进程（`modules/documents/latex/runner.ts`），依靠以下限制：

- tectonic 加 `--untrusted`，latexmk 加 `-no-shell-escape`；
- 环境变量白名单；
- `HOME/TMPDIR` 指向临时工作目录，`openin_any/openout_any=p` 禁止读写工作目录以外的文件；
- 超时或取消时杀整个进程组。

:::warning 边界
这是进程级限制，不是容器隔离。overview 里「用户代码只在隔离容器里运行」覆盖的是 notebook 内核和排版渲染器。
:::

### Docker API

app 不直接挂 `docker.sock`，而是通过 `tecnativa/docker-socket-proxy`。这个代理只挂在 internal 的 `dockerapi` 网络上。Compose 里开放的 API 类别是 CONTAINERS、IMAGES、NETWORKS、VOLUMES、EXEC、POST、INFO、PING。

## 云端模型前的脱敏

配置了本地模型（`LOCAL_LLM_BASE_URL` 和 `LOCAL_LLM_MODEL`）且 `HYBRID_REDACT=true`（默认）时，带混合任务类型的调用在发往云端前先经 `prepareCloud`（`modules/collab-common/llm.ts`）：

```ts
r = redact(config, [input.user])   // 规则识别 + 本地模型识别人名、机构
system = r.items.length ? system + REDACT_NOTE : system
cloudReply = callCloud(system, r.texts[0])
return restore(cloudReply, r.items)   // 占位符形如〔数值1〕，回到本地后还原
```

- 实体识别任务 `redact` 固定走本地，因为它看的是原文；输入超过 `LOCAL_LLM_MAX_INPUT_CHARS`（默认 24 000 字符）时，只用规则脱敏。
- 中文人名有规则兜底，不只靠小模型。

覆盖范围：文档改写、翻译、摘要、生成，以及组会汇报等走 `collab-common/llm.ts` 的调用。agent 对话主循环目前不经过这条脱敏链；压缩上下文只记一条混合统计（`agents/runtime/turn.ts`）。分流规则见 [混合路由](/engineering/hybrid)。

## 响应头与上传

### 安全响应头

全站的响应头由反向代理加（`deploy/Caddyfile`，nginx 模板 `deploy/nginx/srh.conf.template` 内容相同）：

| 头 | 值 |
| --- | --- |
| `X-Content-Type-Options` | `nosniff` |
| `Referrer-Policy` | `strict-origin-when-cross-origin` |
| `X-Frame-Options` | `SAMEORIGIN` |
| `Content-Security-Policy` | `frame-ancestors 'self'; base-uri 'self'; object-src 'none'; form-action 'self'` |
| `Server` | 删除 |

`apps/server/src/app.ts` 本身不设全局 CSP，只设缓存头：`/assets/*` 永久缓存，`/avatars/*` 缓存一周，其他 `no-cache`。

用户上传的内容在应用层单独加固（`modules/files/index.ts`）：

- 只有白名单类型内联打开：图片、PDF、纯文本、Markdown、CSV；其余一律按附件下载。
- 文件响应都带 `X-Content-Type-Options: nosniff`，并带 `Content-Security-Policy: sandbox`，让文件即使被当成页面打开也不执行脚本、不算同源。内联 PDF 例外，否则 Chrome 的查看器无法显示。
- 头像、投稿附件、研究空间资源用的是更严格的 `default-src 'none'; sandbox`。

### 请求体上限

| 位置 | 上限 |
| --- | --- |
| 反向代理 | 200 MB（Caddy `request_body`） |
| Fastify 全局 `bodyLimit` | 20 MB（`app.ts`） |
| WebSocket 单帧 | 5 MB |
| 项目文件 | 20 MB，单文件（`MAX_FILE_BYTES`） |
| 头像 | 2 MB |
| 文档导入 | 16 MB |
| 反馈附件 | 8 MB |
| 文献 PDF | 100 MB |
| Notebook 写入路由 | 64 MB |
| 投稿稿件 | 12 MB |

## 凭证只存哈希

| 凭证 | 库里存什么 | 原文出现在哪 |
| --- | --- | --- |
| 密码 | scrypt 哈希 | 无 |
| 登录会话 | SHA-256（`auth_sessions.token_hash`） | 仅 Cookie |
| 找回密码令牌 | SHA-256 | 仅邮件链接 |
| API 令牌 | SHA-256（唯一索引），外加原文随机部分前 8 位作为 hint | 仅创建响应一次 |
| 群机器人地址 | 完整地址（发送时要用），对外只给打码后的 `url_hint` | 只写不读 |
| 内核网关 token | 容器 label | 不出服务器 |

## 日志

服务端日志是 Fastify 自带的 pino，`app.ts` 只配了级别，**没有全局字段脱敏（redact）配置**。敏感信息靠各模块自觉不写进日志：

- 5xx 错误对外只返回「服务器出错了，请稍后再试」，详情只进服务端日志（`apps/server/src/lib/http.ts`）。
- 令牌调用审计表 `api_operation_audit` 不存请求正文、Authorization 和分享凭证；收据持久化失败时只记 requestId 和 operationId，不记带业务参数的 SQL 错误（`modules/integrations/runtime.ts`）。
- 群机器人地址的注释明确要求日志里只用 `url_hint`。
- 出站 MCP 的错误只描述原因，不回显对方响应体。

## 单实例假设

登录限流、令牌分钟限流、实时连接的令牌撤销通知、分块传输暂存和大结果缓存都在进程内存里。部署多实例时，这些都要换成共享存储，见 [部署](/engineering/deployment)。
