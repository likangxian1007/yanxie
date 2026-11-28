---
title: Collaborative documents (CRDT)
description: How the bodies of documents, sheets, slides, LaTeX and Notebooks are merged lock-free with Yjs, how they are persisted, how agents write into the same document, and optimistic concurrency for structured objects
group: Collaboration & Consistency
order: 410
updated: 2026-11-25
---

All "body" content in Thinkloft (rich-text documents, sheets, slides, LaTeX papers, Notebooks, plus paper notes, annotations and Q&A records) is a Yjs document, synchronized over the `/collab/:documentId` channel using the Hocuspocus protocol. When several people and agents edit the same passage at once, nothing is locked; CRDT merges the edits automatically, and everyone's cursor is visible to everyone else. Structured objects such as memory and group meeting reports are not suited to character-level merging and use versioned optimistic concurrency instead; see [Optimistic concurrency](#optimistic-concurrency) at the end of this page.

::diagram[crdt]

## Why CRDT

There are a few options:

| Approach | Problem |
| --- | --- |
| Lock the whole document | One person opening it blocks everyone else; especially unacceptable while an agent is writing for a long time |
| Last writer wins | Concurrent edits overwrite each other and characters are lost |
| Operational transformation (OT) | Needs a central transformation server and a strict operation order; offline editing is hard |
| **CRDT (Yjs)** | Updates received in any order converge to the same result; offline changes merge directly once back online |

