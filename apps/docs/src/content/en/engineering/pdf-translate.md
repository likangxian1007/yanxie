---
title: Layout-preserving full PDF translation
description: How "Translate PDF" is implemented — a separate pdf2zh-next service handles the layout, while the Thinkloft server handles local / cloud routing, whole-document fallback, content-based caching, polling and permissions
group: Hybrid AI & Privacy
order: 610
updated: 2026-11-25
---

**Translate PDF** on the paper reader translates a whole paper into Chinese while keeping the original typesetting, formulas, figures and tables, and outputs two PDFs: translation only (mono) and bilingual side by side (dual). The layout work is done by the open-source PDFMathTranslate-next (`pdf2zh-next`), which runs as a separate process. The Thinkloft server only calls it over HTTP; the server itself decides whether to use the local or the cloud model, switches the whole paper to the cloud when local fails, caches results by PDF content, and checks permissions. For how this differs from selection translation (which translates only the selected passage), see [Paper parsing and retrieval Q&A](/engineering/library); for the UI, see [Paper reader](/guide/paper-reader).

::diagram[pdf-translate]

## Why a separate service

| Option | Problem | Decision |
| --- | --- | --- |
| Merge pdf2zh-next into the server | pdf2zh-next and its dependency BabelDOC are AGPL-3.0; the Thinkloft repository is Apache-2.0 | Not adopted |
| Build layout reconstruction ourselves | Requires layout analysis, formula protection and font backfilling; a large amount of work | Not adopted |
| **Separate process + HTTP** | Thinkloft doesn't include, link or distribute its code | Adopted |

`tools/pdf-translate/` is a small FastAPI service wrapped around pdf2zh-next (`tools/pdf-translate/app.py`), with the dependency pinned to `pdf2zh-next==2.9.0` (`tools/pdf-translate/requirements.txt`). A deployer who exposes this service to other users over a network must provide its source code under AGPL-3.0 (`tools/pdf-translate/README.md`).

The feature switch is `PDF_TRANSLATE_URL`, empty by default (`apps/server/src/config.ts`):

- When empty, all three routes return 404 "The PDF translation service is not configured" (`apps/server/src/modules/pdf-translate/index.ts`).
- The `pdfTranslate` field in `GET /api/hybrid/status` becomes `false` accordingly (`packages/shared/src/hybrid.ts`), and the front end then hides the **Translate PDF** button; the button is also hidden when the paper has no PDF (`apps/web/src/features/library/pdf/PdfTranslateDialog.tsx`).

## How the layout is preserved

Layout preservation is done entirely by pdf2zh-next; the Thinkloft server doesn't parse or rewrite the PDF. The server just uploads the whole PDF as is and fetches the generated PDFs back as is (`apps/server/src/modules/pdf-translate/service.ts`). The translation service's settings for pdf2zh-next (`build_settings`, `tools/pdf-translate/app.py`):

| Setting | Value | Reason |
| --- | --- | --- |
| Translation API | OpenAI-compatible (`openaicompatible`); URL, model and key are passed in by the server on every job | Local and cloud models share one path |
| Language | `en` → `zh` | Translate into Chinese |
| System prompt | "You are a professional academic translator. Translate into Simplified Chinese." | — |
| `qps` / worker threads | The same value, passed in by the server | See "concurrency" below |
| `ignore_cache` | On | pdf2zh's built-in paragraph cache was found in testing to cache failed "copied verbatim from the source" results, leaving whole papers untranslated; the Thinkloft server already caches per whole PDF |
| Automatic glossary | Off (`no_auto_extract_glossary`) | — |
| Watermark | None | — |
| Output | With `mode = mono` no bilingual version is generated; with `dual` no translation-only version | Output only what is needed |

On the first translation, pdf2zh-next downloads layout analysis models and fonts, about 200 MB; after that it can be used offline (`tools/pdf-translate/README.md`).

## Flow

