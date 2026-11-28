---
title: Publish a personal paper to a project
description: Publish a paper from your personal library, with the notes, annotations and Q&A you pick, as a project copy, or append them to the same paper already in the project
group: Research
order: 320
updated: 2026-11-25
---

Papers, notes, highlights and Q&A in your personal library are visible only to you. To let project members use them, **publish to project**: the project gets an **independent copy**, and later edits to or deletion of your personal original don't affect what you published.

The entry point is the reader in your personal library (`https://co.thinkloft.io/app/library/<paper>`): the **Publish to project** button on the second row of the header, next to a note that the item is visible only to you and publishing creates a separate project copy.

:::tip Publishing is not moving or sharing
- **Publish**: copy from your personal library into the project's team library; the two copies change independently from then on.
- **Move**: My papers in project ↔ Team library; the same item changes ownership.
- **Share**: give people access to one of My papers in project by person or by link; they see the same item.

See [Library](/guide/library) for the three kinds of ownership.
:::

## Two ways to publish

| Mode | When | Result |
| --- | --- | --- |
| **New project copy** | The project's team library doesn't have this paper yet | Copies the paper details, PDF, parse results and the reading records you tick into a new team paper |
| **Append to an existing paper** | The team library already has the same paper (same DOI, arXiv ID or PDF) | Keeps the project's title, PDF and text, and only appends the notes, annotations and Q&A you tick |

The dialog checks the target project for candidates automatically and, if it finds any, asks you to pick one to append to.

## Steps

:::steps
1. **Open the dialog**: click **Publish to project** in your personal library's reader. The dialog is titled "Publish paper to project".
2. **Choose the target project**: the list only shows projects that aren't archived and where you aren't a guest. If there are none, the dialog says there are no projects to publish to and suggests joining one with write access or creating a new one.
3. **Check for candidates**: the dialog checks the project's existing papers.
   - No candidate: it creates a new project copy.
   - Candidates found: pick one to append to. Archived candidates are marked and must be restored first. If the project paper has just changed, re-check the candidates.
4. **Review the PDF and parse summary**: for a new copy it says whether a separate PDF copy is included or only the paper details (with no PDF, you can upload one in the project library later), plus the number of parsed paragraphs and tags. When appending, the project's existing PDF is kept and not copied or replaced.
5. **Choose reading records**: nothing is selected by default. Tick notes, team write-ups, highlights, comments and Q&A individually.
6. **Preview**: click **Preview selected text**. The dialog warns that the full text below will be visible to project members.
7. **Confirm**: click **Confirm publish** for a new copy, or **Confirm append** when appending.
:::

## What gets copied

Private reading records are not included by default. In detail:

| Content | New copy | Append |
| --- | --- | --- |
| Title, authors, year, venue, abstract, DOI, arXiv ID, link, tags | Copied | Not copied; project values kept |
| PDF | A separate copy is stored in the project | Not copied; the project PDF is never replaced |
| Parse results (structure, paragraphs) | Copied | Not copied; project text kept |
| Ticked notes / team write-ups | Current text copied | Appended |
| Ticked highlights / comments | Copied | Appended only if both PDFs match |
| Ticked Q&A | Copied, sources checked one by one | Appended, sources checked one by one |
| Temporary translations, legacy single notes, private editing history | Not copied | Not copied |

Details:

- **Notes**: only the notes you tick are published (none by default). A legacy single note must first be copied into a separate note in the reader before it can be selected.
- **Citation key**: a new copy gets a citation key that doesn't clash in the project, and it's locked from then on.
- **Attribution**: copied notes, annotations and Q&A keep their source attribution. A published Q&A shows whose personal Q&A and which version it came from, and who published it.
- **Parse status**: if the personal paper was parsed, the copy is "Ready". Without parse results the copy is "Failed" with "No parsing results are available yet. You can re-parse it in the project Library."; without a PDF it's "No PDF" with "Only paper information is published this time; there is no PDF yet."

## Rules for appending

- Before appending, the dialog compares the two PDFs: either they match and the selected records can be appended, or the versions differ (or can't be checked), in which case highlights and comments can't be appended and quoted locations in Q&A are checked one by one.
- The project's title, PDF and text are kept. A version you already published is skipped; an updated personal version is appended as a new record and never overwrites team edits. Team records that were deleted aren't restored by publishing again.
- If the PDFs differ, the server says "The two PDF versions differ, so highlights and annotations cannot be appended. You can publish a write-up instead; the project PDF will not be replaced." Turn the annotation into a write-up with **Make write-up** and publish that instead.

## After publishing

On success the dialog shows:

- New copy: "Published. Project members can now see this paper."
- Append: a summary of the notes, annotations and Q&A added, how many already-published versions were skipped, and that the team's existing content was kept.
- Links to open the project copy or view the project's existing paper.

Publishing is safe to retry. If the network drops, click **Retry publish**; if it actually succeeded, the dialog says the publish already completed and found the project copy created earlier, and no second copy is made.

:::note Who can do what
- The publisher must be a member of the target project with edit access; guests are refused ("Publishing a paper requires write access to the project.").
- Archived projects don't appear as targets.
- An archived personal paper must be restored first; a paper still parsing must finish.
- The published copy is an ordinary team paper and follows the team rules in [Library](/guide/library).
:::

## Costs

Publishing only copies data. It doesn't call a language model or use credits (`apps/server/src/modules/library/publication.ts`).

## Common problems

- **"The project does not exist or you are not a member."** → The target project was archived or deleted, or you're no longer a member. Pick another project.
- **"Please restore the archived personal paper first."** → Your personal original is archived. Import the same paper again to restore it, then publish.
- **"The paper is being processed. Publish after processing finishes."** → The personal paper is still parsing. Wait until it is "Ready" or "No PDF", then reopen the dialog.
- **"The personal paper has been updated. Reopen the publish dialog to review its content."** → The personal paper changed after you opened the dialog. Close and reopen it.
- **"The selected note changed after preview. Preview again before publishing." / "The selected highlight or annotation changed after preview. Preview again before publishing."** → You edited something after previewing. Click **Preview selected text** again.
- **"The selected annotation belongs to a different PDF version and its location needs confirmation, so it cannot be published yet."** → The annotation was made on an older PDF. Untick it, or publish it as a write-up.
- **"The project already has candidates for this paper. Please choose a target to append to."** → The project already has this paper; you must append instead of creating another copy.
- **"The project paper has changed or been archived. Refresh the candidates and check again." / "The target was deleted or no longer matches this paper. Please check again."** → The append target was edited, archived or deleted after you checked. Re-check the project papers.
- **"Select the notes, annotations, or Q&A to append."** → Nothing is ticked in append mode. Select at least one item.
- **"The personal PDF content has changed. Upload it again before publishing." / "The personal PDF is missing. Upload it again and republish."** → The PDF in your personal library is missing or doesn't match its record. Upload the PDF again in the personal reader.
- **"This publish ID is already used for other content. Please reopen the publish dialog." / "The previously published project copy has been deleted. To publish again, reopen the publish dialog."** → You retried from a stale dialog. Close and reopen it.
- **"The project already has the same paper or a pending publish request. Please check the project Library."** → Someone added the same paper to the project at almost the same time. Refresh and append instead.