Thinkloft chose Yjs, with Hocuspocus on the server (sync, awareness, persistence hooks) and the ready-made Tiptap / y-prosemirror (rich text) and y-codemirror (LaTeX) bindings on the frontend. The cost is that document state is binary and carries history metadata, so it is larger than plain text; search and agent reading therefore use a separately stored plain-text snapshot (see [Persistence](#persistence)).

Intent-level coordination such as "who is editing which section" is not CRDT's job; it is handled by the agent claims mechanism, see [Claims](/engineering/claims).

## Which objects go through /collab

`/collab` itself knows nothing about business tables. At startup each module registers its own read/write implementation with `setCollabStorage`, dispatched by the prefix of the document id (`apps/server/src/realtime/collab.ts`):

| id prefix | Object | Registered in |
| --- | --- | --- |
| `doc` (default) | Documents: rich text, sheets, slides, LaTeX | `apps/server/src/modules/documents/index.ts` |
| `nb` | Notebook | `apps/server/src/modules/notebooks/index.ts` |
| `lnt` | Paper notes | `apps/server/src/modules/library/notes.ts` |
| `lan` | Paper annotations (comment type) | `apps/server/src/modules/library/annotations.ts` |
| `lqt` | Literature Q&A records | `apps/server/src/modules/library/qa-records.ts` |

Each implementation provides `load` (reads the state and the owning project), `role` (the member's role), an optional `access` (resource-level sharing permission), an optional `validateUpdate` (validation before a write) and `persist` (writes to the database and emits events).

## Structure inside the Y.Doc

The root fields of the four document types are in `YDOC_FIELD` in `packages/shared/src/entities-collab.ts`, shared by frontend and backend:

| Type | Root fields | Notes |
| --- | --- | --- |
| Rich text | `Y.XmlFragment default` | The default field of Tiptap Collaboration |
| LaTeX | `Y.Text source` | Source of the main file `main.tex` |
| Slides | `Y.Array slides` + `Y.Map slidesMeta` | One `Y.Map` per slide; v2 orders slides with a fractional index key `order` |
| Sheets | `sheetOrder`, `sheetInfo`, `cellStyles` and `sheet:<id>:<part>` for each sheet | v2 multi-sheet structure |

Two parts of the structure are designed specifically for concurrency:

- **Sheets use root-level shared types throughout**. In Yjs, two clients concurrently creating a root type with the same name end up with one merged type, whereas concurrent writes to the same key in a `Y.Map` keep only one. The first sheet and migrated sheets use deterministic ids (`s1`, with row and column ids `r0…`/`c0…`), so concurrent creation merges naturally. Row and column id sequences are deduplicated on read (`packages/shared/src/entities-collab.ts`). The old single-sheet structure is migrated lazily when the server loads it (the `prepare` hook, `apps/server/src/modules/documents/index.ts`).
- **Slide order uses fractional indexing**. Inserting a slide only requires generating a new key between the keys of its two neighbors, without touching other slides, so two people inserting slides at the same time do not scramble each other's order.

Sheets are limited to 100000 rows and 1000 columns (`SHEET_LIMITS`, `packages/shared/src/entities-collab.ts`).

## Handshake and permissions

The handshake for `/collab/:documentId` (`apps/server/src/realtime/collab.ts`):

:::steps
1. **Origin check**: the same `isAllowedOrigin` as `/ws`; on failure the connection closes with `4403`.
2. **Identity**: an API token or the session cookie; the anonymous visitor used for local debugging is not accepted here. Without an identity it closes with `4401`.
3. **Find the document**: the matching module's `load` is called based on the prefix. If the document does not exist, its project is archived, the token's project scope does not include it, or there is no access, it closes with `4404` in every case, without distinguishing the reason.
4. **Decide read/write**: when there is a resource-level permission (personal space and sharing), it is used: `edit` / `manage` can write, `view` / `comment` are read-only. Otherwise the project role decides, and guests are read-only. The connection is also read-only when the document is archived or the token lacks `write` permission.
5. **Hand over to Hocuspocus**: messages arriving during authentication are queued and processed in order once the connection is set up. A connection can only open the one document validated during the handshake.
:::

The handshake is only the first gate. Before each subsequent message is processed, `beforeHandleMessage` checks the resource-level permission again: if it has become `none`, the connection is dropped immediately with `4404`; if it has been lowered to read-only, the connection becomes read-only. Updates from writable connections also go through the module's `validateUpdate`; for example, paper notes and annotations apply the update to a trial copy and reject it if the body exceeds 100000 characters (`apps/server/src/modules/library/notes.ts`, `annotations.ts`).

### Disconnecting on permission changes

The collaboration service subscribes to the event bus (`apps/server/src/realtime/collab.ts`):

| Event | What is disconnected |
| --- | --- |
| `member.removed`, `member.updated` | All of that user's collaboration connections in this project |
| `project.updated` with `archivedAt` | All collaboration connections of the project |
| `share.updated`, document or paper deleted / archived | Related connections that are mid-handshake |

Disconnection uses `4205 Reset Connection`. The client reconnects automatically and is re-authenticated against the new state: a removed member gets `4404`, and someone lowered to guest gets a read-only connection. When a document is deleted, archived or restored, the documents module calls `closeDocumentConnections` to disconnect every connection to that document.

## Persistence

| Step | How | Source |
| --- | --- | --- |
| Load | `onLoadDocument` reads `documents.ydoc_state` (bytea, the result of `Y.encodeStateAsUpdate`) and calls `applyUpdate` | `apps/server/src/realtime/collab.ts`, `apps/server/src/db/schema/collab.ts` |
| When to write back | Hocuspocus debounces for 2 seconds; during continuous editing it writes at least once every 10 seconds | `debounce: 2000`, `maxDebounce: 10_000`, `apps/server/src/realtime/collab.ts` |
| Deduplication | A SHA-1 of the whole state is taken; if it matches the last persisted hash, the write is skipped | `hashState`, same as above |
| What is written | In one transaction, updates `ydoc_state`, `content_text` (a plain-text snapshot converted to Markdown) and `updated_by`, and records a `document.updated` event | `persistDocument`, `apps/server/src/modules/documents/service.ts` |
| Shutdown | Closes all connections, flushes pending documents immediately, and waits up to 100 × 20 ms for documents to unload | `apps/server/src/realtime/collab.ts` |

`content_text` is used by search and by the agent's `read_document`. When nobody is online, reading a document parses `ydoc_state` directly; when someone is online, the latest in-memory Y.Doc is used (`currentYDoc`, `apps/server/src/modules/documents/service.ts`).

The payload of `document.updated` is document metadata without the body, so body changes do not bloat the events table; the body itself is synced only through `/collab`. This event triggers the versioning module's automatic snapshots; see [Relationship to version history](#relationship-to-version-history).

## Server-side writes to the same document

Agent tools, REST structured edits, version rollback and proposal merging never modify `ydoc_state` in the database directly. They modify **the live Y.Doc**. The flow of `withLiveDocument` (`apps/server/src/realtime/collab.ts`):

```ts
withLiveDocument(docId, actor, fn):
  conn = hocuspocus.openDirectConnection(docId)   // loaded from the database temporarily if nobody has it open
  if actor is an agent: show it in awareness (avatar)
  before = the server client's current clock
  conn.transact(doc => fn(doc))                   // one Yjs transaction
  if actor is an agent: place its cursor at the last position written this time
  persist(doc); remember this hash                // persisted immediately, without waiting for the debounce
  conn.disconnect()
```

Because the write happens on the same document Hocuspocus manages, it is just an ordinary Yjs update: online editors see it in real time, it merges naturally with their concurrent input, and "a server write overwrote what I just typed" cannot happen.

Notebook execution needs to write output continuously, so it uses the long-held variant `openLiveDocument`: individual `transact` calls are not persisted, and the caller decides when to persist. The kernel batches output, writing one transaction every 50 ms, and persists at most once every 5 seconds between cells (`apps/server/src/modules/notebooks/kernel/manager.ts`).

## How agents write documents

Agents submit structured edits with the `edit_document` tool (`apps/server/src/agents/tools/collab.ts`); the set of operations is defined by `DocumentEdit` (`packages/shared/src/api-collab.ts`):

| `op` | Applies to | Effect | Limit |
| --- | --- | --- | --- |
| `append` | Rich text, LaTeX | Append at the end | 200000 characters |
| `insert_after_heading` | Rich text | Insert at the end of the section under a heading | 200000 characters |
| `replace_section` | Rich text | Replace the body under a heading, keeping the heading line | 200000 characters |
| `replace_text` | Rich text, LaTeX | Replace the first (or the `occurrence`-th, or every) exact match | — |
| `replace_all` | Rich text, LaTeX | Replace everything | 500000 characters |
| `set_cells` | Sheets | Write cells in A1 notation; values starting with `=` are formulas | 5000 cells |
| `append_slides` / `replace_slides` | Slides | Append slides or replace them all | 60 slides |

Headings are matched exactly against the text in the `read_document` outline. A write passes four gates:

:::steps
1. **Permission**: resource permission is checked for the person the agent acts for (personal session) or the team (coordinator, team thread); it is rejected with only view or comment permission (`apps/server/src/modules/documents/index.ts`).
2. **Duplicate heading check**: a write that would leave duplicate headings in the document is rejected, with a hint to use `replace_section` instead.
3. **Write guard**: editing a section requires holding a claim that covers that section, and editing the whole document requires claiming the whole document; it is rejected when someone else holds an exclusive claim. See [Claims](/engineering/claims).
4. **Proposal or direct write**: the versioning module wraps the write port. When the agent is editing a document it did not create itself, the project has not turned on **Let agents write directly**, and the type supports proposals (slides do not), the edit does not go into the body; it is saved as a change proposal for members to review change by change. Otherwise it is written straight into the live document through `withLiveDocument` (`apps/server/src/modules/versioning/proposals.ts`, `index.ts`). Direct writes are off by default for projects (`apps/server/src/modules/versioning/settings.ts`).
:::

The tool returns an excerpt of about 1500 characters around the change plus the latest outline, so the agent can cite headings directly next time (`EDIT_EXCERPT_CHARS`, `apps/server/src/agents/tools/collab.ts`). Newly added `@member` mentions in the body send that person a notification, up to 20 people at a time (`apps/server/src/modules/documents/service.ts`). The Notebook tool `edit_notebook` follows the same "proposal or direct write" branch (`apps/server/src/agents/tools/notebooks.ts`).

## Cursors and presence

Awareness is Yjs's built-in, non-persisted presence channel, synced along with `/collab`. Conventions (`apps/web/src/features/docs/collab/useCollabDoc.ts`):

```ts
awareness.user = { id, name, color: '#rrggbb', colorIndex, kind: 'user' | 'agent' }
awareness.cursor / selection   // written by y-prosemirror, y-codemirror
awareness.cell = 'r:c'         // current cell in a sheet
awareness.slide = slideId      // current slide
```

The color must be hexadecimal because third-party cursor bindings only accept `#rrggbb`; the interface then picks from the theme palette by `colorIndex`. The same person with several tabs open is shown only once.

An agent has no browser, so its "cursor" is written by the server on its behalf (`showAgentPresence`, `apps/server/src/realtime/collab.ts`):

- Before writing, it appears in awareness under a name like "Zhang San's agent" (the agent's own name if the member it acts for cannot be found), with color `#7c5cfa` and `kind: 'agent'`; the frontend renders it with the agent gradient.
- After writing, the cursor is placed **after the last character inserted by this transaction that has not been deleted**: it searches the server client's structs backwards for items with a clock later than before the write, preferring text and then block elements, and converts the result to a `Y.RelativePosition` (`lastInsertCursor`).
- It disappears automatically 6 seconds after the last write (`AGENT_PRESENCE_MS = 6000`).

So people online can see where the agent is writing. Since changes go through change proposals by default, most agent edits do not appear directly in the body; in that case people see a proposal notification rather than a cursor.

## In the browser: offline and sync status

On the client, `useCollabDoc` manages one `HocuspocusProvider` connection (`apps/web/src/features/docs/collab/useCollabDoc.ts`), authenticated with the same-origin cookie.

**Local cache.** Every local change is written to IndexedDB (y-indexeddb) immediately, in a database named per user and document: `srh-doc:<userId>:<docId>` (`apps/web/src/features/docs/collab/localCache.ts`). Changes made while offline survive a refresh or closing the page; the next time the document opens it loads from the local copy first, and once connected to the server Yjs resends and merges automatically. When opened offline with content in the cache, it can still be edited.

**Sync badge.** Watching the WebSocket state alone is not enough: after the network drops, it takes tens of seconds for the connection to be judged as closed. So the client also watches the browser's online/offline state, the provider's state and "the number of changes not yet acknowledged by the server" (`apps/web/src/features/docs/collab/syncState.ts`):

| Badge text | Condition |
| --- | --- |
| Connecting | Has not yet fully synced with the server |
| Synced | All changes have been acknowledged by the server |
| Unsynced changes | Connected, but the oldest change has gone unacknowledged for more than 1.5 seconds (`UNSYNCED_HINT_MS`) |
| Offline | The browser is offline |
| Reconnecting | Was connected, now disconnected |

If it is connected but receives no acknowledgement for 6 seconds (`STALE_CONNECTION_MS`), the client decides the connection is dead and disconnects and reconnects itself, instead of waiting for Hocuspocus to notice. Leaving the page with unacknowledged changes shows a confirmation.

**Rejection.** Handshake rejection close codes `4401`, `4403` and `4404` leave the client in a rejected state with no more automatic reconnects. `4403` / `4404` also delete this document's local cache; `4401` (session expired) keeps it, so changes made while offline can still be resent after the same person signs in again.

## Anchors for inline comments

Inline comments in rich text are stored in the `document_comments` table, not in the document content. The anchor is a pair of `Y.RelativePosition`s (JSON) for the two ends, with a separate copy of the quoted text (`apps/server/src/db/schema/collab.ts`). After concurrent edits each client recomputes the comment's position from the Yjs structure, so if someone inserts a paragraph before the comment, it still sticks to the original text.

## Relationship to version history

CRDT only guarantees "consistent after merging"; it does not answer "what did this section look like yesterday afternoon?". That is the job of the versioning module (`apps/server/src/modules/versioning/`):

- **Automatic snapshots**: it listens to events such as `document.updated` and `notebook.updated`; two automatic snapshots of the same object are at least 5 minutes apart, and if the content has not changed the previous version is reused (`apps/server/src/modules/versioning/service.ts`).
- **Rollback**: it first saves a "before rollback" version, then uses `withLiveDocument` to write the target version's content back into the live document as a whole; online editors see it in real time.
- **Merging a change proposal**: it first checks for conflicts with other people's changes in the body; if there are conflicts and skipping was not chosen, nothing is written. Otherwise it saves a "before merge" version and merges the accepted hunks in one Yjs transaction.

The per-change review and three-way merge algorithms are in [Version management](/engineering/versioning). The documents module also has an older set of `P/docs/:docId/versions` endpoints (the `document_versions` table); the version history in the current interface uses the versioning module's `P/versions`.

## Optimistic concurrency

**Structured objects** such as memory files, group meeting reports, research space entries, paper note titles and annotation deletion do not go through CRDT: their fields are replaced as a whole, character-level merging makes no sense for them, and they often carry business rules (for example, one file per topic for memory files). Each such row carries an integer `version`, and when writing, the client sends the version it read as `baseVersion`.

### Server side

The shared check is `assertVersion` (`apps/server/src/modules/collab-common/index.ts`):

```ts
if (current.version !== baseVersion)
  throw ApiError('version_conflict', '内容已被他人修改，已为你载入最新版本', { current: dto })
```

(The message reads: "The content has been changed by someone else; the latest version has been loaded for you.")

The error code `version_conflict` maps to HTTP 409 (`packages/shared/src/errors.ts`), and the response's `details.current` is the server's latest object, so the client can merge without another query.

Comparing in the application layer alone is not enough, since two requests may pass the check at the same time. So the actual write is an atomic update conditioned on the version:

```sql
UPDATE memory_files SET content = $c, version = $base + 1, ...
 WHERE project_id = $p AND path = $path AND version = $base
RETURNING *;
-- no row returned: read the current row again and throw 409 with it attached
```

This is how memory files are written (`apps/server/src/modules/memory/service.ts`): `baseVersion = 0` means create, and it likewise returns 409 if the file already exists; deletion also carries `baseVersion`. Group meeting reports use the same compare-and-swap (`WHERE version = row.version`), so only one of two concurrent PATCHes takes effect; for compatibility with old calls that do not send `baseVersion`, that case retries once against the latest version (`apps/server/src/modules/reports/service.ts`). Research space and library entries each implement the same pattern (`apps/server/src/modules/research/`, `apps/server/src/modules/library/`).

After a successful write, the event is recorded in the same transaction as usual, for example `memory.updated`, and other people's pages receive the latest object over `/ws`.

### When an agent hits a conflict

The agent's `memory_write` tool requires `base_version` (0 for a new file). On conflict the tool does not throw; it returns `ok: false` with the latest version number and latest content, prompting the agent to merge and rewrite with the new version number (`apps/server/src/agents/tools/project.ts`). This way an agent never blindly overwrites memory a member has just edited.

### Field-level merging in the browser

The group meeting report editor uses `FieldSync` (`apps/web/src/features/collab-kit/conflict/field-sync.ts`) to turn a 409 into a per-field three-way comparison:

:::steps
1. **Record the baseline**: when a field is first edited, the server's value at that moment, `base`, and its version, `baseVersion`, are recorded. Other people's real-time updates only go into the cache and do not overwrite the field being edited; the interface notes that someone just updated it.
2. **Debounced save**: by default a PATCH is sent 800 ms after typing stops, containing only the changed fields, with `baseVersion` set to the earliest baseline among those fields, so any change by someone in between guarantees a 409.
3. **Three-way decision**: after a 409 each field is compared with `details.current`: if the other side did not touch the field (it equals `base`), the baseline is swapped and the request resent automatically; if the other side made the same change as me, it counts as saved; otherwise it becomes a conflict and the user chooses **Keep mine / Use theirs / Merge manually**.
4. **Fallback**: the baseline is swapped automatically at most 3 times; if it still conflicts, it stops with the message "Someone else keeps editing this record. Please try saving again later." During a conflict your own input is always kept and never silently discarded.
:::

When editing project memory in settings, a 409 likewise takes `details.current` so the user can re-edit on top of the latest version (`apps/web/src/features/settings/lib.ts`).

## FAQ

**The badge keeps showing "Unsynced changes".** The changes are already stored in the local IndexedDB but have not been acknowledged by the server yet. The client reconnects automatically if it gets no acknowledgement for 6 seconds; before closing the page, wait for it to turn into "Synced", otherwise others won't see these changes for now (they are resent the next time you open the document in the same browser).

**Opening a document says it cannot be accessed, or the editor becomes read-only.** When you are removed from the project, sharing permission is revoked, or the document or project is archived, the server disconnects actively, and after reconnecting you get read-only or `4404` according to the new permissions. The guest role and read-only API tokens are always read-only.

**The agent says it's done, but the body hasn't changed.** By default the agent's edits are saved as a change proposal and enter the body only after you accept them change by change in the proposal. Under **How agents make edits** in project settings you can turn on **Let agents write directly**; once on, edits take effect immediately and versions are still saved automatically.

**Saving says the content has been changed by someone else.** This is the 409 from optimistic concurrency: the page has already loaded the latest version, fields the other person didn't touch are resent automatically, and for fields that truly conflict you choose which version to keep.
