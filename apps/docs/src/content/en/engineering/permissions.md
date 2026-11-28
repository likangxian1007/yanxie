---
title: Roles and permissions
description: What each of the four project roles can do (a matrix compiled from the code), resource-level permissions for the team space and personal spaces, how "non-members always get 404" is implemented, how role changes and removals cut real-time connections immediately, and how API tokens, MCP and agents relate to human roles
group: Collaboration & Consistency
order: 440
updated: 2026-11-25
---

Thinkloft's permissions have two layers: the **project role** decides what kinds of things a person can do in a project (view, edit, manage, delete); **resource-level permissions** decide whether they can touch a particular document or paper in someone's personal space. Every entry point (the web app, API tokens, inbound MCP, `/ws`, `/collab`) lands on the same set of checks, and no channel can bypass them.

::diagram[permissions]

This page covers the human side. Which tools agents use and on whose behalf they read and write materials is in [Tools and permissions](/engineering/tools); how members invite people and adjust roles in the UI is in [Members, roles and invites](/guide/members); the overall security boundary is in [Security boundaries](/engineering/security).

## The four roles

Roles are stored in `project_members.role` (primary key `(project_id, user_id)`, `apps/server/src/db/schema/core.ts`), with values from `ProjectRole` (`packages/shared/src/enums.ts`). The UI names follow `ROLE_LABEL` in `apps/web/src/lib/project.ts`:

| Code value | UI name | Typical person |
| --- | --- | --- |
| `owner` | Owner | Whoever creates the project automatically becomes an owner; a project can have several |
| `advisor` | Advisor / senior student | The supervising professor, senior students |
| `member` | Member | Students in the group |
| `guest` | Guest | People who only need to follow progress |

Roles are first mapped to four **capabilities**, and each module asks only about capabilities, never comparing roles directly (`apps/server/src/modules/auth/guard.ts`):

```ts
const CAPS = {
  owner:   ['view', 'write', 'manage', 'delete'],
  advisor: ['view', 'write', 'manage'],
  member:  ['view', 'write'],
  guest:   ['view'],
}
```

The collaboration modules (documents, versions, sharing and so on) use another rendering of the same table, `ALLOWED` (`apps/server/src/modules/collab-common/guard.ts`); the two have identical content. The frontend's `canManage` and `canWrite` (`apps/web/src/lib/project.ts`) only hide buttons; all real enforcement happens on the server.

## Capability matrix

The table below is compiled from the capabilities actually checked in the routes. ✓ means allowed, — means not allowed, and parentheses give extra conditions.

