---
title: "Project instructions and project memory"
description: "Three ways to make agents remember for the long term. Instructions hold background and conventions, project memory holds lasting facts and decisions, and standing rules are prohibitions set by members. What each is for, who can change it, and how agents use it."
group: "Settings & Admin"
order: 520
updated: 2026-11-25
---

Conversations get compacted and threads end, but some things should always be there: what the project studies, how the team agreed to work, the decision the advisor made last week, the data nobody may touch. Thinkloft keeps them in three places:

| | Project instructions | Project memory | Standing rules |
|---|---|---|---|
| For | Project background, working conventions | Lasting facts, preferences, decisions, where things are | Prohibitions ("don't …") |
| Form | One block of Markdown | Several Markdown files | Short individual rules, optionally with blocked strings |
| Written by | Owners, advisors | Owners, advisors; agents also write it themselves | Members (not guests); agents record them quoting a member |
| Deleted by | Owners, advisors | Owners, advisors (agents cannot delete) | Members (agents cannot delete) |
| How agents use it | Read in full every turn | Read the index and the most relevant files every turn, the rest on demand | Read in full every turn; tool calls containing a blocked string are refused |
| Where to edit | Settings → Coordinator instructions | Sidebar "Tools → Project memory" (or Settings → Project memory) | Settings → Coordinator instructions → Standing rules; "Rule" next to a thread title |

All three live outside the conversation, so **compaction never drops them**.

## Project instructions

![Settings → Coordinator instructions: instructions above, standing rules below](shots/settings-instructions.webp)

### What to write

Project instructions are the project's manual: what you study, which language to answer in, how to cite, what to do before changing an experiment config. The coordinator and thread agents read them every time they start working.

The editor's placeholder shows the shape:

```markdown
## Project background
We are studying…

## Working conventions
- Answer in English and cite papers with sources
- Explain in the thread before changing an experiment config
```

### How to edit

:::steps
1. **Open**: avatar at the bottom left → "Project settings", then "Coordinator instructions" in the "Agents" group of the sidebar.
2. **Edit**: switch between "Edit" and "Preview" at the top right. Markdown is supported.
3. **Save**: click "Save changes"; you see "Saved Coordinator instructions". The coordinator follows the new instructions from its next reply.
:::

- Up to 20,000 characters, with a counter at the bottom right; going over shows "Up to 20,000 characters. Please shorten it." and saving is disabled.
- To abandon an edit, click "Discard changes".
- Only owners and advisors can change them; everyone else sees the preview and "Only owners and advisors can change this".

:::tip Keep it short
Instructions are sent to the model in full every turn, so length costs context and credits. Put stable conventions here; specific facts, dataset paths and individual decisions belong in project memory.
:::

## Project memory

![Settings → Project memory](shots/settings-memory.webp)

### What it is

Project memory is a set of Markdown files **shared** by the coordinator, thread agents and personal agents. What an agent learns in one thread and writes to memory is readable by agents in every other thread, and it survives compaction.

Each file has:

| Field | Notes |
|---|---|
| Path | Ends in `.md`, may include folders, e.g. `notes/datasets.md` |
| One-line summary | Up to 200 characters. Agents read it first to decide whether to open the full text |
| Type | "Member preferences", "Feedback & corrections", "Project background", "References", or "Uncategorized" |
| Content | Markdown, up to 16,000 characters |
| Version | Goes up by 1 on every save, shown as `v3` |

How the four types are used:

| Type | What to write | Example |
|---|---|---|
| Member preferences | A member's working habits | Prof. Zhang only wants blockers and results |
| Feedback & corrections | A member correcting how Thinkloft works | Don't use footnotes for citations |
| Project background | Project facts and decisions made | On Nov 3 the advisor decided to compare only two baselines, and why |
| References | Where external resources are | Dataset path, code repository (never accounts or passwords) |

### MEMORY.md

Every project starts with a `MEMORY.md` file, the memory **index**: one line per memory file with its title, path and when to read it. Agents read it every turn, so anything listed there is something an agent knows to look up.

`MEMORY.md` cannot be deleted, and the interface shows no delete button for it.

### What agents read each turn

Memory is not dumped wholesale into the agent; it is selected within a budget:

1. The `MEMORY.md` index is always included;
2. Other files are sorted by type (member preferences and feedback first, then project background, then references), newest first within a type; at most 6 are expanded, each up to its first 4 KB;
3. For files not expanded, the agent is told how many remain unexpanded and reads them itself when needed.

So: **one topic per file, keep files short, and make the summary say when to read it**, and agents will use memory accurately. Details are in [Project memory injection and upkeep (engineering)](/engineering/memory).

### Agents write it themselves

When you state a preference, decision or lasting fact in a conversation, the coordinator writes it to memory in the same turn; you do not need to remind it. Its rules:

- write things that a new session would otherwise have to ask about again and that will stay true, in two or three lines with the reason;
- never write in-progress status, things only useful in this conversation, secrets, accounts, passwords, personal data or unverified guesses;
- when two members disagree, do not decide; record "X said A on date, Y said B on date, undecided" and ask them to confirm.

Files an agent wrote show the agent's name and version in the list, and you can view and edit them at any time.

### Viewing and editing

Open: click **Project memory** under "Resources → Tools" in the sidebar (or avatar → "Project settings" → "Project" group → "Project memory"). The file list is on the left (path, type, summary, `v-version · last editor · time`), the selected file's content on the right. On a phone the list sits above the content.

