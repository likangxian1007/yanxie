---
title: Library
description: Import papers, wait for parsing, organize them across team, personal and shared ownership, export BibTeX and insert LaTeX citations
group: Research
order: 300
updated: 2026-11-25
---

The Library is where Thinkloft keeps your papers. Paste an arXiv ID, a DOI or a PDF link, or upload a PDF, and Thinkloft fetches the metadata, looks for an open-access PDF, runs layout parsing and builds a paragraph index. Once parsing finishes you can highlight, comment, ask questions and take notes in the [paper reader](/guide/paper-reader).

There are two entry points, one for each kind of ownership:

- **Personal library**: account level, not tied to any project. The URL is `https://co.thinkloft.io/app/library`, and the reader is `/app/library/<paper>`.
- **Project library**: left navigation **Resources → Materials → Project library**, URL `https://co.thinkloft.io/app/p/<project>/library`.

## Three kinds of ownership

The same paper can be saved once in each of the three scopes below. Each copy is deduplicated and edited independently:

| Ownership | Where | Who can see it | Badge |
| --- | --- | --- | --- |
| **Personal library** | `/library` | Only you | "Personal library · Only visible to you" |
| **My papers in project** | The "My papers in project" tab of the project library | You, plus anyone you share it with by person or link | "Personal papers in project · Visible per sharing settings" |
| **Team library** | The "Team library" tab of the project library (default) | All project members; guests read-only | "Project library · Shared with members" |

The project library has three tabs at the top: "Team library / My papers in project / Shared with me". "Shared with me" lists personal papers in the project that other members shared with you. The selected tab is stored in the `?space=` URL parameter.

The key differences:

- **Personal library → project** is **publishing**: the project gets an independent copy. Editing or deleting your personal original afterwards does not affect the project copy. See [Publish a personal paper to a project](/guide/library-publish).
- **My papers in project ↔ Team library** is **moving**: the same item changes ownership; nothing is copied. Once in the team library every member can see it, and existing individual invitations and share links are cleared.
- **Sharing** only applies to My papers in project: the people you share with open the same item, at the level you grant (view / comment / edit).

:::tip New imports go to your personal library by default
When you click **Import papers** in a project library, the paper is saved to your **personal library** by default and is not made visible to the project. The page says so at the top ("New imports go to your personal library first and aren't shared with the project automatically.") with an **Open personal library** link. To add a paper straight to the team, change the save location in the import dialog to "Add to this project".
:::

## Paper statuses

| Status | Shown in the list as | Meaning |
| --- | --- | --- |
| `queued` | Queued | Waiting to be parsed |
| `fetching` | Fetching | Fetching metadata, finding and downloading an open-access PDF |
| `parsing` | Parsing | GROBID layout parsing; for arXiv papers the LaTeX source is also read to recover formulas |
| `indexing` | Indexing | Writing paragraphs into the index |
| `ready` | Ready | Ready to read, translate and ask about |
| `needs_pdf` | No PDF | Metadata saved, but no downloadable PDF was found |
| `failed` | Failed | Parsing failed; the reason is shown at the top of the reader |

The parsing queue handles one paper at a time (`apps/server/src/modules/library/pipeline.ts`, concurrency 1). Transient network or parser errors are retried automatically, up to 3 attempts (`MAX_ATTEMPTS = 3`).

The status filter in the list has four options: "All / Ready / Parsing / Needs attention", where "Needs attention" = No PDF + Failed.

## Import papers

:::steps
1. **Open the dialog**: click **Import papers** at the top right of your personal library or a project library.
2. **Choose where to save** (project library only): "Save to my library" (default) or "Add to this project". The latter needs project edit access.
3. **Choose how to import**:
   - "arXiv / DOI / Link" tab: the box accepts `1706.03762`, `10.1145/3065386` or `https://…/paper.pdf` and detects the type automatically.
   - "Upload PDF" tab: multiple files allowed, each up to 100 MB.
4. **Add tags (optional)**: comma-separated.
5. **Confirm**: on success you see "Imported N papers". When saved to your personal library it adds that only you can see it and parsing progress updates automatically; when added to the project it says project members can open the original.
:::

### Recognition and deduplication

- arXiv DataCite DOIs (like `10.48550/arXiv.1706.03762`) are treated as arXiv IDs.
- Within one library, papers are deduplicated by DOI, arXiv ID, PDF sha256 or PDF link. A match shows "Already in the library" (or, for a batch upload, that N papers already exist and were not imported again).
- If the match is an **archived** paper, it is restored. That is why archiving tells you that importing the same paper again restores it.
- Uploaded PDFs are checked for the `%PDF-` file header. The title starts as the filename (up to 80 characters) and is replaced once the real title is parsed.

### When no PDF is found

If a DOI has no open-access PDF, the metadata is saved first and the status becomes "No PDF". The reader explains why, for example that the paper is not open access and needs a subscription, or that the publisher's site blocked server downloads (with the landing page address). Download the PDF locally, then click **Upload PDF** in the reader and the paper is queued for parsing again.

