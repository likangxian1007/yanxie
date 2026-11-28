---
title: My workspace and sharing
description: My workspace holds personal sessions that only you can see. This page covers starting a session, finding and organizing sessions, what's inside one, and how to share part of it to the Hub for the coordinator once you've thought it through.
group: "Collaboration"
order: 120
updated: 2026-11-25
---

**My workspace** is your own space. Each conversation here is a **personal session**, answered by a **personal agent** that works only for you. Other project members, the coordinator and thread agents can't see it. Use it to think something through on your own first: read a paper, check an experiment design, polish an abstract. When you're ready, pick the part the team should see and **share it to the Hub**.

To open it, click **My workspace** in the Work group of the sidebar, or press <kbd>G</kbd> then <kbd>W</kbd>.

| | Personal session | Hub / project thread |
| --- | --- | --- |
| Who can see it | Only you | Every project member |
| Who replies | Your personal agent | Coordinator / thread agent |
| Does the coordinator read it | No, unless you share part of it | Yes |
| Can you @-mention teammates | No | Yes |
| Which credits are used | Your personal credits only | Team credits first |
| Can it be deleted | Yes (your own only) | No, only archived |

## Layout

![My workspace: the session list on the left, the session and composer on the right](shots/workspace.webp)

- **Wide windows (1024 px and up)**: the session list on the left, the current session or the **New session** start page on the right.
- **Narrow windows and phones**: the list shows first; opening or starting a session goes full screen, and **All sessions** at the top left takes you back.
- **No sessions yet**: the start page is shown on its own.

A session's address is `/p/<project>/workspace/<session>`. Only you can open that link; anyone else sees "Session not found".

## Starting a session

:::steps
1. **Open the start page**: click **New session** above the session list. The first time you visit My workspace the start page is already open.
2. **Pick a role and model if you want**: under the input you can choose a model, reasoning effort and **Choose research role** (a profile). These apply from the very first turn.
3. **Write your first message**: the box says "Write down a question you want to think through first...". You can also send only a file.
4. **Send**: you'll see "Creating session"; the session opens as soon as it exists and the personal agent starts replying.
:::

The start page shows three examples under **For example**. Clicking one fills the input without sending it:

- Survey key work in this area from the past three years, with their datasets and limitations
- Check my experiment design for gaps in controls, variables, and metrics
- Rewrite this abstract in top-conference style, keeping the meaning

If you choose a research role, the examples change to that role's own starter questions.

:::note The first message creates the session
The session only exists once the first message is sent. Before that, commands such as `/clear`, `/compact` and `/stop` aren't available and you'll see "Available once the session starts. Send a message first." See [Slash commands](/guide/slash-commands).
:::

If creation fails you'll see "Couldn't start the session", along with a note that your text is still in the input box so you can send it again.

## The session list

The list is headed **My sessions** with a count. Sessions with recent activity come first, and pinned sessions stay at the top.

Each row shows:

| Part | Meaning |
| --- | --- |
| Status dot | The personal agent's status |
| Title | Session name; pinned sessions show 📌 |
| Time | Most recent activity |
| "Personal agent is replying" | A shimmering hint while the agent is replying |
| Label | A label you gave the session |
| "Forwarded to Coordinator" | You've shared from this session to the Hub |

### Search, filter and group

- **Search sessions**: matches the title, the current status text and the label.
- **Label filter**: show only sessions with one label.
- **Group by label**: the button next to the list heading toggles grouping. Sessions without a label go under **Unlabeled**. This preference is saved on this computer.
- **Archived**: archived sessions leave the main list and sit under **Archived** at the bottom; expand it to see them.

The search text, label filter, grouping and whether Archived is expanded are all kept in the URL, so they survive a refresh.

In the list, <kbd>↑</kbd> / <kbd>↓</kbd> move between sessions.

### Actions in the list

Hover a row to reveal the **⋯** button (always visible on touch screens), or right-click the row for the same menu. <kbd>Shift</kbd> + right-click keeps the browser's own menu.

| Action | What it does |
| --- | --- |
| Rename | Change the session title |
| Add label / Edit label | Pick an existing label or type a new one; suggestions come from project threads and your personal sessions |
| Pin / Unpin | Pinned sessions stay at the top |
| Copy link | Copies the session link; only you can open it |
| Forward to Coordinator / Forward to Coordinator again | Opens the **Share to workspace** dialog (see below) |
| Archive / Unarchive | Moves the session under Archived; the toast offers **Undo** |
| Delete | Deletes the session (see below) |

### Deleting a session

**Delete** asks "Delete this session?":

> Messages and outputs in "title" will be deleted too, and this can't be undone. To just put it away, use "Archive" instead.

After confirming you'll see "Session deleted" and return to My workspace. Delete only exists for your own personal sessions. Project threads are a shared team record and can only be archived; see [Threads](/guide/threads).

## Inside a session

From top to bottom:

1. **Header**: the session title, its status and "Started …". On the right are the **Share to workspace** button and the **More actions** menu.
2. **Stopped banner**: shown when the personal agent errored or was stopped; click **Continue** to resume.
3. **Plan**: only shown when the personal agent wrote a plan checklist. Collapsed to one line with the goal and progress (done / total). Expand it to edit the plan directly; finished steps fold away once there are more than two.
4. **Conversation**: your messages and the agent's. An empty session shows "No messages yet" and "Only visible to you."
5. **Input**: "Discuss with your personal assistant...", pinned to the bottom of the page.