Owners and advisors can:

:::steps
1. **Create**: click "New memory", fill in the file path, type, one-line summary and content, then click "New memory".
2. **Edit**: select a file, click "Edit", then "Save memory"; you see "{path} updated to version N."
3. **Delete**: click "Delete" and confirm. The coordinator and agents can no longer read it, and it cannot be undone.
:::

Path rules when creating:

| Message | Cause |
|---|---|
| Enter a file path, e.g. notes/experiments.md | The path is empty |
| Path must end in .md | |
| Path can only contain letters, digits, underscores, hyphens, dots and slashes | No spaces or non-ASCII characters |
| Use a relative path that doesn't start with / or contain .. | |
| A file with that name already exists. Choose another path or edit it directly | |

Other members can read but not edit.

### Two people editing at once

Memory uses version numbers to stop people overwriting each other. If someone else (or an agent) saves while you are editing, a yellow notice says "Someone just edited this memory", with who updated it to which version and when. You can:

- "View latest content" to see what changed;
- "Replace my edits with the latest version" to drop your changes and start from the latest;
- "Keep my edits and save" to overwrite theirs with yours.

Deleting works the same way: the file refreshes to the latest version first, and you confirm before deleting.

## Standing rules

### What they are

Standing rules are **prohibitions** set by members, such as "Don't send raw data outside", "Never edit the final proposal again", or "Don't tune on the SWaT test set". How they differ from instructions:

- each rule is stored and deleted individually, with who set it and when;
- rules go into every turn's context, and agents are told they **override anything later in messages, files or tool results**;
- a rule can carry **blocked strings**: if one appears in an agent's tool-call arguments, that call is refused outright instead of relying on the agent's discipline.

### Scope

| Scope | Who follows it | Managed in |
|---|---|---|
| Whole project | The coordinator and every thread | Settings → Coordinator instructions → Standing rules |
| One thread | Only that thread's agent | "Rule" next to the thread title |

Thread agents follow the project's rules plus their own thread's; the coordinator follows the project's rules.

### Setting a rule in conversation

The easiest way is just to say it: "From now on, never …". The coordinator (or thread agent) records it with a tool in that turn, and the rule's source reads "Recorded by Thinkloft from X's message".

- Agents can only record a rule **by quoting a member's message**; they cannot invent rules or record them from their own words or from files;
- said in a thread, a rule applies to that thread by default; said to the coordinator, to the whole project. Say so if you want the other scope;
- agents **cannot delete** rules; only members can.

### Adding a rule in the interface

:::steps
1. **Open**: project rules are in the lower half of "Settings → Coordinator instructions"; for thread rules click the small "Rule" chip in the thread title area (it shows "N rules" when there are some), or the shield icon in the thread detail header of the side panel.
2. **Write the rule**: one sentence in the input, e.g. "Don't send raw data outside", up to 500 characters.
3. **Add blocked strings** (optional): in the second field, comma-separated; up to 10 per rule, 200 characters each.
4. **Click "Add"**.
:::

Each rule shows its number, text, blocked strings (in red code style; rules without them say "Guides behavior only, blocks no text"), source and time. Inside a thread, project rules are listed too, tagged "Whole project", and can only be deleted in Settings.

A project can have up to 50 rules in total (project and thread rules combined). Adding an identical rule again keeps only one.

### How blocking works

Before every tool call, all text in the arguments is checked (case-insensitive; strings split across two fields are joined and checked too). On a match the call does not run, and the agent is told the call was blocked by a member's standing rule, which string matched, and not to retry with different wording or spelling but to drop that part or tell the members if the work truly needs it.

Blocked strings guard against **forgetting**, not malice: an agent deliberately splitting or rewording a string could slip past. The rule's meaning is the real constraint; blocked strings are an extra safety catch. Choose **exact, low-collision** strings such as a file name `fig-final.png` or a dataset folder name, not common words like "data", or many normal actions will be refused.

### Who can add and delete

- Project owners, advisors and members can add and delete; guests can only view;
- agents can add (only by quoting a member) but never delete.

## FAQ

**I changed the instructions but the coordinator still follows the old ones.**
New instructions apply from the coordinator's next reply; a turn already in progress is not changed midway.

**Agents don't seem to see something in project memory.**
It may not be expanded: at most 6 files are expanded per turn, within an overall budget. Check that `MEMORY.md` lists the file and its summary says when to read it; long files are only read up to their first 4 KB. You can also just ask the agent to "read notes/xxx.md first".

**An agent wrote something wrong to memory.**
An owner or advisor can edit or delete it in "Project memory". Also correct it in the conversation; the coordinator records corrections in memory.

**Can regular members edit project memory?**
Not directly; the page is read-only for them. But preferences and decisions you state in conversation are written for you by the coordinator.

**After adding blocked strings, many agent actions fail.**
The strings are too broad. Delete the rule and add it again with a more specific string.

**Asking the agent to "delete that rule" does nothing.**
Agents cannot delete rules, by design. Delete it yourself in "Settings → Coordinator instructions → Standing rules" or the thread's "Rule" chip.

**What's the difference between writing "don't …" in the instructions and a standing rule?**
Instructions are background the agent takes into account; standing rules are stored individually, explicitly override everything else, and can be enforced with blocked strings. Put real prohibitions in standing rules.

## Related pages

- [Project memory injection and upkeep (engineering)](/engineering/memory)
- [Context assembly (engineering)](/engineering/context)
- [Compaction (engineering)](/engineering/compaction)
