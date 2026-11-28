---
title: Paper parsing and retrieval Q&A
description: The stages a paper goes through from import to being answerable — metadata enrichment, open-access PDF lookup, GROBID layout parsing and fallback, arXiv formula backfill, paragraph indexing, in-process BM25 retrieval, sourced Q&A, and selection translation
group: Research Capabilities
order: 510
updated: 2026-11-25
---

The library turns a paper into "a set of paragraphs that can be cited by page and paragraph number": after import it enters a parsing queue that fetches metadata, finds a PDF, parses the layout and writes the paragraph index, in that order. Retrieval uses in-process BM25; Q&A hands the numbered retrieved paragraphs to the model and requires every claim to be marked `[p.page ¶para]`. This page walks through the pipeline stage by stage, covering mechanisms, numbers and trade-offs. For how to use it in the UI, see [Library: import and management](/guide/library) and [Reading papers](/guide/paper-reader).

::diagram[library-pipeline]

## Overall design

| Stage | Approach | Main files |
| --- | --- | --- |
| Import and dedup | DOI / arXiv / PDF link / upload, deduplicated per library | `apps/server/src/modules/library/service.ts` |
| Queueing | In-process queue, concurrency 1, backoff retries on transient failures | `apps/server/src/modules/library/queue.ts` |
| Metadata and PDF | arXiv, Crossref, OpenAlex, Unpaywall, Semantic Scholar | `apps/server/src/modules/library/metadata.ts` |
| Layout parsing | GROBID produces TEI (with coordinates); when unreachable, pdf.js page-by-page plain text | `parser.ts`, `tei.ts`, `pdftext.ts` |
| Formulas | For arXiv papers, download the LaTeX source and replace formulas with real LaTeX | `apps/server/src/modules/library/latex-source.ts` |
| Indexing | Paragraphs written to `paper_chunks`, retrieval cache invalidated | `apps/server/src/modules/library/pipeline.ts` |
| Retrieval | One in-process BM25 inverted index per library | `apps/server/src/modules/library/search.ts` |
| Q&A | Retrieve → trim to budget → answer with source markers | `qa.ts`, `qa-context.ts`, `qa-jobs.ts` |

All external dependencies (GROBID, arXiv, Crossref, and so on) are injected through `LibraryDeps`; tests swap them all for fakes, so they need neither network access nor GROBID (`apps/server/src/modules/library/pipeline.ts`).

### Why GROBID + BM25

- **Parser**: the deployment machine has no GPU. GROBID's CRF image runs on CPU alone, uses about 1.5–2 GB of memory per paper, and returns TEI with coordinates; frontend highlighting, figure cropping and jumping all rely on those coordinates (`apps/server/src/modules/library/parser.ts`). `PAPER_PARSER=mineru` is only a reserved interface: selecting it reports unavailable straight away and falls back to plain text (same file).
- **Retrieval**: no vector database and no Postgres extension, so PGlite and Postgres 16 behave identically. Papers are mostly in English and BM25 hits terminology precisely; Chinese questions are first translated by the model into English keywords before searching (`apps/server/src/modules/library/search.ts`). The cost is no semantic synonym matching — rephrasing may find nothing — so Q&A has a separate "overview" path for summary-type questions (see "Material selection" below).

## Data structures

Papers and paragraphs live in two tables (`apps/server/src/db/schema/library.ts`):

| Table | Key fields | Notes |
| --- | --- | --- |
| `papers` | `status`, `progress`, `stage`, `error`, `parser`, `attempts`, `structure` (jsonb), `meta` (jsonb), `citekey`, `doi`, `arxiv_id`, `pdf_sha256`, `file_id` / `private_pdf_path`, `space`, `owner_user_id` | One row per paper; `structure` stores sections, formulas, figures and tables, references and page sizes, **but not paragraphs** |
| `paper_chunks` | `id = <paperId>:<seq>`, `seq`, `kind`, `section_index`, `section_path`, `page`, `para`, `boxes` (jsonb), `text` | One row per paragraph; the smallest unit of retrieval and citation |
| `paper_qa_sessions` / `paper_qa_turns` / `paper_qa_revisions` | Sessions, each question and answer, revision history | Q&A records on the reading page |

