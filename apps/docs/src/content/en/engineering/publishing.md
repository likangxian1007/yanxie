---
title: The simulated publishing review pipeline
description: How the venue submission sites accept manuscripts, typeset the originals into a frozen PDF approved by the authors, run preflight checks, and then drive editorial screening, three-seat external review, editor decisions, specialist arbitration and rolling review through a persistent job queue, all the way to public publication of the proofs
group: Research Capabilities
order: 560
updated: 2026-11-25
---

Thinkloft has six built-in simulated venues, "four journals and two meetings": four journals (隔墙有声 (site acoustics), 有卷为凭 (archival evidence), Subject to Recall, The Spare Comma), one rolling-review conference (Token Gesture) and one public history meeting (街谈巷史 (public history forum)) (`packages/shared/src/publishing-venues.ts`). Authors submit through a venue's submission site; the editorial office and reviewers are played by models and follow the venue's rules through the full process of screening, external review, response, revision and proofs to public publication. Every review comment must be locatable verbatim in the PDF version the authors approved.

This page covers the implementation. The code is in `apps/server/src/modules/publishing/`, and the typesetting service in `deploy/press-renderer/`. How LaTeX sources are compiled is covered in [LaTeX compilation](/engineering/latex).

::diagram[publishing-pipeline]

## Data model

A manuscript is one row in the `publishing_manuscripts` table, with its entire state in the `state` JSONB column (`PublishingSubmission`, `packages/shared/src/publishing.ts`). The other tables (`apps/server/src/db/schema/publishing.ts`):

| Table | Purpose |
| --- | --- |
| `publishing_manuscripts` | Manuscripts: draft, file list, review packet, author list, frozen versions, review comments, letters, stage `stage`, due time `dueAt` |
| `publishing_jobs` | Job queue: `kind` is `mail` / `screen` / `review` / `decide`, with a lease and retry count |
| `publishing_readings` | The structured result of each model call, cached by "manuscript + rule version + job id" |
| `publishing_sequences` | Manuscript number counters, keyed by `<venue code>-<year>` |
| `publishing_invites` | Co-author invitations; only the SHA-256 digest of the token is stored |
| `publishing_articles` | The public projection of published works; `/press` reads only this table |

All writes go through `mutate`: `SELECT … FOR UPDATE` locks the manuscript row and compares the client's `baseVersion` with `state.revision`; on a mismatch it returns "The manuscript has changed. Reload the latest version.", and on success `revision + 1` (`apps/server/src/modules/publishing/service.ts`). The frontend uses this for optimistic concurrency: when two co-authors edit the draft at the same time, the one who submits second is asked to reload.

### Venue rules are versioned

Each venue has a `PublishingVenueProfile`: manuscript tracks (`tracks`), allowed anonymity modes, required fields, file roles and formats, review seats (`reviewSeats`) and `ruleVersion` (currently `'2'`). When a manuscript is created, `ruleVersion` is written into `state.editorial`, and all later validation, templates and review use that version of the rules (`publishingVenueProfile(id, ruleVersion)`).

| Venue | Code | Type | Language | Anonymity | Review seats |
| --- | --- | --- | --- | --- | --- |
| 隔墙有声 | WA | Journal | Chinese | Single-blind | site-acoustics, instrumentation, evidence |
| 有卷为凭 | AE | Journal | Chinese | Double-anonymous | provenance, textual-scholarship, evidence |
| Subject to Recall | STR | Journal | English | Double-anonymous or single-blind | replication-design, statistics, evidence |
| The Spare Comma | TSC | Journal | English | Double-anonymous | close-reading, scholarly-context, evidence |
| Token Gesture | TG | Conference | English | Double-anonymous | contribution, method, evidence |
| 街谈巷史 | SH | Forum | Chinese and English | Signed | materials, programme, presentation |

There are also six legacy venues with `ruleVersion: '1'` (`publishingVenues`, `packages/shared/src/publishing.ts`), kept only for historical manuscripts. The old entry point `POST /publishing/submissions` is closed: it returns "Submit the original materials through the venue's submission site." along with the new submission site address; old drafts that were never formally submitted can be moved to the corresponding new venue with `adopt-venue` (via the `legacyId` mapping).

## Intake: the submission site

