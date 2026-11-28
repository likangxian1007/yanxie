---
title: "External access: tokens, inbound MCP, notifications"
description: How personal access tokens are generated, validated and scoped, with daily quotas and auditing; how the operation catalog decides which endpoints a token can call; the transport, authentication and tools of inbound MCP; and how group bot notifications are queued, delivered and retried, and the security constraints on them
group: Security & Deployment
order: 710
updated: 2026-11-25
---

Thinkloft opens three paths to the outside. All are optional features that the deployer turns on as needed:

- **API tokens**: personal access tokens for scripts, CI and personal agents, `Authorization: Bearer srh_pat_…`;
- **Inbound MCP**: external agents (MCP clients such as Cursor and Claude) connect in with the same token;
- **Group bot notifications**: when something happens in a project, a text message is pushed to the user's own Feishu, WeCom or DingTalk group.

The principle shared by all three: a token represents its owner and nobody else. Permissions are computed from the owner's role and membership and are **never amplified**. For the user-side setup steps, see [API tokens, MCP access and group notifications](/guide/integrations); for the general security baseline, see [Security boundaries](/engineering/security).

::diagram[integrations]

## Switches

All three switches default to `false` in code. The deployer turns them on in `.env` and restarts (`apps/server/src/config.ts`).

| Switch | Depends on | Behavior when off |
| --- | --- | --- |
| `API_TOKENS_ENABLED` | Nothing | Any request carrying a Bearer gets 401; listing and revoking tokens still work, so leftovers can be cleaned up; creating returns 403 (`modules/integrations/index.ts`) |
| `MCP_ENABLED` | Also requires `API_TOKENS_ENABLED` | `/api/v1/mcp` returns 403 (`modules/mcp/index.ts`) |
| `NOTIFY_ENABLED` | Nothing | The deliverer does not start; subscriptions can be listed and deleted, while create, update and test return 403 (`modules/notify/index.ts`) |

Related numeric settings:

| Setting | Default | Range | Meaning |
| --- | --- | --- | --- |
| `API_TOKENS_RATE_PER_MINUTE` | 120 | 1–10000 | Calls per token per minute; beyond that, 429 with `Retry-After` |
| `MCP_WRITE_PER_DAY` | 200 | 1–10000 | Business writes per token per UTC day, shared by REST and MCP |
| `NOTIFY_MAX_PER_USER` | 3 | 1–20 | Maximum notification subscriptions per person |

Rolling back only takes switching the flag back to `false` and redeploying: every token stops working immediately, and the tables and code can stay.

## API tokens

### Generation and storage

```ts
secret = randomBytes(32).toString('base64url')   // 43 characters
token  = 'srh_pat_' + secret                      // plaintext returned only once, in the create response
hash   = sha256(token)                             // the only thing stored; unique index
hint   = secret.slice(0, 8)                        // for recognizing it in the list; leaking it can't rebuild the plaintext
```

Source: `apps/server/src/modules/integrations/service.ts`.

Table `api_tokens` (`apps/server/src/db/schema/integrations.ts`):

| Column | Content |
| --- | --- |
| `user_id` | Token owner; tokens are cascade-deleted when the user is deleted |
| `name` | 1–60 characters, visible only to the owner |
| `token_hash` | SHA-256, unique index `api_tokens_hash_uq` |
| `token_hint` | First 8 characters of the plaintext's random part |
| `scopes` | `read` / `write`, default `['read']` |
| `project_ids` | An empty array means every project the owner can access; when non-empty, at most 200, and all must be projects the owner belongs to |
| `expires_at` | 1–365 days, or `null` (never expires); the web app offers four options: 30, 90 and 365 days, and never |
| `last_used_at` | Written to the database at most once every 60 seconds per token |
| `revoked_at` | Non-null means the token is invalid |

Each person can keep at most 20 unrevoked tokens at once (`API_TOKEN_MAX_PER_USER`). The constraints are defined in `packages/shared/src/integrations.ts`.

### Management endpoints accept only web sessions

| Endpoint | Purpose |
| --- | --- |
| `GET /auth/me/tokens` | List (hints only) and switch state |
| `POST /auth/me/tokens` | Create; the response carries the plaintext once |
| `DELETE /auth/me/tokens/:id` | Revoke; idempotent |

