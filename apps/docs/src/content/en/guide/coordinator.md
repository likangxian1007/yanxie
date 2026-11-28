---
title: Hub and coordinator
description: The Hub is the conversation stream the whole team shares, and every message goes to the coordinator. This page covers how to write a request, how the coordinator responds, when it starts threads, how it handles conflicts, and what it doesn't do.
group: "Collaboration"
order: 100
updated: 2026-11-25
---

The Hub is a project's home page and the conversation stream the whole team shares. This is where you make requests, hand over materials and ask about the project. Every message goes to the project's **coordinator**. The coordinator is an agent. It doesn't do the work itself. It decides how each thing should be handled: start a thread to do it, pass it to an existing thread, answer directly, or just react with an emoji to show it got the message.

To get there: **Hub**, the first item in the **Work** group of the sidebar, or press <kbd>G</kbd> then <kbd>T</kbd>. On a phone it's the first tab in the bottom tab bar.

## What's on the Hub

![The Hub: members' requests and the coordinator's replies share one conversation](shots/hub.webp)

| Area | Content |
| --- | --- |
| Shortcuts at the top | **Find sources** opens the project Library; **Discuss with team** opens Team discussion; **Ask AI** puts the cursor in the input box |
| **Recent sources and discussions** | Recently uploaded materials and discussions, up to 4 |
| Message stream | Members' messages, coordinator replies, thread cards, and cards teammates shared from their personal sessions |
| Input box | Placeholder "Describe what you need to the Coordinator...", with the approximate credits this send will cost shown below |
| Context usage ring | A small ring on the input box toolbar showing how far the coordinator's context is from automatic compaction; it turns yellow from 70% and red from 90%. Click it to see how much **System prompt / Tool definitions / Conversation** each take up, and to **Compact now**. See [Slash commands](/guide/slash-commands#context-usage) |

When the Hub has no messages yet, the middle shows "Start with a source or a question" and an **Analyze a source** button. Clicking it fills the input box with "Please analyze this source:", and you then paste text or attach a file.

## How to write a good request

The coordinator passes your exact words to the thread agent. **It does not fill in the request for you.** So the clearer your request, the closer the result is to what you want.

:::steps
1. **State the goal**: what you want to get. For example "Reproduce MedSegDiff's Dice on BraTS", not "Look at MedSegDiff".
2. **Give the data and materials**: which dataset, which paper, which document. You can attach files directly, or write a document name and the coordinator will find it in the project.
3. **Write the constraints**: format, length, deadline, parts that must not change. For example "Only change section 3 of the survey; leave the other sections alone."
4. **Say who it's for**: for your advisor to review, for a paper, or for a group meeting. Each needs a different level of detail.
:::

For details you didn't specify, the thread agent picks a reasonable default, carries on, and states it in its reply as "默认：……" ("Default: …"). It asks you with a decision card only when the answer would change the goal, change an output you'd notice, or involves an irreversible step.

:::tip One thing per message
If you put three unrelated things in one message, the coordinator tries to split them. But splitting them into three messages yourself is clearer, and each one gets its own thread card underneath.
:::

### Attachments

- Click the attachment button on the input box, drag files into the input box, or paste a screenshot directly.
- Up to 20 attachments per message, each file no larger than 20 MB.
- Hub attachments are uploaded to the project's shared folder, and every project member can access them.
- You can also click **Choose from project** to pick files already in the project.

### Keys in the input box

![The Hub composer](shots/hub-composer.webp)

- <kbd>Enter</kbd> sends, <kbd>Shift</kbd>+<kbd>Enter</kbd> adds a new line. Pressing Enter while picking characters in a Chinese input method won't send by accident.
- Type `@` to mention a member. The person mentioned gets a notification.
- Type `/` at the start of a line to open the slash command menu, for example `/model` to switch models and `/goal` to set a goal. See [Slash commands](/guide/slash-commands).

## How the coordinator responds

After you send a message, "Sent, waiting for the Coordinator to pick it up…" appears below it first. Once the coordinator has handled it, every request gets an acknowledgement. Its form depends on what it is:

| What you sent | What the coordinator does |
| --- | --- |
| A new piece of work | First checks whether anyone is editing related materials, then starts a thread and attaches a thread card under your original message |
| An addition to an existing thread | Passes your words to that thread and replies with one line and a link |
| A question about the project that one or two lookups can answer | Answers directly, with source links |
| Generating a group meeting report | Drafts a report, covering the last 7 days by default |
| Thanks, OK, bye | Just reacts with an emoji, such as 👍 or 🙏 |
| Teammates talking to each other | Doesn't reply |
| A communication preference such as "keep reports shorter from now on" | Records it in project memory and follows it from then on |

The coordinator's reply is usually a single line. The thread card itself is the acknowledgement that work has started, so it doesn't add "Got it, on it."

### Thread cards