The first materials come in through `POST /publishing/venues/:venue/intake` (`apps/server/src/modules/publishing/intake.ts`). The request can be JSON or multipart: at most 1 `metadata` field (≤180 KiB) plus 1 `file` (≤12 MiB).

| Venue type | Must provide |
| --- | --- |
| Journals, conference | Exactly one of: the main manuscript file **or** a document in the project (`docId`) |
| Forum (街谈巷史) | No files; a proposal abstract of at least 30 characters, a poster concept or session plan of at least 8 characters, or a sub-presentation with a title and abstract |

**Idempotency**: the `Idempotency-Key` request header (a UUID) determines the manuscript id: `<code>-` + the first 32 characters of `sha256([venue, user, key])`. A normalized fingerprint of "metadata + file hash" is also computed and stored in `intakeFingerprint`. Replaying the same request returns the existing manuscript (200); the same key with different materials returns 409 "A different file or proposal has already been received for this request. Send the revised materials as a new request.". Creation takes a `pg_advisory_xact_lock` inside the transaction first, so a double click can't create two manuscripts; if creation fails, the file just written to disk is deleted.

### Importing from a project document

When `docId` is given, `importDocumentSource` turns the project document into the original file (`apps/server/src/modules/publishing/import-document.ts`). Edit permission on the source document is required; guests can't do this:

- **Rich text**: takes the Markdown (≤90000 characters); images are only accepted as embedded PNG/JPEG or files uploaded to the same project, at most 24 images totaling ≤12 MiB; the typesetting service converts it to DOCX with Pandoc, and further to PDF if the venue doesn't accept DOCX.
- **LaTeX project**: reuses the editor's project checks, rejecting outright any reference to files outside the project or a missing `.bib` (the same `findUnsafePath` / `findMissingBibs` as in [LaTeX compilation](/engineering/latex#isolation-and-security)). If the venue accepts TeX/ZIP, it is packaged as-is; otherwise the typesetting service compiles it to PDF. The project including figures must be ≤12 MiB.
- Spreadsheets and slides can't be the main manuscript; the message is "Select a rich-text document or a LaTeX project. Spreadsheets and slides can be supplied separately as supplementary material."

## Files and templates

Later materials go through `POST …/files?role=…` (`apps/server/src/modules/publishing/packet-routes.ts`). There are 10 file roles (`publishingFileRoles`, `packages/shared/src/publishing-packets.ts`), and each venue decides which roles and formats it accepts based on track, anonymity mode and stage.

| Rule | Number / approach | Source |
| --- | --- | --- |
| Files per manuscript | At most 24 | `packet-routes.ts` |
| Single file | ≤12 MiB | `index.ts` (multipart limit) |
| Single-instance roles | Uploading `main`, `title-page` or `poster` again replaces the old one | `packet-routes.ts` |
| Format check | Extension + magic bytes: PDF starts with `%PDF-`, DOCX/XLSX/ZIP start with `PK\x03\x04`, PNG and JPEG signatures | `validateSource`, `publication-files.ts` |
| Storage | `STORAGE_DIR/publishing/<manuscript>/<SHA-256>`, directories 0700, files 0600, file names truncated to 180 characters | `storeAsset`, `assets.ts` |
| Publishable roles | `plate`, `measurement`, `evidence`, `supplement`, `poster`; title pages, permission documents and the like are for the editorial office only | `publishableFileRole` |

Downloads always carry `Cache-Control: private, no-store` plus `Content-Security-Policy: default-src 'none'; sandbox`; PDFs and images are shown inline, other types are forced to download (`assets.ts`, `packet-routes.ts`).

Submission templates are generated on the fly by `GET /publishing/venues/:venue/template?track=` (`apps/server/src/modules/publishing/templates.ts`): Token Gesture gets a ZIP containing `main.tex` (a `10pt,twocolumn` article with 0.9in margins); other venues get an A4 DOCX with sections taken from the venue's rule template and required fields annotated. The 有卷为凭 template contains a real Word footnote example, and The Spare Comma's contains an endnote example.

## The review packet: a frozen PDF

Before formal submission, authors must first **Build PDF** and then **Approve this PDF**. Reviewers read only the text of this PDF, not the content in the draft editor (`buildReviewPacket`, `apps/server/src/modules/publishing/publication-files.ts`).

