---
title: Technology choices and trade-offs
description: What technologies Thinkloft uses for the front end, back end, database, real-time channels and agent runtime, why they were chosen, and what they cost
group: Overview
order: 20
updated: 2026-11-25
---

This page answers two questions: what technology each layer of Thinkloft uses, and why. The overall approach is "one TypeScript monolith + one PostgreSQL": anything that can be done in one process is not split into a service, and any consistency the database can guarantee does not justify a second store. Each section below gives the conclusion first, then the reasons and costs, with the source file noted after each number.

::diagram[stack]

## The whole picture in one table

| Layer | Choice | Version (`package.json`) | Code location |
| --- | --- | --- | --- |
| Language | TypeScript; front end, back end and contracts share one language | `typescript ~6.0.3` | Root `package.json` |
| Runtime | Node.js | `engines.node >=22.12`; image `node:24-alpine` | `package.json`, `Dockerfile` |
| Package management | pnpm workspace (monorepo) | `pnpm@11.21.0` | `pnpm-workspace.yaml` |
| HTTP server | Fastify | `fastify ^5.12.7` | `apps/server/src/app.ts` |
| Real-time events | `@fastify/websocket` + custom JSON frames | `^11.3.4` | `apps/server/src/realtime/ws.ts` |
| Collaborative editing | Yjs CRDT + Hocuspocus | `yjs ^13.6.33`, `@hocuspocus/server ^4.7.1` | `apps/server/src/realtime/collab.ts` |
| Database | PostgreSQL 16 (production) / PGlite (development, tests) | `pg ^8.23.1`, `@electric-sql/pglite ^0.5.11` | `apps/server/src/db/client.ts` |
| ORM and migrations | Drizzle ORM + drizzle-kit | `drizzle-orm ^0.45.4` | `apps/server/drizzle/`, `drizzle.config.ts` |
| Validation and contracts | zod, in a shared package | `zod ^4.6.7` | `packages/shared/src/` |
| Model calls | OpenAI-compatible protocol (official SDK) | `openai ^7.43.0` | `apps/server/src/agents/llm/` |
| MCP | Official MCP SDK (inbound server + outbound client) | `@modelcontextprotocol/sdk ^1.32.2` | `modules/mcp/`, `agents/mcp/` |
| Front-end framework | React + React Router | `react ^19.3.1`, `react-router ^8.5.0` | `apps/web/src/app/` |
| Front-end data | TanStack Query (server state) + zustand (local state) | `^5.104.5`, `^5.0.16` | `apps/web/src/lib/`, `components/layout/layout-store.ts` |
| Styling and build | Tailwind CSS 4 + Vite 8 (Rolldown) | `tailwindcss ^4.3.3`, `vite ^8.3.5` | `apps/web/vite.config.ts` |
| Tests | Vitest | `vitest ^5.0.5` | `*.test.ts` in each package |

## Repository structure

One pnpm monorepo with five packages:

| Package | Contents | Output |
| --- | --- | --- |
| `apps/server` (`@srh/server`) | Fastify server, agent runtime, migrations | `dist/index.js` (server), `dist/migrate.js` (standalone migration) |
| `apps/web` (`@srh/web`) | Platform front-end SPA | `apps/web/dist`, hosted by the server in the same process |
| `packages/shared` (`@srh/shared`) | Entity types, zod validation, REST inputs, WS events and protocol, error codes, ID rules, i18n | Not built separately; referenced directly by front end and back end |
| `apps/landing` | Landing page | Static site, not part of the application image |
| `apps/docs` | This documentation site | Static site, hosted at `/docs/` |

The server is bundled with tsup: entries `src/index.ts` and `src/db/migrate-cli.ts`, target `node22`, ESM, with `@srh/shared` bundled into the output (`noExternal`) and third-party dependencies kept external, provided by `node_modules` in the image (`apps/server/tsup.config.ts`).

### The shared contract package

