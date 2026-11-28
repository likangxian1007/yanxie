---
title: Security boundaries
description: Where Thinkloft's security baselines live in the code — 404 for non-members, origin checks, the public-network guard, container isolation, redaction before the cloud — plus sign-in, sessions, response headers, upload limits and credential storage
group: Security & Deployment
order: 700
updated: 2026-11-25
---

Thinkloft is a service shared by many people: one process holds people from different projects and in different roles, plus the agents working on their behalf. The security design mainly guards against four things:

- **Privilege escalation**: seeing or changing a project you are not a member of;
- **Cross-site requests**: another website using the user's browser sign-in to send requests;
- **Pivoting into the internal network**: making the server reach the internal network or cloud metadata on an attacker's behalf;
- **Code escape**: user code such as notebooks and typesetting affecting the host or other projects.

This page lists, baseline by baseline, where each is implemented and the exact numbers. The permission model itself is in [Permissions](/engineering/permissions); tokens and external access are in [Integrations](/engineering/integrations).

::diagram[security]

## Baselines and where they live in code

| Baseline | Implementation |
| --- | --- |
| Non-members always get 404 | `requireProject`: `apps/server/src/modules/auth/guard.ts`; the collaboration modules have a separate chain: `apps/server/src/modules/collab-common/guard.ts` |
| Write requests check Origin; `/ws`, `/collab` and `/mcp` follow the same rule | `isAllowedOrigin`: `apps/server/src/realtime/access.ts`; REST wrapper `assertAllowedOrigin`: `modules/auth/guard.ts` |
| Agents fetching web pages connect only to public addresses | `assertPublicUrl` + `publicDispatcher`: `apps/server/src/websearch/net.ts` |
| User code runs in isolated containers, with no network by default | `apps/server/src/sandbox/docker.ts`, `modules/notebooks/kernel/host.ts`, `deploy/kernel-firewall.sh`, `deploy/pypi-proxy/`, `deploy/press-renderer/` |
| Redact locally before cloud models | `apps/server/src/agents/llm/hybrid.ts`, `modules/collab-common/llm.ts`; see [Hybrid routing](/engineering/hybrid) |

## Identity and sessions

### Passwords

| Item | Details |
| --- | --- |
| Algorithm | scrypt, N=16384, r=8, p=1, 16-byte random salt, 32-byte output |
| Storage format | `scrypt$<salt base64>$<hash base64>` |
| Comparison | `timingSafeEqual`; a length mismatch fails immediately |
| Rules | 8–200 characters, not all digits, not all the same character (sign-up and password reset share `passwordProblem`) |

Source: `apps/server/src/modules/auth/service.ts`, `packages/shared/src/api.ts`.

When the email does not exist, `authenticate` still runs scrypt once against a dummy hash. Response time is therefore the same whether or not the email is registered, so accounts cannot be probed by timing.

### Session cookie

After a successful sign-in, a 32-byte random token (base64url) is generated. It appears only in the cookie; the `auth_sessions` table stores only its SHA-256.

| Cookie attribute | Value |
| --- | --- |
| Name | `srh_session` |
| `httpOnly` | Yes |
| `sameSite` | `lax` |
| `secure` | On when `PUBLIC_URL` starts with `https://` |
| `path` | `/` |
| Lifetime | 30 days (`SESSION_TTL_MS`); the database also records `expires_at` |

Source: `setSessionCookie` in `modules/auth/index.ts`, `modules/auth/service.ts`.

When `NODE_ENV=production`, `loadConfig` requires `SESSION_SECRET` to be at least 32 characters and not the sample placeholder value; otherwise the process refuses to start (`apps/server/src/config.ts`).

### Sign-in rate limiting

The counter is a sliding window `WindowCounter` in process memory: each key keeps only the most recent `limit` timestamps within the window, and there are at most 10,000 keys. When that is exceeded, expired entries are cleared first, then the least recently used are evicted.

| Scenario | Counter key | Limit |
| --- | --- | --- |
| Failed sign-in | Normalized email + IP | 5 per 15 minutes |
| Failed sign-in (anti-spraying) | IP | 100 per 15 minutes |
| Sign-up | IP | 50 per hour |
| Password reset | Email | 3 per 15 minutes |
| Password reset | IP | 20 per 15 minutes |

