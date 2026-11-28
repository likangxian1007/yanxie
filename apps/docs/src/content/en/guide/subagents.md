---
title: "Subagents: letting an agent split the work"
description: Agents in threads, personal sessions and the coordinator can hand independent small tasks to background subagents that run in parallel and only return their conclusions. This page covers when that happens, how to follow progress in the card and the graph, how to stop them, how to ask for them in a message, and the limits and billing.
group: "Collaboration"
order: 117
updated: 2026-11-25
---

When a job splits into independent pieces and each piece needs a lot of reading, an agent can hand those pieces to **subagents**. Each subagent searches and reads in the background with its own context and returns only its conclusion. The agent that sent them out (the **main agent** below) does not have to wade through dozens of pages of search results itself, and the pieces move forward at the same time.

Three kinds of main agent can send out subagents:

- the thread agent of a project thread;
- a personal session in My workspace;
- the coordinator on the Hub.

Subagents never appear in the conversation and never talk to you. What you see is always the main agent's delivery after it has put the pieces together. Subagent progress shows up in the "subagents" card next to the main agent's work card and in the relationship graph.

## When it is used

The main agent decides on its own. Typical cases where it sends subagents:

| Example | Why it fits |
| --- | --- |
| Search three research directions and list representative papers from the last three years | The directions are independent, each needs many search results, and the main agent only needs the lists |
| Read a few papers each and fill in a method comparison table | Each paper must be read through; the main agent only needs a few cells per paper |
| Check where a set of numbers comes from | Each number is verified on its own; the answer is "correct / not correct + source" |

Cases where it does not:

- **Small things**: one or two searches answer it faster directly.
- **Strong dependence on the previous step**: if step two depends on step one's conclusion, nothing can run in parallel.
- **Anything that needs you**: subagents cannot speak to members. If something needs your decision, the main agent asks you itself.
- **Edits to shared documents**: subagents can only read and create new files. Editing documents or notebooks is still the main agent's job.

:::tip Why this helps
The long material a subagent reads stays in its own context; only the conclusion goes back to the main agent. The main agent's context stays lean, compaction kicks in later, and the rest of its work stays focused. Running the pieces side by side is also faster.
:::

## Asking the agent to use subagents

No special command is needed. Say how to split the work in your message, for example:

- "Use three subagents to search papers from the last three years on graph neural networks, reinforcement learning and diffusion models, 5 representative papers per direction, with year and link."
- "Have subagents read these four papers and build one comparison table: dataset, metrics, main results, limitations."
- "Send subagents to verify the source of every number in section 3 of the review, and flag the ones they cannot find."

:::steps
1. **Say how to split it**: how many pieces and what each one is. The main agent follows your split and may divide further.
2. **Say what should come back**: a list, a table, or "correct / not correct + source". The clearer the format, the easier the results merge.
3. **Say the scope**: years, databases, project library only or the web too, so the subagents do not wander.
:::

The main agent writes each piece up as a complete brief for its subagent (subagents cannot see your earlier conversation), then carries on with other work or ends its turn. When the results are in, it checks and merges them and delivers to you.

:::note It may not send any
If you ask for subagents but the task is small, or the limit is already reached (see below), the main agent may just do it itself. The result is the same, only without the parallelism.
:::

## Following progress

### The "N subagents working in the background" card

Once the main agent sends subagents out, a card titled "N subagents working in the background" appears under its work card; once some have ended it adds "2/3 ended". While any subagent is running the card is expanded, with one row per subagent:

- a status icon and its name (a short name such as `lit-graph-rl`);
- the step it is on right now, for example "paper_search graph neural network 2023"; once finished, its task description instead, or the reason if it failed or was stopped;
- how long it has been running;
- a stop button at the end of the row while it runs (see below).

Click a row to expand its full task, recent steps and the conclusion it handed back.

When all have ended, the card collapses to one line: "N subagents finished", or "N subagents ended · 1 failed" and the like, in red or yellow. Thirty minutes after the last one ends, the card disappears; the graph still shows them. The main agent may end its turn right after dispatching and show as idle while subagents keep working in the background; the card stays, and in the graph the main agent reads "Idle, waiting for subagents to report back".

<!-- Screenshot placeholder: under the main agent's work card in a thread, the expanded "3 subagents working in the background" card, three rows with names, current steps and elapsed time; one row expanded to show task, recent steps and conclusion -->

### The subagent graph

Click "Graph" at the top right of the card to open the "Subagent graph" with every subagent this session has dispatched:

- **The main agent is at the top**, with its current status; a summary reads "Dispatched N subagents · N running · subagents made N tool calls".
- **Grouped by dispatch round**: the subagents sent in one turn of the main agent form a batch labelled "Round N", with the dispatch time and the batch's progress (for example "In progress · 1/3"). On a computer batches are laid out side by side, with each batch's subagents stacked vertically.
- **Edges flow while running**: the edge to a running subagent is a moving dashed line; once it ends the edge is still and the node shows its final status. With reduced motion turned on in your system settings, edges do not move.
- **Click a node for details**: the right side shows its full task, a timeline of every step and its conclusion, plus tool-call count, elapsed time and tokens.

