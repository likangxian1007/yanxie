---
title: Group meeting reports
description: Draft a group meeting report from a date range or from hand-picked sources, then edit, finalize, export or save it as a shared doc
group: Materials & Writing
order: 270
updated: 2026-11-24
---

You don't have to scroll back through a week of chat to build your meeting outline. **Group meeting report** can start a draft in two ways:

- **From a date range**: pick "This week", "Last week" and so on. Thinkloft gathers the project threads, discussions, research spaces and document changes from that period and hands them to a model, which writes a draft with a fixed structure.
- **From sources**: tick a few documents, files or discussion messages (up to 20). Thinkloft freezes the version of each one as it is right now and builds a collaborative document the whole group can edit.

You'll find it in the left navigation under **Resources**: expand the collapsible **Research** group and click **Group meeting report** (the URL looks like `https://co.thinkloft.io/app/p/<project>/reports`). It sits next to Research spaces, not in the Materials group.

## The three statuses

Every report carries a status badge, both in the list and on the detail page:

| Status | Meaning | What you can do |
| --- | --- | --- |
| **Generating** | The model is writing. The page shows "Gathering context for this period" and a skeleton animation | Wait. You can't edit the content or finalize |
| **Draft** | Done, or a blank report you created yourself | Edit the content, rename, regenerate, finalize, save as shared doc |
| **Final** | The confirmed version, shown read-only | Click "Revert to draft" to edit again. You can still export and save as shared doc |

The list page has **Search reports** (searches titles) and a status filter (All statuses / Draft / Generating / Final). The **Preview** link at the end of each row lets you read a report without leaving the list.

:::note Who can do what
Every project member can read reports. Generating, editing, finalizing and deleting need edit access. Read-only members don't see the "Generate report" button, and if generation fails they see "Ask a member with edit access to retry." See [Members, roles and invitations](/guide/members).
:::

## Generate a report from a date range

![The report list](shots/reports.webp)

:::steps
1. **Open the dialog**: on the Group meeting report page, click **Generate report** in the top right (if there are no reports yet, the button is in the empty state in the middle of the page).
2. **Switch Sources to "Project activity for this period"**: the **Sources** setting at the top of the dialog defaults to "Selected sources". To generate from a date range, choose **Project activity for this period** first.
3. **Pick a range**: the presets are **This week**, **Last week**, **Last 2 weeks**, **This month** and **Custom**. The actual range and its length in days are shown below the buttons.
4. **Check the title**: the default title is "组会汇报 · 11月18日–11月24日" (Group meeting report plus the dates). Change it if you like, up to 120 characters.
5. **Add instructions (optional)**: for example "Focus on ablations; keep the advisor version concise". Up to 2,000 characters.
6. **Decide whether the AI writes the first draft**: the **Auto-generate draft** switch is on by default and the button reads **Generate**. Turn it off to create an empty report instead; the button then reads **Create draft**.
7. **Submit**: you land on the report's detail page. With auto-generation it shows "Generating" first and usually turns into a draft after a minute or two.
:::

### How the date range is calculated

- Weeks start on **Monday**. "This week" is this Monday through today. "Last week" is last Monday through last Sunday. "Last 2 weeks" is the 14 days ending today. "This month" is the 1st of this month through today.
- A custom range needs both a start and an end date, the end can't be earlier than the start, and the range can be at most one year. If something is off, the dialog says so right away ("Select a start and end date", "End date can't be before start date", "The range can be at most one year") and the Generate button stays disabled.
- The server reads dates in **Beijing time (UTC+8)**: the start day begins at 00:00 and the end day runs to 23:59:59.

### What Thinkloft reads

The model only sees the project records the server has put together for this period. It has no tools and can't look up anything else. What goes in (`apps/server/src/modules/reports/context.ts`):

| Content | What is included | Limit |
| --- | --- | --- |
| Project basics | Project name, members and roles, project instructions | — |
| Project memory | An excerpt of `MEMORY.md` | 3,000 characters |
| Threads | **Project threads** created or active in the period, with label, status, owner and latest progress checklist | 100 threads |
| Timeline and thread messages | Agent-visible messages from the Workspace timeline and project threads in the period, 400 characters each | Latest 200 |
| Research spaces | Research records that changed in the period: question, work items, actual runs, source snapshots, findings with supporting and counter evidence | 200 work items, 100 runs |
| Decision cards | Decision cards from the period, plus any still unanswered at the end date | 30 cards |
| Documents | **Team-space** documents changed in the period (not archived), 300-character excerpt each | 50 documents |