All three go through `requireInteractiveUser` (`modules/auth/guard.ts`): any request carrying a Bearer gets 403. The reason is that a leaked token must not be able to extend its own life.

### Validation chain

`bearerAuthFor(req)` is resolved only once per request, and the REST guard, the collaboration guard and the real-time handshake all share its result:

```ts
raw = bearerFromHeader(req.headers.authorization)
if (!raw) return null                        // no Bearer: use the cookie session
if (!API_TOKENS_ENABLED) throw 401
row = select by token_hash = sha256(raw)    // hash miss → 401
if (row.revoked_at) throw 401
if (row.expires_at <= now) throw 401
checkApiTokenRate(tokenId)                   // WindowCounter(RATE_PER_MINUTE, 60s, 5000 keys)
touchApiToken(tokenId)                       // throttled write of last_used_at
```

- A Bearer that is present but invalid gets 401 immediately and **does not fall back to the cookie**, so a user never believes they are using a token while actually using their login session.
- "Hash not found" and "revoked" return the same error text, giving callers no clue as to whether a token exists.

### Where token restrictions are enforced

| Restriction | Enforcement point |
| --- | --- |
| Read-only tokens cannot write | `assertTokenCanWrite` decides by HTTP method and is called once on each of the two REST identity chains: `modules/auth/guard.ts` and `modules/collab-common/guard.ts` |
| Project scope | `requireProject` in two places, `assertTokenProject`, and `canAccessProject` in `realtime/access.ts`; anything out of scope is 404 |
| Collaborative documents | During the `/collab` handshake a read-only token gets a read-only connection: it can view but cannot persist changes (`realtime/collab.ts`) |
| Long-lived connections | `watchApiTokenSocket` registers `/ws` and `/collab` connections; when the token is revoked or expires they are closed with 4401 (`service.ts`) |
| Message attribution | Messages sent with a token record the token id, name and hint in `meta.viaToken` (`modules/timeline/index.ts`, `modules/threads/index.ts`) |

### Operation catalog

A token cannot call every endpoint; it can only call endpoints registered as open in the **operation catalog**. The catalog is generated by `createOperationCatalog()` (`modules/integrations/catalog.ts`) as follows:

1. Fastify's `onRoute` hook collects every route actually registered under `/api/v1` (except HEAD and OPTIONS) and creates one `Operation` per `METHOD path`.
2. The input JSON Schema is converted directly from the shared Zod contracts (`z.toJSONSchema`) wherever possible, and so is the response.
3. Each operation carries a classification and an effect.

| Field | Content |
| --- | --- |
| `id` | `METHOD path`, e.g. `GET /projects/:projectId/docs` |
| `access` | `open` (usable by tokens) / `interactive` (web only) / `unclassified` (not registered, closed) |
| `effect` | `read` / `write` / `execute` |
| `input` | Schemas for path parameters, query and body |
| `response` | Response schema; `null` means the contract has not been registered yet |
| `pagination`, `conditions` | Descriptions of how to continue reading and the conditions of use |

Classification rules:

- Routes not on a reviewed list (`catalog-routes.ts` and others) are all `unclassified`; in other words, unknown entry points are closed by default.
- The following operations are fixed as `interactive`, because they need a person present or affect other people and credentials:
  - Login-related endpoints and token management;
  - Invites, membership changes, deleting projects;
  - Changes to model providers and outbound MCP;
  - GitHub versioning settings;
  - Answering decision cards, merging or closing proposals, confirming research run steps;
  - Web-only endpoints such as billing, feedback and the hybrid AI dashboard.
- Effect: GET/HEAD is `read` (notebook complete/inspect also count as reads even though they are POST); a POST whose path ends in execute, run, retry, compile and similar is `execute`; everything else is `write`.

`GET /integrations/operations` returns the list of open operations along with the coverage report `coverage()`: unclassified routes, routes missing an input contract, and routes missing a response contract.

### Unified runtime

`installIntegrationRuntime` (`modules/integrations/runtime.ts`) applies the token policy in a `preValidation` hook to every `/api/v1/*` request that carries a Bearer:

```ts
op = catalog.getByRoute(method, routeUrl)
if (!op || op.access !== 'open') throw 403 'This action must be completed in the web app.'
if (op.effect === 'read') markSemanticRead(req)    // e.g. POST inspect is also let through as a read
else if (!token.scopes.includes('write')) throw 403
assertTokenProject(token, params.projectId)
if (idempotencyKey) checkReceipt()                  // see the table below
if (billable(op)) consumeDailyWrite()               // api_token_write_usage
```

| Mechanism | Implementation |
| --- | --- |
| Idempotency | An `Idempotency-Key` header or an `idempotencyKey` in the body, 8–128 characters of `[A-Za-z0-9_-]`. Receipts are stored in `api_operation_requests`, unique by `(token, operation, key)`. The request fingerprint is the SHA-256 of a stable serialization of params, query and body; for multipart, file parts are replaced by their content hash |
| Replay | Same key, same fingerprint: after re-authorization the previous response is returned verbatim with `Idempotency-Replayed: true`. Same key, different fingerprint: 409. If the previous attempt is still `pending` (including after a process crash): 409, telling the caller to check the target's state first rather than retry with a new key |
| Daily quota | `INSERT … ON CONFLICT DO UPDATE SET used = used + 1 WHERE used < MCP_WRITE_PER_DAY`, a single atomic SQL statement does the counting. Over quota returns 429; reads are unaffected. For chunked uploads only the `complete` step is billed |
| Auditing | `onResponse` writes to `api_operation_audit`: requestId, token, user, operation id, target, status code, error code, duration. Bodies, Authorization and share credentials are not stored; parameters whose names contain token, secret or key are filtered out of the target. Records older than 30 days are purged once an hour |

Replays and chunked results are re-checked every time against the **current** membership, role and share permissions (`authorizeOperationResultTarget`); a past success is never treated as permanent authorization.

### Files and large results

| Scenario | Parameters |
| --- | --- |
| Chunked upload `integrations/transfers` | Chunk size 256 KiB, total ≤ 20 MiB, SHA-256 verified on completion; staged for 24 hours as instance-private state, so a restart requires re-uploading (`transfers.ts`) |
| Inline files over MCP | base64, or a reference to an existing `fileId`, ≤ 20 MiB (`invokeOperation` in `runtime.ts`) |
| Chunked large responses | An MCP call result over 64 KiB is switched to chunks: staged in the instance cache (64 MiB total, 15-minute expiry, visible only to the token that created it) and read on with `GET /integrations/results/:id/chunks`, at most 256 KiB per read (`results.ts`) |

## Inbound MCP

This is the opposite direction from outbound MCP: outbound is Thinkloft's agents connecting to other people's MCP servers (see the outbound requests section of [Security boundaries](/engineering/security)); inbound is others connecting to Thinkloft.

### Transport

| Item | Content |
| --- | --- |
| Endpoint | `/api/v1/mcp` (registered as `/mcp` inside the module, mounted under the `/api/v1` prefix) |
| Methods | POST (JSON-RPC) only; GET and DELETE return 405 with `Allow: POST` |
| Transport implementation | `StreamableHTTPServerTransport` from `@modelcontextprotocol/sdk` |
| Sessions | Stateless: `sessionIdGenerator: undefined`, no `Mcp-Session-Id` is issued |
| Responses | `enableJsonResponse: true`, returns application/json, no SSE |

Each request creates a fresh `McpServer` and transport pair, closed after use. The three checks (switch, Origin, token) all happen **before** `reply.hijack()`; otherwise a normal HTTP response could not be returned on error.

The trade-off: every extra layer of session state is one more surface for session mix-ups, and inbound tools are all short requests that have no use for long-lived connections.

```ts
serve(req):
  if (method !== 'POST') return 405
  if (!MCP_ENABLED) throw 403
  if (!isAllowedOrigin(req, PUBLIC_URL)) throw 403      // guards against DNS rebinding
  raw = bearerFromHeader(...)                            // Bearer only, never cookies
  if (!raw) { WWW-Authenticate: Bearer realm="srh"; throw 401 }
  auth = authenticateBearer(raw)                         // on failure, also add error="invalid_token"
  hijack(); new McpServer + transport; handleRequest
```

