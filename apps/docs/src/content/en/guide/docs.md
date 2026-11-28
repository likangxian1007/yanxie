---
title: Documents and live collaboration
description: The document list, templates and imports, archiving, and the detail page shared by all four document types — sync status, live members, claims, sharing and export
group: Materials & Writing
order: 200
updated: 2026-11-24
---

**Docs** is where a project keeps every collaborative document: weekly reports, reading notes, experiment logs, group meeting slides and LaTeX papers. Every document is live. Members and agents can open and edit the same document at the same time, and changes appear on everyone's screen right away.

Open it from **Docs** under **Resources** in the left sidebar. The address looks like `https://co.thinkloft.io/app/p/<project>/docs`.

## The four document types

You choose a type when you create a document. All four share the same list, sharing model and version history; each has its own editor:

| Type | Description in the list | Good for | Details |
| --- | --- | --- | --- |
| **Document** | Rich-text co-writing: weekly reports, reading notes, research plans | Paragraphs, headings, lists, images, math, inline comments | [Rich-text documents](/guide/rich-text) |
| **Sheet** | Experiment data and paper lists, with formulas | One row per run, paper tracking, formula-based statistics | [Sheets](/guide/sheets) |
| **Slides** | Group meetings and paper talks, one slide at a time | Group meetings, paper presentations, presenting | [Slides](/guide/slides) |
| **LaTeX paper** | Co-write LaTeX source with live preview of math and layout | Submissions and theses, with multi-file projects and PDF builds | [LaTeX papers](/guide/latex) |

For the AI writing tools inside the editors, see [Doc AI](/guide/doc-ai). For the change proposals agents create, plus comments and version history, see [Change proposals, comments and version history](/guide/proposals).

## The document list

![The document list: Team space / My space / Shared with me, filtered by type](shots/docs.webp)

### Three spaces

The tabs at the top of the list are:

- **Team space**: shared with the whole project. Every project member can see it; guests can only read.
- **My space**: visible only to you, for drafts you're not ready to show. Project owners and advisors can't see it either.
- **Shared with me**: documents from other people's personal spaces that were shared with you. If you click **Create** on this tab, the new document goes into **your own** personal space.

Personal documents carry a space badge next to the title. When you haven't shared one with anyone, the detail page shows **Only visible to you** next to the title.

### Search, filter and sort

- **Search documents**: matches the title and excerpt, case-insensitively. Every space-separated word must match, so `weekly ablation` keeps only documents containing both words.
- **Type filter**: **All**, then each type, each with a count.
- **Sort**: **Recently updated** or **Title**. Title sort follows Chinese collation and orders numbers by value ("Week 2" before "Week 10").
- **View**: **List** or **Grid**. Your choice is remembered in this browser.

All of these are kept in the address bar, so a filtered link opens the same view for whoever you send it to.

### List view and grid view

The **list view** is a tree: a document can sit under another one, and a parent shows an expand arrow with its child count. While you search, the whole tree is expanded so matching children are visible. Each row shows the type icon, the title ("Untitled" if it has none), an excerpt ("No content yet" if empty) and, on desktop, who changed it last and when.

The **grid view** shows flat cards with a colored band for the type and a content preview. It does not show the parent/child structure. Wider windows get more columns, up to four.

Pinned documents come first in both views. Pins are stored per project and per account, so they only affect your own list.

:::note There are no folders
The hierarchy comes from the parent you set with **Move to...**, not from separate folders. If a parent is archived, filtered out or not visible to you, its children appear at the top level instead of disappearing.
:::

### The per-document menu