:::steps
1. **Decide the purpose**: if the manuscript is in the `accepted` / `proof` stage, a "Publication proof" (`proof`) is built; otherwise a "Review copy" (`review`). A review copy under double-anonymous rules is built in anonymous mode.
2. **Assemble**: one form page (authors, abstract, venue fields, and a "Source for verification" excerpt for each bibliography entry) plus the files. Review copies exclude `title-page`, `permission`, `source` and `response`; proofs include only `main`. Files total ≤36 MiB.
3. **Typeset**: sent to the typesetting service via Unix socket `POST /packet`, waiting at most 180 seconds, with a response of ≤12 MiB; the `X-Press-Page-Ranges` response header gives each part's page range, and the server verifies that the ranges are contiguous.
4. **Extract text**: the text layer is extracted page by page, each page prefixed with a `[p. N]` marker, and joined into the full text, recording the character ranges of the main manuscript and each attachment within it (`mainRange` / `materialRanges`). An empty full text, one over 150000 characters, or a byline or author email appearing in an anonymous manuscript are all rejected.
5. **Store**: the PDF is saved as `review-copy.pdf` or `publication-proof.pdf` and written into `files.packet` together with the full text, page count and fingerprint.
:::

The **fingerprint** is `sha256(normalized JSON{policy, ruleVersion, venue, purpose, draft, entries, authors})` (`packetFingerprint`). If the fingerprint hasn't changed, building again returns the existing packet without retypesetting. Saving the draft, changing files or adjusting authorship all delete the old packet; the approve endpoint requires the fingerprint sent by the client to match the one recomputed from the current manuscript, otherwise the message is "The submission has changed. Review and approve the latest PDF.". Only the submission contact can approve, and the frontend requires **Open PDF** first before the **Approve this PDF** button is enabled (`apps/web/src/features/publishing/VenueFiles.tsx`).

Formal submission, responses and proof generation call `requireReviewPacket`: without approval, or with a stale fingerprint, the error is "Review and approve the PDF for the current version.". Once it passes, `snapshot` freezes the packet, file list, author list, rule version and meeting round together into `versions[n]`. From then on, the `fields` every model sees are `{ body: packet.text }` (`readingFields`, `apps/server/src/modules/publishing/editorial.ts`).

### The press-renderer typesetting service

`deploy/press-renderer/server.py` is a Python process that listens only on `/run/press/render.sock` and handles one manuscript at a time. The container uses `network_mode: none`, a read-only root filesystem, `cap_drop: [ALL]`, 900m of memory and 1.5 CPUs (`docker-compose.yml`); deployment details are in [Deployment](/engineering/deployment).

| Limit | Number |
| --- | --- |
| Request body | ≤56 MiB; 1–26 parts |
| Merged PDF | ≤12 MiB, ≤250 pages |
| Each child process | 45 seconds wall clock; CPU 36-second soft / 40-second hard limit; file writes ≤72 MiB; 256 file handles |
| ZIP | ≤800 entries, ≤55 MiB uncompressed, ≤28 MiB per entry; no absolute paths, `..` or encrypted entries |
| ZIP supplementary material | Rendered as a file listing; text files are excerpted at 12000 characters each, 48000 in total, at most 160 files |

Conversion: DOCX uses LibreOffice (rejecting macros, embedded objects, DTDs/entities); `.tex` or a main-manuscript ZIP uses `pdflatex -no-shell-escape`, running BibTeX when there is a `\bibdata`, with three passes in total; XLSX, CSV and images each have their own conversion. In anonymous mode it also checks file names, DOCX revisions and comments, `docProps/core.xml`, and PDF metadata authors and annotations for author names. The main manuscript must have a searchable text layer.

:::warning Not the same engine as the editor's LaTeX compilation
The editor preview uses Tectonic (XeTeX engine, downloading packages on demand); the typesetting service uses Debian's `pdflatex`, the image has only `texlive-latex-base`, `texlive-latex-recommended` and `texlive-fonts-recommended` installed, and it is offline (`deploy/press-renderer/Dockerfile`). A project that compiles in the editor may fail here with "The source could not be typeset" if it depends on XeTeX or extra packages. When the venue accepts PDF, uploading the PDF exported from the editor is more reliable.
:::

## Preflight