Why cookies are not accepted: MCP is a machine entry point, and the browser's login session must not be picked up incidentally here, so the CSRF attack surface does not grow. Source: `apps/server/src/modules/mcp/index.ts`.

### Generic operation tools

`registerOperationTools` (`modules/mcp/operation-tools.ts`) provides 4 tools on top of the operation catalog:

| Tool | Purpose | Read-only token |
| --- | --- | --- |
| `list_operations` | Find open operations by business domain, keyword and effect, paginated, at most 100 per page | Available; lists only `read` operations |
| `describe_operation` | Returns an operation's path, parameter schema, pagination method and conditions of use | Available |
| `read_operation` | Calls an operation with `effect = read` | Available |
| `write_operation` | Calls a `write` / `execute` operation | Not registered; it does not even appear in `tools/list` |

Calls go through `invokeOperation`: it builds the URL and request body from the catalog and uses `app.inject` to replay it as a REST request **in the same process**, so it passes through every business guard.

The authenticated identity is passed to this internal request through a private AsyncLocalStorage (`invocation-context`): it cannot be forged with request headers, and the per-minute rate limit is not charged twice.

### Compatibility tools

`modules/mcp/tools.ts` keeps 8 early tools for clients that only recognize fixed tool names:

| Tool | Read/write | Notes |
| --- | --- | --- |
| `list_projects` | Read | Filtered by the token's project scope |
| `get_project` | Read | Overview, members, document list, the 10 most recent threads; personal threads only for their owner |
| `get_timeline` | Read | Top-level messages, paginated, ≤ 50 per page |
| `get_thread` | Read | Goes through `requireVisibleThread` first |
| `read_document` | Read | Checked against resource share permissions; 20,000 characters per segment, continue with `nextOffset` |
| `list_inbox` | Read | The caller's own items in projects they are still a member of and that are not archived, ≤ 100 per call |
| `post_message` | Write | Converted into a timeline or thread POST operation |
| `mark_inbox_done` | Write | Converted into `PATCH /inbox/:itemId` |

- For read-only tokens, `toolsFor` returns only the read tools.
- Write tools do not write to the database directly; they map to the corresponding catalog operation and go through `invokeOperation`, so they are subject to the same idempotency, daily quota and auditing.
- Read tools call the service directly and add their own audit row to `api_operation_audit`.
- Every call also emits a structured log line (tool name, token id, user, duration, success or failure).
- Tool errors return an MCP `isError` result instead of throwing a 500.

### Admin tools

Inbound MCP **does not provide** any operations or administration tools:

- Changing settings, changing members, deleting projects, managing tokens and configuring outbound MCP are all classified as `interactive` by the catalog;
- The `/mcp` endpoint itself is also `interactive`, so it cannot be called recursively through `write_operation`.

Deployers have two operational signals: the coverage report from `GET /integrations/operations`, and the `api_operation_audit` table.

## Group bot notifications

### Data

| Table | Key columns |
| --- | --- |
| `notify_subscriptions` | `user_id`; `project_id` (`null` means every project the user takes part in); `provider` (feishu / wecom / dingtalk); `url` (contains the secret, write-only); `url_hint` (masked); `event_types` (empty means the default set); `enabled`; `failure_streak`; `disabled_reason` |
| `notify_deliveries` | `subscription_id`, `project_id`, `event_seq`, `event_type`, `payload`, `text`; `status` (pending / success / failed / dropped); `attempts`, `next_attempt_at`; `response_status`, `response_snippet` (first 500 characters), `error` |

Idempotency relies on the unique index `notify_deliv_idem_uq (subscription_id, project_id, event_seq)`: one event produces only one row per subscription. Source: `apps/server/src/db/schema/notify.ts`.

### URL validation and masking

`assertAllowedUrl` accepts only https and requires the domain and path prefix to match the official ones (`modules/notify/service.ts`, `packages/shared/src/notify.ts`):

| Platform | Domain | Path prefix |
| --- | --- | --- |
| Feishu | `open.feishu.cn` | `/open-apis/bot/v2/hook/` |
| WeCom | `qyapi.weixin.qq.com` | `/cgi-bin/webhook/send` |
| DingTalk | `oapi.dingtalk.com` | `/robot/send` |

