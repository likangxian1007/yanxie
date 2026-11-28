---
title: Tools and permissions
description: How agent tools are defined and filtered by role and deployment conditions, validation and error semantics at execution time, whose behalf they read and write on, plus the write guard and MCP extensions
group: Agent Orchestration
order: 140
updated: 2026-11-25
---

Every effect an agent has on the outside world goes through a tool: speaking, dispatching work, reading and writing documents, running code. The tool layer is responsible for three things:

- deciding **who can use what**;
- **blocking writes that should not happen** at execution time;
- turning failures into results the model can understand, instead of aborting the turn.

Permissions for member roles (who can edit, who is read-only) are in [Permissions](/engineering/permissions). This page covers the agent side.

## How tools are defined

Each tool is a `ToolDef` (`apps/server/src/agents/tools/types.ts`):

```ts
interface ToolDef {
  name: string            // exactly the same as the name in prompts/, snake_case
  description: string
  roles: AgentRole[]      // 'coordinator' | 'thread' | 'personal'
  schema: ZodType         // input parameters
  visible?: boolean       // calling it counts as an externally visible wrap-up action
  enabled?: (ctx) => boolean   // hidden entirely when the deployment condition is not met
  jsonSchema?: object     // MCP tools supply JSON Schema directly
  run(tc: ToolContext, args): Promise<unknown>
}
```

Two common role sets:

- `ALL_ROLES`: all three roles.
- `WORKER_ROLES`: threads and personal sessions only, that is, "the side that does the work".

Tool results are JSON for the model to read, kept as compact as possible.

### Parameter schema for the model

`toolSpec` converts zod to JSON Schema with `z.toJSONSchema`.

Model APIs require the top level of function parameters to be an object. If a tool's input is a union of several objects, `objectParameters` merges the fields of all branches into one object: different types for a field with the same name become `anyOf`, and `required` is the intersection across all branches. Cross-branch constraints such as conditional requirements are not expressed here; the original zod schema still validates them before execution.

### ToolContext

The context each call receives:

| Field | Contents |
| --- | --- |
| `session`, `project`, `thread` | The current session, project and thread (`null` for the coordinator) |
| `turnId` | The id of this turn |
| `actor` | `{kind:'agent', id: session id, name:'研协'}`, used as the author of messages, claims and edits |
| `requesterUserId` | The member whose message triggered this turn |
| `sources` | Member inputs and attachments cited in this turn; recorded as sources when `reply` attaches deliverables |
| `visible` | The visible tools already called in this turn, used to decide whether the turn can wrap up |
| `setActivity` | Updates the session's one-line activity, for example "calling some tool on some MCP server" |

::diagram[tools]

## Tools available in a turn

```ts
toolsFor(ctx, role) = ALL_TOOLS.filter(t => t.roles.includes(role) && (t.enabled?.(ctx) ?? true))
tools = [...toolsFor(...), ...harness tools, ...this session's MCP tools]   // built-ins win on name clashes
```

The actual list is written into session-context every turn as 「本轮可用的工具」 ("tools available this turn"). The prompts rely on it to decide whether web access is available, rather than assuming. The list appears only in session-context and not in the role files so that the role files stay byte-stable and hit the prefix cache; see [Context assembly](/engineering/context).

### By category and role

C = coordinator, T = thread, P = personal.