When a thread is started, its card sits directly under your original message, showing the thread title and "for so-and-so" (who the thread works for). The title is usually 4 to 12 characters and uses your own wording where possible. On the card you can see:

- A status dot and status text: In progress, Needs your action, Awaiting sign-off, Done, Error.
- The step the thread agent is working on, or the last step in its checklist.
- A progress bar: how much of the plan checklist is done.
- The number of replies.

Click the card and the thread opens in the side panel on the right. Below the card are three buttons: **Add conditions** opens the thread so you can keep talking; **Stop run** appears while the agent is running and stops this turn immediately; **Activity log** opens the Activity log tab of the thread details.

When it starts a thread, the coordinator also automatically records an entry for you in **project to-dos**, titled with your request. When the thread is finished, the thread agent marks that to-do done and states what was delivered.

### Results come back under the original message

After a thread delivers, a **View this result** card appears under the original message, pointing to the output. Expand **Conditions and sources** to see the exact request wording this delivery was based on and the source files it used.

## What the coordinator doesn't do

Knowing its limits tells you when to talk in a thread instead.

- **It doesn't do the work itself**: it has no tools for editing documents or files. Reading papers, writing surveys and analysing data all go to threads. It only uses web search and paper search to answer factual questions that can be answered quickly.
- **It doesn't speak in threads**: a thread has only one voice, the thread agent. When the coordinator needs to remind a thread, it leaves a note for the thread agent. You won't see it in the thread discussion.
- **It doesn't decide for you**: when two requests have conflicting goals, it names both sides, offers two or three options and a recommendation, and lets the people involved decide.
- **It doesn't read Team discussion**: what's said in Team discussion never reaches the coordinator or enters any agent's context.
- **It doesn't read your personal sessions**: of the content in My workspace, it only sees the parts you choose to share.
- **It doesn't spend money or act externally on its own**: expensive runs or external actions need explicit approval from the person responsible, in the original thread.

## Conflicts and claims

When several threads are moving at once, they may want to change the same section of the same document. Thinkloft uses **claims** to keep them from overwriting each other: before an agent changes a resource it claims it, and it releases the claim when done.

Before starting a thread, the coordinator checks for conflicts:

- **Same goal**: for example, two people both want to organize the same batch of experiment results. The coordinator doesn't start another thread. It passes your request to the thread already working on it.
- **Different goals that touch the same part**: the new thread works around the claimed part first. Once that part is released, the server wakes the waiting thread, and it merges its changes in itself.
- **Conflicting goals**: for example, one wants to delete a section and another wants to expand it. The coordinator doesn't take sides. It names both parties on the Hub, lists two or three options and recommends one.

When a conflict happens, the people involved get a conflict alert in their **Inbox**, and the **Activity** tab of the side panel shows **Claims & conflict warnings**. Click **Coordinate** on the alert and the Hub input box is pre-filled with "Please coordinate: A and B are both editing X. Figure out how to split the work." Send it to bring the coordinator in.

::diagram[claim-conflict]

For the engineering details of claims, see [Claims and conflicts](/engineering/coordination).

## Cards shared by teammates

Once a teammate has thought something through in My workspace, they can use **Share to workspace** to send it here. A card appears on the Hub, labelled "Shared from a personal conversation" with the session title, followed by "Note: " and the shared content.

When the coordinator sees a shared card, it does one of three things:

| How it's handled | When | What you'll see |
| --- | --- | --- |
| Start a new thread | It's a new piece of work | A thread card under the shared card, working for the person who shared it |
| Merge into an existing thread | It's the same thing as a thread in progress | One line: "已并到[thread]。" ("Merged into [thread].") |
| Note it | It's an agreement or background information | A 👍, and the content is recorded in project memory |

If the note and the shared content disagree, the note wins. Sharing by itself doesn't authorize changes to shared resources.

The **Open original session** link is visible only to the person who shared it. Others can't open it, because a personal session can only be opened by its owner.

## Actions on a message