:::steps
1. **Start**: `POST P/library/papers/:paperId/pdf-translate` with `{pages?, mode, localOnly}`. The server checks permissions and finds the paper's PDF file (personal papers are in a private directory, team papers in the shared folder); if the file is missing it reports "The PDF file is missing." (`apps/server/src/modules/pdf-translate/index.ts`).
2. **Check the cache**: compute the cache key; if a job for the same key is already done or in progress, return that job without translating again (`startPdfTranslate`, `service.ts`).
3. **Route**: call hybrid AI's `decide()` to choose local or cloud for this job (see below).
4. **Submit**: send the PDF and options (pages, mode, translation engine) as multipart to the translation service's `POST /jobs` and get a job id.
5. **Poll**: query `GET /jobs/{id}` every 1.5 seconds, syncing the progress (0–100) and stage text (truncated to 200 characters) onto the job.
6. **Fetch**: when done, download the `mono` / `dual` PDFs, writing each to `.tmp` and then renaming it, store them in the disk cache, then write `meta.json`.
7. **Display**: while the job is running the front end refreshes the status every 2 seconds (`apps/web/src/features/library/pdf-translate-api.ts`); when done it previews the result in the dialog and offers **Download bilingual** and **Download translation**.
:::

The start endpoint returns immediately, and translation runs in the background (`void run(...)`, `service.ts`).

### Endpoints

Thinkloft server (one set each for the personal library and the project library; `P` is `/library` or `/projects/:projectId/library`):

| Method | Path | Purpose |
| --- | --- | --- |
| POST | `P/library/papers/:paperId/pdf-translate` | Start or reuse a job |
| GET | `P/library/papers/:paperId/pdf-translate` | Job status: progress, stage, local / cloud, whether it fell back, whether it hit the cache |
| GET | `P/library/papers/:paperId/pdf-translate/file?kind=mono\|dual` | Fetch a translated PDF; with `download=1` it is downloaded as an attachment named `<citekey>.zh.<kind>.pdf` |

Translation service (`tools/pdf-translate/app.py`): `POST /jobs`, `GET /jobs/{id}`, `GET /jobs/{id}/mono`, `GET /jobs/{id}/dual`, `GET /health`.

### Parameters

| Parameter | Rule | Source |
| --- | --- | --- |
| `pages` | Like `1-4,7`, at most 200 characters; empty = whole paper | `PdfTranslateInput`, `packages/shared/src/hybrid.ts` |
| `mode` | `both` (default), `mono`, `dual` | Same |
| `localOnly` | Default `false` | Same |

The **Output** option in the UI offers only **Bilingual side by side** (`both`, generating both files) and **Translation only** (`mono`); the **Page range (empty = whole paper)** field validates the format in the front end first (`PdfTranslateDialog.tsx`).

## Local / cloud routing and fallback

Routing reuses `decide()` from [hybrid AI](/engineering/hybrid), with task type `pdf-translate`, default rule `auto`, overridable with `HYBRID_ROUTES` (`DEFAULT_ROUTES`, `apps/server/src/agents/llm/hybrid.ts`). The input length is passed as 0 (`service.ts`), so `LOCAL_LLM_MAX_INPUT_CHARS` never pushes a whole PDF to the cloud.

| Situation | Result |
| --- | --- |
| No local model configured (`LOCAL_LLM_BASE_URL` or `LOCAL_LLM_MODEL` missing) | Goes to the cloud, not counted as a fallback |
| No local model configured + "Local only" | Fails: "This server has no local model configured, so "Local only" can't be used" |
| Local model online | Goes local |
| Local health check fails | Goes to the cloud, marked as a fallback |
| Local health check fails + "Local only" | Fails: "The local model is unavailable right now. The content is set to local-only processing and was not sent to the cloud" |
| The local engine fails partway, it is not "Local only", and the cloud is configured | Local is marked unavailable, progress resets to zero, and the **whole paper** is redone in the cloud, marked as a fallback |
| The cloud is needed but not configured (`LLM_API_KEY` empty or a placeholder value) | Fails: "Neither the local nor the cloud model is available, so the PDF cannot be translated" |