| Action | Owner | Advisor / senior student | Member | Guest | Source |
| --- | --- | --- | --- | --- | --- |
| View the project, members, timeline, project threads, agent reasoning | ✓ | ✓ | ✓ | ✓ | `view` in each module |
| View documents, papers, Notebooks and research spaces in the team space | ✓ | ✓ | ✓ | ✓ (read-only) | `apps/server/src/modules/sharing/access.ts` |
| View project memory, claims, project usage, project to-dos | ✓ | ✓ | ✓ | ✓ | `memory`, `claims`, `billing`, `project-todos` |
| Post in the Hub / threads, open threads, drive agents | ✓ | ✓ | ✓ | — | `apps/server/src/modules/threads/index.ts` |
| Answer decision cards | ✓ | ✓ | ✓ | — | Same as above |
| Edit team-space content (REST and collaborative editing) | ✓ | ✓ | ✓ | — | `write`; `/collab` is read-only for guests |
| Handle change proposals (accept per hunk, merge, close) | ✓ | ✓ | ✓ | — | Requires edit permission on the target, `apps/server/src/modules/versioning/index.ts` |
| Add, change and delete project to-dos | ✓ | ✓ | ✓ | — | `apps/server/src/modules/project-todos/index.ts` |
| Create scheduled tasks | ✓ | ✓ | ✓ | — | `apps/server/src/modules/routines/index.ts` |
| Change or delete scheduled tasks created by others | ✓ | ✓ | — | — | Same as above |
| Add / delete standing rules | ✓ | ✓ | ✓ | — | `apps/server/src/modules/harness/index.ts` |
| Personal MCP servers, Skills, slash commands, profiles | ✓ | ✓ | ✓ | — | `apps/server/src/modules/harness/service.ts` |
| Project-level MCP servers, Skills, slash commands, profiles | ✓ | ✓ | — | — | Same as above |
| Add a local (stdio) MCP server | ✓ | ✓ | — | — | Same as above; the deployer must also enable `MCP_ALLOW_STDIO` |
| Delete comments written by others | ✓ | ✓ | — | — | `apps/server/src/modules/documents/comments.ts` |
| Move team documents / papers created by others into a personal space | ✓ | ✓ | (only ones they created) | — | `apps/server/src/modules/documents/service.ts`, `library/service.ts` |
| Release / renew someone else's claim | ✓ | ✓ | — | — | `apps/server/src/modules/claims/index.ts` |
| Change the project name, description and other settings | ✓ | ✓ | — | — | `apps/server/src/modules/projects/index.ts` |
| Project default model, model providers | ✓ | ✓ | — | — | `apps/server/src/modules/harness/index.ts` |
| Versioning settings and GitHub linking | ✓ | ✓ | — | — | `apps/server/src/modules/versioning/index.ts` |
| Directly edit / delete project memory files | ✓ | ✓ | — | — | `apps/server/src/modules/memory/index.ts` |
| Create, view and revoke invite links | ✓ | ✓ | — | — | `apps/server/src/modules/projects/index.ts` |
| Change member roles, remove members | ✓ | ✓ (cannot touch owners) | — | — | Same as above |
| Make someone an owner, demote or remove an owner | ✓ | — | — | — | Same as above |
| Leave the project yourself | ✓ (unless you are the last owner) | ✓ | ✓ | ✓ | Same as above |
| Top up team credits, transfer credits in, set member monthly caps, view each member's usage | ✓ | ✓ | — | — | `apps/server/src/modules/billing/index.ts` |
| Delete (archive) the project | ✓ | — | — | — | `apps/server/src/modules/projects/index.ts` |

A few notes:

- **Guests can look but not touch**. When a guest is blocked in a collaboration module, the error is "Guests can only view, not edit. Ask the project owner to change your role." (`apps/server/src/modules/collab-common/guard.ts`); in other modules it is "Your role doesn't have edit permission."
- **Memory**: members cannot edit memory files directly in settings, but an agent driven by a member can maintain memory with `memory_write` (all three agent roles have this tool); see [Injecting and maintaining project memory](/engineering/memory).
- **Standing rules** can only be added and deleted by people: the endpoint requires `actor.kind === 'user'`, and the agent's own tool `record_boundary` only accepts messages sent by members. The rules exist to constrain agents, so an agent must not be able to delete them itself.
- **The project's `visibility` field** (`private` / `team`) is currently only stored and returned and takes no part in any permission check; whether someone can enter a project depends only on membership.

## Resource-level permissions: team space and personal spaces