`packages/shared` is the only "interface file" between front end and back end. The same zod schema validates forms on the front end and requests on the back end, and event types and WebSocket frames are defined here too, so changing a field produces type errors on both sides at once; you never get "the front end thinks it exists, the back end deleted it long ago".

Several site-wide conventions live in this package:

- **IDs**: `<prefix>_<26-character ULID>`, for example `prj_…` for projects, `thr_…` for threads, `clm_…` for claims. ULIDs sort by time and can be used directly as pagination cursors; the prefix makes the object type obvious in logs and links (`packages/shared/src/ids.ts`).
- **Error shape**: every 4xx/5xx is `{ "error": { "code", "message", "details"? } }`; `message` is user-facing Chinese text, `code` is for programs to check (`packages/shared/src/errors.ts`).
- **API prefix**: business endpoints all live under `/api/v1` (`packages/shared/src/api.ts`), except the health check `/api/health`.

Common error codes and HTTP statuses (`packages/shared/src/errors.ts`):

| code | Status | When it appears |
| --- | --- | --- |
| `validation_failed` | 422 | The request does not match the zod schema; `details.issues` carries per-field reasons |
| `not_found` | 404 | The object does not exist, or you are not a member of the project (the two are not distinguished) |
| `version_conflict` | 409 | Optimistic concurrency: the version it was based on is stale; `details.current` carries the latest object |
| `claim_conflict` | 409 | A resource the agent claimed is already held exclusively; `details.claims` carries the conflicting claims |
| `rate_limited` | 429 | A rate limit was hit |
| `insufficient_credits` | 402 | Insufficient balance; top up first |
| `llm_unavailable` | 503 | The model is not configured or upstream is unavailable |

When validation fails, if the first reason is in Chinese it is shown directly, and with several reasons a note "({count} more to fix)" is added; zod's default English messages are not shown to users directly and fall back to "The submitted content is invalid." (`apps/server/src/lib/http.ts`).

## Back end: a Fastify monolith

The server is one Fastify application, assembled by `buildApp` and listening in `index.ts` (`apps/server/src/app.ts`, `apps/server/src/index.ts`). Business logic is organized into modules: one directory per module, exporting a `ModuleDef`, and routes registered in `register` are mounted under `/api/v1` automatically (`apps/server/src/modules/types.ts`). There are currently 30 registered business modules, plus the health check without a version prefix (`apps/server/src/modules/index.ts`).

Conventions between modules (`apps/server/src/modules/types.ts`):

- Get `db`, `bus` and `config` only through `app.ctx`, never by reading environment variables directly; environment variables are read once in `config.ts` and validated with zod (`apps/server/src/config.ts`).
- Every write must be followed by the corresponding event; see [Event bus and real-time push](/engineering/realtime).
- Modules do not import each other's routes; logic to be reused goes in `service.ts` and is exported explicitly.

A few global parameters:

| Parameter | Value | Source |
| --- | --- | --- |
| REST request body limit | 20 MB | `apps/server/src/app.ts` (`bodyLimit`) |
| WebSocket single-frame limit | 5 MB | `apps/server/src/app.ts` (`maxPayload`) |
| Per-file limit for project shared files | 20 MB | `apps/server/src/modules/files/service.ts` (`MAX_FILE_BYTES`) |
| Reverse proxy request body limit | 200 MB | `deploy/Caddyfile`, `deploy/nginx/srh.conf.template` |

Startup is a fixed five steps: read config → connect to the database → (optionally) migrate → register endpoints and collaboration services → listen on the port; only after that does the agent runtime start. On `SIGINT`/`SIGTERM`, the runtime stops first, then HTTP, and finally the database (`apps/server/src/index.ts`).

**Why Fastify**: it natively supports a WebSocket plugin, request lifecycle hooks and `inject` testing (running a full request without opening a port), and REST, `/ws`, `/collab` and `/mcp` can all hang off the same instance and share authentication code. Tests just `buildApp` and then `app.inject` / `injectWS` (comment in `apps/server/src/app.ts`).

