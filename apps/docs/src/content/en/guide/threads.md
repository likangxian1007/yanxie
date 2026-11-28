---
title: Threads
description: A thread is one concrete piece of work the coordinator splits out, owned end to end by a single thread agent. This page covers filtering the thread list, the Discussion, Outputs and Activity log tabs of the details page, the plan checklist, decision cards, stopping and continuing, branching into a new thread, a thread's standing rules, archiving, and muting the coordinator.
group: "Collaboration"
order: 110
updated: 2026-11-25
---

A thread is one concrete piece of work the coordinator splits out of a request, such as "Graph contrastive learning literature review" or "Reproduce MedSegDiff". Each thread has its own **thread agent**, responsible from start to delivery. It's the only agent that speaks in the thread; the coordinator never posts there.

You can open a thread from three places:

- **A thread card on the Hub**: click the card and the thread opens in the side panel on the right, without leaving the Hub.
- **The Threads tab of the side panel**: every thread in the project, grouped by status.
- **Threads in the Resources group of the sidebar**: the full thread list page, where you can search, filter and switch to the board view.

## Thread status

Each thread has a status dot. Its color and text are the same on cards, in the list and on the details page.

| Status | Meaning | What you need to do |
| --- | --- | --- |
| In progress | The agent is running or queued | Nothing; wait for the result |
| Needs your action | A decision card hasn't been answered | Open the thread and answer the "Awaiting your decision" card |
| Awaiting sign-off | The agent delivered a result and is waiting for someone to look | Check the outputs; if you're happy, mark it resolved |
| Done | The thread has been marked resolved | Nothing |
| Error | The agent stopped on an error this turn | Check the Activity log, then click **Continue** or reply |

When the agent stops working, the top of the details page shows one of two situations:

- **Paused**: an error or running out of steps, with the work not finished. The banner says "The agent stopped before finishing" and marks which checklist step it stopped at.
- **Stopped**: someone stopped this turn by hand. The banner says "Agent stopped", explaining "Someone stopped this run, and queued wake-ups were canceled too."

In both cases you can click **Continue** on the banner to have it carry on, or reply "continue" below.

## Thread list

Click **Threads** in the sidebar to open the list page. At the top is a row of filters:

![The thread list: filter by status or tag; switch between list and board at the top right](shots/threads.webp)

| Control | What it does |
| --- | --- |
| Search titles or labels | Filters by title or label |
| Status drop-down | All, In progress, Needs your action, Awaiting sign-off, Done, Error, each followed by a count |
| Label drop-down | Show one label only, or only **Unlabeled** threads; appears only when the project has labels |
| Show resolved | Resolved threads are hidden by default; turn this on to include them |
| Group by label | In list view, groups threads by label |
| List / Board | List shows one thread per row; Board splits them into five columns by status |

The list columns are title, status, owner and updated time. Pinned threads come first; the rest are sorted by most recent activity.

The board view lays out five columns: In progress, Needs your action, Awaiting sign-off, Done and Error. On a phone, swipe left and right to switch columns.

:::note Can't find a thread?
Resolved threads are hidden by default. If the filter result is empty, the page says "N resolved threads are hidden. Turn on "Show resolved" to see them." Click **Show resolved** under the message.
:::

When the project has no threads yet, the list page shows "No threads yet" and a **Make a request in the Hub** button. Threads can only be started by the coordinator from requests on the Hub; you can't create one by hand on the list page.

### The Threads tab in the side panel

The Threads tab of the side panel is better for keeping an eye on things while you chat. A sentence at the top tells you the overall picture, for example "All good, 3 threads in progress" or "2 threads are waiting on you". Below it you can:

- Search threads; type `#label` to see only threads with that label.
- Switch between **All**, **In progress** and **Mine**. **Mine** is the threads working for you.
- Use the dropdown at the start of the label row to switch the layout: **By status**, **By label** or **List**. Your choice is remembered.
- Click a label chip to see only that label (including its sub-labels); the number on the chip is the thread count.
- Click **Tidy** on the right to ask the coordinator to tidy up threads; see [Tidying threads](#tidying-threads) below.

Grouped by label, threads form a collapsible tree: one group per top-level label, sub-labels indented below, and threads without a label last under "Unlabeled". In status and list layouts each row shows a coloured label badge after the title.

When grouped by status there are four groups: "Needs your action", "In progress", "Idle" and "Resolved", with Resolved collapsed by default. "Needs your action" holds threads waiting for a decision, waiting for review, and threads that have stopped.

## Thread details

Click a thread in the list to open it in the side panel. Click **Open in full page** in the panel to go to the full details page.

![Thread details: the agent's reply, output links and run summary, with a composer for follow-ups](shots/thread.webp)

The top of the details page shows the thread title, status, label, the rules tag, "Started by so-and-so", the creation time and the last activity time. If the thread has a goal, "Goal" and the goal status appear under the title. The rules tag reads "N rules" (or "Rule" when there are no rules yet); click it to view and add this thread's standing rules. See [Standing rules](#standing-rules) below.

Buttons at the top right:

- **Edit title** (pencil icon): titles are at most 80 characters.
- **Pin / Unpin**: once pinned, the thread appears in the **Pinned** section of the sidebar and at the top of the list.
- **More actions**: Mark as resolved (or Reopen), Copy link, Mute coordinator, Stop agent (appears while the agent is running).

**Branch into a new thread** isn't in the details page's more actions. Open it from the "⋯" menu (or right-click) on the thread list, a thread row in the side panel, or the thread details in the right pane; see [Branching into a new thread](#branching-into-a-new-thread) below.

Below are three tabs.

### Discussion

The conversation in the thread: the thread agent's replies, decision cards, and additions from you and teammates. The placeholder of the input box at the bottom is "Reply to thread...".

- The thread agent treats anything said here as instructions to it, whoever you address.
- To add requirements, change direction or answer a question, just reply.
- When the thread is resolved, the placeholder changes to "Adding conditions will reopen this discussion", and sending a message reopens the thread.
- The small ring on the input box toolbar is the thread agent's context usage. Turning yellow (from 70%) or red (from 90%) means it's nearing the automatic compaction line; click it to **Compact now**. See [Slash commands](/guide/slash-commands#context-usage).
- To save the whole conversation, type `/export` to download it as a Markdown file.

:::tip When to talk in the thread and when on the Hub
Additions and follow-up questions about this thread go in the thread, where the thread agent receives them directly. Something new goes back to the Hub, so the coordinator can decide whether to start a new thread. If you only want to talk it over with teammates and not have the agent hear it, use [Team discussion](/guide/discussion).
:::

### Finding papers and citations

When you ask a thread to "find some papers on X", the agent queries OpenAlex, Crossref, arXiv and Europe PMC (biomedicine) directly, and a **Search funnel** card appears in the conversation:

- Four numbers across the top: retrieved N → deduplicated M → included K → in library J. The line below shows how many each source returned; a source that returned nothing is marked red.
- Below are the included papers: title (opens the DOI or arXiv page), authors, year, venue and citation count; papers with free full text are tagged "Open access".
- Click **Add** next to a paper to put it in the team library. The PDF is downloaded and parsed automatically, and the button changes to **In library**, which opens the reader. Guests can only view.

Citations in agent replies show as small numbers [1] [2]. Hover (tap on a phone) to see the source: a library passage shows the original text, a file shows its name, a message shows an excerpt, a web page shows its URL. Click **Jump to source**, **Go to message** or **Open file** to go there; a library passage opens the reader with that paragraph highlighted. If the source was deleted or you lack access, the card says so.

### Outputs

The Outputs tab has two parts:

- **Outputs**: documents, files, research space records, group meeting reports and links the agent delivered with its replies. Only the latest delivery of the same object is shown. Files have a version history button next to them.
- **Changes**: every write or edit the agent made, for example "Rewrote the "2 Graph contrastive learning" section of "Literature review"", with characters added and removed and whether it succeeded.

The number next to the tab name is the total of outputs and changes. The **All documents** link at the bottom goes to the project's documents page.

If the thread has unanswered decision cards, "Pending decisions · N" appears at the bottom of the Outputs tab. Expand it to answer them right there.

### Activity log

The Activity log tab is for people who want the details: what the agent read, what it changed and how it went, recorded turn by turn.

- **Plan**: the thread agent's progress checklist; see the next section.
- **Current agent**: status (Idle, Queued, Working, Awaiting your reply, Paused, Stopped), what it's doing, the model in use, input and output token counts and cache hits. While the agent is running there's a **Stop agent** button here.
- **Step list**: each turn is labelled "Round N". Expand it to see which tool each step called, with arguments and results. Click **View reasoning** to see the agent's thinking, and **View messages received this round** to see what it read this turn.

Two kinds of step stand out:

- **Out of steps**: this turn used up its steps, and the platform continues automatically.
- **Stopped on error**: this turn hit an error. If the cause was insufficient balance, there's a **Top up** link next to it.

## Plan checklist

The first thing a thread agent does when it starts is write a plan, and it refreshes the plan after every step. The checklist markers:

| Marker | Meaning |
| --- | --- |
| ✓ | Done, usually with a result, for example "✓ Screened by abstract, kept 14" |
| ✱ | In progress |
| ○ | Not started |

The step just completed is shown in bold. The current step and progress bar on the thread card both come from this checklist.

### Editing the plan yourself

Members can edit the plan directly (guests can't):

:::steps
1. **Open the editor**: on the **Plan** card in the Activity log tab, click **Edit plan**; if there's no plan yet, click **Write plan**.
2. **Change the steps**: you can edit the **Goal**, edit each step's text, move steps up and down, delete them, or click **Add step**. Click the marker in front of a step to switch it between done, in progress and not started.
3. **Save**: click **Save plan**. The agent continues with the new plan on its next turn.
:::

If the agent also updated the plan while you were editing, you'll see "The agent updated the plan while you were editing. Saving will overwrite it with your version." Click **Load latest plan** to see what it changed first. If the plan is too long, you'll be asked to remove some steps before saving.

## Decision cards

For forks in the road that only a member can decide, the thread agent posts a decision card:

- At the top are "Awaiting your decision" and the question, for example "Should §2 of the survey be organized by method or by task?"
- Below are 2 to 4 options, each saying what happens if you pick it; the recommended one carries a **Recommended** tag.
- At the bottom is the reason for the recommendation.

Clicking an option submits it, with the message "Answered. The agent will continue in this direction." After you answer, the card collapses to one line showing "Selected: option", who chose it and when.

A few things to know:

- Decision cards don't block work. The agent goes ahead with the recommended option first; only an irreversible step waits for your answer.
- The decision card also goes to the **Inbox** of the person the thread is working for.
- You can also answer by typing in the thread, and the agent closes the card for you.
- Guests can't answer decisions; the card shows "Guests can't answer decisions." below it.

## Stopping and continuing

If the agent goes off track, or you want to change the request first, you can stop it at any time:

- **Stop run** under the thread card on the Hub.
- **Stop agent** in the details page's more actions, or the **Stop agent** button in the Activity log.
- The stop button on the right of the input box (appears while the agent is replying).
- Type `/stop` in the input box.

After it stops you'll see "Agent stopped", explaining "Reply in the thread to have it continue." To have it carry on, click **Continue** on the banner, or reply with a new request.

How to tell it's stuck: on a thread row in the side panel, a running thread with no new activity for 10 minutes or more shows "No progress for N min". Every model call and tool use by the agent refreshes its activity time, so a long stretch without a refresh usually means it's stuck on some step. Check the Activity log first, then decide whether to stop it.

## Branching into a new thread

When you want to try another direction without interrupting the thread in progress, you can branch a new thread off it. The new thread carries the original thread's conversation up to now and continues on the same model; the original thread stays exactly as it is and keeps going, and neither affects the other.

![The ⋯ menu at the top right of a thread page, where "Branch into a new thread" lives](shots/thread-menu.webp)

:::steps
1. **Open the menu**: click "⋯" on the thread list, a thread row in the side panel, or the thread details in the right pane, or right-click the thread, and choose **Branch into a new thread** (described as "Start a parallel line with the conversation so far; the original is untouched").
2. **Write a title**: **New thread title** can be left empty; it defaults to "Original title (branch)", at most 80 characters.
3. **Say what to do (optional)**: in **What should the new thread do (optional)**, spell out the direction, for example "Rerun with a Transformer baseline and compare", up to 8000 characters. If you fill this in it starts right away; otherwise the new thread waits until you write in it.
4. **Click Branch**: you'll see "Branched into "New title"", and the new thread opens directly.
:::

What the new thread takes and what it doesn't:

| Carried over | Not carried over |
| --- | --- |
| Every completed turn of the original thread agent's conversation (if the original is running, the turn in progress isn't included) | Messages, outputs and decision cards in the original thread's discussion (the new thread starts with a note) |
| Model, reasoning effort, research role | The original thread's token usage (the new thread starts from 0) |
| Summaries already produced by compaction | The original thread's to-dos and Team discussion |

The new thread's first entry is a system note, "so-and-so branched the new thread "New title" off "Original title"", and it works for you. Branching doesn't wake the coordinator.

A few limits:

- Only project threads can be branched; personal sessions can't.
- A thread can't be branched before its thread agent has started working (no agent conversation yet).
- Guests don't see this menu item.

## Standing rules

Some requirements aren't one-off; they're "from now on, never…": don't change `fig-final.png`, don't tune on the test set, don't send raw data outside. Write these as **standing rules**. The agent follows them every turn, and they aren't lost after context compaction.

Rules have two scopes:

- **Whole project**: the coordinator and every project thread follow them. Manage them in Settings → Coordinator instructions → Standing rules; see [Hub and coordinator](/guide/coordinator#standing-rules).
- **This thread**: only this thread's agent follows them. Manage them from the "N rules" (or "Rule") tag next to the title on the details page, or the **Standing rules** button at the top of the thread details in the right pane.

Both places list every rule the agent follows in this thread: the ones marked "Whole project" come from settings and can't be deleted here; the rest belong to this thread.

### Adding a rule

- **Say it in the conversation**: just say "from now on, don't…" in the thread, and the thread agent records it in your own words that turn, with "Recorded by Thinkloft from so-and-so's message" next to the rule.
- **Add it by hand**: write the rule in the rule box (for example "Don't change fig-final.png", up to 500 characters), optionally fill in **Blocked strings (optional, comma-separated)**, and click **Add**.

**Blocked strings** are exact text the rule explicitly forbids, such as file names or dataset names. Each rule can have at most 10. If any of them appears in the arguments of one of the agent's tool calls (case-insensitive), that call is refused outright, and the agent gets an explanation and tells you about it. A rule without blocked strings shows "Guides behavior only, blocks no text" and relies on the agent to follow it.

:::warning Blocked strings guard against forgetting, not deliberate workarounds
Blocking matches literal text. It stops the agent from forgetting a rule in a long conversation, but it can't stop deliberately split-up or reworded text. For data that truly must not be touched, also isolate it with permissions.
:::

### Deleting a rule

Click the × to the right of the rule. Only members can delete rules; the agent can't delete them, and it can't invent rules either: it can only record what a member actually said. Guests can only view. A project (including all its threads) can have at most 50 rules.

## Labels

Labels keep similar threads together, for example "Literature", "Experiments" and "Writing". The coordinator labels each thread when it opens it, reusing a label the project already has and only creating a new one when none fits. You can change it:

- Right-click a thread in the list, or use more actions, and choose **Add label** or **Edit label**.
- In the dialog you can pick from **Existing labels** or type a new one, or choose **Remove label**.

Labels can have two or three levels separated by "/", for example "Literature/Survey" or "Experiments/Baselines". A sub-label has its parent's colour; filtering by "Literature" includes "Literature/Survey", and searching `#Survey` finds it too.

### Tidying threads

Labels drift as threads pile up. Click **Tidy** in the Threads tab of the side panel and the coordinator reviews every thread and posts a tidy card on the Hub listing the changes it suggests:

- add labels to threads that have none;
- merge labels that mean the same thing, for example "Lit review" into "Literature", moving their sub-labels too;
- mark threads resolved that are finished and have been quiet for more than 3 days. Threads still running or waiting on someone are never proposed.

Each item carries a reason.

:::tip
Nothing on a tidy card happens by itself: untick what you don't want and click **Apply N**; **Dismiss** changes nothing. If someone changed a thread after the card was posted, that item is skipped rather than overwritten.
:::

Saying "tidy up the threads" to the coordinator on the Hub does the same.

## Archiving (marking resolved)

When the work is finished and nobody owes a next step, the thread agent marks the thread resolved itself. You can also do it by hand:

- Details page: More actions → **Mark as resolved**.
- List right-click menu: **Archive**, described as "Mark as resolved and move to "Resolved"".

Both are the same action. The confirmation offers **Undo**. Resolved threads don't appear in the list by default; turn on **Show resolved** to see them. Their status becomes Done. To restore one, choose **Reopen** on the details page or **Unarchive** in the list menu, or just send a message in the thread and it reopens automatically.

When someone else marks a thread resolved, the person who started it gets ""Title" is done" in their **Inbox**.

:::warning Project threads can't be deleted
Project threads are shared team records. They can only be archived, not deleted. **Delete** in the list menu appears only on your own personal sessions; see [My workspace](/guide/workspace).
:::

## Muting the coordinator

Sometimes you want to work directly with the thread agent without the coordinator stepping in to nudge or reassign. You can mute the coordinator for that thread:

- Details page More actions → **Mute coordinator**, described as "The coordinator stops messaging, nudging, or interrupting it (it can still read it)".
- Or type `/mute` in the thread input box.

Once muted, a "Coordinator muted" tag appears next to the title, and the thread gets a system note. Click the tag, choose **Unmute coordinator**, or type `/unmute` to undo it. After unmuting, the coordinator first reviews what happened while it was muted before following up. `/mute` and `/unmute` only work in project threads. See [Goals, models and muting](/guide/goal-model-mute).

## Other actions

- **Copy link**: send it to project members; opening it takes them straight to this thread.
- **Pin**: pin threads you check often, and they're always a click away in the **Pinned** section of the sidebar.
- **Team discussion**: the Team discussion button in the thread page's top bar opens this thread's own discussion channel, for people only. See [Team discussion](/guide/discussion).
- **This thread's to-dos**: when the thread is open in the side panel, you can expand the to-dos linked to it.
- **Export conversation**: type `/export` in the thread input box to download the conversation as a Markdown file; at most the earliest 2000 messages are exported. The thread's Team discussion messages are exported too; see [Slash commands](/guide/slash-commands#details-of-a-few-commands).

## Troubleshooting

| What you see | Why | What to do |
| --- | --- | --- |
| Thread doesn't exist or was deleted | The link is broken, or you don't have permission to view it | Click **Back to all threads**; make sure you're a project member |
| Couldn't load thread | Network or service problem | Click **Retry** |
| This turn ended without a reply | The agent finished without leaving a message | Click **Retry** or reply |
| The last step failed | A tool call failed | Check the reason in the Activity log; add materials if needed |
| Couldn't resume the agent | The session no longer exists | Replying "continue" below also wakes it |
| Your browser blocked clipboard access. Copy it from the address bar instead. | The browser blocked Copy link | Copy it from the address bar by hand |
| No progress for N min | A running thread has had no new activity for 10 minutes or more | Check the Activity log; if needed, stop it and click **Continue** |
| Couldn't branch | The thread has no agent conversation yet, or it isn't a project thread | Branch after the thread agent has started working |
| No **Branch into a new thread** in the menu | You're a guest, or this is a personal session | Guests should ask the owner to change their role |
| Couldn't add it (when adding a rule) | The rule is empty or over 500 characters, it has more than 10 blocked strings, or the project already has 50 rules | Shorten the rule, or delete old rules you no longer need |
| The agent says a call was blocked by a standing rule | The arguments contained a rule's blocked string | If it's really needed, delete or edit that rule first, then let it continue |

## Related pages

- [Hub and coordinator](/guide/coordinator)
- [Side panel](/guide/side-panel)
- [Inbox](/guide/inbox)
- [How an agent turn runs (engineering)](/engineering/turn)
