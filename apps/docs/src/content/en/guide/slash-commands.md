---
title: Slash commands, Skills and Profiles
description: Type / at the start of the input box to open the command menu; use Skills to have the agent follow a fixed procedure; use Profiles to give a session a research role; save the team's common requests as custom commands.
group: "Collaboration"
order: 170
updated: 2026-11-25
---

In the input box of the Hub, threads and personal sessions, typing `/` at the start of the line opens a menu. It holds three kinds of things:

| Menu group | What it is | Examples |
|---|---|---|
| Commands | Commands built into the platform | `/goal`, `/plan`, `/model`, `/mute` |
| Skills | A reusable working procedure; name it and the agent follows it | `/paper-deep-read`, `/citation-verify` |
| Custom | Message templates written by your team or by you | `/weekly` (example) |

There are also **Profiles (research roles)**: they give a session a role and a set of common Skills. Switch them with `/profile` or the session configuration panel.

## Using the slash menu

![The command menu that opens when you type / in the composer](shots/slash-menu.webp)

:::steps
1. Type `/` at the **start of the line** in the input box. The menu opens, grouped into Commands, Skills and Custom.
2. Keep typing a name to filter, for example `/pa`. Matches are ordered: names that start with what you typed, names that contain it, display names that contain it, names where the letters appear in order, and descriptions that contain it.
3. Use <kbd>↑</kbd> / <kbd>↓</kbd> to choose, <kbd>Enter</kbd> or <kbd>Tab</kbd> to confirm, <kbd>Esc</kbd> to close. You can also click with the mouse.
:::

What happens after you choose depends on the type:

- **Ones that take arguments** (`/goal`, `/plan`, `/skill`, each Skill, custom commands): the input box is filled with `/name ` and the cursor waits after it for you to add the content and send.
- **Ones that run immediately** (`/model`, `/clear`, `/stop`, `/mute` and so on): they run right away and the input box is cleared.

A few rules:

- The menu opens only when `/` is at the **very beginning of the whole input** and no space has been typed yet.
- Once you close the menu with <kbd>Esc</kbd>, it won't open again as long as you don't change the input.
- Text like `/usr/bin` or `5/8` isn't treated as a command.
- A `/name` that doesn't exist is sent as an ordinary message.
- `/` text typed in Team discussion isn't treated as a command; it's an ordinary message.

Type `/help` at any time to open a dialog listing every command and Skill available right now.

:::note Attachments aren't sent with commands
If you add attachments and then run a command that executes immediately, such as `/model`, you'll see "Attachments kept in draft": the attachments are still there and go out with your next ordinary message.
:::

## Built-in commands

The table lists every built-in command, in menu order. The "Where it works" column gives the condition; when it isn't met, the command doesn't appear in the menu, and typing it anyway shows "/name isn't available here" and keeps your draft.

| Command | Arguments | What it does | Where it works |
|---|---|---|---|
| `/goal` | `<goal>` | Set a standing goal: the agent keeps going until it is done or needs your decision. `/goal pause` pauses, `/goal resume` resumes, `/goal clear` removes it | Any session |
| `/plan` | `<task>` | Plan before acting: lists steps, dependencies and risks, then runs after you confirm | Any session |
| `/skill` | `<skill> [extra notes]` | Have the agent follow a Skill's procedure | Any session |
| `/model` | `[model]` | Switch the model for this session | Session has started |
| `/effort` | `[effort]` | Switch the reasoning effort | Session has started |
| `/profile` | `[profile]` | Switch to another research profile (role and default Skills) | Session has started |
| `/clear` | | Clear the agent's conversation context (message history is kept; memory and files are unaffected) | Session has started |
| `/compact` | | Compress earlier conversation into a summary to free up context | Session has started |
| `/context` | | See context usage: how much is used, what takes the most space, how far until auto-compaction | Session has started |
| `/usage` | | Open project usage: tokens and credits by thread, model and member | Session has started, not personal sessions |
| `/export` | | Download the current conversation as a Markdown file | Session has started |
| `/btw` | `<question>` | Side question: answered separately without interrupting the agent or entering the conversation history | Session has started |
| `/forward` | | Forward this personal session to the Coordinator | Personal sessions |
| `/stop` | | Stop the agent's current turn | Session has started |
| `/mute` | | Mute the coordinator: it stops messaging, nudging, or interrupting this thread (it can still read it) | Project threads |
| `/unmute` | | Unmute the coordinator | Project threads |
| `/help` | | Show all commands and Skills | Anywhere |

"Session has started" means the agent session already exists. When you create a new personal session, the session is set up only once you send the first message. Before that, these commands show "Available once the session starts. Send a message first."

