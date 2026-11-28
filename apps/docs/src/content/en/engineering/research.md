---
title: Research space runs and artifacts
description: How a research space freezes the selected processing steps into a run, schedules AI / computation / notebook / human steps along a dependency graph, and publishes the results as hashed, traceable, immutable artifacts.
group: Research Capabilities
order: 550
updated: 2026-11-25
---

A research space is a canvas: members place materials, notes, collaborative tables and processing steps on it, select some steps and click run, and get note, table or chart artifacts. This page covers how that works on the server: how a run freezes its inputs, how it is scheduled, how artifacts are written to disk and published, and how changed inputs are flagged. The notebook kernel itself is covered in [Notebook kernels and isolation](/engineering/notebooks), and real-time collaboration on the workbooks used by table artifacts in [Collaborative documents (CRDT)](/engineering/collab). The code is in `apps/server/src/modules/research/`, and the shared contracts in `packages/shared/src/research-*.ts`.

::diagram[research-run]

## The short version

- **Runs only happen when explicitly started.** Ordinary links (relations) on the canvas only express research semantics and never trigger execution; execution dependencies are derived from the steps' named inputs (the `ResearchExecutionStepInput` comment, `packages/shared/src/research-execution.ts`). The UI explains: "Execution dependencies are determined automatically from processing inputs; regular links don't trigger execution. Single steps use the pinned upstream output version."
- **Starting freezes everything.** Step definitions, notebook code and the full text of every input material are snapshotted at start; members editing the originals afterwards does not affect this run (`snapshots.ts`, `recipes.ts`).
- **Artifacts cannot be overwritten.** The bytes of every artifact version are written to a per-project directory and verified with SHA-256 on read; only artifacts actually referenced by a successful attempt count as published (`artifacts.ts`).
- **Staleness is computed, history is not rewritten.** When inputs change, the UI shows "Inputs changed; results need re-review.", and old runs and old artifacts stay as they were (`runStaleness`, `execution.ts`).

## Data model

| Table | What it stores | Source |
| --- | --- | --- |
| `research_workspace_items` | Canvas items: `note` / `resource` / `action` / `group` / `draft` / `table` / `figure`, with the content version `version` kept separate from the position version `positionVersion` | `packages/shared/src/research-workspace.ts` |
| `research_workspace_relations` | Ordinary relations between items; label only, no execution semantics | `workspace.ts` |
| `research_runs` | The full JSON of one run (steps, attempts, input snapshots, settings) and its `revision` | `execution-store.ts` |
| `research_run_keys` | Idempotency keys for start requests: (project, research, initiator, key) → run ID and request hash | `execution-store.ts` |
| `research_recipe_versions` | Immutable versions of reusable workflows (recipes), containing the frozen step definitions | `execution-store.ts` |
| `research_artifact_versions` | Artifact version metadata; the bytes live on disk at `STORAGE_DIR/.research-artifacts/<projectId>/<artifactId>` | `artifacts.ts` |

An action item's (`kind: 'action'`) configuration, `ResearchAction`, is the raw material of a run:

| Field | Meaning | Limit |
| --- | --- | --- |
| `kind` | `ai` / `notebook` / `human` | — |
| `operation` | `free` / `organize` / `extract_table` / `transform_table` / `chart` | — |
| `inputs` | Named inputs whose source is a content item (optionally draft material blocks) or an output slot of an upstream step; can be pinned to a fixed artifact version `artifactVersionId` | 100 |
| `outputs` | Declared output slots `{key, kind: note|table|figure}` | 20 |
| `processing` | `{mode: auto|fixed, expectedOutputs, locks}`; `expectedOutputs` has at most 3 entries | — |
| `instructions` | Requirements for the AI | 20000 characters |
| `notebookId` / `cellIds` | Cells a notebook step runs; empty means all code cells | 100 cells |

The limits come from `packages/shared/src/research-workspace.ts` and `packages/shared/src/research-processing.ts`. As soon as `inputs` is present (even as an empty array), it takes precedence over the legacy field `inputItemIds` (`stepInputs`, `execution.ts`).

