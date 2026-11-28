---
title: Results
description: Publish real results from your project as result cards that keep the original instruction, main figure, caption, run details, method basis and attachments together, with files pinned and checksummed at publish time
group: Research
order: 335
updated: 2026-11-25
---

**Results** holds the real results your research group produced in its own project. A result card contains:

- the **task name** and the member's **original instruction**, quoted word for word;
- the **main figure** in a window frame that shows its filename;
- a paper-style **caption**, shown as "Fig. 1 | (a) …; (b) …";
- one monospace line of **run details**: software / model · scale · duration · key numbers;
- an optional **method basis**: base model, method source, parameter source, rationale, all values and convergence, each of which can link one file;
- **attachments** such as data, code and logs, each shown with its SHA-256 checksum.

Open it from the **Research** group in the **Resources** section of the left sidebar and click **Results** (the address looks like `https://co.thinkloft.io/app/p/<project>/results`).

:::note Files are pinned when you publish
Publishing copies the main figure, attachments and any files the method basis links to into snapshots and records their SHA-256. If the original project files are later changed or deleted, the card stays the same. Snapshots are verified again whenever they are read and refused if they don't match. You can't replace a snapshot after publishing; to change the figure, publish a new card.
:::

## Publish a result

There are three entry points, and they all lead to the same result.

:::steps
1. **From the Results page**: click **Publish result** in the top right (or in the middle of the page when there are no results yet). Enter the task name and original instruction, choose the main figure and attachments from the shared project files, write the caption and run details, fill in the method basis if you need it, then click **Publish**.
2. **From a file**: on a file card in a thread or the coordinator feed, click "⋯" → **Publish as result**. The same dialog opens with an image placed as the main figure or any other file added as an attachment. If you came from a thread, the thread is recorded as the source.
3. **From a research space**: under a step's run results, click **Publish as result** next to the latest version. That pinned artifact becomes the main figure and the research space is recorded as the source.
:::

You can also ask the AI in a thread to "publish this as a result". The thread agent calls `publish_result`, copies your words as the original instruction, writes only captions and numbers that can be checked against the files, and links the card in its reply. **The AI only publishes when you explicitly ask. It never publishes on its own, and it never marks a result as checked or makes it public for you.**

:::tip Personal files can't be published
The publish dialog lists shared project files only. Files under `personal/` don't appear, and the AI can't read them. Move a file into the shared project folder first if you want to publish it.
:::

## Check, make public and feature

| Action | Who can do it | Notes |
| --- | --- | --- |
| **Mark checked** / **Uncheck** | Members, advisors, owner | There is no automatic review. After looking at the data and figure, mark the card as checked by hand; the card shows who checked it. Editing the text clears the mark, so it needs checking again. |
| **Edit text** | Members, advisors, owner | Only the task name, original instruction, caption and run details can change. Edits are version-checked, so if someone else just changed the card you are asked to refresh. |
| **Make public** / **Make private** | Advisors, owner | Making a card public creates `https://co.thinkloft.io/app/r/<code>`, which anyone can view without signing in. The page shows only the result and the project name. Making it private breaks the link immediately; making it public again reuses the same link. |
| **Feature on website** | Platform admins | Applies to public results only. Featured results appear in the "Real results" section of the website and disappear automatically when made private. |
| **Delete** | The publisher, advisors, owner | Deletes the card and its snapshots and breaks the public link. The original project files are not affected. |

Guests can view results but can't publish, check or change them.

The public page leaves out member accounts, the source thread, the project id and the files' paths in the project. Attachments can still be downloaded and show their checksums. **Open in Thinkloft** in the top right takes project members back into Thinkloft, signing in first if needed.

## FAQ

| You see | Why | What to do |
| --- | --- | --- |
| "The main figure must be a PNG, JPEG, WebP or GIF image" | The main figure you chose isn't a raster image (SVG and PDF don't work either) | Export it as PNG and choose it again; put tables and PDFs in attachments |
| "Project file … not found" or "Research artifact … not found" | The file was just deleted or renamed, or it is a personal file | Refresh and choose again; move personal files into the shared project folder first |
| "Each file must be 20 MB or smaller" or "Files on one result card can total at most 60 MB" | The files are too large | Export the figure as a compressed PNG; keep large datasets in the project and attach a summary table |
| "Someone else changed this result. Refresh and try again" | Someone edited the same card while you were editing | Refresh, then edit again |
| "Only the publisher, the project owner or an advisor can delete a result" | You didn't publish this card | Ask the publisher or the owner to delete it |
| No **Make public** in the menu | Making a card public needs advisor or owner rights | Ask an advisor or the owner |
| The public link shows "Link has expired" | The result was made private or deleted, or the project was archived | Ask a project member for a new link |
| "The result file failed its integrity check and can't be read" | The snapshot on the server doesn't match its recorded SHA-256 (disk damage or tampering) | Publish a new card and report it to whoever runs your server |
| The AI in a thread says "This turn wasn't started by a member, so a result can't be published" | Scheduled tasks and automatic coordinator follow-ups aren't started by a member | Send "publish the result" in the thread yourself |

Related: [Research spaces](/guide/research), [Threads](/guide/threads), [Members, roles and invites](/guide/members).
