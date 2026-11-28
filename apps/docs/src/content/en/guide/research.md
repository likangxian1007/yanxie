---
title: Research spaces
description: Organize materials, notes, data tables and images on a canvas, and chain AI processing, human checks and Notebook steps into re-runnable flows
group: Research
order: 330
updated: 2026-11-25
---

A research space is the workbench for one piece of research. Materials, notes, data tables and images sit on the same canvas, connected by links that show how they relate. You then attach processing steps such as "organize into notes", "extract a table" or "plot" to the inputs and run them. Each run pins the input versions and output versions, so results are traceable and can be re-run.

Find it in the left navigation under **Resources → Research → Research space**, URL `https://co.thinkloft.io/app/p/<project>/research`. The page has two views at the top:

- **Workspaces**: the list of research items, one workspace each.
- **Research materials**: a project-level list of materials (`?view=sources`) that several research items can reference.

## Research statuses

The list can be searched, filtered by status and sorted by most recently updated, oldest updated or title.

![The research list](shots/research.webp)

| Status | Meaning |
| --- | --- |
| Planned | Not started yet |
| Active | In progress |
| Paused | On hold |
| Completed | A conclusion has been reached |
| Abandoned | No longer pursued |

## Create a research item

:::steps
1. **Open the dialog**: click **New research** in the research space list.
2. **Fill in the name and research question**: the name defaults to an untitled research item; the **Research question** can be added later. It's shown at the top of the workspace.
3. **Link a material (optional)**: pick a project resource as the first material, or choose not to link one for now.
4. **Create**: click **Create research** to open the workspace. If the research was created but the material couldn't be linked, the dialog says so and lets you retry or open the research first.
:::

:::warning Personal materials must be in the team space first
When linking materials you can only choose resources in the team space (team docs, team papers, project files, Notebooks and so on). The picker says "Add personal materials to the team space first, then link them to the research space." Papers in your personal library must first be [published to the project](/guide/library-publish); My papers in project must first be moved to the team library.
:::

## What a workspace holds

Click **Add** at the top left of the workspace to create one of seven kinds of content:

![A research workspace: steps and artifacts on the canvas](shots/research-detail.webp)

| Content | Use |
| --- | --- |
| **Mixed draft** | Ordered blocks mixing text, materials and excerpts; good for drafting an analysis |
| **Note** | Plain text / Markdown note; drafts are kept locally while offline |
| **Data table** | A collaborative sheet whose rows and columns processing steps can read directly |
| **Image** | Upload an image, or receive one as a plotting step's output |
| **Material** | Link a project resource, or upload a file (the project original is kept, up to 20 MB) |
| **Processing step** | Processes its inputs and produces a note, data table or chart |
| **Group** | Frames related content together |

### Canvas and list

- Switch between **Canvas** and **List** at the top right. Narrow screens and searches always use the list.
- Drag cards on the canvas to move them. **Tidy layout** arranges them automatically; **Undo** reverts the latest move, grouping or link (<kbd>Ctrl</kbd>+<kbd>Z</kbd> works too).
- Select two items and click **Link** to add an optional description of the relation. Ordinary links only express research meaning and never trigger execution.
- Select several items and click **Group** to put them in one group.
- Select one item and press <kbd>Enter</kbd> to open it.
- If several people moved the same card at once, both the local and server positions are shown so you can keep the local one or use the server's.

## Processing steps

Processing steps are the part of a research space that runs. Open a step and pick its processing action first:

| Action | Description |
| --- | --- |
| **AI processing** | Write a processing goal and choose expected outputs (note, data table, chart; multiple allowed, or none to let the AI decide). Quick suggestions: organize into notes, extract a table, table processing, draw a chart, free goal |
| **Human check** | The run pauses at this step until a member confirms or edits the candidate content and writes a check record |
| **Notebook (existing step)** | A legacy step that runs code cells of a chosen [Notebook](/guide/notebooks). New steps can't select it |

Then add inputs under the step's inputs: content from the workspace, or an output of an upstream step. Connecting one step's output to another step's input forms a processing flow; flows can't form a cycle.

Table processing and plotting use exactly one table input:

- **Table processing**: keep columns, deduplicate by column, filter (equals, greater than, contains, missing…), sort, and group with count, sum or mean.
- **Plotting**: bar, line or scatter chart; choose the x-axis column, y data columns, axis labels (with units) and how to handle missing values.