### When the parser is unavailable

If the layout parser cannot be reached, the list page shows a warning that new imports will fall back to per-page plain text and that you can click "Re-parse" on the paper page once the service is back. Degraded papers are still "Ready" with the parser badge "Plain text (degraded)": no sections, formulas or figure structure, but you can read and translate them.

## Browse and filter

![The project library: filter by status, switch between list and grid](shots/library.webp)

- **Search papers**: filters by title and other metadata.
- **Status** and "All tags" dropdowns.
- **List / Table** views.
- **Full-text search**: type at least 2 characters and pause for about 350 ms. Matching paragraphs appear under "Paragraphs in body" as `citekey, p.page ¶paragraph`; click one to jump to the source. With no matches the page suggests trying English terms for English papers.

Selecting papers brings up a bar at the bottom: "N selected", **Export BibTeX** (downloads `references-N.bib`), **Insert citation** (project library only, needs edit access), **Clear selection**.

## BibTeX and citations

- **Export all** at the top right downloads the library as `library.bib`.
- The **BibTeX** panel in the reader offers **Copy \cite**, **Copy entry** and **Download .bib**.
- A citation key is fixed once the metadata is settled; on a name clash it gets a b, c suffix automatically.

**Insert citation** merges the selected papers' entries into the `.bib` file of a [LaTeX document](/guide/latex) in the project (default `references.bib`, up to 100 papers at a time). Keys that already exist are not written twice, and you get a `\cite{…}` command ready to paste. If the project has no LaTeX document yet, the dialog asks you to create one under Docs first.

:::warning Personal papers can't be cited directly
Insert citation is only available in project libraries. In your personal library you get "Personal papers must be published to a project before they can be cited." [Publish the paper to a project](/guide/library-publish) first, then insert the citation from the project library.
:::

## Moving: My papers in project ↔ Team library

Click **Share** in the reader to open the share panel on the right:

- For your own personal paper in the project, the bottom of the panel has **Add to team Library**, noting that project members will all see it and individual invitations and links are cleared. Only the owner can do this.
- For a team paper, the project owner, advisor or the person who imported it sees **Move to my Personal space**; afterwards only you can see it.

A move is refused if the target scope already has the same paper, for example "The team Library already has this paper ("title"). Just use the one in the team Library." Clashing citation keys are renamed automatically.

## Archive and delete

**Archive** and **Delete** are under **More actions** at the top right of the reader:

- **Archive**: the paper disappears from the list; importing the same paper again restores it. Archived papers are view-only.
- **Delete**: the paper, its parse results and the PDF stored in the library are deleted; BibTeX already written into LaTeX documents is not affected. Notes, annotations and Q&A are deleted too.

:::note Who can do what
- **Personal library**: only you, with full access.
- **Team library**: all project members can view (guests too); importing, editing, re-parsing, archiving and deleting need edit access.
- **My papers in project**: editing needs the "edit" share level or ownership, otherwise you get "The sharing permissions on this personal paper do not allow editing."; only the owner can archive or delete ("Only the owner can archive or delete personal papers."). Guests can't move papers.

See [Members, roles and invitations](/guide/members) for roles.
:::

## Costs

Importing, downloading PDFs, layout parsing, indexing, full-text search and BibTeX don't call a language model and don't use credits. Selection translation and Q&A in the reader do; see the Costs section of [Read a paper](/guide/paper-reader).

## Common problems

- **"Not recognized. Enter an arXiv ID (e.g. 1706.03762), a DOI (e.g. 10.1145/3065386), or a PDF link"** → The input looks like neither an arXiv ID, a DOI nor an `http(s)://` link. Check for stray characters, or paste the paper's arXiv or doi.org address.
- **"The uploaded file is not a PDF." / "Only PDF files can be uploaded"** → The file header isn't `%PDF-`. This often happens when a publisher's login page was saved as `.pdf`. Download the original again in your browser.
- **"PDF cannot exceed 100 MB."** → A single PDF is limited to 100 MB (`PAPER_PDF_MAX_BYTES`). Compress scanned PDFs before uploading.
- **"This PDF already belongs to "title"."** → The PDF you attached is the same file as another paper in the library. Open that one instead.
- **"This paper is being parsed. Try again after it finishes."** → You can't re-parse or replace the PDF while parsing. Wait for the progress bar to finish.
- **"The fields you edited were updated by another member. Review the latest content before saving."** → You and someone else edited the same field (title or tags). The dialog shows the latest server value; click **Load latest version** and edit again.
- **"This PDF has no extractable text (it may be a scan), so it cannot be parsed for now."** → Scanned PDFs have no text layer, so even the plain-text fallback finds nothing. Upload a version with a text layer.
- **"Personal papers must be published to a project before they can be cited."** → See the warning above; publish to a project first.
- **"Only the owner can add it to the team Library."** → Ask the owner to move it, or to share it with you.