The `decide()` rules and failure messages are in `apps/server/src/agents/llm/hybrid.ts`; the fallback logic is in `run()` (`apps/server/src/modules/pdf-translate/service.ts`). The local health check result is cached for 30 seconds (online) or 10 seconds (down); a local failure partway through immediately marks it unavailable, so subsequent requests go straight to the cloud until the next health check restores it (`localHealth`, `markLocalDown`, `hybrid.ts`).

### Which failures are worth redoing in the cloud

The server sorts translation service errors into two classes (`RemoteFailure.engine`, `service.ts`):

| Class | Examples | Redo in the cloud? |
| --- | --- | --- |
| Translation engine (model) failure | The translation service reports the job failed, overall timeout, finished but no PDF generated | Yes |
| The translation service itself has a problem | Can't connect, non-2xx HTTP, job lost (the translation service returns 404) | No, fails directly |

Trade-off: if the service itself is broken, redoing with a different model would fail the same way and just upload the whole PDF again for nothing; only model-side failures are worth switching engines. The redo starts the whole paper over rather than resuming from where it stopped — the translation service runs one-shot jobs with no intermediate state to resume from (`translateOnce` in `service.ts`).

### The engine passed to the translation service

`engineFor` (`service.ts`):

| | Local | Cloud |
| --- | --- | --- |
| URL / model / key | `LOCAL_LLM_BASE_URL` / `LOCAL_LLM_MODEL` / `LOCAL_LLM_API_KEY` (`none` when empty) | `LLM_BASE_URL` / `LLM_MODEL` / `LLM_API_KEY` (default DeepSeek `deepseek-chat`, `apps/server/src/config.ts`) |
| qps | 4 | 8 |
| Disable thinking | On when the model name contains `qwen3`: `/no_think` is prepended to the prompt, otherwise whole-paper translation is several times slower | No |

The cloud uses the model the deployer configured in environment variables, not the providers in the project's "Settings → Models".

## Concurrency, timeouts and limits

| Item | Value | Source |
| --- | --- | --- |
| Polling interval (server → translation service) | 1.5 seconds | `pdfTranslateTiming.pollMs`, `apps/server/src/modules/pdf-translate/service.ts` |
| Overall timeout | 3 hours | `pdfTranslateTiming.timeoutMs`, same |
| Single HTTP request timeout | 60 seconds | `remote()`, same |
| Front-end status refresh | Every 2 seconds while running | `apps/web/src/features/library/pdf-translate-api.ts` |
| Timeout per model call | Default 300 seconds (configurable 10–3600) | `Engine.timeout`, `tools/pdf-translate/app.py` |
| Allowed qps range | 1–32; the server actually passes 4 for local and 8 for cloud | Same; `service.ts` |
| PDF size | At most 100 MB, and must start with `%PDF` | `MAX_BYTES`, `tools/pdf-translate/app.py` |
| Translation service keeps finished job files for | 3600 seconds (`PDF_TRANSLATE_KEEP_SECONDS`); expired ones are cleaned up whenever a new job is created | `gc_jobs`, same |
| Translation service listens on | `127.0.0.1:8090` by default | `tools/pdf-translate/app.py`, `README.md` |

Parallelism within a paper is controlled by qps: the translation service also sets `qps` as pdf2zh-next's worker thread count (`pool_max_workers`). The server doesn't limit how many jobs run at once; duplicate requests for the same PDF with the same parameters are merged into one job (see "Caching" below).

## Caching and restarts

```ts
// apps/server/src/modules/pdf-translate/service.ts (simplified)
key = sha256(`${sha256(pdf)}|${pages ?? 'all'}|${mode}`)
writePointer(paperId → key)                       // STORAGE_DIR/.pdf-translate/papers/<sha256(paperId)>.json
job = jobs.get(key) ?? loadCached(key)             // STORAGE_DIR/.pdf-translate/<key>/meta.json + mono.pdf / dual.pdf
if job is done or in progress: return job (marked cached when done)
otherwise create a new job and run it in the background
```