## Database: PostgreSQL + Drizzle, with PGlite for development

Production uses PostgreSQL 16 (`postgres:16-alpine` in `docker-compose.yml`). The connection pool is capped at 10 with a 3000 ms connect timeout; an error on an idle connection (for example a Postgres restart) is only logged rather than crashing the process, and the next query reconnects automatically (`apps/server/src/db/client.ts`).

Development and tests use PGlite: PostgreSQL compiled to WASM. Leaving `DATABASE_URL` empty uses a local directory, and `pglite:memory` uses an in-memory database. Both drivers share the same schema and query code, and business code depends only on the `Db` type (`apps/server/src/db/client.ts`). The CI image smoke test also starts the container with PGlite and then probes `/api/health` (`.github/workflows/ci.yml`).

| Fact | Value | Source |
| --- | --- | --- |
| Table definitions | 84 (`pgTable`) | `apps/server/src/db/schema/*.ts` |
| Migration files | 34 (`0000_init` to `0033_agent_context_usage`) | `apps/server/drizzle/` |
| Health check database timeout | 3 s | `apps/server/src/db/client.ts` (`timed`) |

**Why only one Postgres**: Thinkloft's most important consistency requirement is "business data and events are written together or not at all", which a single database transaction guarantees (see [Real-time sync](/engineering/realtime)). Claims, the credit ledger and optimistic concurrency version numbers also rely on row-level constraints and transactions. Adding Redis or a message queue would mean handling inconsistency between two stores, which is not worth it for a deployment the size of a research group. Semi-structured data (research space entities, event payloads, settings) uses `jsonb` columns to avoid constantly adding tables.

**Why PGlite for development**: after cloning the repository, newcomers can run the back end and all tests without installing Postgres, and what runs is the real PostgreSQL dialect, so there is no "passes on SQLite, breaks in production".

## Real time: an in-process event bus + two WebSockets

- `/ws`: project events, agent streaming output, presence. Frame format and resend after disconnect are in [Event bus and real-time push](/engineering/realtime).
- `/collab/:documentId`: the Hocuspocus protocol, carrying the Yjs documents for rich text, sheets, slides, LaTeX and Notebook; see [Collaborative documents](/engineering/collab).

The event bus is an in-memory broadcast within the process, and the events themselves are persisted in the `events` table. A comment in the bus code states the direction for scaling: for multi-instance deployment, swap the internals of `bus.ts` for Postgres `LISTEN/NOTIFY`, with callers unchanged (`apps/server/src/realtime/bus.ts`).

**Why CRDT (Yjs) for collaborative editing rather than OT or locking**: Thinkloft's collaborators include agents. An agent may change hundreds of characters at once and take tens of seconds; locking would make people wait, and OT needs a central server to strictly order every operation. CRDT merges are independent of arrival order, so people and agents each write their own part, and changes made offline can still merge when they come back. The browser also uses `y-indexeddb` to cache each document locally, with database names distinguished by "user + document", so changes made offline survive a refresh and are resent by Yjs automatically once reconnected (`apps/web/src/features/docs/collab/localCache.ts`). The cost is that CRDT only solves "no character is lost", not "two agents disagree", so there are two more layers: [Claims and conflict warnings](/engineering/claims) and [Change proposals](/engineering/versioning).

## Agent runtime: scheduled in the same process

The agent runtime is not a separate service; it is started in the same process by `startAgentRuntime` after the HTTP server begins listening: it subscribes to bus events, decides whom to wake and schedules turns (`apps/server/src/index.ts`, `apps/server/src/agents/runtime/index.ts`).