Source: `apps/server/src/modules/auth/rate-limit.ts`.

```ts
beginLogin(email, ip):
  wait = max(byEmailIp.blockedFor(email+ip), byIp.blockedFor(ip))
  if wait > 0: throw 429 { retryAfterSec: wait }  // 同时写 Retry-After 头
  byEmailIp.hit(email+ip); byIp.hit(ip)          // 先预记一次失败，并发请求也算
loginSucceeded(email, ip):
  byEmailIp.reset(email+ip); byIp.undo(ip)       // 成功后把预记的那次还回去
```

Trade-offs:

- There is no 5-attempt limit per IP alone, because a whole lab is often behind the same NAT, and one person's typos must not lock the whole group out.
- Nor is there a global per-email count, otherwise anyone could lock a victim out from somewhere else.

`req.ip` takes `X-Forwarded-For` only when `TRUST_PROXY=true`. The Compose deployment turns this switch on by default, because Caddy sits in front.

### Password reset

| Item | Details |
| --- | --- |
| Token | 32 random bytes (base64url); the database stores only the SHA-256 |
| Lifetime | 30 minutes (`RESET_TOKEN_TTL_MS`) |
| Requesting again | Deletes all of the user's old tokens |
| Use | `DELETE … RETURNING` runs first inside a transaction, and only the request whose delete succeeds counts as using the token, so among concurrent duplicate submissions only one takes effect |
| Successful reset | Changes the password and deletes all of the user's reset tokens and **all sign-in sessions** |

Source: `apps/server/src/modules/auth/password-reset.ts`.

The request endpoint returns `202 { ok: true }` whether or not the email is registered. The email is sent asynchronously in the background, so response time does not reveal whether the account exists either.

## Project permissions: 404 rather than 403

Every in-project endpoint goes through `requireProject(req, projectId, cap)` first:

```ts
user = requireUser(req)                    // 写请求先做来源校验，未登录 401
if (!tokenAllowsProject(token, projectId)) throw 404   // 令牌限定范围外：当作不存在
m = membership(projectId, user.id)        // 项目已归档也查不到
if (!m) throw 404                         // 不是成员：不泄露项目是否存在
if (!can(m.role, cap)) throw 403          // 是成员但能力不够
```

Capability table (`CAPS`):

| Role | Capabilities |
| --- | --- |
| owner | view, write, manage, delete |
| advisor | view, write, manage |
| member | view, write |
| guest | view |

Real-time channels follow the same rules. `canAccessProject` in `createMemberAccessPolicy` requires the user to be a member and the project to be unarchived. Before pushing, `canSeeEvent` also filters event by event:

- Events from a personal thread go only to its owner;
- `inbox.*` goes only to the item's owner;
- A member who has been removed receives no further events from that project.

Source: `apps/server/src/realtime/access.ts`; see [Real-time sync](/engineering/realtime).

The development switch `REALTIME_DEV_ANON` is ignored in production. Even in development it only lets the `/ws` handshake through; REST and `/collab` always require sign-in.

## Origin checks

Cross-site requests sent by the browser carry cookies automatically. CSRF and cross-site WebSocket hijacking are blocked by the same function.

```ts
isAllowedOrigin(req, PUBLIC_URL):
  if (!req.headers.origin) return true        // 非浏览器客户端，交给 Cookie / 令牌鉴权
  if (origin === new URL(PUBLIC_URL).origin) return true
  return origin.host === (X-Forwarded-Host ?? Host)   // 同源
```

| Entry point | Call site | On failure |
| --- | --- | --- |
| REST write requests (not GET/HEAD/OPTIONS) | `assertAllowedOrigin`, called automatically by `requireUser`; sign-in, sign-up, sign-out and password reset each call it explicitly | 403 |
| REST with no Origin but `Sec-Fetch-Site: cross-site` | `assertAllowedOrigin` | 403 |
| `/ws` | `apps/server/src/realtime/ws.ts` | Connection closed with the forbidden code |
| `/collab/:documentId` | `apps/server/src/realtime/collab.ts` | Connection closed with the forbidden code |
| `/api/v1/mcp` | `apps/server/src/modules/mcp/index.ts` | 403 (DNS rebinding protection required by the MCP spec) |

