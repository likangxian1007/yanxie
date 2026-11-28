---
title: System overview
description: Which processes make up Thinkloft, how a single write is pushed to everyone through the event bus, and how the engineering pages relate to each other
group: Overview
order: 10
updated: 2026-11-24
---

This page describes the parts that make up Thinkloft on the server, and how a message, a document edit or an agent action flows between them. The specific mechanisms are covered on their own pages; this page only gives the overall picture and a reading path.

::diagram[architecture]

## Components

The live site is `https://co.thinkloft.io/app/`. The browser talks to only one entry point: the reverse proxy (Caddy) on the host. Behind the proxy is one Node process that serves the API, the real-time channels and the frontend static files at the same time; the database is PostgreSQL 16. All other services exist only on the Docker Compose internal network for Node to use, and expose no ports to the outside.

| Part | What it does | Where it is defined |
| --- | --- | --- |
| Reverse proxy | Terminates HTTPS and forwards requests and WebSocket upgrades under `/app/` to the application | `deploy/Caddyfile`, `deploy/proxy.sh` |
| `app` container | Fastify service: REST, `/ws`, `/collab`, frontend build output, agent runtime | `Dockerfile`, `apps/server/src/app.ts` |
| `db` container | PostgreSQL 16, data in the named volume `pgdata` | `docker-compose.yml` |
| `searxng` | Self-hosted metasearch, used for agent web search | `docker-compose.yml`, `deploy/searxng/` |
| `grobid` | Paper layout parsing (Library) | `docker-compose.yml` |
| `press-renderer` | Typesetting for submission manuscripts; no network, read-only file system | `deploy/press-renderer/` |
| `docker-proxy` + kernel containers | Start notebook kernels per project; kernels can reach PyPI only through `pypi-proxy` | `apps/server/src/sandbox/`, `deploy/kernel/` |

`app` is the only business process. It depends on no external queue or cache: the event bus, presence and rate-limit counters all live inside this process. This keeps deployment simple, at the cost of currently running as a single instance only; see [Real-time sync](/engineering/realtime#单实例边界).

## The path of a write

Whether a write comes from a browser, an agent or an API token, it takes the same path:

:::steps
1. **Authentication**: REST requests first go through `requireProject` (`apps/server/src/modules/auth/guard.ts`), which decides by role whether the action is allowed. The rules are in [Roles and permissions](/engineering/permissions).
2. **Business tables and the event in one transaction**: business code changes the business tables in a single database transaction, then calls `bus.record` to append an event to the `events` table. Events have a continuously increasing `seq` within a project.
3. **Broadcast after commit**: `bus.emit` is called only after the transaction commits successfully; on rollback nothing is pushed.
4. **Three kinds of subscribers take what they need**: `/ws` pushes events to project members who are online; the agent runtime's router decides which session to wake; the collaboration service uses them to disconnect editing connections that have lost permission.
:::

The details of this path are in [Real-time sync](/engineering/realtime). How agents are woken is in [Roles, wakeups and routing](/engineering/agent-roles).

## Three channels

There are three channels between the browser and the server, each carrying one kind of data:

| Channel | Protocol | Carries | Consistency |
| --- | --- | --- | --- |
| REST `/api/v1/...` | HTTP + JSON | Reading lists, creating objects, submitting forms | Writes complete in a transaction |
| `/ws` | Custom JSON frames | Project events, agent streaming output, presence | Replay by `seq` after reconnect |
| `/collab/:documentId` | Hocuspocus (Yjs) | Body of documents, sheets, slides, LaTeX and notebooks | CRDT merge, lock-free |

The health check `GET /api/health` has no `/v1` prefix (`apps/server/src/modules/health/index.ts`). It returns 200 when the database is available, and otherwise 503 with `status: degraded`.

## How collaboration avoids collisions

With several people and several agents working at once, Thinkloft uses three layers of mechanisms to keep them from overwriting each other:

| Layer | Object | Mechanism | Page |
| --- | --- | --- | --- |
| Body | Collaborative documents | Yjs CRDT merges automatically; cursors of both people and agents are visible | [Collaborative editing](/engineering/collab) |
| Intent | Sections, files, research space | Agents claim before acting; on overlap, the later one is rejected and a conflict warning is sent | [Claims and conflict warnings](/engineering/claims) |
| Structured objects | Memory, reports and so on | Writes carry a version number; a stale one returns `409 version_conflict` | [Collaborative editing](/engineering/collab#乐观并发) |

People are never blocked by claims. Claims constrain only agents; for people they are just a hint about whose agent is changing which section.

## External access

Thinkloft has three optional external entry points. All are off by default and turned on by the deployer in `.env`:

- **API tokens** (`API_TOKENS_ENABLED`): scripts or external agents call REST with `Authorization: Bearer srh_pat_…`.
- **Inbound MCP** (`MCP_ENABLED`): external AI clients connect to Thinkloft as an MCP server.
- **Group bot notifications** (`NOTIFY_ENABLED`): push project events to Feishu, WeCom or DingTalk groups.

All three share one identity and audit system; see [Tokens, inbound MCP and notifications](/engineering/integrations).

## Security boundaries

A few baseline rules run through the whole system. The [Security](/engineering/security) page gives the implementation location of each one:

- Anyone who is not a project member always gets 404, so whether a project exists is never revealed.
- Every write request has its origin (Origin) checked; `/ws`, `/collab` and `/mcp` use the same rules.
- When an agent fetches a web page, every address the domain resolves to must be a public address.
- User code runs only in isolated containers, which have no network by default.
- Before every call to a cloud model, a local privacy pre-scan and redaction runs first; see [Hybrid routing](/engineering/hybrid).

## Reading path

| You want to learn about | Start here |
| --- | --- |
| Which technologies are used, and why | [Tech stack and trade-offs](/engineering/stack) |
| How one agent turn runs | [A turn](/engineering/turn) |
| Several people editing at once | [Collaborative editing](/engineering/collab) |
| How agents avoid conflicts with each other | [Claims and conflict warnings](/engineering/claims) |
| Who can do what | [Roles and permissions](/engineering/permissions) |
| Deployment and backups | [Deployment, migrations and operations](/engineering/deployment) |
| Models and billing | [Models](/engineering/models), [Billing](/engineering/billing) |

:::note About ARCHITECTURE.md
`ARCHITECTURE.md` at the repository root is the developers' design record, and some of its passages describe features that have since been retired. The engineering pages on this site describe only mechanisms that exist in the current code; all numbers and paths follow the code.
:::