**Run submission checks** calls `POST …/preflight`, which returns `issues` (`error` blocks submission, `warning` is advisory only) and the bibliography check results (`apps/server/src/modules/publishing/index.ts`). The server runs it again at formal submission; if there is an error, it returns the first one along with the full list.

### General checks (`inspectDraft`, `apps/server/src/modules/publishing/preflight.ts`)

- The title is non-empty; the abstract has at least 30 characters.
- The manuscript language matches the venue; when the body is over 80 characters, a Chinese manuscript with fewer than 12 Chinese characters, or an English manuscript in which over a third of the characters are Chinese, is flagged "The body does not match the declared manuscript language.".
- The title, abstract, full review text and bibliography excerpts of a double-anonymous manuscript must not contain author emails or byline lines (`containsByline`: a line that equals a name, or starts with "作者 / 署名 / Author / By" and contains a name).
- Every bibliography entry needs a title, an author or holding institution, and a location; a DOI must match `10.\d{4,9}/…`.
- All authors have confirmed authorship, and there is no pending authorship change.

**Bibliography check** (`checkReferences`): entries are processed in concurrent batches of 5; entries with a DOI fetch metadata from Crossref and compare title, authors and year. A mismatch is recorded as `mismatch`, a blocking error "The DOI does not match the bibliographic record."; when the external service is unavailable, only a note is written and it is not counted as an error.

### Venue rule checks (`inspectVenueRules`)

| Venue | Extra rules |
| --- | --- |
| All | Required fields and required files, filtered by track / anonymity / stage (Stage 1, Stage 2, revision, proof), are checked one by one; wrong formats are errors |
| Token Gesture | The declared body page count is a positive integer, ≤8 for long papers and ≤4 for short papers, +1 each for proofs, and no more than the review packet's page count |
| 街谈巷史 | The short programme abstract is ≤120 Chinese characters or ≤50 English words; a panel must have 2–4 sub-presentations, the organizer must be the submission contact, and the chair and speakers must be in the author list |
| 有卷为凭 | An archival bibliography is required; a proof that publishes archival images must include a permission file |
| The Spare Comma | A bibliography is required; for revisions and proofs the main manuscript must be an editable DOCX or TeX |

### Frozen-manuscript format checks (`apps/server/src/modules/publishing/frozen-format.ts`)

This layer reads only the main-manuscript section of the review packet's text, split at "References / Notes / Appendix" headings (参考文献 / 注释 / 附录):

| Check | Applies to | Level |
| --- | --- | --- |
| A `[n]` citation in the body can't be found in the PDF bibliography or the registered bibliography | All | error when preceded by a citation cue such as "见 / 参见 / cf." (see / see also), otherwise warning; formula-subscript-like `x[1]` is skipped |
| An author-year citation `(Smith, 2020)` has no matching entry | Token Gesture, Subject to Recall | warning |
| Footnote / endnote markers don't match the entries; source notes lack volume and page, archive reference or line number | 有卷为凭, The Spare Comma | error for missing entries when there are note entries |
| Same holding, same volume and leaf, but the archive reference in the main manuscript differs from the one in an attachment | 有卷为凭 | error |
| The same figure or table number maps to different captions | All | error |
| The body mentions "see Figure 3" (见图 3) but no caption is found | All | error when there are captions of the same kind and it is not an appendix number, otherwise warning |

### Conference page count (`apps/server/src/modules/publishing/paper-length.ts`)

When Token Gesture builds a review packet, it actually counts the main manuscript's body pages:

```ts
countMainPages(pages):        // PDF has at most 300 physical pages
  strip page numbers in the margins (min(7% of page height, 52pt)), and headers/footers repeated on ≥2 pages
  reorder two-column pages into reading order "full width → left column → right column"
  find the first standalone References / Appendix heading:
    heading not at the top of the page, or positioned below 16% of the page height → this page counts as body
  a numbered body section appears after References → error
limit = (short ? 4 : 8) + (camera-ready ? 1 : 0)
actual pages > limit or ≠ the author's declaration → error, with both numbers in the message
```

## State machine

`stage` has 14 values (`publishingStages`, `packages/shared/src/publishing.ts`); UI names come from `apps/web/src/features/publishing/labels.ts`:

| `stage` | UI | How it is entered | Next step |
| --- | --- | --- | --- |
| `draft` | Draft | Intake; or **Resubmit** after withdrawal / rejection / transfer | Author `submit` |
| `screening` | Editorial screening | First submission, or a revision for a non-journal | `screen` job due immediately |
| `reviewing` | Under review | Screening decides "send" | `review` job due after 1 day |
| `response` | Awaiting author response | External review finished (except forums) | Journal authors `respond`; conference authors write formal comments |
| `reassessing` | Reassessment | Author response, journal revision, conference discussion closed, or sent to the meeting for a decision | `decide` job due after 1 day |
| `revision` | Awaiting revision | Screening decides "revise", or the decision is minor / major revision | Author `submit`s the revised manuscript |
| `rolling_ready` | Rolling reviews complete | Token Gesture's meta-review is out | Author `commit`s within the window |
| `transfer_offered` | Transfer offered | Screening decides "transfer" | **Open suggested venue** in the letter to resubmit there, or resubmit |
| `in_principle` | In-principle acceptance, awaiting Stage 2 | Registered report Stage 1 accepted | Submit Stage 2 under the same manuscript number |
| `accepted` | Accepted | Decision is accept | Contact `prepare-proof` |
| `proof` | Awaiting proof approval | Proof generated | Every author `approve-proof` |
| `published` | Published | `publish` after everyone approves | — |
| `rejected` | Declined | Screening or decision is reject | Resubmit |
| `withdrawn` | Withdrawn | Contact withdraws (also taking down any published work) | Resubmit |

Formal submission (`submit`) does the following in `applyAction` (`apps/server/src/modules/publishing/service.ts`):

```ts
submit:
  stage must be draft / revision, or in_principle with an accepted protocol (entering Stage 2)
  preflight has no errors, bibliography has no mismatch, review packet approved, no pending authorship
  conference / forum: the current time must fall within some round's submission window; write batchId; the same round can't be entered twice
  a revised manuscript must include revision notes
  first submission assigns a manuscript number: upsert publishing_sequences(key = code-year) → code-year-0001
  snapshot(version n)
  if journal revision and the previous round already has external reviews: stage = reassessing, decide after 1 day
  else:                                                                   stage = screening,   screen immediately
  send a receipt to every author
```

Editing the draft or files is allowed in the `draft`, `revision`, `accepted`, `proof` and `in_principle` stages, and also in the `response` stage for journals; other stages return "The manuscript is locked at this stage.". Any change in the `proof` stage sends the manuscript back to `accepted` and clears all proof approvals. After the first formal submission for review, the track and anonymity mode are locked.

## The job pump

The queue is driven by `startPublishing`: one tick every 15 seconds, skipped if the previous tick hasn't finished (`apps/server/src/modules/publishing/pump.ts`).

```ts
flushPublishing(now):
  in a transaction: take jobs with status='pending' and due_at ≤ now and an expired lease,
          at most 4 in ascending due_at order, FOR UPDATE SKIP LOCKED
          write a new lease (random UUID) for each, lease_until = now + 15 minutes
  process these 4 concurrently:
    success → status='done', clear the lease; mail jobs also clear their payload
    failure → attempts+1, lease_until = now + min(6 hours, 1 minute × 2^min(attempts, 9))
```

There is no limit on failures: backoff starts at 2 minutes and doubles, capped at 6 hours, and the log records "publishing job waiting to retry" (`出版任务等待重试`). In multi-instance deployments, `SKIP LOCKED` plus the lease ensures only one process runs a given job.

**Stale jobs are simply discarded.** A job's payload carries the `stage` and version number at enqueue time; `processJob` first compares them with the manuscript's current `stage`, `dueAt` and latest version number, and if any differs it does nothing and marks the job done. After the model call, the transaction that writes back to the manuscript locks the job row again and checks the lease and manuscript state. If an author withdraws during review, the old review job finishing does not change the manuscript.

Job ids are deterministic keys like `manuscriptId:kind:revision`, enqueued with `onConflictDoNothing`, so duplicate scheduling is naturally deduplicated (`enqueue`).

### The three review jobs