The cookie's `sameSite=lax` is the second layer: cross-site POSTs carry no cookie in the first place.

## Outbound requests and SSRF

### Public-network guard

`apps/server/src/websearch/net.ts` sets up two checkpoints:

1. **Before the request**: `assertPublicUrl` allows only http/https, the URL cannot carry a username or password, and `localhost`, `*.local` and `*.internal` are rejected. It then resolves the domain, and **every** address returned by `dns.lookup({ all: true })` must be public.
2. **At connect time**: `connect.lookup` in `publicDispatcher` checks the address actually being connected to once more, closing the DNS rebinding window (the first resolution returns a public address, and it switches to an internal one at connect time).

`isBlockedAddress` rejects the following addresses:

- IPv4: this-network, private, CGNAT, loopback, link-local (including the cloud metadata address), IETF protocol assignments, documentation examples, benchmarking, multicast, reserved and broadcast ranges.
- IPv6: `::`, `::1`, ULA, link-local, multicast, documentation examples.
- Mapped or embedded addresses: IPv4-mapped/compatible addresses, NAT64 and 6to4 are all judged by the embedded IPv4.

Redirects are followed manually, at most 5 hops, and every hop passes both checkpoints again. Except for 307/308, the request switches to GET after a redirect and the body is dropped.

| Parameter | Value |
| --- | --- |
| Connect timeout | 10 seconds |
| Headers timeout / body timeout | 15 seconds / 20 seconds |
| `fetch_url` total timeout | 25 seconds |
| Read limit | HTML 4 MB, PDF 25 MB (`agents/tools/web.ts`) |

### Other outbound entry points

| Entry point | Address source | Protection |
| --- | --- | --- |
| `fetch_url`, DuckDuckGo fallback | Model / fixed address | `fetchPublic`; see [Web search](/engineering/web-search) |
| Outbound MCP (http/sse) | Configured by project managers | Three checkpoints: `assertPublicUrl` runs once on save and once before every request, and the guarded lookup of `mcpDispatcher` is used at connect time (`modules/harness/mcp-net.ts`) |
| Library PDF links | Users | With `guard: true`, the address is checked on every hop, at most 6 hops (`modules/library/net.ts`) |
| SearXNG, OpenAlex, Crossref, etc. | Deployment configuration | `fetchApi` does not go through the guard; it only adds a timeout and a 4 MB size limit |
| Group bot webhooks | Users | Only the official domains and path prefixes of three providers are accepted; see [Integrations](/engineering/integrations) |

stdio-type MCP starts a child process on the server and is off by default (`MCP_ALLOW_STDIO=false`).

## Isolating user code

### Notebook kernel containers

With `KERNEL_MODE=docker`, each project gets one container, one dedicated network and one data volume, created by `DockerHost.ensure` (`modules/notebooks/kernel/host.ts`). See [Notebook](/engineering/notebooks).

| Item | Value |
| --- | --- |
| Network | One bridge network per project, `internal` (no default route). It is opened up only when `KERNEL_ALLOW_INTERNET=true`, which is off by default |
| Interface name | `srhkn` + the first 10 characters of the SHA-1 of the project id, so the firewall can match with a wildcard |
| User | `1000:100`, not root |
| Capabilities | `CapDrop: ALL`, `no-new-privileges` |
| Root filesystem | Read-only; `/tmp` is a tmpfs (`nosuid,nodev`, 512 MB) |
| Resources | 2 CPU cores, 2048 MB memory (no swap), 512 processes, 256 MB shared memory (the first two can be adjusted with `KERNEL_CPUS` / `KERNEL_MEMORY_MB`) |
| Mounts | Named volumes only; `assertNamedVolumeBind` rejects host paths |
| Kernel gateway | Random 24-byte token (`KG_AUTH_TOKEN`), exposed only on port 8888 of the internal network and not mapped to the host |
| Reclaiming | Reclaimed after being idle longer than `KERNEL_IDLE_MINUTES` (default 60); at most `KERNEL_MAX_RUNNING` (default 3) kernels run at once, and when full the one least recently used and not currently executing is put to sleep first; once a project has no kernels, its container is stopped too (`modules/notebooks/kernel/manager.ts`) |