On a phone the graph is a vertically indented tree; tapping a subagent fills the dialog with its details, and "Back to graph" returns.

<!-- Screenshot placeholder: the Subagent graph, main agent at the top, "Round 1" and "Round 2" batches below, running edges as moving dashed lines, and on the right one subagent's step timeline and conclusion -->

Progress is pushed live; there is no need to refresh.

## Stopping

| What you want to stop | How | What happens |
| --- | --- | --- |
| One subagent | Click the stop button at the end of its row in the card, or "Stop" in its details in the graph | Only that one stops; you see "Stopped subagent …", and the main agent is told |
| The main agent and all its subagents | Stop the main agent ("Stop run" on the thread card, "Stop agent" on the details page, or `/stop`) | The main agent stops and every subagent it sent stops with it |

Stopping a subagent needs write access. Guests can see the card and the graph but have no stop button.

The main agent can also stop a subagent it no longer needs, for example when another result already answered the question.

## Limits

Subagents are built for finding, reading and summarizing, so they can do less than the main agent:

| Can | Cannot |
| --- | --- |
| Web search, paper search, fetch web pages | Reply to you, post on the Hub or in threads, update the progress checklist |
| Search, read and cite the project library | Claim documents or files |
| Browse project files, read documents, notebooks and images | Edit documents, notebooks or existing files |
| Read research spaces, search the project, read threads and messages | Change project to-dos, project memory or the ongoing goal |
| Read project memory, read GitHub files, load skills | Send out subagents of their own (one level only) |
| Use the MCP tools members have configured | |
| **Create** new files for longer output | Overwrite existing files |

Also:

- **At most 16 steps**: a step is one model call plus the tool calls it makes. Near the end the subagent is reminded to wrap up, and on the last step it must write its conclusion, so it never searches forever. Anything left undone is listed under "unfinished / uncertain" in its conclusion.
- **How many at once**: at most 4 subagents per session and 12 across the whole platform. Beyond that, spawning fails and the main agent does the piece itself or waits for running subagents to finish.
- **Standing rules still apply**: members' standing rules (prohibitions) bind subagents too; a tool call whose arguments contain a blocked phrase is refused. See [Hub and coordinator · Standing rules](/guide/coordinator#standing-rules).
- **No extra permissions**: subagents call tools as the main agent, so a tool the main agent cannot use is unavailable to them as well.

## Billing

- A subagent's model calls are **billed to the main agent's current turn**, with exactly the same payment rules: in a project, team credits first (while the member is under their monthly cap); personal sessions only use your personal credits.
- On the project usage page, subagent usage is counted in the same session row, not listed separately.
- The model and reasoning effort **follow the main agent's session**. If you switch models with `/model`, subagents sent afterwards use the new model.

For billing details see [Credits, top-up and usage](/guide/billing).

:::warning Parallel means paying in parallel
Three subagents running at once are three sets of model calls billed at once. Compared with the main agent reading everything itself, they save its context and your time, not necessarily credits. If you do not want subagents, say "don't use subagents" in your message.
:::

## FAQ

### Can I see a subagent's conclusion?

Yes. Open it in the subagents card or the graph to read the full conclusion. The main agent's delivery is still the final answer: it checks and merges the results and may correct mistakes in them.

### What if a subagent fails or is stopped?

Its end is reported to the main agent as well, with the reason. The main agent decides whether to do that piece itself, send a new subagent, or tell you plainly which part did not get done.

### What happens to running subagents when the server restarts?

A subagent interrupted by a restart is marked failed, with the restart given as the reason, and the main agent is told so it can decide whether to send it again. The main agent's own interrupted turn resumes automatically after the restart.

### Are long conclusions cut off?

The copy handed to the main agent is clipped at 8,000 characters, and the main agent fetches the full text when it needs it; the card and the graph always show the full conclusion. For long tables or lists, subagents usually create a file and give its path in the conclusion.

### Where are the files a subagent creates?

The path is in its conclusion, and the main agent mentions it when delivering. Subagents only create new files and never overwrite existing ones; changes to existing files are made by the main agent.

### Why can't a subagent send its own subagents?

To keep cost, concurrency and stopping under control: with one level, stopping the main agent stops everything, and every cost is clearly attached to the main agent's turn. One level covers the splits that are actually useful.

## Related

- [Threads](/guide/threads): stopping and continuing, the Activity log
- [Messaging a busy agent](/guide/busy-messages): subagent results reach the main agent the same way steering messages do, before its next step
- [How subagents run (engineering)](/engineering/subagents)