## Lifecycle of a run

:::steps
1. The frontend or an agent submits `POST …/records/:recordId/runs` with the selected steps (1–100) and an idempotency key (8–64 characters of `[A-Za-z0-9_-]`) (`packages/shared/src/research-execution.ts`).
2. If the same initiator already used the same key: when the request hash matches, the original run is returned; when it doesn't, the error is "This idempotency key has already been used for another run request." (`findRunByKey`, `execution-store.ts`).
3. Step definitions are frozen, the dependency graph is checked for cycles, a model is resolved for every AI step, and snapshots are written for all input materials (`prepareRun`, `execution.ts`).
4. The run row and the idempotency key are inserted in the same transaction, a `research.run.created` event is recorded, and the scheduler is started in the background (`insertRun`, `execution-store.ts`).
5. The scheduler loops, picking steps whose dependencies have all succeeded and running them concurrently; each step publishes its artifacts to the canvas, until no step can run (`drive`, `execution.ts`).
6. Based on the step states, the run finishes as `succeeded` / `failed` / `waiting` / `cancelled` / `interrupted`.
:::

### Freezing definitions

`freezeDefinitions` reads each action item and produces a `ResearchExecutionDefinition`: it records `itemVersion`, the title, the full `action`, and, for notebook steps, the frozen code `{notebookId, cells, hash}`, where `hash` is the SHA-256 of the cell array (`recipes.ts`). The `dependsOn` dependencies are filled in automatically on top of what the user gave: for any input connected to an upstream output slot without a pinned version, the upstream step must also be in this selection, otherwise the error is "'<title>' is missing upstream artifacts. Run the upstream first or choose a pinned version."

Dependency graph validation (`validateGraph`, `recipes.ts`) rejects these cases:

| Case | Error |
| --- | --- |
| The same action selected twice | The same action can't be added to a snippet more than once. |
| Duplicate dependency | Execution dependencies can't repeat. |
| A dependency points to an unselected step | Execution dependencies must be in the selected snippet. |
| A cycle (detected by DFS) | Execution dependencies contain a cycle. |
| Started with `expectedItemVersion` but the item has changed | The action configuration has changed. Review it again before starting. |

### Freezing inputs

Item inputs across all steps are deduplicated by `(itemId, sorted blockIds)`, and each is written as one artifact version with `origin` set to `member_report` and a `bindingKey` in its metadata (`snapshotInputs`, `snapshots.ts`). Reading rules:

- The full text is read in pages of 50000 characters; if the version changes between pages, the error is "Material 'X' changed while being read."; after reading, the item version is compared once more, and a retry is required if it changed (`fullText`, `snapshotItem`, `snapshots.ts`).
- Table items are read from a frozen copy of the Y.Doc workbook, keeping all rows, columns and cell sources; workbook-type document resources are likewise saved as structured tables (`readResearchTable`, `tables.ts`).
- Mixed drafts are expanded block by block: text blocks as-is, resource blocks and excerpt blocks each read in full; if any block can't be read, the start is refused.
- Actions and groups can't be inputs: "Actions or groups can't be used as material inputs."

`inputSnapshots[].content` in the run JSON only inlines content of up to 200000 characters; for longer content it keeps only the first 20000 characters plus the line "(The full input is saved in the pinned artifact snapshot.)", and execution reads the full bytes from the artifact file (`snapshotItem`, `resolveSnapshot`, `snapshots.ts`).

### Choosing a model

Each AI step (except basic table computation and charting) resolves its model once at start: the step's own `model/effort/profile` takes precedence, otherwise the run settings are used; when an agent starts the run, the run settings come from its session (`prepareRun`, `execution.ts`; the `research_workspace` tool, `apps/server/src/agents/tools/research-workspace.ts`). If the model is unavailable, the start is refused outright rather than failing halfway (`selectModel`, `execution-runners.ts`):

| Error | Cause |
| --- | --- |
| The selected model is unavailable. Choose a different model. | The resolved model differs from the requested one |
| The selected model has no available credentials. | The corresponding provider has no key |
| The selected model doesn't support the chosen reasoning effort. | The effort is not in the model's declared list |
| The selected profile is unavailable. | The profile slug is not visible to the current user |