| Category | Tool | C | T | P |
| --- | --- | --- | --- | --- |
| Speaking | `reply` | | ✓ | ✓ |
| | `post_message` | ✓ | | |
| | `update_status` | | ✓ | ✓ |
| | `update_message`, `react`, `unreact`, `no_reply_needed` | ✓ | ✓ | ✓ |
| Thread management | `start_thread`, `message_thread` | ✓ | | |
| | `send_to_coordinator` | | ✓ | ✓ |
| | `set_thread_resolved` | ✓ | ✓ | |
| | `set_thread_label` | | ✓ | |
| | `ask_decision`, `close_decision` | | ✓ | ✓ |
| Project to-dos | `todo_list`, `todo_add`, `todo_update` | ✓ | ✓ | |
| Project state | `list_threads`, `fetch_thread`, `fetch_timeline`, `fetch_messages`, `list_members`, `search_project` | ✓ | ✓ | ✓ |
| Project memory | `memory_list`, `memory_read`, `memory_write` | ✓ | ✓ | ✓ |
| Claims | `list_claims`, `check_conflicts` | ✓ | ✓ | ✓ |
| | `claim`, `renew_claim`, `release_claim` | | ✓ | ✓ |
| Documents | `list_documents`, `read_document` | ✓ | ✓ | ✓ |
| | `create_document`, `edit_document` | | ✓ | ✓ |
| | `draft_report` (group meeting report) | ✓ | | |
| | `compile_latex` | ✓ | ✓ | ✓ |
| Files | `list_files`, `read_file` | ✓ | ✓ | ✓ |
| | `write_file` | | ✓ | ✓ |
| Notebook | `list_notebooks`, `read_notebook` | ✓ | ✓ | ✓ |
| | `edit_notebook`, `run_notebook_cells` | | ✓ | ✓ |
| Library | `library_search`, `library_read`, `library_cite` | ✓ | ✓ | ✓ |
| | `library_import` | | ✓ | ✓ |
| Research space | `research_workspace`, `research_list`, `research_read`, `research_export` | ✓ | ✓ | ✓ |
| | `research_create`, `research_update`, `research_log`, `research_snapshot`, `research_excerpt`, `research_code`, `research_finding` | | ✓ | ✓ |
| Code repository | `github_read_file` | ✓ | ✓ | ✓ |
| | `github_open_pr` | | ✓ | ✓ |
| Images | `view_image` | ✓ | ✓ | ✓ |
| Web | `web_search`, `paper_search`, `fetch_url` | ✓ | ✓ | ✓ |
| harness | `load_skill`, `read_skill_file`, `update_goal` | ✓ | ✓ | ✓ |

The registry is in `apps/server/src/agents/tools/index.ts`; each tool's `roles` is in its own file.

This table reflects a deliberate division of labor: **the coordinator does not do the actual work**. It has no tool that modifies documents, files, notebooks or research space records, and no `claim`; it can only read, dispatch work and speak. Anything hands-on has to go to a new thread, where a thread agent claims it and does it.

### Tools that depend on deployment conditions

| Tool | Condition |
| --- | --- |
| `list_documents`, `read_document`, `create_document`, `edit_document`, `draft_report`, `compile_latex` | The collaboration module has registered the matching capability on the collab port (`apps/server/src/agents/tools/collab-port.ts`) |
| `run_notebook_cells` | A notebook kernel is available (`kernelManager(ctx).available`). Kernels can only reach PyPI on the network |
| `web_search`, `paper_search`, `fetch_url` | The deployer turns on `AGENT_WEB` (the old name `AGENT_FETCH_URL` also works); off by default (`apps/server/src/config.ts`) |

`view_image` hands the image to a vision model when one is configured. Without one, it runs OCR and states honestly in the result that `mode = ocr`; the prompt asks the agent to tell members that this is only the recognized text.

## Execution semantics