Hover over a message and a toolbar appears (on phones it's always shown):

- **Quote in agent chat**: quotes the message into the input box so you can follow up.
- **Add reaction**: pick an emoji.
- **More actions**:
  - **Analyze this source** (when the message has attachments) or **Ask AI about this passage**: quotes the selected text (or the whole message if nothing is selected, up to 2000 characters) into the input box, with a link to the original message.
  - **Discuss with team**: takes the quote into Team discussion.
  - **Use in meeting draft**: goes to the group meeting report page with this message to draft from.
  - **Copy link (project members)** and **Copy text**.
  - **Edit** and **Delete**: available only on text messages you sent yourself.

Before deleting you're asked "Delete this message?". Once deleted, nobody can see it and the coordinator won't read it again. Edited messages are marked "Edited".

## Making the coordinator follow your rules

- **Coordinator instructions**: the owner or advisor can write project background and collaboration conventions under Settings → Coordinator instructions, for example "Always use GB/T 7714 citation style in surveys." The coordinator and thread agents read these instructions every time they start work.
- **Project memory**: the coordinator records communication preferences, group meeting conventions, writing conventions, dataset notes and decisions as memory files, such as `communication-prefs.md`, `group-meeting.md`, `writing-conventions.md` and `datasets.md`. You can view and edit them under Settings → Project memory. Thread progress and personal-session content that was never shared are not written into memory. See [Project memory](/guide/memory).
- **Standing rules**: for long-term prohibitions like "never … from now on", see the next section.
- **Muting the coordinator for a thread**: when you don't want a thread nudged or interrupted by the coordinator, choose **Mute coordinator** in the thread's more actions. See [Threads](/guide/threads#muting-the-coordinator).

### Standing rules

Coordinator instructions hold background and conventions; **standing rules** hold prohibitions: "Don't send raw data outside", "Don't edit the final version again". How they differ from ordinary messages:

- **They're there every turn**: rules aren't kept in the conversation. They're written into the agent's system prompt every turn, marked as overriding anything later in messages, files or tool results. Context compaction and `/clear` don't make them disappear.
- **They can hard-block**: each rule can carry up to 10 **blocked strings**. As soon as one appears in the arguments of an agent's tool call (case-insensitive), that call is refused outright. The agent is told "This call was blocked by a member's standing rule…" and is asked not to retry with different wording, but to tell the members instead.
- **Only members can set and delete them**: an agent can only record a rule by quoting something a member actually said; it can't invent rules, and it can't delete them. External agents connected through API tokens can't add or delete them either.

Who follows which rules:

| Session | Follows |
| --- | --- |
| Coordinator | Rules for the whole project |
| A project thread's agent | Rules for the whole project + that thread's own rules |
| Personal session | Not bound by project rules |

**Where to manage them**:

- Rules for the whole project: Settings → Coordinator instructions, the **Standing rules** section in the lower half of the page. Any project member (not guests) can add and delete them.
- Rules for one thread: the "N rules" marker next to the title on the thread details page, or the **Standing rules** button at the top of the thread details in the right panel. See [Threads](/guide/threads#standing-rules).

**Setting them in conversation**: say "never … from now on" on the Hub and the coordinator records it first thing in that turn, applying to the whole project by default; say it in a thread and the rule the thread agent records applies only to that thread by default. The rule is labelled "Recorded by Thinkloft from so-and-so's message".

Each rule is at most 500 characters, and each blocked string at most 200 characters; a project (including all its threads) can have at most 50 rules. An identical rule is never added twice.

:::warning Blocked strings match literally
Blocked strings keep an agent from forgetting a rule over a long conversation, but they can't stop deliberate splitting or rewording. Data that truly must not leak still needs to be isolated through permissions and where it's stored.
:::

## Progress summaries and stall reminders

- Ask "How are things going?" and the coordinator summarizes one line per thread, with finished threads merged into one line. With more than 15 threads, it lists only those waiting on someone or stuck.
- If a thread has been quiet for a long time, the coordinator first reminds the thread agent once. If it still doesn't move, the coordinator posts a line on the Hub saying what's missing and who needs to provide it.
- If you don't want to wait for the coordinator's summary, you can look at the **Threads** tab of the side panel on the right: the top says "N threads are waiting on you" along with how many decisions, reviews and replies there are; a thread that is running but has shown no activity for 10 minutes or more shows "No progress for N min" on its row. See [Side panel](/guide/side-panel#what-each-row-shows).
- After a thread delivers, if your request was a phased plan, the coordinator moves on to the next phase.

## Troubleshooting

| What you see | Why | What to do |
| --- | --- | --- |
| The Coordinator hasn't started yet | 20 seconds after the message arrived, it still hasn't started | Click **Wake up**, or wait a moment and check again |
| This turn ended without a reply | The agent finished a turn but left no reply | Click **Retry**, or send another message explaining |
| This turn stopped with an error | The run hit an error; the reason is shown below | Click **Retry**; if it keeps failing, see [Troubleshooting](/faq/troubleshooting) |
| Message not sent | The network dropped or the service had a problem | Your draft is still in the input box; check your network and send again |
| Guests can view but can't post | You're a guest in this project | Ask the owner to change your role to Member |
| Files can't exceed 20 MB | A single file is too large | Compress or split it, then upload again |
| You can add up to 20 attachments per message. | More than 20 attachments | Send them over several messages |

## Related pages

- [Threads](/guide/threads): how to follow and continue the threads the coordinator starts.
- [My workspace](/guide/workspace): think it through privately first, then share to the Hub.
- [Team discussion](/guide/discussion): teammates talking to each other without disturbing the agents.
- [Inbox](/guide/inbox)
- [How the coordinator and threads divide the work (engineering)](/engineering/agent-roles)