Background calls have no triggering user, so model costs are charged to the project (`billing: { projectId, note: 'research' }`, `execution-runners.ts`).

## Scheduling and states

Runs and steps share one set of states; the UI labels come from `apps/web/src/features/research/components/WorkspaceExecution.tsx`:

| State | UI | Meaning |
| --- | --- | --- |
| `queued` | Queued | Waiting for the scheduler to pick it up |
| `running` | Running | Executing |
| `waiting` | Awaiting human confirmation | A human step awaits confirmation, or automatic processing is waiting for a clarification answer |
| `succeeded` | Done | All steps succeeded |
| `failed` | Failed | A step failed |
| `cancelled` | Stopped | Stopped by a member or an agent |
| `interrupted` | Interrupted | The process exited or restarted; the result is undetermined |

Every state write goes through `changeRun`: read the whole row, compute the new state with a pure function, do a CAS update on `revision`, and record `research.run.updated` in the same transaction. On a conflict it recomputes from the latest version, up to 100 times; if it still fails, the error is "The run status is being updated. Try again." (`execution-store.ts`). So the transform functions must have no side effects.

```ts
// skeleton of drive (execution.ts)
run.status = 'running';
for (;;) {
  run = await getRun(...);
  if (run.cancelRequested) return finishCancelled(run);
  const ready = run.steps.filter(s => s.status === 'queued'
    && s.definition.dependsOn.every(id => step(id).status === 'succeeded'));
  if (ready.length) { await Promise.all(ready.map(performStep)); continue; }
  run.status = anyFailed ? 'failed' : anyWaiting ? 'waiting'
    : allSucceeded ? 'succeeded' : 'interrupted';
  return;
}
```

A few details:

- **Stopping.** `cancelRun` only sets `cancelRequested`; if the run is executing in this process, the corresponding `AbortController` is aborted. A cancel request may land on another application process, so the scheduler polls the persisted state every 1000 ms (`launch`, `execution.ts`). Stopping a run that has already finished gives "This run has already ended." While stopping, the UI shows "Stopping".
- **Restarts.** When the service starts (`onReady`), all `queued` / `running` runs are marked `interrupted`, and running attempts get "The service restarted and the execution result is unknown. Check for side effects before retrying." They are not redone automatically, because the steps may already have had side effects (`interruptUnfinishedRuns`, `execution-store.ts`; `execution-routes.ts`).
- **Hand-off.** When the scheduler exits, it reads the run once more: if in the meantime someone confirmed a human step or answered a clarification question and the run went back to `queued`, another scheduler is started (`launch`, `execution.ts`).
- **Deep links.** When a step is awaiting human action, the run's `webUrl` carries `?item=<stepID>`, so following the notification focuses that step directly (`withRunUrl`, `execution-store.ts`).

## How each kind of step runs

Each execution of a step opens a new attempt, recording start and end times, logs, errors and artifacts; retrying after a failure appends another attempt to the same step (`performStep`, `execution.ts`).

### AI steps

An AI step with fixed semantics sends the frozen inputs, upstream artifacts, declared output slots and a JSON Schema to the model, and requires it to return only `{outputs: [...]}` (`ai`, `execution-runners.ts`):

- 1–20 artifacts per call, titles of 1–200 characters, note bodies of 8–200000 characters; tables use the `table` field.
- If output slots are declared and the model returns the wrong keys, types or count, the error is sent back to the model for one correction; if both attempts are wrong, the error is "AI artifacts don't match the declaration: …".
- A reply of just "已完成", "done" or similar gives "The model didn't provide a readable actual artifact."
- The system prompt requires the model to distinguish member reports, AI drafts and actual computation, and forbids claiming it performed computation; the `verification` of cell sources is always filled with `unverified`.

AI-generated tables go through two more server-side steps (`execution.ts`):