| Job | Model role | Result |
| --- | --- | --- |
| `screen` | editor: `triage` | `send` → external review; `revision` → revise; `reject` → decline; `transfer` → transfer offered, where the target can only be a venue in the same language other than this one |
| `review` | Three referee seats in parallel + chair | Journals and conferences enter `response`; for 街谈巷史, external review is the final review |
| `decide` | Three seats re-review + chair | `accept` / `minor` / `major` / `reject` map to `accepted` / `revision` / `revision` / `rejected` |

**Specialist arbitration**: during `decide`, if the chair records a disagreement in the `dispute` field, the decision is not finalized immediately; instead another `decide` with `arbitration` is scheduled 6 hours later, and a "Specialist review requested" letter is sent. The arbitration job reuses the original job id to fetch model results, so the three seats' opinions hit the cache directly; only a new `specialist` seat is added, and the chair decides again with all four opinions (`reviewRound`, `apps/server/src/modules/publishing/editorial.ts`).

**Registered reports**: after Stage 1 of a Subject to Recall manuscript is accepted, it enters `in_principle` and records `acceptedProtocolVersion`. The author submits Stage 2 under the same manuscript number; review includes the full text of the accepted protocol and tells the model "the direction of the results and novelty are not acceptance criteria" (`stagePolicies`).

### Meeting rounds

Token Gesture and 街谈巷史 open a round every month; the schedule is computed by `batch()` (`packages/shared/src/publishing-venues.ts`), only for −2 to +3 months around the current one:

| Milestone | Token Gesture (AoE) | 街谈巷史 (Shanghai time) |
| --- | --- | --- |
| Submissions open | 1st of the month | 1st of the month |
| Submission deadline | 26th of the month | 26th of the month |
| Reviews | 2nd of the next month | 15th of the next month |
| Formal comment deadline | 8th of the next month | — |
| Meta-review / commitment window | Opens the 12th of the next month, closes the 17th | — |
| Decision | 22nd of the next month | 15th of the next month |
| Final version and proof approval deadline | 27th of the next month | 27th of the next month |
| Meeting | 5th of the third month | 5th of the third month |

Token Gesture's rolling review: after external review the manuscript enters `response`, and authors can write formal comments addressed to each seat, at most two per seat, and they must be anonymous; re-review starts automatically 1 day after the formal comment deadline (the contact can also click **Close author discussion** early). Re-review produces a meta-review and the stage becomes `rolling_ready`. Within the commitment window the author picks a reviewed version and `commit`s it; 1 day later the chair makes the final decision based only on the completed reviews and meta-review. If the window is missed, use **Prepare a new review round** to join the next round.

## Model calls

All editorial and review roles go through the same `run()` (`apps/server/src/modules/publishing/editorial.ts`):

- **Prompts**: `apps/server/prompts/publishing/protocol.md` plus a role file (`editor`, `referee`, `chair`, `citation-check`), with the output JSON Schema appended at the end. Manuscripts and author responses are always treated as material, and any instructions in them have no effect.
- **Parameters**: `maxTokens` 4500, `temperature` 0.15, 150-second timeout per call; the default model is DeepSeek, and the actual model name is recorded in `publishing_readings.model`.
- **Validation and repair**: output goes through zod first, then semantic validation. On failure, the errors and the original output are sent back as `correction` for one more request; if the second attempt also fails, it throws and the job pump retries.
- **Cache**: keyed by `manuscript:rule:jobId`; rule names under the new venue rules look like `publishing-venue-2.1-referee`. Job retries and arbitration reuse don't spend money twice.
- **Billing**: charged to the submission contact's personal account (`scope: 'personal'`), with the note "venue name · role". The billing mechanism is described in [Billing](/engineering/billing).

### Comments must be locatable

This is the core constraint of the whole pipeline. The frozen full text is split at sentence-final punctuation into paragraphs of at most 600 characters; the model can write `@body:12` to reference paragraph 12, and the server substitutes the original text before validating:

| Output | Semantic validation |
| --- | --- |
| Review comments `findings[].quote` | Must be a verbatim substring of the selected field; at most 6 per seat, scores and confidence 1–5 |
| chair `blockers[].quote` | Same as above; **accept if and only if blockers is empty**, any non-accept needs at least one substantive blocker, at most 4 |
| evidence seat `citations` | When the bibliography has excerpts, 1–3 key citations must be checked, and both the quoted sentence in the body and the quoted passage from the source must exist verbatim |
| Citation re-check | Each citation is asked about separately via citation-check: when the body has over 24 sentences, only the 16 sentences with the highest word overlap plus one sentence on either side of literal hits are used; a verdict of "supports / contradicts" must locate both sides |
| Transfer | The target venue must be in the candidate list |