Each document and paper belongs to one space (`packages/shared/src/sharing.ts`): `team` (the team space) or `personal` (one member's personal space). The check is `accessOf` (`apps/server/src/modules/sharing/access.ts`), and the result is an access level `none < view < comment < edit < manage`:

```ts
accessOf(res, viewer):
  if res.space == 'team':
    return non-member ? 'none' : (guest ? 'view' : 'edit')
  if viewer has no userId:              return 'none'     // the coordinator's and team threads' view
  if is the owner:                      return still a member ? 'manage' : 'none'
  grant = his level in share_grants
  link  = share_links ⋈ share_visits (he has opened it, and the token is still the current token)
  viaLink = link and the link scope still allows him ? link.level : null
  return max(grant, viaLink)
```

| Link scope (`LinkScope`) | UI name | Who can come in through the link |
| --- | --- | --- |
| `invited` | Only invited people | The link has no effect; only per-person invites count |
| `project` | Project members | People who are currently project members |
| `anyone` | Anyone with the link | Any signed-in account, including people outside the project |

The share levels are **Can view / Can comment / Can edit** (`view` / `comment` / `edit`). A few design points:

- **Owners and advisors cannot see other people's personal spaces either**. Project roles apply only to the team space; a personal space recognizes only its owner, invites and links.
- **Resetting a link takes effect immediately**: the visit record `share_visits` stores the token at the time, and the check requires it to equal the current token, so after a reset everyone who came in through the old link loses access at once.
- **After the owner leaves the project**, their personal resources become `none` even for themselves.
- Only the owner can change share settings; team-space content needs no sharing, and trying to set it returns 409 (`apps/server/src/modules/sharing/index.ts`).

For the user-side operations, see [My workspace and sharing](/guide/workspace).

## Non-members always get 404

A non-member gets 404 rather than 403, so nobody outside can probe whether a project id exists. The implementation is `requireProject` (`apps/server/src/modules/auth/guard.ts`):

```ts
requireProject(req, projectId, cap = 'view'):
  user = requireUser(req)                         // not signed in: 401; write requests get an origin check first
  if the token restricts projects and projectId is not among them:  404 "The project does not exist or you are not a member."
  m = select role, project
        from project_members join projects
       where project_id = ? and user_id = ? and projects.archived_at is null
  if !m:                                  404 "The project does not exist or you are not a member."
  if !can(m.role, cap):                   403 "Your role does not have {view/edit/manage/delete} permission.", details {role, need}
  return {user, role, actor, project}
```

Key points:

- Project does not exist, archived, not a member, outside the token's scope: all four cases return the **same** 404, with nothing in the response to tell them apart.
- An archived project is a 404 for everyone, owners included.
- The role is queried from the database on **every request**, with no caching. Changing roles and removing members takes effect immediately for REST.
- Resource-level endpoints (`requireResource`, `apps/server/src/modules/sharing/service.ts`) follow the same principle: a personal resource you cannot see returns the 404 "The document does not exist, or you do not have access.", without revealing that it exists; only when you can see it but your level is insufficient is it a 403. The agent side likewise treats resources it cannot see as nonexistent.

Platform admins (`users.is_admin`) can only enter the admin console and the feedback center. `requireProject` does not read this field, so admin status **cannot** get anyone into a project they are not a member of.

## Invites, role changes and removal

The rules all live in `apps/server/src/modules/projects/`:

| Rule | Implementation |
| --- | --- |
| Invite links are valid for 7 days | `INVITE_TTL_MS`, `apps/server/src/modules/projects/service.ts` |
| An invite cannot grant the owner role directly | `InviteCreateInput.role` excludes `owner`, `packages/shared/src/api.ts` |
| A targeted invite with an email can be used once, only by that email; a generic link without an email can be used by many people while it is valid | `acceptInvite` |
| Someone who was removed cannot come back on their own with an old link generated before the removal | Checks the event log for a `member.removed` for that user after the invite was created (`removedSince`) |
| Revoking an invite deletes the row; afterwards the link gets 404 "Invalid invite link." | `DELETE …/invites/:inviteId` |
| Advisors cannot change owners, nor promote anyone to owner | Returns 403 "Only project owners can change owners." |
| A project keeps at least one owner | Demoting or removing the last owner returns 409 "A project must keep at least one owner." |
| Anyone can leave on their own; removing others requires manage permission | `DELETE …/members/:userId` |

A role change publishes `member.updated`, a removal publishes `member.removed`, and archiving publishes a `project.updated` carrying `archivedAt`. These three kinds of events drive the real-time disconnects below.

## Permissions on real-time channels

REST re-authenticates on every request, whereas long-lived connections authenticate once at the handshake, so they must be actively disconnected when permissions change. The rules for the two channels:

### `/ws`

- Before subscribing to a project, `canAccessProject` is called: the user must be a member, the project must not be archived, and it must be within the token's scope (`apps/server/src/realtime/access.ts`).
- Events are filtered one by one before being pushed: personal-session events go only to their owner; inbox events go only to the person the item belongs to; events for personal-space resources go only to the owner and the people it is shared with; a member who has been removed receives no further events from that project.
- When a member is removed (`apps/server/src/realtime/ws.ts`): if the connection is subscribed only to that one project, the server first sends a frame "Your project access has changed. Please re-enter the project." and then closes the connection with `4403`; if it is subscribed to several projects, only that one is unsubscribed, with a frame "You don't have access to this project." Archiving a project unsubscribes it in the same way.
- The REST catch-up endpoint `GET …/events` reuses the same filtering (`filterEventsFor`).

### `/collab`

Handshake decisions (`apps/server/src/realtime/collab.ts`):

| Situation | Result |
| --- | --- |
| Not signed in | Close `4401` |
| Browser Origin not allowed | Close `4403` |
| Document does not exist, project archived, outside the token's scope, no access | Close `4404` |
| Guest, only view / comment permission, archived document, read-only token | Connects but read-only; the server accepts no changes |
| Everything else | Writable |

Read and write permission is decided at the handshake, so the following events make the server close the affected connections with `4205 Reset Connection`, and the client re-handshakes with the new permissions when it reconnects: a member is removed or changes role (`member.removed` / `member.updated`, which disconnects all of that user's collaborative connections in the project), the project is archived (disconnects the whole project), share settings change (`share.updated`), or a document or paper is deleted / archived. Connections still mid-handshake that have not yet entered the document table are checked too. Personal-space documents also re-check resource-level permission before every message is processed, and close with `4404` immediately once access is lost.

The effect: demote someone from member to guest and their open editor disconnects briefly and becomes read-only after reconnecting; remove them and the reconnect gets `4404`.

## API tokens and inbound MCP

Tokens and inbound MCP **introduce no new roles**. They inherit the token owner's role in the project and then add two narrowing layers (`apps/server/src/modules/auth/guard.ts`, `apps/server/src/modules/integrations/service.ts`):

- **Project scope**: a token can be limited to certain projects; anything outside the scope returns 404 as if the owner were "not a member", and `/ws` subscriptions and `/collab` handshakes are rejected the same way.
- **Read-only**: for a token without `write` permission, any non-GET/HEAD/OPTIONS request returns 403 "This token is read-only and cannot modify content."; collaborative connections are read-only; write operations called through inbound MCP are rejected as well (`apps/server/src/modules/mcp/`).

Tokens can only narrow, never amplify: a guest's token cannot change anything even if it has `write` permission. Tokens themselves can only be managed through a web login (`requireInteractiveUser`), so a leaked token cannot extend its own life; when a token is revoked or expires, the `/ws` and `/collab` connections established with it are closed. For details, see [External access: tokens, inbound MCP, notifications](/engineering/integrations).

## How agents relate to human roles

Agents are not project members and have no role. Their capabilities are decided by two things:

1. **Who can drive them**. Every entry point that wakes an agent (posting in the Hub or a thread, answering a decision card, creating a scheduled task, running commands such as `/clear` and `/compact`) requires edit permission, so guests cannot drive agents.
2. **On whose behalf they read and write materials** (`apps/server/src/agents/tools/viewer.ts`): the coordinator and project threads take the team's view and see only the team space; a personal agent acts on behalf of the session's owner and is evaluated against the owner's **current** role. Once the owner is demoted to guest, their personal agent is left with read-only access to the team space; once the owner is removed, it falls back to the team view.

Which tools an agent can use is filtered by agent role (coordinator / thread / personal) and has nothing to do with the project role of the person who triggered it; writes to shared resources are additionally constrained by claims. See [Tools and permissions](/engineering/tools) and [Claims and conflict warnings](/engineering/claims).

## Common errors

| What you see | Status code | Cause | What to do |
| --- | --- | --- | --- |
| "The project does not exist or you are not a member." / "The project does not exist, or you are not a member of it." | 404 | Not a member, the project is archived, or the token does not include this project | Ask an owner or advisor for an invite link; when using a token, check its project scope |
| "Your role doesn't have edit permission." / "Guests can only view, not edit. …" | 403 | A guest performed a write operation | Ask an owner or advisor to change your role |
| "Your role doesn't have manage permission." | 403 | A member tried settings, invites, memory editing and similar operations | Ask an owner or advisor |
| "Only project owners can change owners." | 403 | An advisor tried to change an owner | Have an owner do it |
| "A project must keep at least one owner." | 409 | Demoting or removing the last owner | Make another member an owner first |
| "You've been removed from this project. Ask an admin for a new invite link." | 403 | Using an old invite link from before the removal | Ask a manager to generate a new link |
| "This invite was sent to a different email address." | 403 | The targeted invite's email doesn't match the signed-in account | Sign in with the other account, or ask them to generate a generic link |
| "Your project access has changed. Please re-enter the project." | — | You were removed from this project | Refresh the page |
| The editor suddenly becomes read-only | — | Your role was demoted to guest, your share level was lowered, or the document was archived | Refresh and read the message on the page |
