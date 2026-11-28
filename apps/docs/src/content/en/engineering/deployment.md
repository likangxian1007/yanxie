---
title: Deployment, migrations and operations
description: Thinkloft's container topology, image build, the full flow of a deployment, database migration strategy, backup and restore, and day-to-day operations
group: Security & Deployment
order: 790
updated: 2026-11-25
---

Thinkloft is self-hosted as "a single Linux server + Docker Compose", and the production instance is `https://co.thinkloft.io/app/`. This page explains which containers run on the server, how the images are built, what each step of `deploy.sh` does, how the database schema is upgraded, and how to investigate and recover when something goes wrong. The deployment scripts are all in the repository's `deploy/` directory, and the Compose definition is the root `docker-compose.yml`.

::diagram[deployment]

## Topology

The browser connects only to the reverse proxy on the host. The proxy forwards requests to the `app` container, which is bound only to `127.0.0.1`; all other containers sit on the Compose internal network and publish no ports (`docker-compose.yml`).

| Service | Image | Network | Persistence | Resource limits |
| --- | --- | --- | --- | --- |
| `app` | `srh-app:latest` (this repository's `Dockerfile`) | `default` + `dockerapi` | Volumes `storage`, `latex-cache`, `ocr-lang`; `press-socket` mounted read-only | — |
| `db` | `postgres:16-alpine` | `default` | Volume `pgdata` | — |
| `press-renderer` | `deploy/press-renderer` | `network_mode: none` | Volume `press-socket` | 900m memory, 1.5 CPU, 128 processes |
| `pypi-proxy` | `deploy/pypi-proxy` (tinyproxy) | `default` | — | 64m memory |
| `searxng` | `searxng/searxng:2026.10.25-54ca1d9cf` | `default` | `deploy/searxng/settings.yml` mounted read-only | 512m memory, 1 CPU |
| `docker-proxy` | `tecnativa/docker-socket-proxy` | `dockerapi` only (`internal: true`) | Host `docker.sock` mounted read-only | — |
| `grobid` | `grobid/grobid:0.9.1-crf` | `default` | — | 4g memory, 5g memory+swap (adjustable in `.env`) |

A few design points:

- **`app` does not mount `docker.sock` directly**. It needs to start a Notebook kernel container per project, but it can only call the Docker API through `docker-proxy`; the `dockerapi` network that `docker-proxy` sits on is `internal`, and only `app` can reach it (`docker-compose.yml`).
- **The typesetting container is fully offline**: `press-renderer` uses `network_mode: none`, a read-only root filesystem, `cap_drop: [ALL]` and `no-new-privileges`, with `/tmp` as a 300 MB tmpfs; it talks to `app` only through a Unix socket on a shared volume (`PRESS_RENDER_SOCKET=/run/press/render.sock`).
- **The kernel image is not run by Compose**: `deploy.sh` builds `srh-kernel:latest` separately, and `app` starts containers on demand at runtime, with one internal network per project. Isolation details are in [Notebook kernels and isolation](/engineering/notebooks) and [Security boundaries](/engineering/security).

Directories on the server (`deploy/README.md`):

| Path | Purpose |
| --- | --- |
| `/opt/yanxie/app` | Repository checkout, managed by `deploy.sh`; do not edit by hand |
| `/opt/yanxie/.env` | Production environment variables, mode 600; `app/.env` is a symlink to it |
| `/opt/yanxie/tools/deploy` | Copy of the deployment tools, refreshed on every deployment |
| `/opt/yanxie/backups` | Database and file backups, kept for 14 days |
| `/opt/yanxie/deploy-history.log` | Time and commit of every successful deployment |
| `/opt/yanxie/docs` | Static build of this documentation site, served by the reverse proxy under `/docs/*` (`apps/docs/CONTENT.md`) |

## Image build

The `Dockerfile` is a multi-stage build that ends in a single application image; the Node process also serves the frontend build:

| Stage | Base image | What it does |
| --- | --- | --- |
| `base` | `node:24-alpine` | Installs `pnpm@11.21.0` |
| `deps` | `base` | Copies only each package's `package.json` and the lockfile, runs `pnpm install --frozen-lockfile`, using layer caching |
| `build` | `deps` | Builds the frontend with `VITE_BASE_PATH` → bundles the backend with tsup → extracts production dependencies with `pnpm deploy --prod` |
| `tectonic` | `alpine:3.22` | Downloads the static musl build of Tectonic 0.17.0 (amd64 / arm64 supported) |
| `runtime` | `node:24-alpine` | Installs Chromium and Noto CJK fonts; copies in `dist/`, `drizzle/`, `prompts/`, `web/`; runs as the `node` user |

The runtime image's key environment variables are hard-coded in the `Dockerfile`: port 8787, `WEB_DIST_DIR=/app/web`, `STORAGE_DIR=/data/storage`, `MIGRATIONS_DIR=/app/drizzle`, `PROMPTS_DIR=/app/prompts`, `LATEX_CACHE_DIR=/data/latex-cache`, `OCR_LANG_DIR=/data/ocr-lang`.

The image ships its own health check: every 15 seconds, 5-second timeout, 20-second start period, unhealthy after 5 consecutive failures, probing `http://127.0.0.1:8787/api/health` (`Dockerfile`).

:::note Why the frontend sub-path is fixed at build time
The frontend's asset URLs, routes, API and WebSocket addresses all need the deployment prefix (`/app/` in production), and these are written into the build output by Vite. So `WEB_BASE_PATH` in `.env` is passed by Compose into the `Dockerfile` as the build argument `VITE_BASE_PATH`, and changing it only takes effect after redeploying (`docker-compose.yml`, `deploy/README.md`). The server does not need to know the prefix: the reverse proxy strips it before forwarding.
:::

## First deployment

:::steps
1. **Initialize the server**: run `deploy/bootstrap-server.sh` as root (safe to re-run). It installs Docker and Compose only if missing; creates swap only if there is none (4G by default); if ufw is not enabled it allows 22/80/443 and enables it, and if it is already enabled it only appends rules; generates a read-only GitHub deploy key; generates `.env` (random `SESSION_SECRET` and database password); configures the reverse proxy; and installs a daily backup job at 03:30. An existing `.env` and key are never overwritten (`deploy/bootstrap-server.sh`).
2. **Add the deploy key**: the repository is private, so add the public key the script prints to the repository's read-only Deploy keys, then run bootstrap once more to finish cloning.
3. **Fill in the configuration**: edit `/opt/yanxie/.env` and fill in at least the model provider's key; change the public address `PUBLIC_URL` to domain form (for example `https://your-domain/app`, without a trailing slash).
4. **Deploy**: `bash /opt/yanxie/tools/deploy/deploy.sh`.
:::

When `bootstrap-server.sh` generates Docker's `daemon.json`, it limits container logs to 20 MB per file with 5 files kept (written only if the file does not exist).

:::warning SESSION_SECRET must be replaced in production
With `NODE_ENV=production`, if `SESSION_SECRET` starts with `dev-insecure`, is the example placeholder, or is shorter than 32 characters, the process exits with an error at startup (`apps/server/src/config.ts`). Bootstrap generates it with `openssl rand -hex 32`, which meets the requirement.
:::

## What a deployment does

`deploy.sh` is safe to re-run. It deploys `origin/main` by default, or you can pass a branch or commit: `deploy.sh <branch or commit>` (`deploy/deploy.sh`).

:::steps
1. **Copy itself, then exec**: the script lives in a directory that `git checkout` rewrites, so it first copies itself to a temp file and `exec`s that, so it cannot be replaced mid-run.
2. **Lock**: `flock` on `/opt/yanxie/.deploy.lock` allows only one deployment at a time; otherwise it reports "已有部署在进行" (a deployment is already in progress).
3. **Fetch code**: `git fetch --prune`, check out the target commit (detached), `reset --hard` and clean untracked files (keeping `.env`).
4. **Back up**: if the `db` container is running, run `backup.sh` first; a failed backup only warns, and the deployment continues.
5. **Build**: `docker compose build --pull`; then build the Notebook kernel image separately.
6. **Start**: `docker compose up -d --remove-orphans`. With `DB_AUTO_MIGRATE=true` (the Compose default) the application migrates automatically on startup; you can also set `MIGRATE_CMD="node dist/migrate.js"` to run it explicitly.
7. **Wait for health**: probe `/api/health` every 3 seconds, up to 60 times (about 3 minutes).
8. **Wrap up**: refresh the reverse proxy configuration → reinstall the kernel firewall rules → append a line to `deploy-history.log` → prune dangling images belonging to this project only (filtered by Compose label), leaving other services on the same machine alone.
:::

If the health check never passes, the script prints `docker compose ps` and the last 80 lines of logs, and exits non-zero.

The deployment tools keep a copy in `/opt/yanxie/tools/deploy`: if the target commit has no `deploy/` directory (for example, when trial-deploying an application branch), the script automatically uses `proxy.sh` and `backup.sh` from the copy instead.

### What the health check returns

`GET /api/health` (without `/v1`) returns `status`, `version`, `uptimeSec`, `db` (driver, availability, round-trip milliseconds) and `llm` (whether configured, default model). If the database responds within 3 seconds it returns 200 with `status: ok`, otherwise 503 with `status: degraded` (`apps/server/src/modules/health/index.ts`, `apps/server/src/db/client.ts`). Note that it does not check whether the model provider is reachable: if the model key is invalid, the health check is still 200, and the problem surfaces as `llm_unavailable` when an agent makes a call.

## Reverse proxy

`deploy/proxy.sh` picks automatically: if nginx is running on the machine, it adds a separate site `srh.conf` (listening only on `PUBLIC_PORT`, with variable names prefixed `srh_`); otherwise it installs Caddy. Both templates do the same things (`deploy/Caddyfile`, `deploy/nginx/srh.conf.template`):

| Item | Setting |
| --- | --- |
| WebSocket | `/ws` and `/collab` pass Upgrade through, with a 1-hour read timeout |
| Request body limit | 200 MB |
| Compression | Caddy zstd/gzip; nginx gzip |
| Security response headers | `X-Content-Type-Options: nosniff`, `Referrer-Policy: strict-origin-when-cross-origin`, `X-Frame-Options: SAMEORIGIN`, CSP `frame-ancestors 'self'; base-uri 'self'; object-src 'none'; form-action 'self'` |
| Static asset caching | `/assets/*` overridden to `public, max-age=31536000, immutable` |
| Access log | Caddy rolls at 20 MiB, keeping 5 files |

It reloads only when the configuration has changed; if `nginx -t` or `caddy validate` fails, it automatically rolls back to the previous configuration so a bad config cannot affect other sites on the same machine (`deploy/proxy.sh`). Server-local site configuration such as domains and sub-paths goes in `/etc/caddy/conf.d/*.caddy`, which deployments never overwrite.

When mounted under a sub-path, the proxy uses `handle_path /app/*` to strip the prefix before forwarding, and `PUBLIC_URL` must be written with the prefix, because links in notifications and the WebSocket origin check both rely on it (`deploy/README.md`). Behind a proxy, `TRUST_PROXY` must be true for the application to trust `X-Forwarded-*` headers (`apps/server/src/config.ts`; the Compose default is true).

## Database migrations

### How migrations are produced

Migrations are generated by drizzle-kit from the TypeScript schema: after changing `apps/server/src/db/schema/*.ts`, run `pnpm db:generate`, which produces `apps/server/drizzle/NNNN_name.sql` plus snapshots under `meta/` (`apps/server/drizzle.config.ts`). When several people develop in parallel, rebase onto the latest `main` before generating so the numbering stays contiguous. There are currently 34 migrations, from `0000_init` to `0033_agent_context_usage`.

### How they run

| Method | Command | When to use |
| --- | --- | --- |
| Automatically on startup | `DB_AUTO_MIGRATE=true` (default) | Normal deployments |
| Standalone inside the image | `node dist/migrate.js` | When `DB_AUTO_MIGRATE=false`, invoked by `deploy.sh`'s `MIGRATE_CMD` |
| Development machine | `pnpm db:migrate` | Local |

The migrations directory is looked up in order: the `MIGRATIONS_DIR` environment variable → the path relative to the source → the path relative to the build output → `drizzle/` in the current directory, using whichever has `meta/_journal.json` (`apps/server/src/db/migrate.ts`). Migrations run "after connecting to the database and before registering endpoints"; if a migration fails the process exits immediately, so it never serves traffic on a half-upgraded schema (`apps/server/src/index.ts`).

### Migration strategy

- **Forward only, no rollback scripts**. The recovery path when something goes wrong is the backup taken automatically before deployment (see below), not a down migration.
- **When retiring a feature, data migration and table drops are separate**. For example, when experiment records were retired, `0017_retire_feature_data.sql` first deleted the experiment-specific Notebooks, keeping the research space content and those still referenced in history; `0018_retire_features.sql` then dropped the tables and columns. The 2026-11-19 streamlining (`0027_streamline_workspace.sql`) likewise first picked out the old board, review-related Inbox items and events into temporary tables before deleting them.
- **Prefer nullable columns when adding columns**. For example, `0033_agent_context_usage.sql` only adds one nullable `jsonb` column to `agent_sessions`, so old data needs no backfill.

:::tip When a migration fails
The deployment log stops at "等待健康检查" (waiting for health check), and the container logs printed at the end contain the SQL error. At this point the database is either still at the pre-migration state (the migration failed as a whole), or needs restoring from the pre-deployment backup. First run `deploy.sh <previous commit>` to go back to the old code; if the old code does not understand the new schema, restore the database as described below. The last successful commit can be found in `/opt/yanxie/deploy-history.log`.
:::

## Backup and restore

`backup.sh` is run daily at 03:30 by `/etc/cron.d/srh-backup`, and also once before every deployment; its log is `/var/log/srh-backup.log` (`deploy/README.md`).

| What is backed up | How | File name |
| --- | --- | --- |
| PostgreSQL | `pg_dump -Fc` (custom format) | `db-YYYYMMDD-HHMMSS.dump` |
| Uploaded files etc. | Archives the entire `/data` directory of the `app` container | `files-YYYYMMDD-HHMMSS.tar.gz` |

Files are written as `.partial` first and then renamed, so a failure midway never leaves a half-written file that looks complete; the backup directory has mode 700 with `umask 077`; backups older than 14 days are deleted automatically, adjustable with `KEEP_DAYS` (`deploy/backup.sh`).

What is in `/data` (comments in `apps/server/src/db/schema/*.ts`, `Dockerfile`):

| Path | Contents |
| --- | --- |
| `/data/storage/<projectId>/…` | Files in the project's shared folder |
| `/data/storage/_private/<projectId>/` | Private files of personal libraries |
| `/data/storage/research-snapshots/…` | Research space snapshots |
| `/data/storage/feedback/…`, `_avatars/` | Feedback attachments, custom avatars |
| `/data/latex-cache` | Tectonic package cache (can be re-downloaded) |
| `/data/ocr-lang` | OCR language packs (can be re-downloaded) |

Restore commands (run in `/opt/yanxie/app`):

```bash
# restore the database
docker compose -p srh --env-file /opt/yanxie/.env exec -T db \
  pg_restore -U srh -d srh --clean --if-exists < /opt/yanxie/backups/db-YYYYMMDD-HHMMSS.dump
# restore uploaded files
docker compose -p srh --env-file /opt/yanxie/.env exec -T app \
  tar -C /data -xzf - < /opt/yanxie/backups/files-YYYYMMDD-HHMMSS.tar.gz
```

:::warning Restore the database and files as a pair
The database records file paths, while the files themselves are in `/data`. Restoring only one of them leads to "listed, but 404 when opened" or "on disk, but not visible in the interface". Restore the two backups with the same timestamp together.
:::

## Configuration groups

All environment variables are read exactly once in `apps/server/src/config.ts` and validated with zod; no other module reads `process.env` directly. Variable descriptions are in the root `.env.example`. An empty string counts as unset. Grouped by purpose:

| Group | Main variables | Default |
| --- | --- | --- |
| Basics | `PUBLIC_URL`, `SESSION_SECRET`, `TRUST_PROXY`, `LOG_LEVEL` | `SESSION_SECRET` must be set in production |
| Database | `DATABASE_URL`, `DB_AUTO_MIGRATE` | Empty = PGlite; auto-migration on |
| Models | `LLM_BASE_URL`, `LLM_API_KEY`, `LLM_PROVIDERS`, `OPENROUTER_API_KEY`, `LLM_DEFAULT_EFFORT` | Primary provider DeepSeek, default effort `high` |
| Context | `AGENT_CONTEXT_TOKENS`, `AGENT_OUTPUT_RESERVE_TOKENS` | 128000 / 16000 |
| Local models | `LOCAL_LLM_*`, `HYBRID_ROUTES`, `HYBRID_REDACT` | Without them everything goes to the cloud; redaction on by default |
| Web access | `AGENT_WEB`, `SEARXNG_URL`, `WEB_SEARCH_FALLBACK` | Off by default in code, on by default in Compose |
| Kernels | `KERNEL_MODE`, `KERNEL_CPUS`, `KERNEL_MEMORY_MB`, `KERNEL_IDLE_MINUTES`, `KERNEL_MAX_RUNNING` | Compose: docker, 2 cores, 2048 MB, 60 minutes, 3 |
| Library | `PAPER_PARSER`, `GROBID_URL`, `PAPER_PARSE_TIMEOUT_SEC` | grobid, 300 seconds |
| Billing | `BILLING_ENABLED`, `BILLING_MARKUP`, `BILLING_SIGNUP_CREDITS` | Off, 1.6×, 14000 credits |
| External integrations | `API_TOKENS_ENABLED`, `MCP_ENABLED`, `NOTIFY_ENABLED` | All off; see [External integrations](/engineering/integrations) |
| Email | `RESEND_API_KEY` or `SMTP_*` | With neither configured, reset links are only written to the server log |
| Admin console | `ADMIN_EMAILS` | Empty |

After changing `.env`, run `deploy.sh` once for it to take effect.

## Day-to-day operations

### Common commands

```bash
cd /opt/yanxie/app
docker compose -p srh --env-file /opt/yanxie/.env ps
docker compose -p srh --env-file /opt/yanxie/.env logs -f app
bash deploy/kernel-firewall.sh --status      # kernel network rules
tail -f /var/log/srh-backup.log              # backup log
```

On startup the application prints its progress in stages, "[启动 1/5] 读取配置 → … → [启动完成]" ([startup 1/5] reading config → … → [startup complete]), so you can see at a glance which step it is stuck on; it never prints configuration contents, the database address or model credentials (`apps/server/src/index.ts`).

### Admin console

Accounts listed in `ADMIN_EMAILS` automatically become site administrators when they sign in (promotion only, never demotion) and can open `/admin` (`apps/server/src/config.ts`, `apps/web/src/app/router.tsx`). The console's overview endpoint reports (`apps/server/src/modules/admin/index.ts`):

- Process: version, uptime, Node version, CPU count, load, memory (RSS, heap).
- Disk: total and free space on the partition holding `STORAGE_DIR`.
- Database: driver, availability, latency, database size (`pg_database_size`).
- Agent runs over the last 24 hours and 7 days, user count, active users over the last 7 days, project count, and pending feedback tickets.

Runtime errors are written to the `ops_events` table: errors from the same source with the same normalized message are merged by fingerprint into one row with a cumulative count, recording the first and most recent times, and an administrator can turn one into a feedback ticket with one click (`apps/server/src/db/schema/feedback.ts`, `apps/server/src/lib/ops-events.ts`). Unhandled exceptions in the HTTP layer and failed agent turns are both recorded there (`apps/server/src/lib/http.ts`, `apps/server/src/agents/runtime/turn.ts`).

### Resources and capacity

| Component | What to watch | Source |
| --- | --- | --- |
| GROBID | Uses about 2.9 GB resident when idle (the CRF model is off-heap, beyond `-Xmx`'s control); a 3g hard limit causes heavy paging that drags down the whole machine, so the default is 4g + 1g swap; 2.5 GB with no swap gets OOM-killed at startup. After a cold start the first 15-page paper takes about 45 seconds, then about 6 seconds per paper | `docker-compose.yml`, `deploy/README.md` |
| Notebook kernels | At most 3 running at once across the whole server; when full, the one idle the longest is put to sleep first, and if all are busy a lack-of-resources message is shown. After 60 idle minutes the container is stopped (variables are lost, files are kept) | `apps/server/src/config.ts` |
| Agents | 4 turns run concurrently globally; the rest queue | `apps/server/src/agents/runtime/index.ts` |
| Database connections | Connection pool capped at 10 | `apps/server/src/db/client.ts` |

If you don't want to run GROBID, just remove the `grobid` service from Compose; papers fall back to per-page plain text, and once the service is back you can click **Re-parse** on the paper page (`deploy/README.md`).

### Single instance

`app` can only run as a single instance: the event bus, presence and login rate-limit counters all live in process memory (`apps/server/src/realtime/bus.ts`, `apps/server/src/modules/auth/rate-limit.ts`). Restarting `app` has these effects:

- The browser's `/ws` and `/collab` reconnect automatically after disconnecting, events are replayed by `seq`, and collaborative documents are merged by Yjs; users usually see only a brief "Reconnecting".
- Login rate-limit counters are reset.
- Running agent turns are interrupted; session locks are stored in the database, and once they expire the runtime reclaims them and requeues the work (`apps/server/src/agents/runtime/index.ts`).

See [Single-instance boundary](/engineering/realtime#单实例边界) for details.

## FAQ

| Symptom | Cause | Fix |
| --- | --- | --- |
| `deploy.sh` reports "已有部署在进行" (a deployment is already in progress) | Another deployment holds the lock | Wait for it to finish; once no deployment process is left, the lock is released with the process |
| The health check keeps failing | A migration error, a required item missing from `.env`, or `SESSION_SECRET` too short | Read the logs printed at the end of the script; `SESSION_SECRET` must be at least 32 characters |
| After deploying, the page is blank or says it needs a refresh | The browser's cached old `index.html` references chunks that no longer exist | Refresh the page; the server already serves `index.html` as `no-cache` |
| A collaborative document stays at "Connecting" | The reverse proxy is not passing through the WebSocket upgrade for `/collab`, or `PUBLIC_URL` does not match the actual access address so the origin check fails | Check the proxy template; set `PUBLIC_URL` to the public domain (including the sub-path, without a trailing slash) |
| The health check is 200 but the AI does not reply | The model key is missing or invalid (the health check does not probe the model) | `deploy.sh` warns at startup when `LLM_API_KEY` is empty; check `.env` |
| Password reset emails never arrive | `RESEND_API_KEY` or a complete `SMTP_*` is not configured | Configure it and redeploy; when unconfigured, reset links are only written to the server log |
