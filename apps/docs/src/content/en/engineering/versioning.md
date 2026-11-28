---
title: Change proposals and three-way merge
description: How the versions table is stored and how auto snapshots are throttled and deduplicated; how an agent's edits become a change proposal, how hunks are cut, how per-hunk decisions are three-way merged into the body and how conflicts are judged; and the limits of revert and GitHub PRs
group: Collaboration & Consistency
order: 440
updated: 2026-11-25
---

CRDT only guarantees that "everyone sees the same copy". It does not answer two questions: what did this section look like yesterday afternoon? Can a person look at what an agent changed before it goes into the body? The versioning module (`apps/server/src/modules/versioning/`) handles both:

- **Version history**: snapshots of documents (rich text, sheets, slides, LaTeX), Notebooks and project files, which can be compared and reverted.
- **Change proposals**: when an agent edits someone else's document or Notebook, by default it does not write the body directly. It writes to a draft, which is cut into individual changes; members **Accept** or **Reject** each one and then merge.

For how to use them, see [Change proposals, comments and version history](/guide/proposals). This page covers the implementation. The collaboration layer itself is in [Collaborative documents (CRDT)](/engineering/collab).

::diagram[proposal-merge]

## Data structures

All three tables are in `apps/server/src/db/schema/versioning.ts`:

| Table | Key columns | Notes |
| --- | --- | --- |
| `versions` | `target_kind` (document / notebook / file), `kind`, `state`, `blob`, `content`, `content_hash`, `size` | One row per version. Yjs objects store the full state (`Y.encodeStateAsUpdate`); files store raw bytes. `content` is the readable representation as JSON, so comparison and preview don't need to decode Yjs |
| `change_proposals` | `base_state`, `draft_state`, `hunks`, `status`, `merge_result` | One row per proposal: the body's state when it was proposed, the agent's finished draft, the hunks between the two and the decision on each |
| `versioning_settings` | `agent_direct_write`, `github_repo`, `github_branch`, `github_token` | One row per project; without a row the defaults apply: agents go through proposals and no repository is linked (`apps/server/src/modules/versioning/settings.ts`) |

`versions` has an index on `(project_id, target_kind, target_id, created_at)`, so listing newest-first goes straight through the index. The list endpoint fetches only metadata, without `state` / `blob` / `content` (`listVersions`, `apps/server/src/modules/versioning/service.ts`).

### Where versions come from

The `kind` field records the origin (`packages/shared/src/versioning.ts`):

| `kind` | UI label | When it is created |
| --- | --- | --- |
| `manual` | Manual save | A member clicks **Save version** and can write a note of up to 200 characters (`VersionCreateInput`) |
| `auto` | Auto snapshot | Triggered by edit events, throttled per object; see the next section |
| `pre_restore` / `restore` | Pre-revert backup / Revert | One version each before and after a revert |
| `pre_merge` / `merge` | Pre-merge backup / Merged proposal | One version each before and after merging a proposal |

### Readable representation

`content` is a `VersionContent`, and its comparison granularity depends on the object type (`ydocContent`, `apps/server/src/modules/versioning/content.ts`):

| Object | `format` | Comparison unit |
| --- | --- | --- |
| Rich text, slides | `text`, `unit: block`, Markdown | Paragraph (top-level block) |
| LaTeX | `text`, `unit: line`, latex | Line |
| Sheet | `sheet` | Each worksheet's non-empty cells (A1 → raw input, formulas keep their `=`) |
| Notebook | `notebook` | Cell (paired by cell id) |
| Text-like files | `text`, `unit: line` | Line; over 1 MB is not expanded for comparison (`MAX_TEXT_DIFF_BYTES`) |
| Other files | `binary` | Only size and MIME type are recorded |

File versions store at most 5 MB of raw bytes (`MAX_FILE_VERSION_BYTES`, same file). Larger files record metadata only; such versions cannot be reverted in the UI, and the endpoint returns "This version only recorded its size, not its content, so it cannot be reverted." (`restoreVersion`, `apps/server/src/modules/versioning/service.ts`).