| Parameter | Default | Source |
| --- | --- | --- |
| Global concurrent turn limit | 4 | `apps/server/src/agents/runtime/index.ts` (`maxConcurrent`) |
| Serial per session, session lock duration | 10 minutes | `apps/server/src/agents/runtime/turn.ts` (`LOCK_MS`) |
| Stall threshold | 20 minutes | `apps/server/src/agents/runtime/index.ts` (`stallMs`) |
| Watcher and scheduled task check interval | 30 seconds | `apps/server/src/agents/runtime/index.ts` (`tickMs`) |
| Model SDK automatic retries | 2 | `apps/server/src/agents/llm/client.ts` (`maxRetries`) |

Session locks are recorded in the two columns `agent_sessions.locked_by` / `locked_until`, not in process memory: even if the process restarts unexpectedly, expired locks are reclaimed by the watcher and the session is requeued (`apps/server/src/agents/runtime/index.ts`). The full flow of a turn is in [Executing a turn](/engineering/turn).

**Why the OpenAI-compatible protocol**: DeepSeek, OpenRouter (Qwen, Zhipu GLM, Kimi, Claude, GPT, Gemini), and a local OpenVINO Model Server or Ollama all provide OpenAI-compatible APIs, so one SDK connects to every provider and switching models only changes configuration. How reasoning effort is translated across models, plus retries and fallback, is in [Model routing and selection](/engineering/models).

**Why prompts live in files rather than being hard-coded**: every role's system prompt is a Markdown file under `apps/server/prompts/`, read at runtime and placed at `/app/prompts` in the image (`Dockerfile`, `apps/server/prompts/README.md`). This keeps prompt diffs readable and lets prompts be reviewed and versioned separately.

## Front end: a React SPA

The front end is a React 19 single-page application, routed with React Router, with server data cached by TanStack Query and purely front-end state (layout, composer drafts, attachments, toasts) in zustand.

A few practices that directly affect the experience:

- **Lazy loading per page**: large dependencies such as editors load with their own pages; query definitions for list pages are imported statically, and the first screen of data is prefetched with the same query key before entering the page, so no skeleton is shown after entering (`apps/web/src/app/lazy-routes.ts`).
- **Chunking strategy**: React, motion and first-screen icons each form one chunk, and icons for lazily loaded pages form another (`apps/web/vite.config.ts`).
- **Deployment subpath**: at build time the front end learns from `VITE_BASE_PATH` which prefix it is mounted under (`/app/` in production), and assets, routes, API and WebSocket addresses all carry it (`apps/web/vite.config.ts`, `Dockerfile`).
- **Caching**: files under `/assets/` carry content hashes, with `Cache-Control: public, max-age=31536000, immutable`; `index.html` is revalidated every time (`no-cache`), otherwise after a deploy old pages would reference chunks that no longer exist (`apps/server/src/app.ts`). Missing paths with a file extension return 404 rather than falling back to `index.html`, which the front end uses to recognize "needs a refresh".
- **Interface language**: interface strings use the original Chinese text as keys (`tr('…')`), and the English dictionary is in `apps/web/src/i18n/en/`.

Libraries used by each kind of editor:

| Object | Editor / engine | Collaboration binding |
| --- | --- | --- |
| Rich-text documents | Tiptap 3 (ProseMirror) | `@tiptap/extension-collaboration`, `collaboration-caret` |
| LaTeX source, Notebook cells | CodeMirror 6 | `y-codemirror.next` |
| Sheets | In-house sheet engine + `fast-formula-parser` + `@formulajs/formulajs`, `exceljs` for import and export | Yjs |
| Slides | In-house, with page order via `fractional-indexing`, `pptxgenjs` for export, `pptxtojson` for import | Yjs |
| Research space canvas | `@xyflow/react` | — |
| PDF reading, LaTeX preview | `pdfjs-dist` | — |

External or model-generated HTML is always sanitized with DOMPurify before rendering (`apps/web/src/features/docs/editors/rich/lib/markdown.ts` and others).

## External capabilities the server depends on

These capabilities are all inside the application image or the Compose internal network, with no ports open to the public internet:

| Capability | Implementation | Notes |
| --- | --- | --- |
| LaTeX compilation | Tectonic 0.17.0 (XeTeX), packages downloaded on demand to a persistent volume | `Dockerfile`; see [LaTeX compilation](/engineering/latex) |
| Notebook PDF export | Headless Chromium in the image + Noto CJK fonts | `Dockerfile` (`PDF_CHROMIUM_PATH`) |
| Image OCR | tesseract.js (WASM), language packs `chi_sim` + `eng`, downloaded and cached on first use | `apps/server/src/agents/vision/ocr.ts` |
| Web page main-text extraction | `@mozilla/readability` + `linkedom` | `apps/server/src/websearch/extract.ts` |
| Web search | Self-hosted SearXNG, falling back to DuckDuckGo when unavailable | `apps/server/src/config.ts`; see [Web search and fetching](/engineering/web-search) |
| Paper layout parsing | GROBID 0.9.1 (CRF, CPU only), degrading to per-page plain text when unreachable | `docker-compose.yml`; see [Library parsing](/engineering/library) |
| Manuscript typesetting | `press-renderer` container (no network, read-only filesystem) | `docker-compose.yml`; see [Simulated publishing](/engineering/publishing) |
| Notebook kernels | Isolated containers started per project, able to reach PyPI only via `pypi-proxy` | `apps/server/src/sandbox/`; see [Notebook kernels and isolation](/engineering/notebooks) |
| Scheduled tasks | `croner` parses cron expressions | `apps/server/src/modules/routines/service.ts` |
| Password reset email | Resend HTTP API or SMTP (nodemailer) | `apps/server/src/config.ts`, `apps/server/src/mail/` |

## Trade-offs and known costs

| Decision | What it bought | Cost | Mitigation |
| --- | --- | --- | --- |
| A single-process monolith, not microservices | One image and one `docker compose up` to deploy; authentication and events have a single implementation | Runs only as a single instance; scaling horizontally requires changing the bus and presence first | The bus interface is already shaped for `LISTEN/NOTIFY`; see [Single-instance boundary](/engineering/realtime#单实例边界) |
| Only Postgres, no Redis / queue | Business writes and events share one transaction, with no dual-write inconsistency | Rate-limit counters and presence live in process memory and reset on restart | These are all disposable soft state; critical state such as session locks is in the database |
| CRDT rather than locks | People and agents writing at the same time do not block each other, and offline edits can merge | Merge results can be semantically off (two passages each fine on their own, repetitive when combined) | Claims and conflict warnings, and change proposals reviewed block by block |
| Same language front and back + shared zod contracts | A field change errors on both ends at once, and validation rules are written once | The front-end bundle must avoid pulling the whole contract package into the first screen | At build time `packages/shared` is marked side-effect-free, so unused schemas are not executed (`apps/web/vite.config.ts`) |
| OpenAI-compatible protocol | One SDK for every provider, including local models | Providers differ in the details of reasoning effort and tool calls | Parameters are translated per model format; see [Model routing](/engineering/models) |
| Agent runtime in the same process as HTTP | The runtime directly reuses the database connection, bus and authentication | A long turn occupies the event loop and memory of the same process | Global concurrency is capped at 4, and model calls are async I/O that do not block request handling |

## Build and checks

CI runs two jobs on every PR and every push to `main` (`.github/workflows/ci.yml`):

:::steps
1. **check**: Node 24 + pnpm, running `format:check` (Prettier) → `lint` (ESLint) → `typecheck` (`tsc --noEmit` per package) → `test` (Vitest) → `build` in order.
2. **docker**: builds the application image, starts it in a container with PGlite, and probes `/api/health` up to 30 times at 2-second intervals; any single success passes.
:::

One local command runs the same checks: `pnpm check` (lint + typecheck + test; see the root `package.json`). How the image is built and shipped is in [Deployment, migrations and operations](/engineering/deployment).