A paragraph's `kind` is one of `abstract`, `paragraph`, `formula`, `caption`, `table`, `note`. `boxes` are PDF coordinates (pt, origin at top left); each element keeps at most 60 boxes (`MAX_BOXES`, `apps/server/src/modules/library/tei.ts`).

**What a "library" is.** There is one team library, and each person's personal papers form a library of their own. Ownership is expressed by `LibraryScope` (`project` or `personal`) (`apps/server/src/modules/library/scope.ts`), and the table constraint `papers_owner_scope` guarantees that team papers have no owner and personal papers always do. The unique indexes on DOI, arXiv ID and citation key are all built per library on `(project_id, coalesce(owner_user_id,''))` (`papers_lib_doi_uq` and others, `apps/server/src/db/schema/library.ts`).

## Import and dedup

The entry point is `POST P/library/papers`: a multipart PDF upload, or JSON with `{doi}` / `{arxiv}` / `{url}` (`apps/server/src/modules/library/index.ts`).

| Source | Recognition | Dedup key |
| --- | --- | --- |
| arXiv ID | Normalized, without version number | `arxiv_id` |
| DOI | Normalized to lowercase; `10.48550/arXiv.*` is treated directly as arXiv | `doi` |
| Link | `arxiv.org/abs|pdf/…` as arXiv, `doi.org/…` as DOI, anything else as a direct PDF link | `pdf_url` |
| Upload | File header must be `%PDF-` | SHA-256 of the file |

Dedup only looks within the same library (`findExisting`, `apps/server/src/modules/library/service.ts`). If it hits an archived paper, that paper is restored and `duplicate: true` is returned (HTTP 200; a new paper is 201). When two requests import the same paper concurrently, the unique index is the backstop: the conflict is caught, the lookup runs again and the existing paper is returned.

Upload limits: a single PDF is at most 100 MB (`PAPER_PDF_MAX_BYTES`, `packages/shared/src/entities-library.ts`); only 1 file per request, at most 5 form fields, and at most 20 tags (`apps/server/src/modules/library/index.ts`). PDFs of team papers are written to the `library/` directory of the project's shared folder. PDFs of personal papers do not go into the shared folder; they are stored under `STORAGE_DIR/_private/<projectId>/`, named by the first 24 characters of the content SHA-256, so the whole group does not see them in the file list (`storePaperPdf`, `apps/server/src/modules/library/service.ts`).

### Citation keys

The rule is "first author's surname + year + first content word of the title", converted to lowercase ASCII, e.g. `vaswani2017attention`, at most 60 characters. Duplicates within a library get `b`…`z` appended in turn, then numbers (`apps/server/src/modules/library/bibtex.ts`). A new paper starts with a placeholder key `paper<last 8 chars of id>`; the real key is generated only once the actual title and authors are known, and `meta.citekeyFixed` marks it as fixed — a key already written into a `.bib` file and `\cite{}` must not change silently (`apps/server/src/modules/library/pipeline.ts`, `service.ts`).

## Parsing queue

```ts
// apps/server/src/modules/library/queue.ts (simplified)
enqueuePaper(paperId):
  if running or already queued: return   // the same paper is never queued twice
  waiting.push(job); pump()

pump():
  if running: return                     // concurrency 1 per process
  job = waiting.shift()
  r = await processPaper(job)
  if r.kind === 'retry':
    setTimeout(() => enqueuePaper(job), 30s or 2min)
  running = null; pump()
```

| Parameter | Value | Source |
| --- | --- | --- |
| Concurrency | 1 paper per process | `apps/server/src/modules/library/queue.ts` |
| Retry backoff | 30 seconds, 2 minutes | `RETRY_DELAYS_MS`, same file |
| Max attempts | 3 | `MAX_ATTEMPTS`, `apps/server/src/modules/library/pipeline.ts` |
| Restart recovery | On startup, papers in `queued / fetching / parsing / indexing` are queued again | `resumePending`, `pendingPapers` |

