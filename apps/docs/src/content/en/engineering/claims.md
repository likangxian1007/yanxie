---
title: Claims and conflict warnings
description: An agent claims a resource before touching it. The claim data structure, the overlap algorithm, atomic writes, TTL with renewal and release, who conflict warnings are pushed to, and why people are never blocked by claims
group: Collaboration & Consistency
order: 420
updated: 2026-11-25
---

Collaborative documents use CRDT to guarantee that "typing at the same time never loses characters", but CRDT does not handle conflicts at the level of intent, such as two agents rewriting the same section at the same time: no text is lost after the merge, yet the result may be two contradictory drafts stitched together. Claims address exactly this layer. Before changing a shared resource, an agent registers "what I am going to change and why". When that scope overlaps someone else's registration, the later one is rejected, and both sides plus the relevant members receive a conflict warning. The conflict becomes visible before it happens, instead of being discovered afterwards in the body.

::diagram[claim-conflict]

This page covers claims themselves: the data structure, the decision algorithm, the lifecycle and who warnings are pushed to. How agent writes are forced to check claims (the write guard) is in [Tools and permissions](/engineering/tools#write-guard); merging of the body is in [Collaborative documents (CRDT)](/engineering/collab); how events reach the browser is in [Event bus and real-time push](/engineering/realtime).

## The rules in brief

- Claims constrain agents only. Members editing in the interface are never checked against claims; the interface only shows hints.
- Two **valid** claims conflict only when they **overlap** on a resource **and at least one of them is exclusive** (`exclusive`); two shared (`shared`) claims can coexist.
- Claims by the same holder, or within the same thread, never conflict with each other.
- Claims have a time limit, 30 minutes by default; all of them are released automatically when an agent's turn ends.

## Data structure

Claims live in the `work_claims` table (`apps/server/src/db/schema/agents.ts`), one row per claim:

| Column | Meaning |
| --- | --- |
| `id` | `claim_…` |
| `project_id` | The owning project; cascade-deleted when the project is deleted |
| `thread_id` | The thread the claim was made in (empty for the coordinator, which has no thread) |
| `holder` | The holder `ActorRef`: `{kind:'agent', id: session id, name:'研协'}`, or a member who claimed through REST, `{kind:'user', …}` |
| `on_behalf_of_user_id` | Which member it acts for: for an agent claim, the session's `working_for_user_id`; for a REST claim, the caller themselves |
| `resource_kind` / `resource_ref` | The claimed object; see the table below |
| `mode` | `exclusive` (default) or `shared` |
| `intent` | A one-sentence intent, for example "fill in the experimental setup in section 3", for people and other agents to read |
| `status` | `active` / `released` / `expired` |
| `expires_at` | Expiry time |

The index `claims_active_idx(project_id, status, resource_kind)` supports the most common query, "all valid claims in this project".

### Resource kinds and the `resource_ref` format

| `resource_kind` | `resource_ref` | Comparison |
| --- | --- | --- |
| `document` | `doc_xxx` | Equal after trimming leading and trailing whitespace |
| `doc_section` | `doc_xxx#<heading text>`, using the heading text exactly as it appears in the `read_document` outline | Both the document id and the heading are equal |
| `file` | A path or glob in the project's shared folder, such as `data/raw/**` | Glob intersection after normalization; see below |
| `research` | A research space id; `new` when creating a research space | Equal |
| `topic` | A free-text topic, such as `baseline-复现` | Equal after removing whitespace, case-insensitive |

The enum still contains two values, `experiment` and `card` (`packages/shared/src/enums.ts`), left over from the retired experiment records and board. `createClaim` returns `validation_failed` for them immediately (`apps/server/src/modules/claims/service.ts`), and the agent tool schema excludes them too.

### Input limits

| Field | Limit | Source |
| --- | --- | --- |
| `resource_ref` | 1–500 characters | `packages/shared/src/api.ts` |
| `intent` | At most 300 characters; the agent's `claim` tool requires at least 1 | `packages/shared/src/api.ts`, `apps/server/src/agents/tools/project.ts` |
| `ttl_sec` | 60–86400 seconds, default 1800 | `packages/shared/src/api.ts`, `apps/server/src/modules/claims/service.ts` |
| Resources checked by one `check_conflicts` call | 1–20 | `apps/server/src/agents/tools/project.ts` |

## Who can claim and who can release

| Entry point | Who | Notes |
| --- | --- | --- |
| Agent tools `claim`, `renew_claim`, `release_claim` | Thread agents, personal agents | The coordinator does not have these three tools; it does not change anything directly |
| Agent tools `list_claims`, `check_conflicts` | All three roles | Read-only |
| `GET /projects/:id/claims` | All members (including guests) | Can be filtered by `status`, `resourceKind`, `resourceRef`, `threadId` |
| `POST /projects/:id/claims` | Members with edit rights (owner, advisor, member) | A conflict returns `409 claim_conflict` |
| `POST …/claims/:claimId/renew`, `DELETE …/claims/:claimId` | The holder, the member acted for, or an owner / advisor | Anyone else gets 403 "只有认领者本人或项目管理者可以操作这条认领" (only the claimant or a project manager can act on this claim) |

The routes are in `apps/server/src/modules/claims/index.ts`. The web interface only reads claims and never creates them: members do not need to claim in the interface, and the REST create endpoint is mainly for external callers such as API tokens.

When `resourceRef` is given, the list endpoint returns claims that **overlap** that resource, not just the ones that match it literally. So "is anyone editing this section right now?" can be answered in one call, and claims on the parent document are returned as well.

## Overlap detection

The decision is made by pure functions, all in `apps/server/src/modules/claims/service.ts`. They do not query the database, which makes them easy to unit test.

### Normalizing file paths and globs

```ts
normalizeClaimPath(p):
  backslashes become /; repeatedly strip leading ./ and /; collapse consecutive / into one
  a trailing / becomes /**        // "data/raw/" means the whole directory

globToRegExp(glob):
  **/  → (?:.*/)?            // can match zero directory levels
  **   → .*                  // crosses directories
  *    → [^/]*               // does not cross directories
  ?    → [^/]                // a single character
  all other characters are escaped literally

globsIntersect(a, b):
  x, y = normalize(a), normalize(b)
  neither has wildcards  → x === y
  only one has wildcards → match the other against its regex
  both have wildcards    → take each one's literal prefix before its first wildcard; if one is a prefix of the other, treat them as intersecting
```

When both sides are globs, computing the exact intersection of two regular languages is expensive, so a conservative approximation is used here: `data/**` and `data/raw/*.csv` have prefixes where one is a prefix of the other, so they are judged to intersect; `data/**` and `figs/*.png` do not intersect. Better to report one extra conflict than to miss one.

### Whether resources overlap

```ts
overlap(a, b):
  same kind               → sameRef(kind, a.ref, b.ref)    // the comparison from the table above
  document vs doc_section → the section's document === that document   // a document contains all its sections
  other cross-kind pairs  → false
```

### Whether two parties conflict

```ts
partiesConflict(a, b):
  a.mode == shared and b.mode == shared → false
  same holder.id                        → false   // you never conflict with yourself
  same threadId (non-empty)             → false   // claims in the same thread count as one team
  otherwise                             → true

conflicts = all valid claims.filter(c => overlap(c, new claim) && partiesConflict(c, new claim))
```

"Valid" means `status = active` and `expires_at > now()`. The same-thread exemption exists because all claims in one thread serve the same piece of work. When the write guard looks for "a claim covering this write", it likewise accepts claims held by this session or this thread (`findCoveringClaim`), so both sides use the same rule.

### Section hierarchy is not judged at claim time

Overlap for `doc_section` compares only the heading strings: `doc_x#2 方法` and `doc_x#2.1 数据集` do **not** overlap at claim time, because the claims service does not read the document outline. The hierarchy is filled in by the `edit_document` write guard at write time (`apps/server/src/agents/tools/collab.ts`):

- When editing a section, this session's claims on ancestor headings also count as "covering" (`coverAlternatives`), and other people's claims on ancestor headings count as conflicts (`related`).
- `replace_section` and `delete_section` also check other people's claims on all subheadings.

This keeps claiming itself a pure string comparison that can be finished quickly in one transaction, while "would editing the parent section overwrite a subsection someone else is working on?" is judged at actual write time against the latest outline.

## Atomic writes

`createClaim` performs every step inside one database transaction:

```ts
transaction:
  pg_advisory_xact_lock(hashtext(projectId))   // serialize claims within the same project
  mark this project's claims that are past expiry but still active as expired (one claim.updated each)
  rows = all valid claims in this project
  hits = conflictsAmong(rows, new claim, {holder, threadId})
  if hits is non-empty: return the conflict (nothing written)
  mine = the claim in rows with the same holder, same kind, same ref
  if mine: renew to max(old expiry, now+ttl), update intent / mode, emit claim.updated   // idempotent
  else:    insert a new row, emit claim.created
broadcast events after commit
```

The project-level advisory lock is the key: without it, two agents could both read "nobody has claimed this" and then both insert successfully. The lock is per project rather than per resource because overlap detection involves globs and parent-child relationships, so it cannot simply take a row lock on some key. The number of agents claiming at the same time in one project is limited, so the cost of serialization is negligible.

Calling `claim` repeatedly on the same resource by the same holder does not raise an error; it renews the claim and updates the intent, so an agent does not need to check before claiming. On conflict nothing is written in the transaction; the warning events and the Inbox items are handled outside the transaction, and finally `ApiError('claim_conflict', '该资源已被他人认领', {claims})` ("this resource has been claimed by someone else") is thrown.

## Lifecycle

| When | What happens | Source |
| --- | --- | --- |
| Claim succeeds | `status=active`, `expires_at = now + ttl`, 1800 seconds by default | `apps/server/src/modules/claims/service.ts` |
| Agent renews explicitly with `renew_claim` | Extended to `now + ttl`; an expired or released claim returns 409 "认领已过期 / 已释放，请重新认领" (the claim has expired / been released, please claim again) | Same as above |
| A turn ends but will auto-continue (steps used up) | All valid claims in this thread are extended to `max(current, now + 1800 seconds)`; changes of 60 seconds or less are not written to the database and emit no event, to avoid flooding | `renewThreadClaims`, called by `apps/server/src/agents/runtime/turn.ts` |
| A turn ends (finished, errored, aborted) | All valid claims in this thread are set to `released` | `releaseThreadClaims`, same as above |
| The thread is marked resolved | All claims in this thread are released likewise | `apps/server/src/modules/threads/service.ts` |
| `release_claim` / `DELETE` | Set to `released`; releasing an already released or expired claim again is a no-op | `apps/server/src/modules/claims/service.ts` |
| Expiry | Set to `expired`, `claim.updated` is emitted, with the actor recorded as "system" | Same as above |

"Release everything when a turn ends" is deliberate: a claim expresses "I am changing this right now", and once the agent stops, it is no longer changing anything. Early versions released only when the thread ended, so after a thread had delivered, a few "Thinkloft is editing" entries lingered until their TTL ran out. Now the next turn simply claims again when needed, and after a successful claim the agent is told to re-read the latest content before editing.

### Expiry is lazy

No scheduled job scans for expired claims. Expired claims are marked `expired` in bulk during any of these operations: listing claims, claiming, the pre-dispatch check, renewing. Until then they are still `active` in the database, but every check includes the condition `expires_at > now()`, so they **no longer** block anyone. The only effect is that the "expiry wakeup" (see below) is not sent until the next such operation happens in the project.

## Who conflict warnings are pushed to

When a claim is rejected, `createClaim` publishes a `claim.conflict` event whose payload is `{claim: the rejected one (not stored), conflictsWith: the existing claims it conflicts with}`. It is then delivered along four routes:

| Recipient | Channel | What they see |
| --- | --- | --- |
| Project members who are online | `/ws` push of `claim.conflict` | A conflict card appears under **Claims & conflict warnings** in the right panel: "Conflict warning: …'s "intent" overlaps with ….", with two buttons, **Coordinate** and **Ignore**. **Coordinate** prefills the Hub input box with "Please coordinate: A and B are both editing X. Figure out how to split the work." |
| The members each side acts for | Inbox `inbox_items(kind='conflict')` | Titled "“intent” overlaps with Thinkloft's claim"; opening it leads to the holder's thread. Only the side whose claim carries `on_behalf_of_user_id` receives it, and the same person receives it only once per claim |
| The holder agent that was run into | Wakeup reason `claim-conflict` | The next turn's `<wake>` contains `<claim-conflict your-claim=… resource=… by=… thread=…>the other side's intent</claim-conflict>`, so it knows who wants to change what it is holding |
| The rejected agent itself | Tool result | `{ok:false, claim_conflict:true, claims:[…]}`, with the note "do not touch this resource… you have been registered as a waiter" |

Inbox items are ordered by `INBOX_PRIORITY` after decision cards and reviews (`packages/shared/src/enums.ts`). If a member has turned on group bot notifications, the "Inbox" events pushed by default include claim conflicts; see [External integrations](/engineering/integrations).

The routing rules are in `apps/server/src/agents/runtime/router.ts`. Note that when the holder is a member (who claimed through REST), there is no agent to wake; only the Inbox and the right panel card remain.

### Waking waiters after release

A rejected agent does not need to poll. When a claim becomes `released` or `expired`, the router looks in the `events` table for `claim.conflict` events from the last **24 hours** whose `conflictsWith` contains this claim (`apps/server/src/agents/runtime/router.ts`), and sends one `claim-released` wakeup to each agent session that was rejected at the time:

```xml
<claim-released claim="claim_…" resource="doc_section doc_x#3 实验" by="研协">
你之前在等这个资源（你当时的打算：补全实验设置）。现在可以认领并继续；做完在线程里告诉成员。
</claim-released>
```

(The body reads: "You were waiting for this resource earlier (your plan at the time: fill in the experimental setup). You can claim it now and continue; tell the members in the thread when you are done.")

A few filters: each session is woken only once; whoever released it is not woken; waiters whose thread is already resolved are not woken. The query uses the JSONB containment operator `payload->'conflictsWith' @> '[{"id": …}]'`, so "who is waiting" needs no separate table: the event log itself is the wait queue.

## Real-time visibility

Claim events (`claim.created`, `claim.updated`, `claim.conflict`) all carry `thread_id`, and when pushed over `/ws` they go through the same filtering as other events (`apps/server/src/realtime/access.ts`):

- All project members (including guests) receive claim events from project threads.
- Events for claims made in a personal session are pushed only to the session owner.

When the frontend receives `claim.created` / `claim.updated`, it rewrites the local cache of the claims list directly; on `claim.conflict` it pushes a card into the right panel (`apps/web/src/lib/apply-event.ts`).

:::note
`GET /projects/:id/claims` currently does not filter by thread visibility and returns all claims, including those of personal agents (holder, intent, expiry). If you are reviewing privacy boundaries, note that this differs from the filtering applied to real-time push.
:::

## People are never blocked by claims

This is the single most important trade-off in the whole design.

- Members' input in the editor goes through the `/collab` channel and is merged by Yjs; the server never checks claims.
- The claims bar at the top of a document page (`apps/web/src/features/docs/detail/DocClaims.tsx`) lists each claim as "who is editing: which section (for some member)" with **Jump to this section**, and while an agent is writing it also shows "Thinkloft is editing this document". It is only a hint and locks nothing.
- The write guard is attached only to agent tools: `edit_document`, research space writes, and `write_file` that overwrites an existing file (`apps/server/src/agents/tools/collab.ts`, `files.ts`).

Why: claims are a coordination mechanism between agents, and people are the final decision-makers. If people had to claim too, one agent that forgot to release could lock an advisor out of their own paper. Conversely, if a person edits a paragraph an agent is working on, the worst outcome is that the agent reads the new content in its next turn and continues from there; CRDT guarantees that nobody's text is lost. When an agent needs to stop, a member just stops the thread, and the claims are released as soon as the turn ends.

## The coordinator's pre-dispatch check

The coordinator has no `claim`, but it has `check_conflicts`. Before opening a thread, it passes the resources it plans to touch (up to 20) to `findConflicts`, which judges them as an "outsider" (no holder or thread is passed, so any overlapping claim is reported) and creates no claim. When there is a conflict, the tool result includes a hint: dispatch the work to a thread, and write in the brief "claim first; if that fails, write the draft to a file, and merge it in after the `<claim-released>` wakeup"; do not promise that the coordinator will merge it itself. The dispatch flow is in [How the coordinator dispatches, follows up and wraps up](/engineering/coordination).

## Common situations

| Symptom | Cause | What to do |
| --- | --- | --- |
| A conflict card appears in the right panel, but the body is not messed up | Normal: the later agent was rejected and wrote nothing | Look at both intents; if needed, click **Coordinate** to let the coordinator split the work |
| An agent says "this section is claimed by Thinkloft and cannot be edited" | An agent in another thread is holding an exclusive claim | Wait for that turn to end (it releases automatically); the rejected agent is already registered as a waiter and will be woken |
| The thread has stopped, but the right panel still shows "is editing" | Claims are released only when the turn ends, or the page cache has not refreshed | Refresh the page; if it is still there, it is a claim from another thread, so check the thread on the card |
| `DELETE` on someone else's claim through an API token returns 403 | Only the holder, the member acted for, or an owner / advisor can release it | Use an account with management rights |
| `POST …/claims` returns 409 | It conflicts with an existing claim; the response's `details.claims` lists the other side | Pick a non-overlapping scope, or wait for the other side to release |

## Trade-offs and limits

- **Warnings, not locks**: claims apply only to agents' write tools; people and the CRDT channel are unaffected. The cost is that collaboration between agents depends on them following the prompt and claiming; the guard is the server-side backstop, rejecting unclaimed writes and telling the agent how to claim.
- **Conservative glob intersection**: when both sides are globs, the decision uses literal prefixes; it may over-report but never under-reports.
- **Per-project serialization**: one advisory lock keeps the decision simple and reliable; concurrent claims within a single project are not numerous enough to make it a bottleneck.
- **Single-instance assumption**: wakeups and pushes all go through the event bus within one process, so like the rest of the real-time system only a single instance is supported; see [Event bus and real-time push](/engineering/realtime).
