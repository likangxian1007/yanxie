---
title: Change proposals, comments and version history
description: Review an agent's change proposal change by change before merging, discuss selected text in rich-text documents, and compare or revert with version history
group: Materials & Writing
order: 250
updated: 2026-11-24
---

When people and agents write together, three things help you keep quality under control:

- **Change proposals**: by default an agent doesn't edit the body directly. It submits a proposal; members accept or reject each change, then merge.
- **Comments**: in a rich-text document, select a passage, discuss it, @mention teammates and mark it resolved when done.
- **Version history**: versions are saved automatically while you edit, and you can save one by hand. You can compare or revert at any time.

For the document list, sync status and sharing, see [Documents and live collaboration](/guide/docs).

## Change proposals

### When a proposal appears

When an agent uses its tools to edit a document or a Notebook, Thinkloft doesn't write the change into the body. It copies the body as a draft, applies the same edit to the draft, and creates a change proposal. The agent writes to the body directly only when:

- the document was created by that same agent (its own new draft doesn't need another review);
- the document is **Slides**: slides don't support proposals, so the agent edits directly, and versions are still saved automatically;
- the project turned on **Let agents write directly** in **Settings → Versions & proposals**.

When the same agent thread edits the same document again, the changes stack onto its proposal that is still open, and any accept/reject decisions you already made are kept. Until the proposal is merged or closed, the body doesn't change. If the agent reads the document again, it reads the current body, without the proposal's changes.

### Where you see it

- **On the document or Notebook page**: a purple bar below the header says "3 changes awaiting your decision" (or "2 open proposals with 7 changes" when there are several), with **View changes** on the right.
- **In the thread**: the agent links the proposal when it delivers its work. The link opens the same proposal page.

**View changes** opens the proposal page at an address like `https://co.thinkloft.io/app/p/<project>/proposals/<proposal>`. **Back** at the top left returns to the document or Notebook.

### Reading the proposal page

The summary at the top shows:

- the title, by default "修改「document title」" (generated on the server, so it is in Chinese);
- the target, for example `Document "Weekly report"`. Click it to open the body;
- the counts: "Total: 5 changes: 2 accepted, 1 rejected, 2 pending". If there are conflicts, it also shows how many conflict with the content;
- the agent's explanation (stacked edits are joined in order).

Below that is the list of changes. Each change is a card labeled "Change 2/5" plus its kind. How the content is split depends on the type:

| Target | One change is | Label on the card |
| --- | --- | --- |
| Rich-text document | one or more adjacent top-level blocks (paragraphs, headings, lists, tables...) | Added content / Deleted content / Changed content |
| LaTeX paper | one or more lines of source (shown in monospace) | Added content / Deleted content / Changed content |
| Sheet | one cell, old value → new value | Cell Sheet1!B3 |
| Notebook | one cell, matched by cell id | Added cell / Deleted cell / Changed cell |

In text changes, deleted content is struck through and marked "−", added content is marked "+", and a short unchanged passage above and below gives context.

### Accept or reject each change

:::steps
1. **Decide each change**: every card has **Accept** and **Reject** at the top right. A click takes effect immediately; clicking the same button again puts it back to pending. Everyone sees the same decisions.
2. **Choose how to merge**: three buttons are pinned to the bottom of the page:
   - **Accept all and merge**: rejected changes are left out; everything else (accepted and pending) goes into the body.
   - **Merge accepted (N)**: only the changes you accepted. Undecided ones count as not applied.
   - **Close proposal**: merge nothing. The proposal stays viewable after closing.
3. **Confirm**: the dialog says how many changes will and won't be merged. Click **Merge**.
4. **Check the result**: you'll see "Merged N changes". The top of the page changes to **Merged into the content**, saying who merged how many, how many were not applied, and how many were skipped because of conflicts. Each card is marked **Merged**, **Not applied** or **Skipped (conflict)**.
:::

A version is saved before and after the merge (**Pre-merge backup** and **Merged proposal**), so you can always compare or revert in [version history](#version-history). Anyone editing the document sees the merged content in real time.

Handling a proposal needs **Can edit** permission on the document. Guests and people with view or comment access can only look; the cards show the accepted/rejected marks. An archived document can't be merged into: "The document is archived. Restore it before merging."

### Merging and conflicts

After a proposal is made, someone may have edited the body. Merging is a **three-way merge**: taking the body as it was when the proposal was made as the base, Thinkloft carries your selected changes onto the body as it is now.

::diagram[proposal-merge]

- **Rich text and LaTeX**: a change is merged when the blocks (or lines) it replaces are still in the current body unchanged and their position can be matched. If the position moved but the content appears exactly once in the body, it can still be merged. Pure insertions go after the preceding block (or before the following one), provided that block hasn't been edited.
- **Sheets**: the new value is written only if the cell still holds the proposal's old value.
- **Notebooks**: cells are matched by id. A cell is changed or removed only if its source still equals the old value; added cells go after the cell that preceded them.
- If the body already matches the proposal (someone made the same edit by hand), the change counts as merged and isn't written twice.
- Anything that doesn't line up is a **conflict**. The card shows **Conflict**; hovering explains "This spot was edited after the proposal was made and will be skipped when merging".

If you merge while there are conflicts, a dialog says "Some changes conflict with the content":

- **Skip conflicts and merge**: the conflicting changes are left alone and the rest is merged. Skipped changes aren't lost; they remain visible on the proposal page.
- **Cancel**: nothing is written. You can reject the conflicting changes, or ask the agent to redo them against the latest body.

When the body changes, the proposal page recalculates conflicts by itself; you don't need to refresh.

### Letting agents write directly

Project owners and advisors can turn on **Let agents write directly** under "How agents make edits" in **Settings → Versions & proposals**. Agents' edits then take effect immediately, which suits early drafting. Versions are still saved automatically, so you can revert in version history. Other members can only view this setting.

The same page has a **Code repository** setting: a coding project can link a GitHub repository. Agents only create branches and open PRs there, never merge; review and merging happen on GitHub, done by people.

## Comments

Inline comments are currently available only in **rich-text documents**. To discuss a sheet, slides or LaTeX paper, reference the document in a thread or in the Hub.

### Starting a comment

:::steps
1. **Select text**: select the passage you want to discuss.
2. **Click Comments**: click **Comments** in the floating toolbar above the selection or in the top toolbar, or press <kbd>Ctrl</kbd>+<kbd>Alt</kbd>+<kbd>M</kbd> (<kbd>⌘</kbd>+<kbd>⌥</kbd>+<kbd>M</kbd> on a Mac). Without a selection you'll see "Select some text before commenting".
3. **Write it**: a box appears in the comments panel, quoting the selected text. Click the submit button or press <kbd>Ctrl</kbd>+<kbd>Enter</kbd>; <kbd>Esc</kbd> cancels.
:::

Once posted, the commented text is highlighted in the body. Clicking the highlight or the comment card locates the other.

### The comments panel

At 1024 px and wider, the comments panel is a column to the right of the editor; narrower windows get a drawer that slides in from the right. On phones, the status bar at the bottom of the body also has a **Comments** entry with the unresolved count.

The panel has **Unresolved** and **Resolved** tabs, each with a count. Each thread shows:

- the quoted text. If the original text is deleted, the quote is struck through and marked **Original text deleted**, but the comments stay;
- the first comment and all replies, with avatar, name and time. Comments written by agents appear here too;
- for resolved threads, who resolved it and when.

### Reply, @mention, resolve

- **Reply**: click a comment card and a reply box appears below. Replying to a resolved thread reopens it automatically (the box says "Replying will reopen this comment").
- **@mention**: type <kbd>@</kbd> in a comment or reply to open the member list. Use <kbd>↑</kbd> <kbd>↓</kbd> to choose and <kbd>Enter</kbd> or <kbd>Tab</kbd> to confirm. The mentioned person gets an item in **Inbox** that jumps straight to the comment. When someone replies to your comment, you're notified too.
- **Resolve**: the check mark at the top right of a thread marks it resolved; click **Reopen** to undo. Only a whole thread (its first comment) can be resolved, not a single reply. Resolving also marks the thread's notifications as handled.
- **Delete**: from a comment's **⋯** menu choose **Delete reply** or **Delete comment thread**. Deleting a thread removes all of its replies. You can delete only your own comments; project owners and advisors can delete anyone's, and so can the owner of a personal-space document.

Commenting, replying and resolving need **Can comment** or higher. Archived documents are read-only.

:::tip Comments are stored separately from the body
A comment's position is stored outside the body, so comments never become part of the text and aren't included in a Markdown export. When surrounding text is edited, the highlight moves with the original text; when the whole passage is deleted, the thread shows **Original text deleted**.
:::

## Version history

### Opening version history

Click **Version history** (the clock icon) in any document header. The version list slides in from the right (from the bottom on phones). Notebooks and files in thread outputs have their own version history, which works the same way.

Newest versions come first; the top one is marked **Latest**. Each entry shows its note, a kind badge, who created it and when:

| Badge | When it's saved |
| --- | --- |
| Auto snapshot | On creation, and as you keep editing: at least 5 minutes apart for the same document. If the content is identical to the latest version, nothing new is saved |
| Manual save | When you click **Save version** |
| Pre-revert backup / Revert | When you revert: one before, one after |
| Pre-merge backup / Merged proposal | When a change proposal is merged: one before, one after |

Archived documents no longer get automatic versions.

### Saving a version by hand

Save a version at key moments (before a submission or a group meeting) to find it later. In the box at the top of the version list, write a note such as "Final draft before submission" (up to 200 characters; it can be empty) and click **Save version**. You'll see "Saved as a version". This needs edit permission.

When you hand a team document over with **Analyze this source**, **Discuss with team** or **Use in meeting draft** from the **⋯** menu, Thinkloft first saves a version noted "Version cited in discussion". The link in the discussion carries `?version=`, so opening it shows that exact version.

### Comparing

Click any version in the list to open it. Three tabs are at the top:

- **Compare with current** (default): this version → the current content.
- **Compare with another version**: choose another version from the dropdown; the older one goes on the left.
- **Content**: just this version.

The comparison depends on the type: rich text by paragraph, LaTeX by line, sheets by cell and Notebooks by cell. **All versions** goes back to the list.

### Reverting

:::steps
1. **Pick a version**: in the version detail, click **Revert to this version** (needs edit permission).
2. **Confirm**: the dialog explains that the current content is saved to history first and the result is saved as a new version. Click **Revert**.
3. **Done**: you'll see "Reverted" and "The previous content was saved as "Pre-revert backup"". If the current content is identical to the latest version, no extra backup is made, and the message tells you which version it matches.
:::

Reverting never deletes a version, so you can always switch back. Anyone editing sees the change immediately.

:::warning When you can't revert
- The document is archived: "The document is archived. Restore it before reverting." Restore the document first.
- For files larger than 5 MB, versions record only the size: "This version only recorded its size, not its content, so it cannot be reverted."
:::

## FAQ

**The agent says it's done, but the body hasn't changed.** Its edit became a change proposal. Use **View changes** below the document header; the body changes only after you merge.

**Merging keeps reporting conflicts.** Someone edited the same spot after the proposal was made. Use **Skip conflicts and merge** for the rest, then ask the agent to redo the conflicting changes against the latest body.

**I can't find the comment button.** Comments exist only in rich-text documents. You also can't comment with view-only permission, as a guest, or on an archived document.

**I want back a paragraph someone deleted.** Open version history, find a version from before the deletion, check it with **Compare with current**, then revert — or just copy the paragraph back.

For engineering details, see [Versioning and merging](/engineering/versioning) for storage and the merge algorithm, and [Claims](/engineering/claims) for claims and conflict warnings.