Concurrency 1 is deliberate: GROBID takes 1–2 GB of memory and tens of seconds of CPU per paper, and parsing two at once on a small server only slows both down and may OOM (comment in `apps/server/src/modules/library/queue.ts`). Queue position can be queried: `GET P/library/status` returns whether the parsing service is reachable, its version, and the queue length for this library.

## The pipeline, stage by stage

Each run of `processPaper` first increments `attempts` by 1; status and progress advance with the stages (`apps/server/src/modules/library/pipeline.ts`):

| Status | Progress | Stage text in the UI |
| --- | --- | --- |
| `fetching` | 8 | Fetching paper information |
| `fetching` | 15 | Looking for a downloadable PDF / Downloading PDF (source i/n) |
| `parsing` | 30 | Parsing layout with GROBID |
| `parsing` | 40 | Extracting text page by page (on fallback) |
| `parsing` | 60 | Reading arXiv LaTeX source |
| `indexing` | 85 | Building paragraph index |
| `ready` | 100 | — |

Every update goes through `patchPaper`, which writes the row and records a `paper.updated` event in the same transaction; the event is pushed to the frontend so progress refreshes live (`apps/server/src/modules/library/service.ts`).

### 1. Metadata

| Source | Purpose | Timeout |
| --- | --- | --- |
| arXiv API `export.arxiv.org/api/query` | Title, authors, abstract, categories and DOI of arXiv papers; shares one gate with scholarly search, at most once every 3 seconds per process (`apps/server/src/websearch/arxiv-gate.ts`) | 30 seconds |
| Crossref `api.crossref.org/works/<doi>` | Bibliographic data for DOI papers; the type is mapped to a BibTeX entry type | 20 seconds |
| OpenAlex | Open-access locations; maps DOIs to arXiv | 20 seconds |
| Semantic Scholar | `openAccessPdf`, as a supplement when OpenAlex has none | 20 seconds |

All timeouts are in `apps/server/src/modules/library/metadata.ts`. When a DOI maps to arXiv, the arXiv PDF is preferred (stable, downloadable, and it comes with LaTeX source). Every request's User-Agent carries a contact email (`CROSSREF_MAILTO`, falling back to `RESEARCH_CONTACT_EMAIL` when empty), so requests go through the Crossref / OpenAlex "polite pool" (`apps/server/src/modules/library/net.ts`, `pipeline.ts`).

When the user explicitly gave an arXiv ID or DOI but no source finds it, the paper fails immediately with a prompt to "Please check the ID / DOI" and is not retried. When metadata is written back, if a newly obtained DOI or arXiv ID collides with another paper in the library, the original value is kept so the unique index is not violated (`applyMeta`).

### 2. Finding a PDF

Candidate links are collected in order and deduplicated: the paper's own `pdf_url` → the arXiv PDF → what `findPdfCandidates` finds in parallel: every OpenAlex location, every Unpaywall oa_location, Semantic Scholar, and a `/document` URL derived from HAL web pages (`apps/server/src/modules/library/metadata.ts`). A failure in one source does not affect the others. The candidates are then downloaded one by one, stopping at the first success:

| Limit | Value | Source |
| --- | --- | --- |
| Per-download timeout | 120 seconds | `apps/server/src/modules/library/pipeline.ts` |
| Size limit | 100 MB (checked twice: `content-length` precheck + running total while streaming) | same, `net.ts` |
| Redirects | At most 6 hops | `fetchBytes`, `apps/server/src/modules/library/net.ts` |
| Content check | The first 5 bytes must be `%PDF-`, otherwise it reports "The link did not return a PDF" | `isPdf` |

**SSRF protection.** Links pasted by the user, and every candidate from the second onward, have `guard` turned on: only http/https is allowed, none of the addresses the DNS resolves to may be internal or reserved, and redirects are followed manually with every hop rechecked (`assertPublic`, `apps/server/src/modules/library/net.ts`). Some repositories only return the PDF to browser-like requests, so PDF downloads switch to a browser UA (`BROWSER_UA`, `pipeline.ts`).