Under the advanced settings you can lock the table-processing or chart parameters so automatic planning won't change them.

## Runs & results

:::steps
1. **Open the run panel**: click **Runs & results**, or select some processing steps on the canvas and click **Run selected steps**.
2. **Choose the scope**: tick a single step, or select the connected flow to include its upstream and downstream steps.
3. **Review the configuration**: the panel lists each step's inputs, upstream outputs and expected outputs, and explains anything missing.
4. **Start**: click **Check and start**.
5. **Follow along**: run records show each step's status: queued, running, waiting for human confirmation, completed, failed, stopped or interrupted. You can **Stop**, and after a failure you can continue from the failed steps.
:::

Outputs are labelled by origin: AI draft, computed output, or member record. Every output is versioned; open the latest result and its evidence, and download a pinned earlier version. If an input changes after a run, the result is flagged for review.

For a **single-step run**, the upstream must be a pinned, successful version: choose a version under the input's upstream output version.

### Save and reuse plans

Once a flow is set up, give it a plan name and click **Save plan**. Later, choose it under **Reuse plan**, swap the inputs and start it with the current inputs to run the same steps on new material. Each save adds a new version of the plan.

## Research materials

The Research materials view lists materials shared across all research in the project:

- **Add material**: the type can be a project file, document, paper, Notebook, manual bibliography entry or URL. Adding a URL only saves the link, not a copy of the page.
- **Import file**: saves the original first (up to 20 MB), then imports it as an editable document; the two are linked automatically.
- Materials can be archived. When an original changes, conclusions that cite it are flagged for review.

## Evidence and conclusions

The **More** menu at the top right of a workspace has:

- **Edit name and question**.
- **Evidence & analysis**: materials, excerpts, codebook and conclusions. Conclusions show whether a human confirmed them, how many supporting excerpts, counterexamples and background items they have, and whether updated evidence needs review.
- **Historical content**: read-only content from the old research record format.
- **Export Markdown / JSON / CSV**.

:::note Who can do what
All project members can open research spaces and view runs and results. Creating research, adding and editing content, rearranging the layout and running steps need edit access. Guests are read-only. While offline the page shows a local cache, and note drafts stay on your device until you're back online.
:::

## Costs

- **AI processing** steps call a language model. They run in the background, so the cost is charged to the **project** and paid from the project creator's credits (`apps/server/src/modules/research/execution-runners.ts`).
- **Table processing** and **plotting** are computed directly by the server, without a language model or a Notebook kernel (`apps/server/src/modules/research/composable.ts`).
- **Human checks** don't use credits.

See [Credits and billing](/guide/billing).

## Common problems

- **"Add personal materials to the team space first, then link them to the research space."** → You tried to link a personal item. Publish it or move it to the team space first, as above.
- **"Processing flows can't form a cycle." / "Execution dependencies contain a cycle."** → Your connections make a step depend on itself indirectly. Remove one processing connection.
- **"This processing step needs a table as input. Extract it into a sheet first."** → Table processing or plotting has a non-table input. Produce a data table with an "extract a table" step first.
- **"{step} needs the upstream to run first, or select a pinned output version in its settings."** → In a single-step run the upstream has no usable version. Run the upstream first, or select the connected flow and run them together.
- **"{step} has no plot columns configured. Open the step to finish setup."** → The plotting step has no x or y columns. Open it and complete the configuration.
- **"This step's output is connected downstream. Remove the connection before switching the processing action."** → A downstream step still uses this output. Remove that connection first.
- **"An action or input has an unsaved local draft. Open the content and save it first."** → One input has an offline draft. Open and save it.
- **"The action configuration has changed. Review it again before starting."** → Someone edited the step before it started. Click **Check and start** again.
- **"The model didn't provide a readable actual artifact."** → The model's reply didn't match the output format (or just said "done"). Rewrite the processing goal and run again.
- **"No notebook kernel is configured on the server, so computations can't run."** → Legacy Notebook steps need a kernel and this server has none. Use AI processing or table processing instead.
- **"Someone else changed the research details. Compare and choose a version."** → The name or research question was edited at the same time. Compare in the dialog and keep the server version or save your local draft.