1. **Source check** (`verifyTableLineage`). For each non-empty cell, it looks up the source item and quote the model declared; only when that exact quote is found in the source text is it recorded as `verification: 'matched'` with a character range, otherwise it is always `unverified` — the server does not invent locations for the model.
2. **Stable column identity** (`normalizeAiTable`). Column IDs from the model are unreliable, so the ID is computed from the NFKC-normalized column name, type and unit as `c_` plus 24 hex digits (`stableResearchColumnId`, `tables.ts`). If the set of columns changes when the same step is rerun, the error is "The extracted table's column names, types, or units have changed. Check the output and reconfigure the downstream column mapping."

### Automatic processing

An AI step with `processing.mode === 'auto'` first asks the model for a processing plan, then executes it step by step with deterministic services (`executeProcessing`, `processing.ts`). The plan may only use four operations: `organize` (note), `extract_table` (table), `transform_table` (table) and `chart` (figure), with at most 100 steps and 1–20 outputs (`packages/shared/src/research-processing.ts`).

```ts
// main flow of processing.ts
fingerprint = sha256(canonical({ input structure, instructions, processing config }));
if (!replan && no clarification answer && lastSuccessfulPlan.fingerprint === fingerprint)
  plan = validate(previous plan);       // reused; the UI marks it as carried over
else
  plan = modelPlan(input summary);      // tables give columns, total rows and the first 5 rows; everything else the first 4000 characters
for (step of plan.steps) {
  draft = transform_table / chart ? deterministic computation : AI produces one output for this step;
  publishIntermediate(draft);           // intermediate results are also saved as pinned artifacts
}
return plan.outputs.map(o => drafts[o.stepId]);
```

- **Reuse.** For tables the fingerprint only looks at column structure; for unknown formats it uses a hash of the text. If input values change but the structure is the same, the plan is reused but recomputed, producing new artifacts (`processingFingerprint`, `processing.ts`).
- **Validation.** A plan is rejected if it references a nonexistent input key, contains orphan steps unrelated to any output, changes or omits locked table / chart configuration, misses a required artifact type, or disagrees with the declared output slots (`validateProcessingPlan`, `processing.ts`). On a validation failure the model gets one more try; if both fail, the step fails.
- **Clarification.** Instead of a plan, the model may ask a question back; when a column name has multiple matches or doesn't exist, the executor also turns it into a question. The step enters `waiting`, and the UI shows the question with **Submit answer**. Answers carry a `baseVersion` and an idempotency key: the same key with different content gives "This answer idempotency key has already been used for different content.", and an outdated version gives "The clarifying question has been updated. Review it again." Once answered, the original attempt resumes from the planning stage (`answerStep`, `execution.ts`). Only the member themselves can answer.
- **New output slots.** Output slots added by the plan are written back to the action item on success, becoming stable outputs that downstream steps can connect to; if someone edited the action in the meantime, the write-back is abandoned so concurrent edits win (`performStep`, `execution.ts`).

### Table computation and charts

`transform_table` and `chart` are deterministic computations that don't call a model; their results have `origin` set to `computation` (`composable.ts`). Both require "This step requires exactly one pinned table input.", and the snapshot must be complete (`totalRows` equals the number of rows).

Table processing runs in a fixed order: filter → sort → deduplicate → group and aggregate (`count` / `sum` / `mean`). Missing values are not treated as 0, and units are not converted; if a numeric column contains text, sorting, filtering and summing raise an error instead of silently skipping (`transformResearchTable`, `composable.ts`). Only output rows that come one-to-one from a source row inherit cell sources; aggregated rows do not.

Charts support bar, line and scatter plots (`ResearchChartSpec`, `packages/shared/src/research-content.ts`):

| Rule | Value | Source |
| --- | --- | --- |
| Y-axis columns | 1–20 | `packages/shared/src/research-content.ts` |
| Max plotted rows | 10000 | `composable.ts` |
| SVG canvas | 960 × 640 | `composable.ts` |
| PNG | The same SVG screenshotted by offline Chromium, `deviceScaleFactor` 2, scripts and network disabled, load timeout 60000 ms | `composable.ts` |
| Missing values | `omit` (default, skip the row) or `error` | `packages/shared/src/research-content.ts` |
| Columns with different units | Rejected: "The Y-axis columns have different units and can't be plotted on the same axis." | `composable.ts` |