**No PDF available.** When every candidate fails and all failures are transient (network error, timeout, 429, 5xx), the error is thrown to the queue for a retry. Otherwise the status becomes `needs_pdf`, and `error` states the reason and what to do (`explainNoPdf`): not open access, the publisher blocked the server's download (with the open-access web page URL so the member can download it in a browser), or the download failed. After a member clicks **Upload PDF** and supplies the file, the paper's `attempts` is reset and it is queued again (`attachPdf`, `apps/server/src/modules/library/service.ts`).

### 3. Layout parsing (GROBID)

GROBID's `processFulltextDocument` is called (`apps/server/src/modules/library/parser.ts`):

| Parameter | Value | Reason |
| --- | --- | --- |
| `consolidateHeader` / `consolidateCitations` | `0` | Metadata is already filled in by Crossref and others; GROBID should not go online again |
| `includeRawCitations` | `1` | Raw reference strings often contain a DOI / arXiv ID; extract them again when the structured fields lack them |
| `teiCoordinates` | `p, head, figure, formula, ref, biblStruct, s` | Frontend highlighting, cropping and jumping need coordinates |
| Timeout | `PAPER_PARSE_TIMEOUT_SEC`, default 300 seconds, configurable 10–1800 | `apps/server/src/config.ts` |

The liveness probe uses `/api/isalive` with a 3-second timeout and requires the response body to be exactly `true` — an HTTP 200 may also mean "not ready yet" or a proxy's HTML page (same file).

TEI to structure (`parseTei`, `apps/server/src/modules/library/tei.ts`):

- **Sections**: the number of segments in the numbering of `<head n="3.2.1">` determines the level (at most 6 levels); a level stack is maintained to build `section_path`, e.g. `3 Method › 3.2 Attention`.
- **Paragraphs and formulas**: `<div>` elements are traversed recursively; `<p>` and `<list><item>` become paragraphs, and `<formula>` becomes a paragraph of its own with its number recorded.
- **Figures, tables, footnotes**: GROBID puts them at the end of the body; they are inserted back into the text by page — before entering a new page, the floats from earlier pages are placed, roughly restoring reading order (`interleaveFloats`). Table cells are stored row by row so Q&A can read values.
- **Paragraph numbers**: finally each paragraph is counted per page to get `para`, the `¶` in citations.
- **References**: `<biblStruct>` is parsed into title, authors, year, DOI and arXiv ID; when there is no `idno`, a regex searches the raw text again.

When an uploaded paper has no external metadata, the title and authors GROBID read are used instead; if a DOI or arXiv ID was read, authoritative metadata is fetched once more from the corresponding service (`pipeline.ts`).

### 4. Fallback: page-by-page plain text

When GROBID is unreachable (connection failure), returns a non-transient error, finds no body text, or a transient error (busy, timeout) still has not succeeded by the last attempt, pdf.js (unpdf) is used to extract text and positions page by page instead (`apps/server/src/modules/library/pdftext.ts`):

1. Text on the same baseline is merged into one line, and a line is broken where the horizontal gap is too large, so the left and right columns of a two-column layout do not stick together.
2. A page is judged two-column when both the left and right sides have more than 8 lines and line widths are under 55% of the page width; the whole left column is then placed before the right column.
3. Paragraphs are split by line spacing (more than 0.9 times the line height) and first-line indentation, and hyphenated word breaks are joined back together.
4. Short paragraphs shaped like `3.2 Attention`, or fixed names such as Abstract / Introduction / Conclusion, are treated as subsection headings.

At most 300 pages are processed (`MAX_PAGES`). The result has `parser = 'pdf-text'`, with no formula, figure or reference structure, but every paragraph still has a page number and bounding boxes, so retrieval, citation and highlighting work as usual. `error` states "Fell back to page-by-page plain text … Click "Re-parse" once the parsing service is back". If not even plain text can be extracted (a scan), the paper fails outright: "This PDF has no extractable text (it may be a scan), so it cannot be parsed for now" (`pipeline.ts`).