### Details of a few commands

**`/plan <task>`**: in this turn the agent only plans; it doesn't search, write files or create experiments. It gives you: the goal and acceptance criteria; the steps (what each does, what it produces, who does it); dependencies and the materials needed; risks and questions you need to confirm first. It writes the steps into the plan checklist, and finally asks whether to proceed with this plan. It starts the work only after you confirm.

**`/goal`**: see [Goal, default model and muting the coordinator](/guide/goal-model-mute#standing-goals).

**`/model`, `/effort`**: without arguments they open the session configuration panel; with arguments they switch directly, for example `/model DeepSeek V4 Pro`, `/effort High`. See [Model and reasoning effort](/guide/goal-model-mute#models-and-reasoning-effort).

**`/clear`**: the agent forgets the earlier conversation and starts over. The message history you see in the interface isn't deleted, and project memory and files are unaffected. You can't clear while the agent is replying; you'll see "The agent is working. Stop it before clearing the context."

**`/compact`**: compresses earlier conversation into a summary to free up context for the work ahead. While it runs you'll see "Compacting context...". When the conversation is still short you'll see "The conversation is still short and does not need compressing." You also can't compact while the agent is replying.

After a successful `/clear` or `/compact`, the context usage ring on the input box turns gray and its popover notes "Just compacted or cleared. This updates after the next reply.": the old reading is no longer accurate and only refreshes after the agent's next reply.

**`/context`**: opens the context usage popover on the input box; its contents are described below in [Context usage](#context-usage). If the agent hasn't replied yet, you'll see "No context usage yet" and "It shows up after the agent replies once."

**`/usage`**: jumps to the project's usage page `/p/<project>/usage`, showing tokens and credits by thread, model and member. It's the same as the **Usage** tab of the side panel; see [Side panel](/guide/side-panel#usage). Usage is tracked per project, so this command isn't available in personal sessions.

**`/export`**: downloads the current conversation as a Markdown file. Exporting from the Hub gives the Hub conversation, from a thread gives that thread's messages, and from a personal session gives that session.

- The file name is the conversation title plus the date, for example `Reproduce-MedSegDiff-2026-11-25.md`.
- The file starts with the export time and message count, then each message gets a small heading (author · time) with its body as-is; system messages are written as quotes.
- Only the messages themselves are exported, not the tool calls or reasoning from the Activity log.
- [Team discussion](/guide/discussion) messages from the same place are exported too (a Hub export includes the project's Team discussion, a thread export includes that thread's Team discussion), with no distinction in the file. Check the file before sending it to anyone outside the project.
- At most the earliest 2000 messages are exported; beyond that you'll see "Only the earliest 2000 were exported.". When it finishes you'll see "Exported N messages", and if it fails, "Couldn't export".

**`/stop`**: stops the agent's current turn. If the turn is still queued and hasn't started, the queue entry is canceled and you'll see "Queued turn canceled". If the agent wasn't replying anyway, you'll see "The agent isn't replying right now".

**`/forward`**: available only in your own personal sessions. It opens the **Forward to Coordinator** dialog so the coordinator can take this session over.

**`/mute`, `/unmute`**: see [Muting the coordinator](/guide/goal-model-mute#muting-the-coordinator).

## Context usage

Every time the agent calls the model, everything it reads in (role prompt, memory, goal, tool descriptions, earlier conversation) takes up the context window. Before it fills, the platform automatically compresses earlier conversation into a summary before the next turn starts. The input box toolbar in the Hub, threads and personal sessions has a small ring showing how far you are from this **automatic compaction line**. The ring appears only after the agent has replied at least once; on a phone only the ring is shown, without the percentage.

| Ring color | Meaning |
| --- | --- |
| Gray | Under 70%, or just compacted / cleared and the reading hasn't updated yet |
| Yellow | From 70%, starting to fill up |
| Red | From 90%, likely to be compacted automatically before the next turn |

Click the ring (or type `/context`) to open the popover:

- **"Coordinator has used N% of its context"** (in threads and personal sessions it says "Thinkloft"), with "used / limit tokens" below.
- **Breakdown bar**: how much goes to "System prompt (role, memory, goal)", "Tool definitions" and "Conversation (history and this turn)". This is an estimate, meant to show where the bulk is.
- **How far until compaction**: "About … left. At … it compacts automatically before the next turn."; at 90% it changes to "Almost full: earlier conversation will be compacted into a summary before the next turn.". A session that has already been compacted notes "Earlier conversation is already summarized."
- **Compact now**: the same as `/compact`. It can't be used while the agent is working (you'll see "The agent is working. Compact after this turn ends"), and guests can't use it either.

:::note Where the numbers come from
"Used" is the input tokens actually reported by the model's most recent call, updated after every model call; "limit" is the model window minus the part reserved for output, that is, the automatic compaction line, not the model's full window. For how the snapshot is written and how the client computes it, see [Context assembly and token budgets (engineering)](/engineering/context#context-usage-ring-and-compact-now); for compaction itself, see [Context compaction (engineering)](/engineering/compaction).
:::

## Skills

### What a Skill is

A Skill is a written working procedure (in Markdown), such as "how to read a paper in depth" or "how to verify citations before submitting". The agent uses Skills in two ways:

- **You name it**: type `/skill-name extra notes`, and the agent gets the full procedure and handles this message by it.
- **The agent picks it**: in every session the agent can see a catalog of available Skills (name and "when to use"). When the task matches a description, it loads the full procedure first and then follows it.

There are two equivalent ways to name a Skill:

```text
/paper-deep-read 重点看第 4 节的消融实验
/skill paper-deep-read 重点看第 4 节的消融实验
```

### Built-in Skill library

The platform ships with more than two hundred research Skills, organized into 10 categories: research workflow, literature, experiments and data analysis, computation and engineering, life sciences and medicine, social sciences, humanities, writing and publishing, presenting and defenses, and lab management. Each one comes with one or two examples you can adapt to your own project. See [Skill library and lab methods](/guide/skill-library) for how to find, use and adapt them.

In the `/` menu, Skills are grouped into **Lab methods** and then by category. Type a category name or a keyword to filter; the right side shows how many times each was used in this project.

The agent's system prompt lists only the current role's default Skills and the lab methods one by one. For the rest of the library it searches with `find_skill` and then loads the match. Built-in review and checking Skills run only when you name them.

### Managing Skills

Manage them in the sidebar **Skill library** (also under **Settings → Skills**). Each card shows the purpose, the first example, the version and **Used N× in this project**. Possible badges:

| Badge | Meaning |
|---|---|
| Project / Personal | A lab method, or your personal Skill |
| Lab version in use | A lab method with the same name replaces this built-in one |
| Member-invoked only | The agent won't pick it; only you can name it |
| Agent-selected only | Not in the `/` menu; only the agent can load it, based on its description |
| Disabled | Turned off; neither the menu nor the agent can see it |

**New Skill**: click **New Skill** and fill in:

- **Name**: for display, for example "Literature review".
- **Invocation name**: what follows `/`. Only lowercase letters, digits and hyphens, up to 40 characters, and it can't be changed after creation.
- **When to use**: a one-sentence description. The agent decides whether to load the Skill from this sentence, so make it clear.
- **Body (Markdown)**: the concrete steps.
- Three switches: **Enable**, **Member-invocable** (appears in the `/` menu), **Agent-selectable** (the agent loads it based on the description).

**Import SKILL.md**: if you already have a SKILL.md file, click **Import SKILL.md** and paste the content. If you leave the invocation name empty, the `name` in its frontmatter is used.

**Changing a built-in Skill**: built-in Skills are read-only. Open one and click **Save as lab method** (owner, advisors) or **Save as my method** (other members) to get a copy with the same name, opened straight in the editor. The copy replaces the built-in one, and every saved edit bumps its version.

:::note Which wins when names collide
Skills with the same name are used in the order **personal → project → built-in**. Commands and Profiles follow the same override rule.
:::

### Who can change them

- **Project scope** (shared by the whole project): only the project owner and advisors can create and edit.
- **Personal scope**: any member except guests can create them; they apply only to you.
- Guests can only view.

Personal Skills, commands and Profiles take effect only in **your own personal sessions**. In the Hub and project threads, the agent uses only project and built-in ones.

## Profiles (research roles)

### What a Profile is

A Profile sets "who you are and how you work" for a session: a role prompt, a set of common Skills, a suggested reasoning effort, and a few starter examples. Once chosen, the agent works in this role and gives priority to its common Skills.

The platform comes with 12:

| Identifier | Name | Suggested effort |
|---|---|---|
| `research-assistant` | General research assistant | High |
| `literature-review` | Literature survey and review | High |
| `paper-reader` | Deep paper reading and breakdown | High |
| `idea-brainstorm` | Topic and idea brainstorming | Max |
| `experiment-design` | Experiment design and ablation | High |
| `data-analysis` | Data analysis and plotting | High |
| `paper-writing` | Paper writing and polishing (Chinese and English) | High |
| `rebuttal` | Responses to reviewer comments | Max |
| `group-meeting` | Group meeting report | Low |
| `group-meeting-rehearsal` | Group meeting rehearsal | High |
| `code-repro` | Code reproduction | High |
| `internal-review` | Mock review before submission | Max |

There's also a **General** option with no role prompt.

### Choosing a Profile

**When creating a personal session**: on the first screen of a new session in [My workspace](/guide/workspace), there's a **Choose research role** button next to the input box. After you choose a Profile that has starter examples, the **For example** list below switches to its examples; click one to use it.

**During a session**:

- open the session configuration panel below the input box, click **Research role**, then search and choose;
- or type `/profile identifier-or-name`, for example `/profile paper-reader`;
- `/profile` without arguments opens the panel straight at the role list;
- `/profile none` (or `无`, `通用`) stops using a Profile, and you'll see "Profile cleared".

If it can't be found, you'll see `Profile "…" not found`, and your draft is kept.

After you choose one, if you haven't set a reasoning effort for this session yourself, the Profile's suggested effort is used. It's ignored if the current model doesn't support that level.

### Managing Profiles

Go to **Settings → Profiles**; the page title is "Research profile". Each Profile shows how many Skills it carries. When creating one, fill in:

- **Name**, **identifier** (what follows `/profile`; same rules as Skills, and it can't be changed after creation), **One-line summary**, **Icon**;
- **Role prompt**: how this role works;
- **Skills loaded by default**: Skill names, comma-separated;
- **Suggested reasoning effort**: you can choose **Model default**.

Built-in Profiles are also read-only; copy one to modify it. After a Profile is deleted, sessions using it go back to the general setup.

## Custom commands

Save something your team says often as a command, and from then on one `/name` sends it. For example, if every Friday you have the agent draft the group meeting report, you can create `/weekly`.

![Settings → Shortcuts: custom commands above, built-in commands below](shots/settings-commands.webp)

In **Settings → Shortcuts**, click **New command** and fill in:

| Field | Notes |
|---|---|
| Name | Only lowercase letters, digits and hyphens, up to 40 characters; can't be changed after creation; can't clash with a built-in command |
| Argument hint (optional) | Shown after the name in the menu, for example `<this week's focus>` |
| Description | One sentence on what the command does, for example "Summarize this week's progress and draft the group meeting report" |
| Template | The full request sent to the agent |

In the template, `$ARGUMENTS` stands for the arguments after the command. If the template has no `$ARGUMENTS`, the arguments are appended to the end of the template.

For example, with this template:

```text
整理本周组里的进展，重点放在 $ARGUMENTS，按「做了什么 / 结果 / 下周计划」起草一份组会汇报。
```

After you type `/weekly comparison experiments`, `$ARGUMENTS` in the request the agent receives is replaced with "comparison experiments". In the conversation you still see the line you typed.

The **Built-in** group at the bottom of the page lists every built-in command, read-only, marked by type: **UI actions** (run in the interface), **Session actions** (change session state), **Sent to agent** (sent as a message).

Deleting a custom command doesn't affect messages already sent.

## Finding them in the command palette

Press <kbd>Ctrl</kbd> + <kbd>K</kbd> (<kbd>⌘</kbd> + <kbd>K</kbd> on a Mac) to open the [command palette](/guide/shortcuts#command-palette) and type a keyword. The **Skills, commands & MCP** group lists matching Skills, custom commands, MCP servers and Profiles. For example, typing `/paper` finds `/paper-deep-read`. Choosing one takes you to its settings page.

## Troubleshooting

**Typing `/` doesn't open the menu?**
`/` must be the first character of the whole input. It won't open if there's a space or other text in front. If you pressed <kbd>Esc</kbd>, change the input a little and it opens again.

**Naming my personal Skill in the Hub does nothing?**
Personal scope works only in your own personal sessions. To make it available to the whole group, ask the owner or an advisor to create it in project scope.

**A Skill doesn't show in the menu?**
Check whether it's **Disabled**, or **Agent-selected only** (which doesn't appear in the menu).

**I changed a built-in Skill, but the agent still uses the old version?**
Built-in Skills can't be edited directly. Save it as a lab method (or as your method) and edit the copy; the copy replaces the built-in Skill of the same name.

**Does `/clear` delete my messages?**
No. It only clears the context the agent remembers; message history, project memory and files are all kept.

## Related pages

- [Skill library and lab methods](/guide/skill-library)
- [Goal, default model and muting the coordinator](/guide/goal-model-mute)
- [Shortcuts and command palette](/guide/shortcuts)
- [My workspace](/guide/workspace)
