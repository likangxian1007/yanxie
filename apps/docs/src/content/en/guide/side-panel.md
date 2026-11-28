---
title: "Side panel: threads, to-dos, activity and usage"
description: The side panel on the right lets you watch every project thread, the to-dos owed to the team, who is online and busy, and this project's usage, without leaving the page you're on.
group: "Collaboration"
order: 150
updated: 2026-11-25
---

The side panel is a column on the right of the page. It can stay open while you talk to the coordinator in the Hub, browse the thread list or change settings. It has four tabs:

| Tab | What it shows |
|---|---|
| Threads | Live status of every project thread; click one to open it in the panel |
| To-dos | Project to-dos: everything a member asked for, tracked until it's delivered |
| Activity | Online members, working agents, claims and conflicts, recent activity |
| Usage | Tokens and credits for this project |

## Opening and closing

- **Open**: click the **Expand side panel** button at the far right of the top bar. A number on it is the sum of conflicts plus pending Inbox items.
- **Close**: click the same button again (now **Collapse side panel**), or the × **Close side panel** in the panel's top right.
- **Opens by itself**: a link to a thread, a resource preview or a team discussion opens that content straight in the panel.

The panel stays open or closed as you move between pages in a project. A browser refresh closes it and returns it to the Threads tab.

### Wide and narrow windows

- When the browser window is **at least 1280 px wide**, the panel sits beside the main content and you can use both.
- In narrower windows (including phones) the panel slides over the content with a translucent backdrop. Click the backdrop or press <kbd>Esc</kbd> to close it. Keyboard focus stays inside the panel while it's open.

:::note Not available in specialized workspaces
When you open a **work page with its own panel**, such as a document, a research space, a group meeting report or a paper, the side panel closes and the top-bar button is greyed out with the hint "Specialized workspaces use their own panel". Go back to the Hub or the thread list to open it again.
:::

## Customizing the tabs

The **+** button at the right of the tab bar is **Show and reorder tabs**:

- **Tick** a tab to show it, untick to hide it.
- **Reorder**: on desktop, drag the handle on the left of a row. With the keyboard, focus a row and press <kbd>Alt</kbd> + <kbd>↑</kbd> / <kbd>↓</kbd>. On touch devices each row has **Move up** and **Move down** buttons.
- **Threads** is pinned first with a lock icon. It can't be hidden or moved.

Your choice **follows your account**, so you get the same tab order on another computer. On a bad connection the copy saved on this computer is used first, so nothing flickers.

If you hide the tab you're looking at, the panel falls back to Threads.

On the tab bar, <kbd>←</kbd> / <kbd>→</kbd> move between tabs and <kbd>Home</kbd> / <kbd>End</kbd> jump to the first / last.

## Threads

The Threads tab lists every **project thread** in this project. Your personal sessions aren't here; they live in [My workspace](/guide/workspace). The orange number on the tab is how many threads are **waiting on you** right now.