`DockerClient.createContainer` itself comes with secure defaults (`apps/server/src/sandbox/docker.ts`): if no network is passed it is `none`, and by default `CapDrop ALL`, `no-new-privileges`, `PidsLimit 512` and `Init: true`.

### Host firewall

An internal network alone is not enough: the app container is on the same network, and the gateway IP is the host itself. `deploy/kernel-firewall.sh` uses the iptables `srhkn+` wildcard to tighten the rules to:

- Forwarding within the bridge: only established connections, new connections to 8888 (app → kernel) and new connections to 3128 (kernel → pip proxy) are allowed; everything else is dropped. So a kernel cannot initiate connections to the app or other containers.
- Traffic to the host itself: only replies are allowed, so a kernel cannot reach any port on the host.
- IPv6: all forwarding and inbound traffic for these interfaces is dropped.

The script is idempotent and runs automatically on deployment; networks for newly created projects do not need a rerun.

### pip allowlist proxy

`deploy/pypi-proxy/` is a tinyproxy: `FilterDefaultDeny`, with an allowlist of only `pypi.org` and `files.pythonhosted.org`, and HTTPS allowed only on port 443. The container is read-only, `cap_drop ALL`, 64 MB of memory.

When a kernel starts, the app attaches the proxy to that project's kernel network (alias `pypi-proxy`) and injects `HTTP(S)_PROXY` into the kernel. Traffic that does not go through the proxy still cannot get out.

### Typesetting renderer

`deploy/press-renderer/` turns submitted manuscripts into PDF (pandoc, LibreOffice, LaTeX). Its configuration in Compose:

- Network: `network_mode: none`; it sends and receives only through a Unix socket on a shared volume;
- Filesystem: `read_only`;
- Privileges: `cap_drop ALL`, `no-new-privileges`;
- Resources: 900 MB memory, 1.5 CPU cores, 128 processes.

`server.py` adds another layer of limits:

- At most 12 MiB per package;
- Archives with at most 800 entries and at most 55 MiB once extracted;
- Child processes limited with `setrlimit`: 72 MiB of file writes, 36 seconds of CPU, 256 file descriptors;
- A 45-second timeout per typesetting run, after which the whole process group is killed;
- TeX `openin_any/openout_any=p`, `shell_escape=f`.

### LaTeX compilation

LaTeX compilation in the documents module **does not run in a separate container**; it is a child process started by the app process (`modules/documents/latex/runner.ts`), relying on these limits:

- tectonic gets `--untrusted`, latexmk gets `-no-shell-escape`;
- An environment variable allowlist;
- `HOME/TMPDIR` point to a temporary working directory, and `openin_any/openout_any=p` forbids reading or writing files outside it;
- The whole process group is killed on timeout or cancellation.

:::warning Boundary
These are process-level limits, not container isolation. "User code runs only in isolated containers" in the overview covers the notebook kernels and the typesetting renderer.
:::

### Docker API

The app does not mount `docker.sock` directly; it goes through `tecnativa/docker-socket-proxy`. This proxy is attached only to the internal `dockerapi` network. The API categories opened in Compose are CONTAINERS, IMAGES, NETWORKS, VOLUMES, EXEC, POST, INFO and PING.

## Redaction before cloud models

When a local model is configured (`LOCAL_LLM_BASE_URL` and `LOCAL_LLM_MODEL`) and `HYBRID_REDACT=true` (the default), calls that carry a hybrid task type first go through `prepareCloud` (`modules/collab-common/llm.ts`) before being sent to the cloud:

```ts
r = redact(config, [input.user])   // 规则识别 + 本地模型识别人名、机构
system = r.items.length ? system + REDACT_NOTE : system
cloudReply = callCloud(system, r.texts[0])
return restore(cloudReply, r.items)   // 占位符形如〔数值1〕，回到本地后还原
```