Hovering a row shows **Preview** and **⋯ (More actions)**. You can also right-click the row, or focus it and press the Menu key or <kbd>Shift</kbd>+<kbd>F10</kbd>, to open the same menu (hold <kbd>Shift</kbd> while right-clicking to get the browser's own menu). The items are:

1. **Open**, **Open in new tab**, **Copy link**
2. **Submit this manuscript**: only when you can edit and the document isn't archived. It takes the document into the Journals and Conferences submission flow.
3. **Share & permissions...**
4. **Pinned** / **Unpin** (the pin toggle)
5. **Rename** (up to 120 characters, not empty), **Move to...**
6. **Archive**

In **Move to...** you pick a **Parent document**: either **Top level (not under any document)** or any document in the same space. The list leaves out the document itself and its descendants, so you can't create a loop. The parent must be in the same space: a team document can't go under a personal draft, and vice versa.

If copying a link fails, you'll see "Copy failed" with "The browser blocked clipboard access. Copy the link from the address bar instead."

## Creating documents and templates

Click **Create** at the top right. The menu lists the four types with their descriptions; below the separator is **New from template...**. When the project has no documents yet, the page shows "No documents yet" with **New from template**, **Upload files**, one create button per type, and four popular templates.

![The "Create" menu](shots/docs-new.webp)

The **New from template** dialog groups templates by type, each card with a preview. Clicking a card creates the document and opens it right away, ready for everyone to edit. There are 15 templates:

| Type | Templates |
| --- | --- |
| Document | Blank document, Weekly experiment report, Paper reading notes, Research proposal, Meeting notes |
| Sheet | Blank sheet, Experiment log, Paper tracker |
| Slides | Blank slides, Group meeting report, Paper presentation |
| LaTeX | Blank LaTeX, Academic paper (article), Chinese paper (ctexart, compiled with XeLaTeX) |

A blank template gives the document an "Untitled ..." title for its type; other templates use the template name as the title. The document is created in whichever space tab you are on.

Creating, uploading, renaming and archiving all need edit permission. Guests don't see these buttons.

## Uploading files (import)

You can import existing Word, Excel, PowerPoint, LaTeX or Markdown files as collaborative documents.

:::steps
1. **Open the upload dialog**: click **Upload files** at the top right of the list, or drag files onto the list page and drop them when you see "Drop to upload. Each file becomes a new document".
2. **Pick files**: drop files into the dialog or click **choose files**. You can pick several at once.
3. **Watch progress**: each file goes through **Queued** → **Parsing** → uploading images → **Saving**. Up to two files are processed at a time.
4. **Open the result**: a finished row shows which type it was imported as, with an **Open** link. If you uploaded a single file and it succeeded, you're taken straight to the new document.
:::

Supported formats and per-file size limits:

| File | Imported as | Limit |
| --- | --- | --- |
| `.docx` (Word document) | Document | 50 MB |
| `.xlsx` / `.xls` / `.csv` (Excel spreadsheet) | Sheet | 50 MB |
| `.pptx` (PowerPoint presentation) | Slides | 50 MB |
| `.zip` (LaTeX project archive) | LaTeX paper | 50 MB |
| `.tex` (LaTeX source) | LaTeX paper | 4 MB |
| `.md` / `.markdown` (Markdown) | Document | 8 MB |
| `.txt` (plain text) | Document | 8 MB |
| `.html` / `.htm` (web page) | Document | 8 MB |

Each file becomes one document, titled after the file name. Images in the file are uploaded to the project's files. If an import fails, the images uploaded for it are cleaned up, so no empty or half-built document is left behind.

**Imports run in the background.** Closing the dialog, or even moving to another page, doesn't stop them; click **Continue in background**. Reopening **Upload files** from the list shows the same queue.

:::warning Common errors
- "Legacy .doc files aren't supported. Save as .docx in Office first, then upload.": old formats such as `.doc` and `.ppt` must be re-saved in the new format.
- "File is too large (...)": the file is over the limit in the table above.
- "Too much content (...). A document can hold at most 16 MB; split it into several files to import.": the file itself is within the limit, but the converted content is larger than one document can hold. Split it up.
- "Couldn't parse the file. It may be corrupted or use an unsupported format.": retrying gives the same result. Try re-saving the file in its original app.
- Network and server errors are retried automatically a few times. If they still fail, the row shows **Retry**. Retrying never creates a duplicate document.
- If the import succeeds but some content couldn't be converted, you'll see "Imported, but some content couldn't be imported" followed by what was skipped.
:::

**Importing into a blank document.** When you open a document that is still blank, a banner above the body says "This document is empty. You can import an existing file". Click **Import from file**. Only files of the same type are accepted here (a sheet only takes Excel or CSV, for example). The import creates a new document in the same place and takes you there, and the blank original is deleted. If someone typed into the blank document during the import, it is kept instead, and you'll see "Someone had already added content to the original document, so it was kept."

## Archive and restore

Archive documents that are no longer active. Choose **Archive** from the list menu or the detail page's **⋯** menu. You'll see "Archived", with an **Undo** button for a few seconds.

- Archived documents don't appear in the list or in search. Their content is kept.
- **Archived** at the top right of the list opens the archive. Each row shows when it was archived; click **Restore** to bring it back. You can also choose **Restore document** from the **⋯** menu of an archived document.
- An archived document is read-only. The page shows "This document is archived and read-only. Restore it to keep editing." Agents can't change it either; they get "The document is archived. Restore it before editing."
- When a document is archived or restored, anyone who has it open reconnects once so their read/write permission is updated.

:::note About deleting
The Docs interface has no delete option. Archive documents you don't need; you can always get them back. The only time a document is deleted automatically is the blank-document import above, which replaces the blank original.
:::

## The document page

All four types share the same header and banners, with the type's own editor below.

### Header

From left to right:

- **All documents**: back to the list.
- **Sync status**: see the next section.
- **Title**: click to edit. Press <kbd>Enter</kbd> or click elsewhere to save, <kbd>Esc</kbd> to discard. An empty title is saved as "Untitled document". If saving fails, you'll see "Title wasn't saved. Try again."
- **Online members**: stacked avatars, up to 3 shown. Hover to see what each person is doing ("Editing", "Viewing", "In cell B3" and so on). Agents appear here too. Several tabs from the same person count once.
- **Outline toggle** (wide screens only; sheets have no outline), **Version history**, **Share** and **⋯**.

The **⋯** menu has: **Submit this manuscript**, the material actions for team documents (**Analyze this source**, **Discuss with team**, **Use in meeting draft**), **Export Markdown** (or **Download .tex source** for LaTeX), **Copy link**, and **Archive** / **Restore document**.

**Automatic title.** If a rich-text document has no title yet (empty or "Untitled document"), the title follows the first level-1 heading in the body and saves automatically 1.5 seconds after you stop typing. Once you set a title by hand, it stops following.

### Sync status

The small indicator left of the title tells you honestly whether your edits have reached the server:

| Shows | Meaning |
| --- | --- |
| Connecting | Just opened; not yet synced with the collaboration service |
| Synced | Every edit has been confirmed by the server, everyone can see it, and it's saved |
| Unsynced changes | Still connected, but an edit hasn't been confirmed for more than 1.5 seconds. It is already stored on this device |
| Offline / Offline · Unsynced changes | The browser lost its network connection; it reconnects as soon as you're back online |
| Reconnecting / Reconnecting · Unsynced changes | The connection to the server dropped and is being re-established |

The status switches to **Offline** as soon as the network drops, without waiting for a connection timeout. If the connection looks alive but an edit goes unconfirmed for 6 seconds, the page drops the connection and reconnects.

**Offline cache.** Every edit is written immediately to the browser's local storage (IndexedDB). You can keep editing while offline. After a refresh or closing the page your edits are still there; next time the document opens from the local copy first, then resends and merges with everyone else's changes once connected. A document you've opened before in this browser can also be opened and edited while offline. The local cache is kept per account and per document, so someone else signing in on the same computer can't see your cache.

:::warning Check before you close the page
If some edits haven't been confirmed by the server, the browser asks for confirmation when you close or refresh. The edits are stored on your device, but others can't see them yet. Wait for **Synced** before leaving.
:::

If the page says "Couldn't connect to this document", you may not have access (sharing was turned off or reset), or your session has expired. Refresh and try again. When you lose access, the local cache of that document is deleted. If only your session expired, the cache is kept, and edits you made offline can still be sent after you sign in again.

### Claims and "is editing" notices

Before an agent edits a document, it **claims** the whole document or a section (see [Claims and conflict warnings](/engineering/claims)). While a claim is active, a purple notice appears below the header:

- "Alice's agent is editing: "2 Method"", followed by what it intends to do. **Jump to this section** scrolls to the matching heading in the outline.
- While an agent is actually writing, there's also a line saying "<agent> is editing this document".

Up to 3 claims are shown at once; click "N more claims" to expand the rest.

These notices don't lock the editor. You can still edit the same section, and all edits merge. They are there so people avoid editing the same passage at the same time.

### Several people and agents editing at once

Every document merges in real time with Yjs:

- When several people type at once, every edit is kept. Nothing overwrites anything else, and there is no "save conflict" dialog.
- In rich text and LaTeX you see other people's colored cursors with their names; in sheets you see which cell others have selected; in slides you see which slide they're on.
- By default agents don't edit the body directly. They create a **change proposal**: below the header you'll see "N changes awaiting your decision" and **View changes**, and a member decides change by change what to merge. See [Change proposals, comments and version history](/guide/proposals).
- While you edit, a version is saved automatically every few minutes, so any mistake can be reverted.

::diagram[crdt]

For how merging and server-side permission checks work, see [Live collaboration internals](/engineering/collab).

### Sharing and permissions

Click **Share** in the header (or **Share & permissions...** in the list menu) to open the share panel:

- **Team space documents**: every project member can access them (guests read-only), so there's nothing to share. The panel shows the page address. The creator, the project owner or an advisor can **Move to my Personal space**, after which only that person can see it.
- **Documents in your personal space**: invite project members, or enter a Thinkloft account email to invite someone outside the project, and give each person **Can view**, **Can comment** or **Can edit**. You can also turn on **Link sharing**: "Project members with the link can access" or "Anyone signed in to Thinkloft with the link can access, including people outside the project". **Reset link** invalidates the old link immediately. **Move to Team space** makes it visible to all project members and clears individual invites and links.
- **Documents someone shared with you**: the panel shows your permission. Ask the owner if you need more.

Your permission decides what you can do on the page. Can view lets you read; Can comment adds comments in rich text; Can edit is needed to change the body, save versions, handle change proposals and archive. Moving a document between spaces moves its children with it.

## Export

**Export Markdown** in the **⋯** menu downloads the current content as a `.md` file; for LaTeX papers it's **Download .tex source**. Fuller exports (Word, Excel, PowerPoint, PDF and so on) live in each editor; see [Rich-text documents](/guide/rich-text), [Sheets](/guide/sheets), [Slides](/guide/slides) and [LaTeX papers](/guide/latex).

## FAQ

**I can't find a child document in the list.** Check the search box and type filter; the tree expands fully while you search. If its parent was archived, the child shows at the top level.

**The document keeps showing a placeholder with "Can't reach the collaboration service. Retrying..."** Check your network. While offline, only documents you've opened before in this browser can be shown.

**The page says "This document doesn't exist, or you don't have access".** It may have been deleted, or the owner turned off sharing. Check the document list or ask the owner.

**I can see the document but can't edit it.** You may be a guest, have only Can view / Can comment permission, or the document may be archived.