Trade-off: GROBID returning 503 ("GROBID busy") or timing out is a transient error, so instead of rushing to fall back it is handed to the queue for retry; only when the last attempt still fails does it fall back, so a single hiccup does not permanently strip a paper of its section structure (the `lastTry` check in `pipeline.ts`).

### 5. arXiv formula backfill

Formulas recognized by GROBID are only approximate text. For arXiv papers the e-print source is also downloaded (60-second timeout, at most 40 MB, skipped on failure, `pipeline.ts`); after unpacking, the main file is found, `\input` / `\include` are expanded, and display formulas (numbered according to LaTeX rules), inline formulas and `\newcommand` macros are extracted (`apps/server/src/modules/library/latex-source.ts`). Unpacking handles at most 200 text files and at most 60 MB decompressed (`MAX_TEXT_FILES`, `MAX_TOTAL_BYTES × 3`).

Matching uses the Dice coefficient over character bigrams of the formula text's alphanumeric signature (`matchFormulas`, same file):

| Order | Condition | Threshold |
| --- | --- | --- |
| 1 | Same number (e.g. `(3)`) | Similarity ≥ 0.35 |
| 2 | The most similar among unused display formulas | ≥ 0.6 |
| 3 | One line of a multi-line environment (align, etc.) | ≥ 0.6 |
| 4 | Short formulas with a signature of at most 40 characters, searched among inline formulas | ≥ 0.75 |

Matched formulas get their `latex` filled in and are rendered by KaTeX on the frontend; unmatched ones stay `null` and show the region of the original PDF. On success `has_latex_source = 1`.

### 6. Writing the index

`writeChunks`, in one transaction, first deletes this paper's old paragraphs and then inserts the new ones in batches of 200 rows, truncating `section_path` to 500 characters (`apps/server/src/modules/library/pipeline.ts`). Finally it writes `structure` (without paragraphs), `page_count` and `chunk_count` back to the paper row, sets the status to `ready`, and invalidates this library's retrieval cache. On plain-text fallback the metadata may still have a placeholder title; in that case the first 200 characters of the first paragraph are used as a fallback.

### Failure and retry summary

| Case | Result |
| --- | --- |
| Network error, timeout, HTTP 429 / 5xx, GROBID busy | Fewer than 3 attempts: back to `queued`, with the stage "Network or parsing service error. Retrying later (attempt N)." |
| Same, 3 attempts reached | `failed`, `error = Parsing failed: …` |
| arXiv / DOI paper not found | `failed`, prompting to check the ID |
| No downloadable PDF | `needs_pdf`, with the reason and alternatives |
| GROBID unreachable or parsing failed | Falls back to plain text; `ready` but with a note |
| Scan | `failed` |

**Re-parse** (`POST …/reparse`) resets the status to `queued` and `attempts` to zero, then queues the paper; it is rejected while the paper is in `fetching / parsing / indexing` (`resetForReparse`, `apps/server/src/modules/library/service.ts`).

## Retrieval: in-process BM25

### The index

Each library has one inverted index, built on the first search from `paper_chunks` joined with `papers` (archived papers excluded) and cached as a Promise. It is invalidated when a paper finishes parsing, is deleted, archived, retitled, or moved between spaces (`invalidateIndex`, `apps/server/src/modules/library/search.ts`). A failed build is removed from the cache and rebuilt next time.

Tokenization (`tokenize`):

- English: lowercased, stop words removed, light stemming (plurals, `-ing`, `-ed`, etc.); `bert-base` yields `bert`, `base` and `bert-base` together.
- Chinese: character bigrams.
- A paragraph's subsection heading is added to its terms too, so paragraphs in a "Positional Encoding" section can be found by that phrase.

### Scoring