### Renaming

Click the title to edit it in place (hovering shows "Click to rename"); up to 80 characters. <kbd>Enter</kbd> saves and <kbd>Esc</kbd> cancels. **Rename** in More actions does the same.

### More actions

- **Rename**
- **Mark as resolved / Reopen**: the same action as Archive / Unarchive in the list.
- **Copy link**: confirms with "Only you can open personal sessions".

### The input box

It works like the Hub and thread inputs: <kbd>Enter</kbd> sends, <kbd>Shift</kbd> + <kbd>Enter</kbd> adds a line, you can attach files or paste screenshots, and `/` at the start of the line opens the command menu. A few differences:

- You can't `@`-mention teammates in a personal session.
- `/forward` only works in personal sessions and is the same as **Share to workspace**. `/usage` isn't available here, because usage is counted per project.
- The toolbar shows the context usage ring: how close the personal agent is to automatic compaction. See [Slash commands](/guide/slash-commands).
- The credits hint shows personal credits only: "Personal chats only use your personal credits."
- While the agent is replying, the send button turns into a stop button.

Unsent drafts are kept per session, so switching sessions and coming back doesn't lose them.

:::note Standing rules don't apply here
The project's standing rules (Settings → Coordinator instructions → Standing rules) bind the coordinator and project threads only. Personal sessions are your own workspace and aren't constrained by them.
:::

## Sharing to the Hub

Once you've worked something out, hand part of it to the team: a card appears on the Hub and the coordinator picks it up.

### Where to start

- The **Share to workspace** button in the session header;
- **Share this message** under each message in the session, which pre-selects that message (or the passage you highlighted first);
- **Forward to Coordinator** or **Forward to Coordinator again** in the list menu;
- typing `/forward` in the input.

### Choosing what to share

The dialog is titled **Share to workspace** and explains: "Project members and the coordinator can see this preview. Selected attachments become independent project copies."

:::steps
1. **Select a message**: the latest message is selected by default. Click **Earlier messages** to load older ones.
2. **Keep the passage you want to share**: trim what the team shouldn't see, but what remains must be one continuous passage of the original. Otherwise you'll see "Select a continuous passage from the original message. Add your own comments in the note."
3. **Tick outputs and attachments**: outputs on that message (documents, meeting reports and so on) are shared as links with their existing permissions. Attachments are copied into the project; the originals stay where they are.
4. **Write a note**: tell the coordinator what you want the team to do, up to 5000 characters.
5. **Check the preview**: **Project members will see** is exactly what the Hub card will show. Click **Share** when it looks right.
:::

**Copy summary** copies the preview to the clipboard without sending.

After sharing you're taken to the card on the Hub. The session header then shows "Forwarded … to Coordinator · View in Hub", and the list row is marked "Forwarded to Coordinator".

### What actually leaves your workspace

- **Only the passage you kept, your note, the output links you ticked and copies of the attachments you ticked.** Nothing else from the session leaves your workspace, and the coordinator can't read the rest.
- Attachment copies are independent project files. Deleting the session later doesn't remove them.
- Outputs are shared as links and keep their access rules. A personal document has to be shared to the project from inside the document before the team can open it.
- The card's **Open original session** link is visible to, and opens for, you alone.

The coordinator then starts a new thread, merges it into an existing one, or simply notes it. If your note and the shared passage disagree, the note wins. See [Hub and coordinator](/guide/coordinator).

:::tip Say what you want in the note
The coordinator only sees the card. "Please start a thread to reproduce this approach and show the results to Prof. Wang" works far better than "have a look".
:::

## Troubleshooting

| You see | Why | What to do |
| --- | --- | --- |
| Guests can't create personal sessions | You're a guest in this project | Ask the owner to make you a Member |
| Couldn't start the session | Network or server problem | Your text is still in the box; send again shortly |
| Session not found | It was deleted, or it's someone else's personal session | Click **Back to my Workspace**; only the owner can open a personal session |
| Couldn't load the session / Couldn't load sessions | Network or server problem | Click **Retry** |
| Message not sent | Network down or credits exhausted | The draft is kept; fix the cause and resend |
| Couldn't update title | Network or permission problem | Try again |
| Select a continuous passage from the original message… | You removed something from the middle of the passage | Keep one continuous passage; put your own words in the note |
| The selected message has changed (shown in Chinese) | The original message changed after you opened the dialog | Close the dialog and choose again |
| The document isn't in the project yet (shown in Chinese) | You ticked a document that's still only in your personal space | Share it to the project from the document first, or untick it and share an excerpt |
| Selected attachment no longer available (shown in Chinese) | The attachment was deleted | Untick it |
| Could not share | Network or server problem | Click **Share** again; retrying the same share won't create a duplicate card |

## Related pages

- [Hub and coordinator](/guide/coordinator): how shared cards are handled on the Hub.
- [Team discussion](/guide/discussion): talk with teammates without the agents listening.
- [Slash commands, Skills and Profiles](/guide/slash-commands)
- [Project memory](/guide/memory)
- [Credits and billing](/guide/billing)