When reading the "current content", if the object is being edited online, the latest Y.Doc in Hocuspocus memory is used; otherwise it is read from the database (`currentYState`, `apps/server/src/modules/versioning/content.ts`). Versions and proposals therefore always see the latest body, including input that has not yet been persisted.

## Auto snapshots

When the versioning module starts, it subscribes to the event bus (`startAutoSnapshots`, `apps/server/src/modules/versioning/service.ts`) and only cares about created / updated events for `document.*`, `notebook.*` and `file.*`:

```ts
onEvent(ev):
  key = kind:id
  if inflight.has(key): return            // the same object is being saved; drop this trigger
  autoSnapshot(key):
    if kind != 'file':
      last = time of the last auto snapshot, kept in memory
      if last exists and now - last < 5 minutes: return
      if last does not exist:              // the process just restarted
        latest = the object's newest version in the database
        if now - latest.createdAt < 5 minutes: record its time; return
    record now
    if the object is deleted or archived: return
    saveVersion(kind='auto', reuseIfSame=true)
```

Key points:

- **5-minute throttle** (`autoIntervalMs = 5 * 60_000`). An hour of continuous editing leaves about 12 auto versions, rather than one version per debounced save (the body debounces for 2 seconds and is persisted at least every 10 seconds during continuous editing, `apps/server/src/realtime/collab.ts`; see [Persistence](/engineering/collab#persistence)).
- **Throttle state survives restarts**: when the in-memory table is empty, the time of the newest version in the database is used as a fallback, so every deploy doesn't immediately add an extra version to every object being edited.
- **No save when the content is unchanged**: with `reuseIfSame`, the SHA-1 of the readable representation is compared (`hashOf`, `apps/server/src/modules/versioning/content.ts`); if it equals the newest version, that version is returned as is. Edits that only change formatting and leave the readable representation unchanged therefore don't create a new version.
- **Files are not throttled**: each write to a project file is complete new content, so every write is saved (still deduplicated by hash).

When two versions are saved in the same millisecond (pre-revert backup → revert), `createdAt` is forced forward by 1 millisecond so the list order matches creation order (`nextVersionTime`).

## Revert

Reverting never deletes a version; it "appends forward" (`restoreVersion`, `apps/server/src/modules/versioning/service.ts`):

:::steps
1. **Check**: refuse if the object is archived ("The document is archived. Restore it before reverting."); refuse if the target version has no stored content.
2. **Back up the current content**: save a `pre_restore` version with a note like "Revert to content before Nov 24 15:30 "Final draft before submission""; if identical to the newest version, reuse it.
3. **Write back**: replace the live object's content wholesale with the target version's Yjs state (`writeBackState` → `withLiveDocument`); online editors see it in real time. Files are simply overwritten on disk.
4. **Record the result**: save another version, `restore`.
:::

So a revert can itself be reverted: find that **Pre-revert backup** in the list and revert to it. The write-back is an ordinary CRDT transaction, so people who are typing don't get disconnected or lose characters; they just see the content replaced wholesale.

## Change proposals

### When a proposal is created

Every time an agent calls `edit_document` / `edit_notebook`, the write port wrapped by the versioning module first decides whether to turn it into a proposal (`shouldPropose`, `apps/server/src/modules/versioning/proposals.ts`). A proposal is used only when all of these hold:

| Condition | When not met |
| --- | --- |
| The writer is an agent | A member's own edits go straight into the body |
| The object is not a project file | Files are written directly |
| The type supports proposals: rich text, LaTeX, sheets, Notebooks | Slides are not supported and are written directly (`proposalFormat`, `apps/server/src/modules/versioning/merge.ts`) |
| The object was not created by this agent itself | A new document the agent drafted itself is written directly; it doesn't need to review its own draft |
| The project has not turned on **Let agents write directly** | If on, writes are direct; off by default (`agent_direct_write` defaults to `false`) |

Before deciding, document permissions are checked as the person the agent represents: without access it returns "The document does not exist, or you do not have access."; with only read or comment access it returns "You only have read or comment access and cannot edit this document." (`agentDocumentEdit`, `apps/server/src/modules/versioning/index.ts`). A proposal is also a write and cannot be used to bypass personal-space permissions. Claim checks run as usual too; see [Claims and conflict alerts](/engineering/claims).

### Stacking onto the same proposal

Multiple edits by the same agent thread to the same object stack onto the same open proposal instead of opening a new one each time (`proposeEdit`):

```ts
existing = newest proposal with status='open' and same project, same object, same author
   // same author: with a thread, by thread_id + author is an agent; without a thread, by agent id
baseState  = existing?.baseState ?? current body state   // base is fixed at the first proposal
draft      = Y.Doc(existing?.draftState ?? baseState)
draft.transact(() => this edit(draft))                   // if the edit throws, nothing is saved
hunks      = computeHunks(base, draft, existing?.hunks)  // keep decisions already made
explanation = old explanation + this explanation, truncated to 4000 characters
```

`base` is fixed at the moment of the first proposal; later edits only change the draft. The proposal therefore always means "relative to the body when the agent started editing, this is what it wants to change it to". Whatever others changed in the body in the meantime is handled by the three-way comparison at merge time.

The message the tool returns to the agent states clearly that the body has not changed: "This edit was saved as a new change proposal (…, N changes); the main text is unchanged … reading the document / notebook returns the current main text, without the changes in the proposal" (`proposalNotice`). This sentence matters: otherwise an agent that reads the body back and sees no change would assume the write failed and keep rewriting.

When a proposal is created or updated, a `proposal.created` / `proposal.updated` event is emitted whose payload carries the computed conflict list, so the notice bar at the top of the document ("N changes awaiting your decision") and the right panel refresh in real time.

### How hunks are cut

`computeHunks` (`apps/server/src/modules/versioning/proposals.ts`) cuts by object type:

| Type | Sequence | What one hunk is |
| --- | --- | --- |
| Rich text | Non-empty top-level blocks, each converted to a Markdown paragraph | Adjacent added/removed paragraphs merged into one hunk |
| LaTeX | Source split into lines on `\n` | Adjacent added/removed lines merged into one hunk |
| Sheet | Worksheets paired by name, compared cell by cell | One cell whose value differs |
| Notebook | Paired by cell id | One added / deleted / modified cell (a type change also counts as a modification) |

The text diff lives in `packages/shared/src/versioning.ts` and is shared by front end and back end (the server cuts hunks; the front end draws version comparisons):

```ts
diffSeq(a, b):
  strip the common prefix and common suffix
  if middle part (n+1)*(m+1) <= 4_000_000:  LCS dynamic programming (Uint32Array table)
  else:                                       degrade to "delete all + add all"
seqHunks(a, b):
  merge consecutive del/add into one hunk { old[], new[], at, atNew, before, after }
  before / after each carry 1 adjacent unchanged item of context
```

The LCS table limit of 4 million cells (`MAX_CELLS`) corresponds to a middle difference region of roughly 2000 paragraphs / lines on each side. Stripping the prefix and suffix first is the key: an agent usually changes only a few paragraphs, so the middle region left after stripping is small and almost never reaches the limit.

**A hunk id is a content hash.** id = FNV-1a 32-bit hash (`shortHash`) over `[before, old, new]` (for cells, `[sheet, ref, old, new]`); duplicates within the same proposal get `-1`, `-2` suffixes. When the agent keeps editing the same proposal, all hunks are recomputed: hunks whose content is unchanged keep their ids, so the **Accept / Reject** decisions members already made are preserved; hunks the agent changed get new ids and return to pending, to be looked at again.

### Deciding hunk by hunk

`PATCH P/proposals/:id/decisions`, with body `{ decisions: { hunkId: 'accepted' | 'rejected' | 'pending' } }`; only the ones passed are changed (`setDecisions`). Passing an id that doesn't exist returns "These changes do not exist: …. Please refresh and try again." — usually because the agent just edited the proposal again and the ids changed.

Decide, merge and close run serially for the same proposal: they queue in-process by proposal id (`withLock`, `apps/server/src/modules/versioning/proposals.ts`), so two people clicking merge at the same time don't merge twice. Acting again on a proposal that is already merged or closed returns "This proposal has already been merged or closed."

## Three-way merge

The three ways are: **base** (the body when the proposal was made), **draft** (the agent's draft) and **current** (the body as it is now). Hunks describe base → draft; merging "moves" the selected hunks onto current (`apps/server/src/modules/versioning/merge.ts`).

### Text: paragraphs and lines

First a `diffSeq` is run on base and current, giving a mapping `map[i]`: the index in current of base's paragraph i; paragraphs that someone edited or deleted are -1. Then each hunk is placed:

```ts
placeSeqHunk(h):
  if h.old is non-empty:                           // replace or delete
    if map[h.at .. h.at+len-1] exist contiguously in current:
        → replace current[first, first+len)
    elif h.old appears verbatim in current exactly once:
        → replace that occurrence                    // position moved but content unchanged
    elif h.new appears verbatim in current exactly once:
        → already (someone already changed it to the same thing by hand)
    else → conflict
  else:                                            // pure insertion
    insert after the position in current of base's preceding paragraph (h.at-1);
    if the preceding paragraph was edited, insert before the following one (h.at);
    if neither can be found → conflict
    if that position already holds h.new → already
two hunks landing on overlapping ranges of current → the later one is a conflict
```

What this rule means: **as long as the paragraphs the agent wants to change are still unchanged in the body, the hunk can be merged**; edits others made to other paragraphs don't matter. If someone edited the paragraphs the agent wants to change, it is a conflict and that hunk is left alone, rather than guessing at a merged result. For research manuscripts, it is better to have a person take a look than to silently merge a passage that neither side ever wrote.

Changes are applied from back to front by `start`, so earlier positions don't shift. LaTeX reassembles the whole document and writes it into `Y.Text` with "replace outside the common prefix and suffix", producing the smallest possible CRDT operation; rich text converts the `new` Markdown into ProseMirror nodes and inserts them into the `XmlFragment`, reusing the body's existing footnote definitions (`applyMerge`).

### Sheets and Notebooks

Cell-level judgment is more direct (`cellState`, `nbState`):

| Change | State of current | Result |
| --- | --- | --- |
| Cell old → new | Equals new | already |
| | Equals old | Merged |
| | Anything else | Conflict |
| Notebook add | No cell with that id | Inserted after `afterCellId` (at the end if not found) |
| | Exists with the same content | already; different content is a conflict |
| Notebook delete | No longer exists | already |
| | Content is still old | Deleted; otherwise a conflict |
| Notebook modify | Equals new / old / anything else | already / merged / conflict (a missing cell is also a conflict) |

Notebooks handle deletions and modifications first, then additions, which are inserted in draft order; if no cells remain after merging, one empty code cell is added. The sheet check migrates the old single-sheet structure in place, so the planning stage computes on a copy of current.

### Merge flow

`POST P/proposals/:id/merge`, body `{ acceptPending, skipConflicts }` (`mergeLocked`, `apps/server/src/modules/versioning/proposals.ts`):

:::steps
1. **Select hunks**: the accepted hunks; with `acceptPending=true`, pending ones as well (the UI's **Accept all and merge**). The rest are recorded as not applied.
2. **Dry run**: `planMerge` on a copy of current. If there are conflicts and skipping was not chosen, it returns 409 with "N changes conflict with someone else's edits in the main text. You can reject them, or skip conflicts and merge the rest." and **writes nothing**.
3. **Back up**: save a `pre_merge` version ("Before merging "…""; reused if the content is unchanged).
4. **Write**: run `applyMerge` in a single Yjs transaction inside `withLiveDocument`. Online editors see it in real time, and their simultaneous input is merged by the CRDT.
5. **Record the result**: save a `merge` version with the note "Merged "…": X accepted, Y not adopted"; the proposal becomes `merged`, and `merge_result` records three groups of ids: `applied / rejected / conflicted`.
:::

The body may have changed again between the dry run and the real write, so `applyMerge` places everything again; hunks that newly conflict at that point are skipped and recorded in `conflicted`, so the body is never corrupted. Merging into an archived document is refused ("The document is archived. Restore it before merging.").

If you don't want the proposal at all, use **Close proposal** (`POST …/close`): the status becomes `closed`, the body is unchanged, and the proposal remains viewable.

### What conflicts look like in the UI

When the proposal detail is opened, the server computes conflicts on the spot against the body's current content (`getProposal` → `toDto({ conflicts: true })`). Conflicting hunks are marked **Conflict**, and the top shows "Some changes conflict with the content". There are two ways to handle it: reject the conflicting hunks and then **Merge accepted**, or click **Skip conflicts and merge**. After merging you see "Merged N changes, skipped M due to conflicts".

## Permissions

Permissions for versions and proposals follow their object (`guardTarget`, `apps/server/src/modules/versioning/index.ts`):

| Action | Document | Notebook / file |
| --- | --- | --- |
| View the version list, version content, proposals | Document `view` permission | Project `view` |
| Save a version, revert, decide, merge, close a proposal | Document `edit` permission | Project `write` (not guests) |
| Change the **Versions & proposals** settings, test the repository connection | Project `manage` (owner / advisor, `apps/server/src/modules/auth/guard.ts`) | Same |

The project-level proposal list filters out proposals on personal-space documents the current user can't see (`visibleProposals`). For the role system, see [Roles and permissions](/engineering/permissions).

## GitHub: PRs only

A coding project can link a GitHub repository (`owner/name`), a target branch (default `main`) and an access token under **Settings → Versions & proposals → Code repository**. The token is write-only; the endpoint only returns whether it is set (`githubTokenSet`, `packages/shared/src/versioning.ts`). **Test connection** reports whether the repository is private, its default branch, and whether the token has write access (`testGithub`, `apps/server/src/modules/versioning/github.ts`).

Agents have two tools (`apps/server/src/agents/tools/github.ts`):

| Tool | What it does | Limits |
| --- | --- | --- |
| `github_read_file` | Reads a file or lists a directory, by default on the branch from settings | The returned body is truncated to 60000 characters; the API can't read files over 1 MB |
| `github_open_pr` | Commits a set of whole-file changes to a **new branch** and opens a PR against the target branch | At most 30 files per call, each ≤1 MB (`GITHUB_MAX_FILES`, `GITHUB_MAX_FILE_BYTES`) |

Opening a PR uses the Git Data API: get the target branch head → create a blob per file → build a new tree on the original tree → create a commit → create the branch ref → open the PR. If the branch name is taken, it retries with `-2`…`-6` suffixes and reports an error if that still fails (`openGithubPullRequest`). Each request times out after 20 seconds.

Deliberately not done: merging PRs, pushing to existing branches, line-level patches, syncing repository content into project files, running CI. Merging, review and conflict resolution all stay on GitHub, done by people — the same principle as "agents propose, people merge" for documents.

## FAQ

**The agent says it's done, but the body hasn't changed.** The edit is in a change proposal. The top of the document shows "N changes awaiting your decision"; click **View changes** to handle each one. To let agents write directly, the owner turns on **Let agents write directly** in **Settings → Versions & proposals**.

**Merging reports conflicts.** After the agent made its proposal, someone edited the paragraphs it wanted to change. Reject the conflicting hunks or use **Skip conflicts and merge**, then have the agent edit again based on the new body.

**A change I already accepted went back to pending.** The agent edited that hunk again in the same proposal; the hunk's content changed, so its id changed too and it needs confirming again. Hunks that weren't touched keep your decision.

**I want to undo a revert.** Find the **Pre-revert backup** just created in the list and revert to it.

**"This project is not linked to a GitHub repository yet".** The owner enters the repository and access token in **Settings → Versions & proposals**; if the token lacks write access, **Test connection** will warn that agents can't open PRs.