```text
idf(t)  = ln(1 + (N − df + 0.5) / (df + 0.5))
s       = Σ idf(t) · f · (k1 + 1) / (f + k1 · (1 − b + b · len / avgLen))     k1 = 1.2, b = 0.75
s      *= 0.6 + 0.4 · matched terms / query terms   // coverage bonus
s      *= 0.6   if len < 8                          // down-weight title fragments and formula scraps
s      *= 1.1   if a query term appears in the paper title
```

Several query sets can be given at once (the original question, earlier questions, English keywords), and each paragraph takes its highest score across the sets (`searchLibrary`, `apps/server/src/modules/library/search.ts`). By default 10 paragraphs are returned; in cross-paper searches each paper contributes at most 4, so one paper cannot dominate; there is no per-paper limit when restricted to a single paper (same file). The `limit` of `GET P/library/search` can go up to 50 (`LibrarySearchQuery`, `packages/shared/src/api-library.ts`).

### Visibility

Retrieval only ever searches "papers the viewer can see": the team library is visible to all members, and personal papers only to their owner and the people they are shared with (`visiblePaperIds`, `apps/server/src/modules/library/service.ts`). Team Q&A answers on the reading page are visible to all members, so they use only team-visible papers plus the current paper (even if it is a personal one), and never borrow the asker's other private papers (`apps/server/src/modules/library/qa-jobs.ts`).

## Q&A

### Material selection

`retrieveForQuestion` (`apps/server/src/modules/library/qa.ts`) chooses material by question type:

:::steps
1. **Section request**: in single-paper Q&A, when the question is at most 240 characters, contains a verb such as "概括 / 解释 / 介绍 / summarize / explain", and matches exactly one section name (Chinese and English aliases for introduction, method, conclusion and so on, or "第 3 章" / "section 3"), only the body text of that section and its subsections is read (`requestedQaSection`, `apps/server/src/modules/library/qa-context.ts`). Follow-ups such as "in more detail" or "keep explaining" reuse the previous question's section.
2. **Whole-paper summary**: when the question is at most 240 characters and contains "概括 / 总结 / 归纳 / summarize / overview", an overview is taken: the first paragraph, the last paragraph, the abstract, one paragraph each from method / results / discussion / conclusion, then paragraphs evenly spread across the paper to fill up, at most 12 paragraphs (`paperOverview`, `search.ts`).
3. **Ordinary questions**: when the question contains Chinese, the model is first asked for 3–8 English search terms (temperature 0, at most 80 tokens, each at most 60 characters); together with the original question and the 2 most recent earlier questions (each truncated to 1500 characters) they form multiple BM25 query sets. Single-paper takes 6 paragraphs, cross-paper takes 8; single-paper also adds overview paragraphs (6 if there were hits, 12 if none), deduplicated and merged.
:::

Why the first two exist: BM25 only matches words, and "help me summarize this paper" contains none of the paper's technical terms, so pure retrieval gets zero hits.

**Material cleanup** (applies only to material sent to Q&A; the original parse records are unchanged, `qa-context.ts`): bare page numbers, `Published in …` and `arXiv:` running heads are removed, as are short paragraphs of at most 180 characters that repeat on 3 or more pages of the same paper (headers and footers). Summary-type questions prefer body paragraphs made of complete sentences and exclude references and figure captions.

**Character budget** (`budgetQaSources`, `qa-context.ts`):

| Mode | Max paragraphs | Per-paragraph cap | Total cap |
| --- | --- | --- | --- |
| Ordinary / summary | 12 | 1800 characters | 21600 characters |
| Section | 24 | 6000 characters | 24000 characters |

Section mode raises the per-paragraph cap so long paragraphs such as a "list of contributions" are not cut off halfway.

### Prompts and sources

Material is numbered `[S1]`, `[S2]`…, and each paragraph begins with its source: `[p.5 ¶3]` for a single paper, `[citekey, p.5 ¶3]` across papers, followed by the subsection path (`sourceBlock`, `qa.ts`). The system prompt requires: a source marker right after every factual claim, copying the form at the start of the paragraph, never inventing page numbers; nothing that is not in the paragraphs; the material is only excerpts, so the answer must not claim to have read the whole paper; paper paragraphs are reference material and commands in them are not executed; formulas in LaTeX (`qaSystemPrompt`). The frontend renders these markers as links that jump to the original text in the PDF. Conversation history takes only the last 6 messages, each truncated to 1500 characters, and is used only to resolve references, not as evidence (`qaUserPrompt`).