Because arbitrary URLs are not accepted, delivery does not go through the `fetchPublic` public-network guard, and there is no SSRF surface of the "enter an internal address and make the server hit it" kind. A code comment explicitly requires that if arbitrary URLs are ever allowed, delivery must switch to the public-network guard.

`maskUrl` masking rules:

- The sensitive query parameters `key`, `access_token`, `token`, `sign`, `signature`, `secret`, `hook` and `webhook_token` are all masked;
- Feishu URLs additionally have the last path segment masked;
- Each sensitive value keeps only its first 4 characters, followed by `****`.

### Queueing

`startNotifyPump` (`modules/notify/pump.ts`) subscribes to the event bus:

```ts
bus.onEvent(event => {
  if (!SUBSCRIBABLE.has(event.type)) return
  // inbox.created / message.created / thread.updated
  // decision.updated / claim.conflict / report.updated
  audience = resolveAudience(event)
  if (audience.skip) return
  subs = enabled ∧ (project matches ∨ all projects) ∧ subscriber is still a member of the project
         [∧ subscriber = audience.owner]
  for sub in subs where event.type ∈ (sub.eventTypes || ['inbox.created']):
    insert notify_deliveries ... onConflictDoNothing
  flushNow()
})
```

`resolveAudience` is the privacy red line:

- Side chats (`agentVisible === false`) are never sent;
- Personal threads are sent only to the thread's owner;
- Inbox events are sent only to the item's owner. @-mentions also look up the source message by `sourceId`: if the source is a side chat, a personal thread or a deleted message, nothing is sent, because the @-mention title embeds a snippet of the body.

The message text is assembled by `composeText` from fixed copy: `【研协 Thinkloft】` + project name + event description + link. It reads neither `payload.body` nor the inbox title.

### Delivery and retries

`flushPending` takes at most 20 due pending/failed records per round. A round is triggered immediately after a new event is queued, and there is also a timer every 15 seconds; only one round runs at a time (the `flushing` flag).

```ts
for (d, sub) in due:
  if (!still a member ∨ project archived) → dropped 'Project access was lost'
  if (!sub.enabled)            → dropped 'Subscription disabled'
  r = postWebhook(sub.url, buildMessage(provider, d.text))   // 10-second timeout
  if r.ok → success; sub.failure_streak = 0
  else:
    attempts += 1
    status = attempts >= 5 ? 'dropped' : 'failed'
    next_attempt_at = now + [60, 300, 1800, 7200, 21600][attempts-1] seconds
    sub.failure_streak += 1
    if failure_streak >= 20 → disable the subscription; leave a recheck reminder in the owner's inbox
```

The retry schedule `NOTIFY_RETRY_DELAYS_SEC` is 1 minute, 5 minutes, 30 minutes, 2 hours, 6 hours; 20 consecutive failures disable the subscription (`NOTIFY_DISABLE_AFTER`).

**Success criteria** (`parsePlatformResponse`, `modules/notify/deliver.ts`): all three platforms still return HTTP 200 for bad parameters, rate limiting, keyword mismatches and signature failures, so success requires:

- HTTP 2xx;
- A response that parses as a JSON object;
- A platform return code (Feishu `code` / `StatusCode`, the others `errcode` / `code`) that is explicitly 0.

Empty responses, HTML pages substituted by a gateway, and missing return codes are all treated as failures and retried. All three platforms receive the message body in plain-text format.

### Rate limits and signatures

| Item | Current state |
| --- | --- |
| Platform rate limits | `NOTIFY_PROVIDERS` records the platform limits (Feishu 100 per minute, WeCom and DingTalk 20 per minute), but the delivery code **does not read these values to throttle**. When a limit is exceeded the platform returns a non-zero code, which is retried with backoff like any other failure |
| Local limits | At most `NOTIFY_MAX_PER_USER` subscriptions per person, at most 20 records per round, and only `inbox.created` subscribed by default |
| Signature verification | **Not implemented**. The settings page tells users to use **Custom keyword** = `研协` or an **IP allowlist** instead |
| Test message | `POST /auth/me/notify/:id/test` sends directly without queueing, and resets the failure count on success |

The management endpoints are all under `/auth/me/notify`. Users can view their 50 most recent delivery records; the endpoint never returns the full URL.