- The entity recognition task `redact` always runs locally, because it looks at the original text; when the input exceeds `LOCAL_LLM_MAX_INPUT_CHARS` (default 24,000 characters), only rule-based redaction is used.
- Chinese personal names have a rule-based fallback rather than relying only on the small model.

Coverage: document rewriting, translation, summarization and generation, plus calls such as group meeting reports that go through `collab-common/llm.ts`. The main loop of agent conversations does not currently go through this redaction chain; context compaction only records one hybrid statistic (`agents/runtime/turn.ts`). The routing rules are in [Hybrid routing](/engineering/hybrid).

## Response headers and uploads

### Security response headers

Site-wide response headers are added by the reverse proxy (`deploy/Caddyfile`; the nginx template `deploy/nginx/srh.conf.template` has the same content):

| Header | Value |
| --- | --- |
| `X-Content-Type-Options` | `nosniff` |
| `Referrer-Policy` | `strict-origin-when-cross-origin` |
| `X-Frame-Options` | `SAMEORIGIN` |
| `Content-Security-Policy` | `frame-ancestors 'self'; base-uri 'self'; object-src 'none'; form-action 'self'` |
| `Server` | Removed |

`apps/server/src/app.ts` itself sets no global CSP, only cache headers: `/assets/*` is cached forever, `/avatars/*` for a week, everything else `no-cache`.

Content uploaded by users is hardened separately at the application layer (`modules/files/index.ts`):

- Only allowlisted types open inline: images, PDF, plain text, Markdown, CSV; everything else is downloaded as an attachment.
- File responses all carry `X-Content-Type-Options: nosniff` and `Content-Security-Policy: sandbox`, so even if a file is opened as a page it runs no scripts and does not count as same-origin. Inline PDFs are the exception, otherwise Chrome's viewer cannot display them.
- Avatars, submission attachments and research space assets use the stricter `default-src 'none'; sandbox`.

### Request body limits

| Location | Limit |
| --- | --- |
| Reverse proxy | 200 MB (Caddy `request_body`) |
| Fastify global `bodyLimit` | 20 MB (`app.ts`) |
| WebSocket single frame | 5 MB |
| Project files | 20 MB per file (`MAX_FILE_BYTES`) |
| Avatars | 2 MB |
| Document import | 16 MB |
| Feedback attachments | 8 MB |
| Library PDFs | 100 MB |
| Notebook write route | 64 MB |
| Submitted manuscripts | 12 MB |

## Credentials are stored only as hashes

| Credential | What the database stores | Where the plaintext appears |
| --- | --- | --- |
| Password | scrypt hash | Nowhere |
| Sign-in session | SHA-256 (`auth_sessions.token_hash`) | Only in the cookie |
| Password reset token | SHA-256 | Only in the email link |
| API token | SHA-256 (unique index), plus the first 8 characters of the plaintext's random part as a hint | Only once, in the creation response |
| Group bot address | The full address (needed for sending); only a masked `url_hint` is exposed | Write-only |
| Kernel gateway token | Container label | Never leaves the server |

## Logs

Server logs use Fastify's built-in pino. `app.ts` only configures the level and has **no global field redaction (redact) configuration**. Keeping sensitive information out of the logs relies on each module's own discipline:

- 5xx errors return only "Something went wrong on the server. Please try again later." to the client; details go only into the server log (`apps/server/src/lib/http.ts`).
- The token-call audit table `api_operation_audit` stores no request body, Authorization header or share credentials; when persisting a receipt fails, only the requestId and operationId are logged, not the SQL error carrying business parameters (`modules/integrations/runtime.ts`).
- A comment on group bot addresses explicitly requires that logs use only `url_hint`.
- Outbound MCP errors describe only the cause and do not echo the remote response body.

## Single-instance assumption

Sign-in rate limiting, per-minute token rate limiting, token-revocation notices for real-time connections, chunked-transfer staging and the large-result cache all live in process memory. For a multi-instance deployment, all of these must move to shared storage; see [Deployment](/engineering/deployment).