A chart artifact saves both an SVG and a PNG file and records the ID of the table artifact it used (`dataArtifactId`), so a chart is always bound to the version of the data it was drawn from (`outputItem`, `execution.ts`).

### Notebook steps

The server checks for a kernel at start; without one the error is "No notebook kernel is configured on the server, so computations can't run." (`checkNotebook`, `execution-runners.ts`). At execution time it creates a new notebook named "Run snapshot · <step title>", injects `research_inputs` (JSON of the inputs and upstream artifacts) into the first cell, follows it with the frozen code cells, and runs this copy, so members editing the original notebook later doesn't affect this run. Any cell that errors or produces no output counts as a failure; output over 200000 characters raises an error pointing to the run snapshot kept in the project (`notebook`, `execution-runners.ts`). Notebook steps may only declare note outputs (`checkItemLinks`, `workspace.ts`). Kernel queuing and isolation are covered in [Notebook kernels and isolation](/engineering/notebooks).

### Human checks

A `human` step enters `waiting`, and only the member themselves can confirm it; agent calls are rejected: "Only the member themselves can confirm the manual check." (`confirmStep`, `execution.ts`). Confirming requires a note (1–200000 characters, `packages/shared/src/research-execution.ts`):

- No output slots declared: the note itself becomes a "Member report" note artifact.
- Output slots declared: the member picks a different candidate item for each slot, chosen only from the notes or tables actually bound to this step; the server takes another snapshot of each candidate's current version as that slot's `member_report` artifact, and saves the note separately. Downstream steps consume only this pinned version.

Human steps can only confirm notes or tables; declaring a chart output is rejected: "For now, manual checks only support confirming notes or tables." (`checkItemLinks`, `workspace.ts`).

## Artifacts: storage, publishing and visibility

### Writing

The steps of `saveArtifact` (`artifacts.ts`):

:::steps
1. Look up `requestKey` for duplicates; if it exists with the same byte hash, return it directly; if the hash differs, the error is "This artifact idempotency key has already been used for different content."
2. Generate `rart_<ulid>` and write to `STORAGE_DIR/.research-artifacts/<projectId>/<artifactId>` with the `wx` flag. This directory is outside what the project file APIs can write, so members cannot overwrite historical artifacts through ordinary file paths.
3. In a transaction, lock the owning item with `FOR UPDATE`, take the item's highest version number plus 1, and insert the metadata.
4. If the transaction fails, delete the file just written, then check once more for a concurrent winner.
:::

On read, both the byte length and SHA-256 are compared; if either doesn't match, the error is "Artifact snapshot verification failed, so it can't be read."; a missing file gives "The pinned artifact file is unavailable." (`readArtifact`, `artifacts.ts`). Download endpoints always add `X-Content-Type-Options: nosniff` and `Content-Security-Policy: default-src 'none'; sandbox`; only chart SVG / PNG files are shown inline with `?inline=1`, and everything else is served as an attachment (`workspace-routes.ts`).

Every artifact states its provenance `origin`; the UI labels are in `WorkspaceExecution.tsx`:

| `origin` | UI | Artifact body prefix |
| --- | --- | --- |
| `ai_draft` | AI draft | Source: AI draft (pending human confirmation) |
| `computation` | Computed output | Source: Actual computation output |
| `member_report` | Member note | Source: Member's manual check report |

The prefix also includes the run ID, step name and attempt number (`outputItem`, `execution.ts`). If the body exceeds 200000 characters after the prefix is added, the error is "The artifact exceeds the size a research item can store."

### Publishing

An artifact is first created as a canvas item and then written to disk, but at that point it is **not yet published**. There is only one criterion: in some run, the step has a `succeeded` attempt whose `outputs` reference this artifact ID (`publishedArtifactCondition`, `artifacts.ts`).

This gives a few properties:

- Items generated by a run are created with an idempotency key of `rout_` plus 48 hex digits; until they have a published artifact, such items don't appear in the canvas list or in research search (`visibleWorkspaceItemCondition`, `artifacts.ts`; `listWorkspaceItems`, `searchWorkspaceItems`, `workspace.ts`).
- Failed attempts and intermediate results of automatic processing are never picked up downstream; when a downstream step pins a version, it is also checked: "The selected artifact version doesn't belong to the specified upstream output." (`stepInputs`, `execution.ts`).
- Every rerun of the same output slot creates a new item and artifact, but reuses the canvas position and group of the most recently published artifact; if the group no longer exists, it falls back to the canvas root (`previousOutputLayout`, `execution.ts`).
- A new item with no specified position is placed in the first free slot: `x = 80 + (slot % 3) × 270`, `y = 80 + ⌊slot / 3⌋ × 240`, at least 250 horizontally and 220 vertically away from existing cards (`createWorkspaceItem`, `workspace.ts`).

A table artifact creates a new workbook document in the team space with stable row and column identities, and downstream steps bind by column ID. On write, text starting with `=` or `'` is prefixed with `'` and stored as a literal, so it is never executed as a formula (`literal`, `tables.ts`).

## Staleness checks and retries

`GET …/runs/:runId/staleness` re-materializes the current content of each input and compares it one by one with the item version, content version and hash recorded at freeze time (`runStaleness`, `snapshotIsCurrent`, `execution.ts`, `snapshots.ts`):

| State | Description |
| --- | --- |
| `current` | No change |
| `changed` | The material or original has been updated; the artifact needs re-review / An upstream artifact has changed; downstream results need re-review |
| `unavailable` | The reason reading failed |

For steps confirmed by a human, the check looks at the pinned version the member confirmed, not the live content of the candidate item. The check is read-only and creates no new versions.

Retries apply only to `failed` / `interrupted` runs, with these rules (`retryRun`, `execution.ts`):

- Steps that already succeeded are kept; only failed and interrupted steps are requeued.
- Model and kernel availability are checked again first.
- If any frozen input is no longer the current content, the error is "The inputs have changed. Start a new run." A retry must use the same inputs as the original run, otherwise the results would no longer be traceable.

## Reusable workflows (recipes)

When a set of selected steps is saved as a recipe, the server freezes the same step definitions and stores them as a new version: v1 the first time, incremented by 1 on each later save; a version cannot be modified once published (`publishRecipe`, `recipes.ts`). On instantiation, `bindings` can replace the original input items with other items, but only inputs the recipe actually uses may be replaced; after that it goes through the same freezing and scheduling as an ordinary start, and the run records `recipeId` / `recipeVersion` (`instantiateRecipe`, `execution.ts`). Listing, reading and instantiating recipes are all in `execution-routes.ts`.

## Archiving and export

`captureWorkspaceArchive` reads items, relations, recipes, runs, artifacts and evidence in one `repeatable read`, read-only transaction, so all parts belong to the same moment (`workspace-archive.ts`):

- Artifacts: all published artifacts, plus intermediate artifacts collected recursively along `inputs`, `pngArtifactId` and `reportArtifactId`, so multi-stage computation chains are fully traceable.
- Evidence: this research's own excerpts and findings, plus the cited sources and all their snapshots, collected recursively over the citation closure without pulling in evidence from unrelated research.
- Tables: for each current table, another data snapshot is pinned (`purpose: 'workspace_capture'`); if the table configuration changes during the read, the error is "Table content settings changed during capture. Please try again."
- Manifest: the ID, version and SHA-256 of each object, then an overall `contentHash`; `schemaVersion` is 1. Card positions go in a separate `layout` field that is not part of the content digest, so moving cards does not change the content hash.

The export endpoint supports `json` / `markdown` / `csv`, and all three include this archive (`exportResearch`, `export.ts`). CSV is prefixed with a BOM and uses `\r\n` line endings; text that starts with `=`, `+`, `@` or `-` after leading whitespace is prefixed with `'` so spreadsheet software doesn't treat it as a formula (`csvCell`, `export.ts`). CSV export of a single table uses the same rules and writes the column IDs and units in the header (`researchTableCsv`, `tables.ts`).