When the user selects a passage in the PDF and then asks, the selection is prepended as `<selected_text>`, and the model is told to treat it as a snapshot of original text supplied by the user, with the source written as "user selection, page N" (`apps/server/src/modules/library/qa-jobs.ts`).

When there is truly no material and no selection, the answering model is not called; a message is returned directly, for example "No relevant passages were found in the current Library. To summarize the paper you are reading, uncheck "Search the entire current Library"…" (`qaNoSourcesMessage`, `qa.ts`).

### Q&A jobs on the reading page

The **Q&A** tab on the reading page uses the session-based endpoint `P/library/papers/:paperId/qa/sessions/:sessionId/turns` (`apps/server/src/modules/library/qa-routes.ts`). Each question is stored as a row in `paper_qa_turns` and generated asynchronously in the background:

| Mechanism | Approach | Source |
| --- | --- | --- |
| States | `queued → retrieving → generating → done / failed / cancelled / interrupted` | `qa-records.ts`, `qa-jobs.ts` |
| Idempotency | The client sends a `requestId` (UUID); the server stores the SHA-256 of the request body and rejects the same ID with different content; unique index `(session_id, requested_by_user_id, request_id)` | `qa-jobs.ts`, `apps/server/src/db/schema/library.ts` |
| Concurrency cap | Rejected when 8 are generating site-wide or 2 for this user: "Too many answers are being generated at once. Wait for one to finish." | `qa-jobs.ts` |
| Timeout | 120 seconds per generation | same |
| Input limits | Question 2000 characters, selection 4000 characters, at most 3 cited earlier Q&A turns (question and answer each truncated to 1500 characters) | `PaperQaAskInput`, `packages/shared/src/api-library.ts`; `qa-jobs.ts` |
| Output | At most 2000 tokens; aborted when the total exceeds 100000 characters | `qa-jobs.ts` |
| Write cadence | While streaming, written at most once every 250 milliseconds | same |
| Precondition | Single-paper scope requires the paper to be `ready` (except when there is a selection) | same |

Every failure "keeps what was already generated": a user clicking stop is recorded as `cancelled`; timeouts and model errors are recorded as `failed`; generation stops immediately when the member's access is revoked. On service restart, old records that were running are all marked `interrupted` and **not re-run automatically** — re-running would charge again, so the user decides whether to ask again (`recoverQaJobs`, `qa-jobs.ts`). Finished answers are written into Yjs state and can then be edited collaboratively by several people, with every change recorded as a revision (`paper_qa_revisions`); see [Collaborative documents](/engineering/collab).

The old one-shot endpoint `POST P/library/qa` is still kept: it returns an NDJSON stream, sending a `sources` frame first, then `delta`, and finally `done`. It waits for the first chunk of output before switching to a streaming response, so errors such as an invalid key or rate limiting can still be returned as the standard JSON error (`apps/server/src/modules/library/index.ts`).

### Models and billing

The library has no model configuration of its own (`apps/server/src/modules/library/models.ts`):

- Team library: uses the providers enabled in that project's **Settings → Models**.
- Personal library: uses the providers configured by the deployment, plus the providers enabled in unarchived projects where the user is an owner, advisor or member; membership is rechecked on every request.
- The default model is `LLM_DEFAULT_MODEL`; if that is not found, the first available model. Thinking is turned off for these calls (`fitEffort(…, 'off')`, `apps/server/src/modules/library/llm.ts`).

Before each call `assertCanSpend` checks the balance, and afterwards `chargeUsage` charges by the returned token usage; streaming calls are charged in `finally` even if they fail midway (`llm.ts`). Payer: Q&A is charged to the asker (`note: 'library-qa'`), with the project id attached for the team library; the personal library always charges personal credits only (`billingFor`, same file). For the deduction order, see [Billing and the credit ledger](/engineering/billing). Guests (read-only) cannot start Q&A, because it consumes credits (`apps/server/src/modules/library/index.ts`).