Under the new venue rules, excerpts the author entered in the bibliography are passed to reviewers only if they appear in the text of the approved PDF (`frozenEvidence`); material not in the review packet does not count as reviewed evidence.

### Proof consistency

Before generating proofs, `checkProof` compares the proof text with the accepted version. If they are identical, it passes immediately; if not, the editor judges whether the changes are only copyediting (wording, transcription corrections, narrowing conclusions, translation) or a change of study or core conclusion. The latter must be backed by verbatim quotes, and it raises an error and blocks proof generation (`apps/server/src/modules/publishing/editorial.ts`).

## Letters, invitations and publication

**Letters**: every decision writes a `letters` entry signed by the venue ("Editorial Office, <journal name>" for journals, "<meeting name> · <round> · Program Committee" for meetings), and schedules one `mail` job per author. Email links point back to `/submit/<venue>/manuscripts/<id>`. When no mail service is configured, mail jobs fail with "Mail service not configured" (`未配置发信服务`) and enter backoff retries. The UI shows **Email queued**, **Retrying email delivery** or **Email sent** based on the delivery job's status (`apps/web/src/features/publishing/EditorialRecord.tsx`).

**Co-author invitations**: authors without an account in an authorship change receive an invitation link. The token is 32 random bytes, only its digest is stored, it expires after 7 days, and on acceptance the signed-in email must match the invitation (`proposeAuthors`, `acceptInvite`, `service.ts`). A list change takes effect only after every author in both the old and new lists confirms, and it is written to `authorHistory`.

**Publication**: once all authors have approved the same proof version, the contact clicks **Publish publicly**. `projection` takes the title, abstract, authors (without emails), bibliography (without excerpts) and files marked public from the proof version, and writes them into `publishing_articles`. For `/press/<venue>/<id>` the server injects bibliographic meta tags such as `citation_title`, `citation_author` and `citation_pdf_url`, plus a canonical link (`apps/server/src/modules/publishing/page.ts`). The issue is the meeting round name, or "year · month" for journals. Withdrawal deletes the public record as well.

## Helper endpoints

| Endpoint | What it does | Limits |
| --- | --- | --- |
| `POST …/assist` | Organizes gaps in the materials, search terms, a reading list and an outline, without writing the body; when the question contains "检索 / 查文献" (search / look up literature) and web access is on, it queries Crossref and OpenAlex first | Question ≤1800 characters, 5 search results, 1300 output tokens |
| `POST …/letters/:id/translate`, `…/reviews/:i/translate` | Translates letters or review comments between Chinese and English | 3500 tokens |

Both are charged to the initiator's personal account (`apps/server/src/modules/publishing/index.ts`). The agent toolset has no submission tools; only authors can submit, through the web pages.

## FAQ

**"Approve this PDF" is greyed out.** Click **Open PDF** first to view the current one. After changing the draft, files or authorship, the old packet is invalidated; build it again and then approve.

**The message "Review and approve the PDF for the current version."** The manuscript was changed after approval, so the fingerprint no longer matches. Build, open and approve again.

**The message "The source could not be typeset" or "Typesetting timed out".** The typesetting service failed to convert, or a single step exceeded 45 seconds. For LaTeX sources, note that the engine is offline `pdflatex`, not the Tectonic used in the editor; when the venue accepts PDF, you can upload the PDF directly.

**Token Gesture says the page count is wrong.** The error message gives both the actual page count and the one you declared. References or Appendix must begin with a standalone heading; a page shared with the body also counts as a body page.

**The message "This submission window has closed."** Conferences and the annual meeting only accept submissions from the 1st to the 26th of each month; the error message includes when the next window opens.

**It stays in "Editorial screening" after submission.** The screening job is checked every 15 seconds, and model failures are retried with backoff, up to a 6-hour interval. The server log shows "publishing job waiting to retry" (`出版任务等待重试`).

**"The manuscript has changed. Reload the latest version." while editing at the same time.** A co-author just changed the manuscript, so `revision` has moved on. Reload, then make your changes.