## The evidence layer at a glance

Besides artifacts, research spaces reuse a set of evidence objects, all stored in the `researchEntities` table (`service.ts`):

| Object | Key rules |
| --- | --- |
| Source `source` | Shared at project level and can be linked to multiple research records; each research can link at most 200 (`linkSource`, `workspace.ts`) |
| Snapshot `snapshot` | `complete` stores the full original, `external` gives only a remote link, excerpt snapshots store only text; bytes live at `STORAGE_DIR/research-snapshots/<projectId>/<snapshotId>` |
| Excerpt `excerpt` | Counts as verified only with a text locator, a complete snapshot, and the referenced passage actually containing the quote; PDF pages, table regions and manual locators are never verified |
| Finding `finding` | The AI cannot confirm it, nor clear its needs-review status |

When an upstream file, document, notebook or paper is updated or deleted, an event hook marks the corresponding source and the findings derived from it as needing review; events for the same upstream object are processed in order, and old snapshots and excerpts stay as they were (`startResearchSourceHooks`, `hooks.ts`). Documents or papers in a personal space can't be used as sources directly and must first be moved to the team space: "Move the personal document or paper to the team space before using it for project research." (`service.ts`).

## FAQ

**I clicked run and got "'X' is missing upstream artifacts. Run the upstream first or choose a pinned version."** This step's input is connected to an output slot of another step, but that step isn't in this selection. Either select the upstream step as well, or pin the input to a published artifact version of the upstream step in the input configuration (`freezeDefinitions`, `recipes.ts`).

**Error: "This step requires exactly one pinned table input."** Table processing and charts accept exactly one table: either a table item or a table artifact output upstream — no more, no less (`tableInput`, `execution.ts`).

**A chart step fails with "Chromium isn't configured on the server, so PNG export isn't available."** Chart artifacts must have both an SVG and a PNG, and the PNG is rendered with offline Chromium. If the server has no Chromium configured, chart steps can't complete; ask an administrator to configure it (`chartPng`, `composable.ts`).

**Error: "Basic charts can plot at most 10,000 rows. Filter the data first or use a notebook."** Add a table processing step to filter or aggregate first, or draw the chart yourself in a notebook (`composable.ts`).

**Retrying fails with "The inputs have changed. Start a new run."** A retry must use the same inputs frozen by the original run. If the materials have changed, start a new run; the old run and its artifacts remain viewable (`retryRun`, `execution.ts`).

**After a restart the run shows "Interrupted" with the error "The service restarted and the execution result is unknown. Check for side effects before retrying."** The server can't tell how far a step got before the restart; for example, a notebook may already have written files. Make sure there are no duplicate side effects, then click **Retry** (`interruptUnfinishedRuns`, `execution-store.ts`).

**Most cell sources in an AI table are `unverified`.** A cell is marked `matched` only when the quote the model gave can be found exactly in the source text; when the source is a table, a chart, or can't be located, it is always `unverified`. This is by design: the server doesn't make up locations for the model (`verifyTableLineage`, `execution.ts`).

**Rerunning an extraction step fails with "The extracted table's column names, types, or units have changed. Check the output and reconfigure the downstream column mapping."** Downstream steps bind by column ID, and column identity is computed from name, type and unit. If the step's configuration hasn't changed but the set of columns has, downstream mappings may no longer be valid and need checking before you continue (`validateAiTableSchema`, `execution.ts`).

**Can an agent confirm a human check for me?** No. Confirming and answering clarification questions both require the initiator to be the member themselves; agents can only start, query, stop and retry (`confirmStep`, `answerStep`, `execution.ts`; the `research_workspace` tool, `apps/server/src/agents/tools/research-workspace.ts`).

**Downloading an artifact fails with "Artifact snapshot verification failed, so it can't be read."** The bytes on disk don't match the recorded length or SHA-256, meaning the file was modified externally or corrupted. The server refuses to return this content; restore the corresponding file under `STORAGE_DIR/.research-artifacts/` from a backup (`readArtifact`, `artifacts.ts`).