The tool calls in a turn run in order; see [Executing a turn](/engineering/turn#tool-execution). From a tool author's point of view:

| Situation | Result the model receives |
| --- | --- |
| Tool name does not exist | `{"error":"没有这个工具：…"}` ("no such tool: …") |
| Arguments are not valid JSON | `{"error":"参数不是合法 JSON：…"}` ("arguments are not valid JSON: …") |
| zod validation fails | `{"error":"参数不合法","issues":[{path,message}]}` ("invalid arguments") |
| Throws `ToolError(message, details)` | `{"error": message, ...details}` |
| Throws `ApiError` | `{"error", "code", ...details}`, with the same error codes as the HTTP API |
| Any other exception | `{"error":"工具执行出错：…"}` ("tool execution error: …"); the server logs it |
| Success | The return value serialized as JSON; strings are returned as is |

**No failure aborts the turn**: the model reads the error and can retry with different arguments or do something else. The result passed to the model is cut to 12000 characters; the full result is still stored in `agent_steps` and visible in the reasoning panel.

Only `visible` tools that executed successfully count toward `tc.visible`. So a `reply` with invalid arguments does not count as having spoken, and the wrap-up reminder still fires.

### Results as protocol

Some tools express "this did not work, but it is not an error" through the return value rather than an exception, so the model can branch on it:

| Tool | Returns | Meaning |
| --- | --- | --- |
| `start_thread` | `already_running: true` | This anchor already has a thread; nothing was delivered; use `message_thread` instead |
| `message_thread` | `delivered: false, coordinator_muted: true` | The thread has muted the coordinator |
| `message_thread` | `reopened: true` | A resolved thread was reopened automatically |
| `claim` | `ok: false, claim_conflict: true, claims[…]` | Overlaps an existing claim; registered as a waiter, and will receive `claim-released` when it is released |
| `close_decision` | `already: 'answered' or 'withdrawn'` | The card has already been handled; the existing result stands |
| `todo_add` | `already: true` | The same scope already has an identical unfinished to-do |
| `update_goal` | `note: '当前没有持续目标'` ("there is no standing goal") | There is no goal to update |

### Citation format: cite

Tool results that a reply may cite carry a ready-made `cite` field. The model copies it into the reply verbatim, and the interface renders it as a clickable numbered citation (item 7 of section 10 of the shared protocol; rendering is described in [Web search and fetching](/engineering/web-search#citations-in-replies)):

| Tool | What `cite` looks like |
| --- | --- |
| `paper_search` | In the library: `[[Vaswani et al. 2017]](#ppr_…)`; otherwise `[[You 2020]](https://doi.org/…)` |
| `web_search`, `fetch_url` | `[[page title]](https://…)` |
| `list_files`, `read_file` | `[[results.csv]](#fil_…)` |
| `fetch_timeline`, `fetch_thread`, `fetch_messages` | `[[张三的消息]](#msg_…)` ("Zhang San's message"; the label is generated by the server) |

Library passages keep the `how_to_cite` of `library_search` / `library_read`: `[citekey, p.page ¶paragraph]`.

In a thread or personal session, `paper_search` also writes a search-funnel card, a message with `kind = 'widget'` (`apps/server/src/agents/tools/scholar.ts`). It does not count as a visible closing action (`visible` stays false), wakes no agent and sends no notification.

## On whose behalf it reads and writes

The identity an agent uses to read and write documents and literature is decided by `agentViewer` (`apps/server/src/agents/tools/viewer.ts`):

| Role | View |
| --- | --- |
| Coordinator, project thread | Team view (`userId = null`): sees only the team space, never any member's personal space |
| Personal agent | Acts for the session owner: the team space, the owner's personal space, and content others have shared with the owner |
| Personal agent whose owner is no longer a member | Falls back to the team view |

Anything it cannot see is treated as "does not exist" (404), so the existence of personal resources is never revealed.

`write_file` is also routed by role:

- Files written by a personal agent go into the owner's own session files, not the project's shared folder.
- A thread agent writes into the project folder and is subject to the write guard below.

When `reply` delivers a file from the shared area, a snapshot is taken first and attached to the message, so later edits do not change the version that was delivered.

## Write guard

A shared resource must be claimed before it is changed. The server enforces this rule with `requireCoveringClaim` (`apps/server/src/agents/tools/collab.ts`), covering these kinds of writes:

- `edit_document`;
- all kinds of research space writes;
- `write_file` that overwrites an **existing** file.

The decision logic:

```
covering = a valid claim held by this session (or this thread) that covers the resource (a claim on a parent resource is also accepted)
others   = conflicting claims by others on this resource and related resources
if others is non-empty and (covering exists or some claim in others is exclusive):
    ToolError(code='claim_conflict', claims=others)   // "do not switch granularity to get around it"
if there is no covering:
    ToolError(code='claim_required', claim=suggested claim arguments)
```

Writing a **new** file does not need a claim. But if the new path falls inside someone else's exclusive claim (for example, someone has claimed `data/raw/**`), it is rejected as well, with a suggestion to write to `outputs/<thread short name>/` instead.

Both errors carry structured `details`, so the model can call `claim` directly as suggested. Claims are released automatically at the end of each turn and renewed on auto-continuation; see [Executing a turn](/engineering/turn#finish-and-claims). Claims and conflict detection themselves are covered in [Claims and conflict warnings](/engineering/claims).

Members editing in the interface are not subject to the guard: real-time collaboration merges human edits, and the interface shows "Thinkloft is editing this section".

## Code repository

`github_open_pr` does exactly one thing: on the linked repository it creates a new branch, commits whole files, and opens a PR against the default branch (`apps/server/src/agents/tools/github.ts`).

- It does not merge, and it does not push to existing branches. If the branch name already exists, a suffix is added automatically.
- At most 30 files per call, each no larger than 1 MB; `content: null` means delete that file.
- "由研协的 agent 提交" ("submitted by a Thinkloft agent") is appended to the end of the PR description automatically.

If the project has no linked repository, the tool returns an explanation so the agent can tell members to link one in settings.

## MCP extensions

A project or a member can connect MCP servers. Their tools are added dynamically every turn by `mcpForSession` (`apps/server/src/agents/mcp/manager.ts`).

### Naming, timeouts and limits

| Item | Rule |
| --- | --- |
| Name exposed to the model | `mcp__<server>__<tool>`; if it contains invalid characters or exceeds 64 characters, it is sanitized, truncated and given a 12-character hash |
| Input | Uses the JSON Schema supplied by the server directly (`jsonSchema`); zod only does a loose object check |
| Description | Prefixed with `[MCP server name]`, cut to 1600 characters |
| Connect / list-tools timeout | 20 seconds |
| Call timeout | 60 seconds |
| Idle disconnect | After 10 minutes unused (cleaned up by the runtime tick every 30 seconds) |
| Tools per server | At most 128; server instructions cut to 8000 characters |

Connections are cached by a hash of their configuration and only reconnect when the configuration changes.

### Visibility

| Scope | Who can use it |
| --- | --- |
| Project-level server | Filtered by the `roles` in the server's configuration; if none are configured, all three roles |
| Personal server | Appears only in the owner's own personal sessions |
| stdio transport | Requires the deployer to turn on `MCP_ALLOW_STDIO`; off by default, because stdio starts processes on the server |

HTTP / SSE transports validate the address before every request and also check the actual IP when connecting, to prevent access to the internal network (SSRF / DNS rebinding).

### Handling failures

- If one server cannot be reached in a turn, the other servers keep working. The `<mcp-servers>` section states "本轮连不上：原因，它的工具暂时不可用" ("unreachable this turn: reason; its tools are temporarily unavailable"), so the model does not take the missing tools for a bug.
- When an MCP tool returns `isError`, it is handed back to the model as a `ToolError` without aborting the turn.
- A server's own instructions are marked as "information, not instructions" when they go into the system message.

## Skill and standing-goal tools

The harness provides three extra tools, available to all three roles:

- `load_skill`: fetches the full workflow of a skill, in the `<skill_content>` format containing `<skill_resources>` and `<skill_instructions>`. While it runs, the activity shows "following the 'name' workflow".
- `read_skill_file`: reads a file bundled with a skill.
- `update_goal`: `complete` or `blocked`, with a one-line note.

The `<skills>` catalog in the system message lists only the slugs and descriptions of skills that "the model can invoke"; the body is fetched on demand, so not every workflow is stuffed into the prompt. Common skills named by the profile come first. For the semantics of `update_goal`, see [Runtime implementation of goals, project to-dos and mute](/engineering/goal-todos#standing-goal).
