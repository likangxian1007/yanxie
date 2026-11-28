---
title: Interactive page storage and sandbox
description: How publish_page stores pages and versions, how reply cards are checked, how the panel runs pages in an opaque-origin sandboxed iframe, and how the outputs library is queried
group: Security & Deployment
order: 705
updated: 2026-11-27
---

Interactive pages let an agent deliver runnable HTML rather than only text or files. Two things are hard: one page has to evolve through many versions, and its scripts must never touch the 研协 session.

::diagram[interactive-pages]

## Storage: pages and versions

Migration `0041_pages` adds two tables and changes no existing ones:

- `project_pages`: one row per page, with project, source thread, title, description and `latest_version`.
- `project_page_versions`: one row per version, with the full HTML, byte size, change note and publisher; `(page_id, version)` is unique.

The agent tool `publish_page` takes `title`, `html` (or an `.html` project file), and optional `page_id` and `note`:

- Without `page_id` it creates a page at version 1.
- With `page_id` it adds a version. Inside a transaction the service runs `SELECT … FOR UPDATE` on the page row, increments `latest_version` and writes, so two concurrent publishes never get the same number.
- HTML is capped at 512 KB. A bare fragment is wrapped with `<!doctype html>`, `charset` and `viewport` so it lays out correctly on phones.

`list_pages` and `read_page` let the agent find an existing page and read a version before editing it, instead of creating a new page each time.

## Checking reply cards

The agent puts `{kind: "page", ref: page_id}` in the `outputs` of `reply` or `post_message`. Before delivery the server looks the page up as the requester. If it does not exist, belongs to another project, or sits in a personal thread the requester cannot see, the whole reply is rejected and the agent gets an error to fix. A card therefore always points at a page that opens.

## Sandbox: an opaque-origin iframe

The panel fetches the version JSON and puts the HTML in an `<iframe srcdoc>`:

| sandbox allows | for |
|---|---|
| `allow-scripts` | charts and interactions |
| `allow-forms`, `allow-modals` | forms and dialogs |
| `allow-popups`, `allow-downloads` | external links and exported data |

**`allow-same-origin` is not granted.** The iframe has an opaque origin: reading `document.cookie` throws `SecurityError`, `localStorage` is unavailable, and `fetch('/app/api/…')` carries no session. All three were verified with a test page.

Open in new tab uses `GET …/pages/:id/raw?v=`, whose response carries `Content-Security-Policy: sandbox allow-scripts …`, so the browser treats it as an opaque origin too; it also sends `X-Content-Type-Options: nosniff` and `Referrer-Policy: no-referrer`. In production Caddy appends a `frame-ancestors 'self'` policy, and both policies apply.

## Share links and collecting data

- **Share token**: `project_pages.share_token` (unique index). Enabling generates 18 random bytes (base64url); resetting swaps in a new token and disabling clears it, so old links return 404 immediately.
- **Public page** `GET /api/v1/public/pages/:token`: serves only the latest version with the same `Content-Security-Policy: sandbox …` header (no `allow-same-origin`) plus `X-Robots-Tag: noindex`. The page runs in an opaque origin and cannot read 研协 cookies.
- **Page runtime**: the server injects a small script at the top of `<head>` that provides `window.srh.submit(object) → Promise`. On a share link it posts straight to `…/submissions` (a `text/plain` simple request, CORS `*`, the endpoint ignores cookies). Inside the 研协 panel it `postMessage`s the parent; the panel checks the message came from its own iframe, submits as the current member via `POST /projects/:id/pages/:pageId/submissions`, and posts the result back.
- **Storage**: `project_page_submissions` (page, project, version, `data jsonb`, source public/member, submitter), migration 0042.
- **Abuse limits**: an in-process sliding window allows 20 submissions per IP per page and 60 per IP across pages every 10 minutes (then 429); 64 KB request body, 16 KB per serialized response, 5,000 responses per page.
- **Summary and export**: members read `GET …/submissions` (newest first); `?format=csv` expands fields into columns in first-seen order with a BOM so Excel shows Chinese correctly.
- **Agent**: `publish_page` takes `share:true` and returns `share_url`; the tool description teaches `window.srh.submit` for surveys; `page_submissions` reads responses for analysis.

## Outputs library

The Outputs page reads the existing `GET /projects/:id/outputs` (outputs attached to messages). The query now also joins the thread title, file type and size, and each page's latest version and update time; the front end groups by thread and filters by type. Outputs from personal threads keep the existing visibility rule and are returned only to the thread owner.