**Never** included: side chats, conversations in My workspace, and personal-space documents. The assembled records are capped at 60,000 characters. When they're over, sections are trimmed in this priority order: research spaces > threads > messages > decision cards > documents > project memory. Anything dropped is marked in the records as "N more omitted for length".

### What the draft looks like

The structure is fixed and the five section headings never change (`apps/server/prompts/report.md`). The draft is written in Chinese:

```markdown
# <项目名> 组会汇报（<开始日> 至 <结束日>）

> 草稿，由研协根据项目记录生成，请汇报人核对后使用。

## 本期进展        (Progress this period)
## 关键结果与证据  (Key results and evidence)
## 问题与风险      (Issues and risks)
## 待导师决定      (For the advisor to decide)
## 下期计划        (Plan for next period)
```

The writing rules, so you know what to check:

- Every progress item, result and issue links back to its source: the thread, document, research record or the exact message.
- Numbers are copied from the records without rounding. Numbers, papers or conclusions that aren't in the records are not written; the draft says plainly that the records don't contain them. If a conclusion is missing it says "结论未填写" (conclusion not filled in) rather than drawing one for the author.
- Failed runs and results that don't support the hypothesis are listed too.
- An empty section gets a fixed sentence, such as "本期未记录到问题。" (no issues recorded this period).
- Attribution is kept separate: AI summaries and inferences are labeled as such and never presented as something a member did.
- Your instructions change emphasis and order, but not the five headings or the "only facts from the records" rule. If an instruction conflicts with the records, the draft follows the records and notes the conflict in place.
- The body is usually 40 to 120 lines, sized for a 5 to 10 minute talk.

At the bottom of the page, the collapsible **What this report draws on** section shows the date range and how many threads, discussion messages and document changes the report used.

## Start a draft from chosen sources

Use this when the meeting is about "just these three things".

### From the Generate report dialog

:::steps
1. **Open Generate report**: **Sources** is already set to **Selected sources**.
2. **Search and tick**: type in "Search files, documents and discussions". Candidates are non-archived team-space documents, project files, and messages members posted in project discussions (the 30 most recent of each). You can tick up to 20; once you hit the limit the rest are greyed out.
3. **Decide on AI drafting**: with **Auto-generate draft** on, the model reads the text and figures of your sources and writes a first draft. With it off, the source excerpts are laid out as a draft as-is.
4. **Submit**: a **team-space collaborative document** opens automatically, and the group keeps editing it there.
:::

Note the hint in the dialog: "Your selections go into a shared draft. AI drafting allows the project model to read the selected text and figures."

### From the source itself

You don't have to go to the reports page first. Choose **Use in meeting draft** from a source's "⋯" menu. You'll be taken to the reports page with the Generate report dialog open and that source already ticked:

| Source | Where the menu is |
| --- | --- |
| Document | Document page, top right **More actions** (⋯) → Use in meeting draft (not available for personal-space documents) |
| Message in the Workspace or a thread | The message's **More actions** (⋯) → Use in meeting draft (not available in private sessions) |
| File attached to a message | The "⋯" next to the file (tooltip "Use file …") → Use in meeting draft |

The same menu also has "Analyze this source" and "Discuss with team". Those quote the source into the composer and have nothing to do with reports.

### Sources are frozen

So the report always points at the version you discussed in the meeting:

- **Documents**: a version named "组会草稿取材" (meeting draft source) is saved automatically, and the report links to that version (`?version=…`). Later edits to the document don't change what the report cites. See [Change proposals, comments and version history](/guide/proposals).
- **Files**: a snapshot is frozen. Text files contribute their first 5,000 characters. PDFs have their text extracted. Images go to image reading, which is asked for the caption, axes, legend and visible values.
- **Discussion messages**: the message body (plus any attached summary), up to 5,000 characters.

With AI drafting on, a final "取材出处" (sources) section lists each source's link and the version time it was taken from.

:::warning Check numbers in figures yourself
No vision model is configured on the hosted service, so image reading is OCR only: printed text in a figure is read, but curve shapes and bar heights are not. Open the original to check any conclusion drawn from a chart.
:::

## Edit, finalize and export

![A report: Markdown on the left, preview on the right](shots/report-detail.webp)

### Editing a date-range report

In Draft status the detail page is a Markdown editor:

- On wide screens you write Markdown on the left with a live preview on the right. On narrow screens (phones) switch with the **Edit / Preview** toggle at the top; if there's already content, Preview is shown first.
- **Autosave**: it saves one second after you stop typing. The status moves through "Unsaved changes", "Saving..." and "Saved". If a save fails you'll see "Couldn't save" with a **Retry** button.
- Click the title to rename. <kbd>Enter</kbd> saves, <kbd>Esc</kbd> cancels.
- Someone else editing at the same time: if you aren't typing, the page follows their changes. If you are, your text is kept and you're notified; if saves collide you'll see "Conflict to resolve" and can merge as prompted.
- The body can be up to 200,000 characters.

### Editing a sources-based report

Here the report body *is* the collaborative document; clicking the title in the list opens the document directly. Several people can edit it at once, comment on selected text and @mention owners, which makes it the natural place to record the **conclusions, action items and owners** agreed in the meeting. See [Rich-text docs](/guide/rich-text) for the editor.

These reports can't be regenerated and their body can't be edited from the report page. The API answers "请在已有协作稿里继续编辑" (keep editing in the existing shared draft). To start over, create a new one.

### Finalize and revert

- **Final**: the report becomes read-only and you see "Finalized".
- To change it again, click **Revert to draft**.

### Regenerate

In Draft status, **Regenerate** lets you give new instructions. The popover warns "Regenerating will overwrite the current content." Your manual edits will be replaced, so save as shared doc or export first if you want to keep them.

If documents used by the report (rich text, LaTeX, sheets) or research spaces change after the report was generated, a yellow banner appears at the top: "May be out of date: after the report was generated, '…' changed, so the numbers and conclusions may no longer match the report." It lists up to 8 sources and offers **Regenerate from latest**. Slides and the report's own saved document don't count.

### Save as shared doc, export, delete

| Action | Where | Notes |
| --- | --- | --- |
| **Save as shared doc** | Top of the detail page (in "⋯" on phones) | Creates a team-space rich-text document from the current body and shows "Saved as shared doc". Afterwards the button becomes **Open shared doc** |
| **Export Markdown** | "⋯ More actions" | Downloads a `.md` named after the title. If the body has no top-level heading, the title and date range are added |
| **Delete report** | "⋯ More actions" | The confirmation reads "Deletion is permanent. Copies saved as collaborative documents will remain available." |

To present it as slides, create a slide deck and use its AI action "Write a group meeting report from project context", or start from the "Group meeting report" template. See [Slides](/guide/slides).

## Ask the Coordinator to draft it

You can also just tell the Coordinator in the Workspace: "Draft last week's group meeting report, focus on the ablations." The Coordinator has a dedicated drafting tool that works exactly like generating from a date range on the page, and the report shows up in the Group meeting report list. See [Workspace and Coordinator](/guide/coordinator).

## Cost

Generating a report makes one call to a reasoning model (up to 16,000 output tokens per call). Credits are charged for actual usage, and the payer is the member who started the generation (`apps/server/src/modules/reports/service.ts`). Reports go to the cloud model by default; if the deployer has configured a local model, a privacy redaction pass runs on the local machine before anything is sent to the cloud. See [AI in documents and local models](/guide/doc-ai). Writing by hand with Auto-generate draft off costs nothing. See [Credits, top-ups and usage](/guide/billing).

## Common snags

**Stuck on "Generating"**
A minute or two is normal. If the server restarted during generation, the job is lost and the report stays in Generating. Either start editing the body (it switches back to Draft automatically) or click **Regenerate**.

**"Generation failed: No LLM API key (LLM_API_KEY) is configured, so automatic generation isn't available yet. …"**
The deployer hasn't configured a platform model. Write it by hand for now, or ask an admin to configure one and then click Regenerate.

**"Generation failed: Insufficient credits. Please top up first"**
The payer is out of credits. Top up, or ask a team admin to allocate credits, then click **Retry**.

**"Generation failed: The model returned no content. Try regenerating later."**
The model returned an empty result. Try again shortly.

**"Generating. Edit it again later." / "Generating. Try again later."**
While generating you can't edit, finalize or start another generation. Wait for it to finish.

**"请选择课题成员可访问的文档" (choose a document project members can access) / "所选讨论已不可用" (the selected discussion is no longer available)**
A ticked document was moved to a personal space, or the message was deleted. Pick a different source.

**"The report has no body yet. Generate or write content before saving it as a document."**
An empty report can't be saved as a document. Write something first.

**"协作稿已移到个人空间，请向所有者申请访问" (the shared draft was moved to a personal space; ask the owner for access)**
Someone moved the report's linked document into their personal space. Ask the document owner.

**The report doesn't mention something I said in a side chat or My workspace**
That's by design: side chats and My workspace never go into reports. Post the key points in a project thread or the Workspace if they should be included.