![The Threads tab of the side panel: the project's threads grouped by status](shots/side-panel.webp)

### The summary line

The top of the list has a one-line summary:

- Threads are waiting on you: "Alex, 3 threads are waiting on you". When they're waiting on you for more than one kind of thing, a breakdown follows, e.g. "Alex, 3 threads are waiting on you: 2 decisions · 1 reviews".
- None are waiting on you, but some are running: "All good, 5 threads in progress".
- Nothing at all: "All good. Ask anytime".

### What each row shows

| Part | Meaning |
|---|---|
| Status dot and text | Running, Awaiting your decision / Needs your review / Awaiting your reply, Waiting on someone, Paused, Stopped, Awaiting sign-off, Done, Idle |
| Title | The thread name; pinned threads show a pin, threads where the [coordinator is muted](/guide/goal-model-mute#muting-the-coordinator) show a crossed-out bell |
| Goal | If the thread has a standing goal: "Goal (In progress): …" |
| Current step | What the agent is doing, or the plan step marked in progress (✱) |
| Stall hint | When a running thread's agent has shown no activity for 10 minutes or more: "No progress for N min" |
| Progress | Plan steps done / total |
| Artifacts | How many outputs the thread has produced |
| Needs decision | How many decision cards are still unanswered |
| Viewers | Avatars of other members looking at it; marked when they're typing |

Waiting on you vs "Waiting on …": if any decision card, @-mention or conflict is waiting on **you**, the row says it's waiting on you. When it's waiting on someone else it says "Waiting on Sam", or names the first person and counts the rest. When it's waiting on you, the text says for what:

| Status text | When | What to do |
|---|---|---|
| Awaiting your decision | The thread has an unanswered decision card | Open the thread and answer the card |
| Needs your review | The agent delivered and it's awaiting sign-off | Check the outputs; mark resolved if satisfied |
| Awaiting your reply | Anything else, e.g. you were @-mentioned or it needs input | Open the thread and reply |

"No progress for N min" is only a hint. Every model call and tool use refreshes the agent's activity time, so 10 minutes of silence usually means it's stuck. Open the thread's Activity log, and stop and continue it if needed. The hint updates every minute.

### Three layouts

Three small buttons to the right under the search box switch the layout. Your choice is saved on this computer.

1. **Group by status** (default), in four groups:
   - **Needs your action**: waiting for your decision or reply, or the agent stopped and someone needs to step in;
   - **In progress**: the agent is running, waiting on someone else, or awaiting sign-off;
   - **Idle**: neither running nor waiting;
   - **Resolved**: archived threads, collapsed by default.

   Each group heading shows a count and can be expanded or collapsed; that state is also saved on this computer. An empty group shows a short note, such as "There are no threads in progress right now."
2. **Group by label**: one group per thread label, with per-status counts on the right of each heading (for example "2 Running · 1 Needs you"). Unlabelled threads go under **Uncategorized** at the bottom. Groups with only resolved threads also move to the bottom.
3. **List**: one flat list. Unresolved first, resolved folded into **Resolved** at the bottom.

Within any group, rows are ordered: waiting on you, then stopped and needing attention, then running, awaiting sign-off, idle and finally done. Ties are broken by most recent activity.

### Filtering and searching

- **All / In progress / Mine**: In progress shows unresolved threads that aren't idle. Mine shows threads you own.
- **Label chips**: a row of label buttons above the list, each with its unresolved count. A label with a thread waiting on you gets a small orange dot. Click the selected label again to clear the filter.
- **Search**: split on spaces; every term must match. Plain terms match the title, the label and the current step. A term starting with `#` matches labels only, so `#experiment` shows threads labelled "experiment". A lone `#` shows unlabelled threads.

### Opening a thread in the panel

Click a row and the thread opens inside the panel, so you don't leave your page. At the top:

- at the far left, a team discussion button that opens this thread's [Team discussion](/guide/discussion) (people only; agents can't read it);
- a **Back to threads** arrow;
- the thread title, with "Coordinator muted" next to it if applicable;
- a **Standing rules** button (shield icon, with the count when there are rules), which expands the rules the agent follows in this thread; see below;
- a **This thread's to-dos** button with the open count, which expands the thread's to-dos in place;
- **Open in full page**, which goes to the thread page;
- the **⋯** menu, the same as right-clicking a row, including **Branch into a new thread** (see [Threads](/guide/threads)).

The body has three tabs, **Discussion**, **Artifacts** and **Activity log**, and a **Reply to thread...** box at the bottom. Guests can read but not reply.

The URL now carries `?thread=…`. Send the link to a colleague and it opens the same thread in their panel.

#### A thread's standing rules

Expanding **Standing rules** lists every rule the agent follows in this thread on every turn. Rules marked **Whole project** come from Settings → Coordinator instructions → Standing rules and can only be deleted there; the rest belong to this thread. A rule added here applies to this thread only. Each rule can carry **blocked strings**: if one appears in the arguments of an agent tool call, that call is refused outright. Members can add and delete rules; guests can only view them; agents can record a rule only by quoting a member's message and can never delete one.

## To-dos

The To-dos tab holds **project to-dos**: everything team members asked Thinkloft to do, from request to delivery. It isn't the agent's progress checklist. It's a ledger of results that are owed:

![The To-dos tab of the side panel](shots/side-panel-todos.webp)

> Everything that needs doing is kept here until it's delivered: one is recorded when a thread starts, and the agent checks it off with evidence on delivery. It survives context compaction.

### Where to-dos come from

- **Automatic**: when you ask the coordinator to start a thread for something, it records a to-do from your message under that thread. These carry an **Auto-recorded** tag. As soon as the thread agent starts work (its first progress-checklist update), the to-do moves from Not started to In progress by itself.
- **Agents**: thread agents and the coordinator add and update to-dos as they work.
- **You**: type into **Add something to do…** and click **Add**. To-dos added here belong to the whole project; to-dos added inside a thread belong to that thread.

Each to-do is at most 300 characters. If the same thread (or the whole project) already has an unfinished to-do with exactly the same text, a duplicate isn't added.

### Reading a to-do

Each to-do is a small card. The status tag in its lower-left corner uses an icon, and cards are listed in this order:

| Status | Meaning |
|---|---|
| In progress (half-filled circle) | Being worked on |
| Stuck (red exclamation mark) | Waiting on someone; the card has a red border and a red line saying who or what it waits on |
| Not started (dashed circle) | Recorded but not begun |
| Done | Delivered; the green line underneath is the evidence |
| Abandoned | Won't be done; struck through, with a note giving the reason |

The first three count as open and are listed first. The last two fold into **N finished** at the bottom; click to expand.

Each to-do also shows its thread (click to open it in the panel; to-dos without a thread say **Whole project**), when it was last updated, and whether it was recorded automatically.

At the top is a summary such as "4 open · 6 done · 1 stuck" (the stuck count is red) and a green progress bar. Progress counts only open plus done. Abandoned items are left out.

The drop-down filters by **All**, **Asked by me** or a single thread.

### Marking a to-do done

:::steps
1. Click the check mark on the right of the card. The check mark and trash buttons are always visible.
2. A notice appears in the corner; click **Undo** there if you ticked the wrong one.
:::

Agents are held to more: to mark a to-do done an agent must write **evidence**, meaning what you actually got (a link, a file name, the reply that delivered it), and the server refuses the change without it. The evidence shows as a green line under the card. When an agent is stuck it sets the status to Stuck and writes who or what it is waiting on in the note, for example "Waiting for Dr. Lin to confirm the dataset licence"; it moves the to-do back to In progress once unblocked. A done or abandoned to-do can be reopened with **Reopen**, which sets it back to Not started.

### Deleting

Click the trash icon and confirm. After deletion the agent can't see it either. Only members can delete to-dos; agents can't.

:::tip Delete or mark done?
If the work is finished, ticking it is better: it stays on record under finished items. Delete is for entries that were wrong or aren't needed at all.
:::

### Why it's worth using

Agent conversations get compacted, and older requests can be summarized away. Project to-dos aren't affected:

- a thread agent sees every open to-do for **its thread** on every turn;
- the coordinator sees every open to-do for **the whole project** on every turn.

So what you asked for isn't forgotten after a long conversation. A project can have up to 300 open to-dos at once.

For how agents read and write this ledger, see [Standing goals and project to-dos (engineering)](/engineering/goal-todos).

## Activity

The Activity tab has four sections, top to bottom:

1. **Online members**: other people currently in this project, with a green dot on their avatar and a line saying what they're doing.
2. **Active agents**: the coordinator and thread agents running right now, who they're working for and what they're doing. Click one to go to the Hub or the thread. Up to 6 are shown.
3. **Claims & conflict warnings**: what agents and members have currently claimed (who is editing which section of which document). When claims overlap, a conflict banner appears with two buttons:
   - **Coordinate**: takes you back to the Hub with a message pre-filled asking the coordinator to sort out who does what. You review it and send it.
   - **Ignore**: dismisses the banner for you only.
4. **Recent activity**: the 30 most recent project events, such as who claimed what and whose claims overlapped. Documents, experiments and threads show their titles rather than IDs; agents show as "Coordinator", "<thread>'s agent" or "<person>'s personal agent". Rows that link somewhere are clickable.

Conflicts also reach both people as a **Conflict alert** in their [Inbox](/guide/inbox).

## Usage

The Usage tab shows this project's consumption. At the top you can switch the range: **7 days**, **30 days** (default) or **All**. The **Copy summary** button copies a text summary to the clipboard.

It contains:

- **Five figures**: project threads with usage, total tokens (and call count), cache hit rate, coordinator share, and credits spent (split into team and personal).
- **Token breakdown**: input (cache miss), input (cache hit) and output, plus a per-model table.
- **Daily trend**: tokens per day; hover a bar for that day's credits.
- **By thread**: usage per thread (and for your own personal sessions). Sort by share, tokens, credits or most recent use.
- **By member**: credits are charged to the member who made the request. Project owners and advisors see every member's breakdown; everyone else sees themselves plus a total for "other members".

If billing isn't turned on for the project, you'll see **Billing off**.

:::note Personal sessions are private
Other people's personal-session usage never appears in your list, and yours is visible only to you, marked as such.
:::

The same view is available as its own page at `/p/<project>/usage`; typing `/usage` in the Hub or a thread input takes you straight there. Credits follow the tokens actually used; 1 credit = 0.001 USD.

:::tip How close is one agent to compaction?
Usage shows what was spent. To see whether a particular agent's context is nearly full, look at the context usage ring on the input toolbar, or type `/context`. The ring turns yellow from 70% and red from 90% of the automatic-compaction line; click it for a breakdown and a **Compact now** button.
:::

## FAQ

**The side-panel button is greyed out.**
You're on a specialized work page such as a document, research space or group meeting report. Those have their own side panel. Go back to the Hub or the thread list.

**I hid Usage and want it back.**
Click **+** on the tab bar and tick Usage again.

**My personal sessions aren't in the thread panel.**
By design: the panel lists project threads only. Personal sessions are in My workspace.

**Who added the to-do tagged Auto-recorded?**
The coordinator, when it started the thread, based on the message you sent at the time. It stands for "the result you asked for". The agent marks it done with evidence when it delivers.

**Why must an agent give evidence to tick a to-do, but I don't?**
An agent's "done" has to be checkable: each to-do it finishes says what was delivered, so weeks later you can check without reading back through the conversation. When you tick one yourself you already have the result, so it takes one click, and the notice lets you undo a mistake.

## Related pages

- [Coordinator](/guide/coordinator)
- [Threads](/guide/threads)
- [Inbox and notifications](/guide/inbox)
- [Goals, default models and muting the coordinator](/guide/goal-model-mute)