- **Content-based caching**: the key depends only on the PDF bytes, the page range and the output mode, so different paper records share one translation as long as their PDF is identical, and the UI shows **Done (cached)** (`PdfTranslateDialog.tsx`).
- **Retranslating with new settings**: when done, the button changes to **Translate again with new settings**. Changing the pages or mode gives a new key, and old results stay on disk; with unchanged settings the cache is hit directly.
- **Restarts**: job state lives only in process memory, but the key of each paper's most recent job is persisted and finished results have a `meta.json`, so finished translations are still available after a restart. In-progress or failed jobs are not persisted; after a restart the paper shows as not started and must be started again.
- **On the translation service side**, jobs also live only in its own memory; after it restarts, the server gets a 404 when querying the job and reports "The PDF translation service lost this job".

## Permissions and privacy

| Action | Requirement | Source |
| --- | --- | --- |
| View progress, download translations | View permission on the paper | `apps/server/src/modules/pdf-translate/index.ts` |
| Start a translation | The project library also requires project write permission: guests can't start one, consistent with Q&A and selection translation | Same |
| Personal library | Only the owner; API tokens scoped to a project can't access the personal library | `requirePersonalLibraryUser`, `apps/server/src/modules/library/access.ts` |

:::warning Full PDFs are not redacted
Before document AI goes to the cloud, names, numbers and the like are replaced with placeholders, but full PDF translation needs the original text and layout, so **no placeholder redaction is done**: when it goes to the cloud, the text of the whole PDF is handed to the cloud model (the redaction count in the call record is always 0, `callOf`, `service.ts`). For privacy-sensitive papers, turn on "Local only": if the local model is unavailable the job fails directly, and the content is never sent to the cloud.
:::

Other protections:

- The cloud key is passed to the translation service with each job; the translation service's error messages replace the key and any string starting with `sk-` with `***` before returning them, up to 2000 characters (`scrub`, `tools/pdf-translate/app.py`).
- The translation service listens only on the local machine by default, and the README explicitly says not to bind it to a public network.
- The download endpoint sends `Cache-Control: private, no-store` and `X-Content-Type-Options: nosniff` (`index.ts`).

## Billing and statistics

In the current code, full PDF translation **does not charge credits**: there are no balance checks or ledger calls in `apps/server/src/modules/pdf-translate/`. The cloud path uses the model key from the deployer's environment variables directly, so the cost is borne by the deployer and does not enter [Billing and the credit ledger](/engineering/billing). Local models are never billed anyway (comment in `apps/server/src/agents/llm/hybrid.ts`).

Each translation records one entry in the hybrid AI call statistics (visible on the **Hybrid AI diagnostics** page): task `pdf-translate`, destination, model, whether it fell back, duration, success or failure (`recordCall`, `service.ts`). A whole-paper fallback records two entries: one local failure and one cloud (marked as a fallback). Token counts are recorded as 0 — the usage is inside the translation service, and the Thinkloft server can't see it.

## Status in the UI

The dialog (`apps/web/src/features/library/pdf/PdfTranslateDialog.tsx`):

| Display | Meaning |
| --- | --- |
| Translating N% · stage | The job is running; the stage text comes from pdf2zh-next |
| Done / Done (cached) | A new translation finished / the cache was hit |
| Translation failed + error reason | See the failure types above |
| Green "Local" | Handled by the local model; the content never left this computer |
| "Cloud" | Handled by a cloud model |
| "Cloud (local unavailable, fell back)" | Local was unavailable or failed partway, so the cloud finished the job |

## FAQ

**I can't see the Translate PDF button.** The deployer hasn't configured `PDF_TRANSLATE_URL`, or this paper has no PDF yet.

**Why does the second translation finish instantly?** Same PDF, same pages and output mode: the disk cache is returned directly.

**Local translation switched to the cloud halfway.** The local model failed partway and "Local only" wasn't on, so the server redid the whole paper in the cloud, with progress starting again from 0. If you don't want content to leave the machine, turn on "Local only" before translating.

**"Cannot reach the PDF translation service" or "lost this job".** The translation service isn't running or has restarted. These errors are not redone in the cloud; once the service is back, click **Translate** again.

**Can it translate into languages other than Chinese?** No. The translation service's output language is fixed to Chinese; for other languages, use selection translation on the reader page (which supports Simplified Chinese, English, Japanese, German and French).