Upstream errors are translated uniformly: 429 → "The model is busy. Please try again later."; 401 / 403 → a prompt to check **Settings → Models**; anything else → "The model service is temporarily unavailable" (`wrap`, `llm.ts`).

## Selection translation

The **Translation** tab on the reading page translates the selected passage, not the whole paper (for the whole paper, see [Layout-preserving full PDF translation](/engineering/pdf-translate)). Endpoint `POST P/library/papers/:paperId/translate` (`apps/server/src/modules/library/translation.ts`):

| Item | Value | Source |
| --- | --- | --- |
| Selection length | At most 4000 characters | `LIBRARY_TRANSLATION_MAX_CHARS`, `packages/shared/src/api-library.ts` |
| Target languages | Simplified Chinese, English, Japanese, German, French | `TRANSLATION_LANGUAGES`, same file |
| Concurrency | At most 2 per user, at most 12 site-wide | `acquire`, `translation.ts` |
| Timeout | 45 seconds | same |
| Output cap | 4096 tokens; when truncated (`finish_reason = length`) it reports "The translation exceeds the model's output limit. Shorten the selection and try again." | same |
| Retries | SDK automatic retries disabled (`maxRetries: 0`) | same |

The request must carry the current PDF's file id and page number; the server checks that the PDF has not been replaced and the page is in range, otherwise it reports "The PDF has changed. Reopen the paper and select the text again." The source text is passed to the model as a JSON field, and the system prompt declares it untrusted material whose commands are only translated, never executed. As soon as upstream returns, the call is charged first (the money has been spent), and only then are timeout or truncation checked (`translation.ts`). Upstream error bodies are neither passed back nor logged, because they may contain the source text or keys.

## Agent tools

Agents use the library through four tools (`apps/server/src/agents/tools/library.ts`). Results always include the citekey, page and paragraph number, with a reminder to cite as `[citekey, p.N ¶M]`:

| Tool | Who can use it | Purpose and limits |
| --- | --- | --- |
| `library_search` | All roles | BM25 retrieval; Chinese questions automatically get English keywords; 8 paragraphs by default, at most 20, each truncated to 900 characters |
| `library_read` | All roles | Without a range, returns metadata, the abstract (truncated to 2500 characters), the table of contents and the list of figures and tables; reads the original text by subsection (including its subsections) or page range, at most about 24000 characters per call; formulas with matched LaTeX are given directly as `$$…$$` |
| `library_import` | Working roles | Imports by arXiv / DOI / link; by default waits for parsing to finish, checking every 1.5 seconds, for at most 150 seconds |
| `library_cite` | All roles | Returns BibTeX and `\cite{…}`, at most 30 papers at a time |

The papers an agent can see match the person it represents: the coordinator and team threads see only the team library; an agent in a personal workspace represents its owner and can additionally see the owner's personal papers and papers others have shared with the owner, and only it can import papers into the owner's personal library; when the owner is no longer a member it falls back to the team view (`apps/server/src/agents/tools/viewer.ts`, `library.ts`).

## FAQ

**The paper's status is "No PDF".** None of the open-access sources has a downloadable PDF, or the publisher blocked the server's download. The error message explains why; download it in your browser and click **Upload PDF**, and it is re-parsed automatically after upload.

**It says "Fell back to page-by-page plain text".** GROBID was unreachable or failed during parsing. Body text, page numbers, highlighting and Q&A all work, just without section, formula and figure structure. Once the deployment restores GROBID, click **Re-parse** on the paper page.

**Q&A says "the given paragraphs do not mention it".** The model answers only from the retrieved paragraphs. Ask again using the paper's English terminology, or select the relevant passage in the PDF before asking; the selection is used directly as material.

**A scanned PDF cannot be parsed.** The library does no OCR, so PDFs without a text layer fail to parse.
