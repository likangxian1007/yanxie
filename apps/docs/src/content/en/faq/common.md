---
title: Common questions
description: The questions members ask most, grouped by topic: accounts and invites, why an agent stopped, context and compaction, how credits are charged, who can see what, images and uploads, docs and notebooks, phone and language. Each answer links to the detailed page.
group: FAQ
order: 10
updated: 2026-11-25
---

This page collects the questions people ask most, grouped by topic. Each entry gives the answer first, then a link to the full explanation. If you are looking at a specific error message or symptom, [Troubleshooting](/faq/troubleshooting) is faster.

## Accounts, sign-in and invites

### How do I sign up? What are the password rules?

Open [co.thinkloft.io/app](https://co.thinkloft.io/app/), choose sign up, and enter your email, name and password. The rules:

- The password must be **at least 8 characters** and at most 200, and **can't be all digits or a single repeated character**.
- Names can be up to 40 characters.
- Each email can register once. Registering again shows "This email is already registered."

Sign up with the email address your group invited. A targeted invite only accepts the invited address; see "Invite links" below.

### How long does a sign-in last?

A sign-in lasts **30 days** (`apps/server/src/modules/auth/service.ts`). When it expires, a bar at the top of the page says "Your session has expired and live updates have stopped. Refresh the page to sign in again." Refresh and sign in. Changing your password signs out every device.

### I forgot my password

:::steps
1. **Open the reset page**: on the sign-in page, click "Forgot password?".
2. **Enter your registered email**: click "Send reset link". The page shows "Check your email". The message is the same whether or not the address is registered, so it never reveals whether an account exists.
3. **Click "Set a new password" in the email**: the link is **valid for 30 minutes and works once**.
4. **Set the new password**: enter it twice and click "Update password". Every device is then signed out; sign in with the new password.
:::

No email? Check your spam folder and the spelling of the address. The same email can request a reset at most 3 times in 15 minutes; after that you see "Too many reset requests. Please try again in N min." (`apps/server/src/modules/auth/rate-limit.ts`). Requesting again invalidates every earlier link, so only the newest email works.

### Will I be locked out after wrong passwords?

**5 wrong attempts within 15 minutes** for the same email from the same network shows "Too many sign-in attempts. Please try again in N min." Wait the stated time and try again (`apps/server/src/modules/auth/rate-limit.ts`). The limit counts "email + network" together, so one person's typos never lock out everyone else behind the same lab network. If you can't remember the password, use the reset flow.

### How do invite links work, and why won't mine open?

The owner or an advisor creates invite links under Settings → Members (see [Members, roles and invites](/guide/members)). There are two kinds:

| Kind | Valid for | Uses |
| --- | --- | --- |
| Targeted invite with an email | 7 days | Once, and only by that email |
| General link without an email | 7 days | Any number of people while it's valid |

The validity period is in `apps/server/src/modules/projects/service.ts`. When a link can't be used, the page says "This invite can't be used" with the reason. Common reasons: it expired, it was already used, it was sent to a different email, or you were removed from the project earlier. In every case, ask the owner to **send a new invite**. Each case is listed in [Troubleshooting](/faq/troubleshooting#accounts-sign-in-and-invites).

### What's the difference between guest, member, advisor and owner?

| Role | Can do |
| --- | --- |
| Guest | View only: the timeline, threads, docs and agent activity logs |
| Member | Also post to drive agents, edit docs, answer decision cards, use My workspace |
| Advisor | Also manage project settings, members and invites, coordinator instructions and project memory |
| Owner | All of the above, plus deleting the project |

The permission table is in `apps/server/src/modules/auth/guard.ts`. If you see "Your role doesn't have edit permission." or "Guests can view but can't post", ask the owner to change your role under Settings → Members. See [Members, roles and invites](/guide/members).

## What the agent is doing, and why it stopped

### The agent has said "Working" for ages. Is it stuck?

Not necessarily. A thread agent can take up to **24 steps** in one turn (a step is one model call plus the tool calls it makes). Reading papers or running searches can take several minutes per turn. You can:

- Open the thread's "Activity log" tab to see which tool it's calling and what it has read.
- Watch the thread row in the side panel: if a running thread has **10 minutes** with no new activity, it shows "No progress for N min". At that point it's probably really stuck.
- Stop it any time: "Stop run" on the thread card, "Stop agent" on the detail page, or type `/stop`. Reply afterwards and it picks up again.

See [Threads](/guide/threads).

### What do "out of steps" and "auto-continue" mean?

When a turn uses all 24 steps without finishing, the platform **runs another turn automatically**, up to 2 extra times: at most 3 turns in a row, 72 steps (`apps/server/src/agents/runtime/turn.ts`). The activity log shows 「本轮用满了 24 步还没结束，自动续跑 1/2」 ("this turn used all 24 steps; auto-continuing 1/2").

With 4 steps left in a turn, the agent is told to save what it has to files and update its checklist instead of starting new searches. On the last turn it's told to deliver whatever is finished.

If all 3 turns run out, the agent pauses and waits for you. That isn't a failure. The thread shows: "This is a big job (all 3 rounds in a row used their full step budget (24 steps each)), so it paused. Finished parts are in the progress checklist and outputs. Click "Continue" or reply here to carry on with the rest." Click "Continue".

:::tip Fewer pauses on big jobs
Split the request into smaller pieces, or make the steps in the plan more concrete (see "Edit plan" in [Threads](/guide/threads)) so each turn lands a clear result.
:::

### If I set a Goal, will the agent run forever?

No. With a standing goal set by `/goal`, when a turn ends normally and the goal isn't done, the agent pushes on for one more turn. **The same goal auto-continues at most 3 times** (`apps/server/src/agents/harness/index.ts`). Paused or blocked goals never auto-continue. See [Goal, default model and muting the coordinator](/guide/goal-model-mute).

### The agent stopped. How do I make it continue?

There are two kinds of stop:

- **Stopped before finishing**: an error, or it ran out of steps. The banner says "The agent stopped before finishing".
- **Stopped by someone**: a person stopped this turn, and queued wake-ups were cancelled too. The banner says "Agent stopped".

Either way, click "Continue" on the banner or reply "continue" in the thread. A turn interrupted by a server restart needs nothing from you; it resumes after the restart.

### The coordinator isn't responding

If the coordinator hasn't started 20 seconds after your message arrives, a "Wake up" button appears under the message. Click it. Note that the coordinator **doesn't read Team discussion**: nothing said there wakes any agent. See [The Hub and the coordinator](/guide/coordinator).

### What is "N subagents working in the background"?

The agent handed a splittable job (say, searching several research directions) to background subagents running in parallel. Subagents can only search, read and create new files, for at most 16 steps, and return just their conclusion to the agent that sent them, which merges the results before delivering to you. Expand the card to see what each one is doing or stop one; stopping the main agent stops its subagents too. Subagent usage is billed to the main agent's turn. See [Subagents](/guide/subagents).

## Context and compaction

### What's the little ring next to the input box?

It's the **context usage ring**. It shows how much of this agent's context (everything it reads on each model call) is used, relative to the point where it compacts automatically. It sits on the input toolbar in the Hub and in threads.

| Color | Meaning |
| --- | --- |
| Grey | Under 70%, normal; or just compacted or cleared, and the reading hasn't refreshed yet |
| Yellow | 70% or more |
| Red | 90% or more, almost full |

The thresholds are in `apps/web/src/features/harness/context-meter.ts`. On desktop the percentage appears next to the ring; on phones only the ring shows.

Click it to see: tokens used and the limit; the split into "System prompt (role, memory, goal)", "Tool definitions" and "Conversation (history and this turn)"; how much is left before automatic compaction; and whether earlier conversation is already summarized. Typing `/context` opens the same breakdown, and `/usage` jumps to the project usage page.

### What happens when the context is nearly full? Do I need to do anything?

Usually nothing. At the limit, **before the next turn starts**, the agent compacts earlier conversation into a summary, keeps the latest turns, and carries on. Project instructions and standing rules live in the system prompt and are not affected by compaction. The mechanism is in [Context compaction (engineering)](/engineering/compaction).

To compact early, click "Compact now" in the ring's panel, or type `/compact`. The button is greyed out while the agent is working ("The agent is working. Compact after this turn ends"), and guests can't compact. After compacting the ring turns grey and refreshes after the next reply.

If a thread has run long and the topic has moved on, you can also use "Branch into a new thread" in the thread menu. The new thread takes the original's compacted summary, its completed turns and the same model settings, and the original thread stays as it is. See [Threads](/guide/threads).

### The ring says "No context usage yet"

Usage is recorded after each model call. A session that hasn't replied yet has no data. It shows up after the agent replies once.

## Credits and billing

### How are credits calculated? How many do I get when I sign up?

- **1 credit = US$0.001**. New users get **14,000 credits** on sign-up.
- Each call to a cloud model provided by the platform is charged at the upstream's actual cost times a markup, converted into credits. Any call with usage costs at least 1 credit. Cached input is charged at a lower rate.
- Not charged: document AI tasks handled by the **local model**, and model providers the project configured itself (the platform isn't paying for those).

The formula and a worked example are in [Billing and the credit ledger (engineering)](/engineering/billing).

### Is the team's balance or mine charged first?

The order is **team credits → member monthly cap → personal credits**:

1. If the project's team credits are above 0, and your team usage this month hasn't reached the monthly cap the owner set for you (no cap means unlimited), team credits are charged.
2. Otherwise your own personal credits are charged.
3. Personal sessions and your personal library **only ever use personal credits** and never touch the team balance.

Each agent turn is paid for by whoever requested it: the member who sent the message, or the sender of the message the coordinator passed on. Calls with no requester, such as scheduled routines, are paid by the project's creator. See [Credits, top-up and usage](/guide/billing).

### Where can I see what I've spent?

- Before sending: the line under the input box shows roughly how many credits this send will cost.
- Per turn: each agent reply shows how many credits that turn cost.
- Totals: the "Usage" tab in the side panel, or type `/usage` to open the project usage page, broken down by session, model, member and day.
- Balance and top-up: the account menu at the bottom left → "Balance & top-up".

### What happens when I run out?

Before a model call, if the selected wallet's balance is 0 or below, the call is refused with "Insufficient credits. Please top up first" and a "Top up" button. The agent's turn stops and its activity log also has a "Top up" link. After you top up, or the owner moves credits to the team, go back to the thread and click "Continue".

The platform only checks that the balance is above 0 before a call; it doesn't estimate the cost. So the last call can take the balance slightly negative, and the next call is the one that's blocked.

## Who can see what

### Who can see my personal sessions?

**Only you.** A personal session in My workspace:

- can't be opened by anyone else, even with the link ("Only you can open personal sessions");
- can't be read by the coordinator or thread agents, and nothing from it goes into project memory;
- appears on the project usage page as one combined "my personal sessions" row with no titles. Other people can't see your personal sessions' usage.

The coordinator and teammates only see what you send with "Share to workspace". See [My workspace and sharing](/guide/workspace).

### Can agents see what's said in Team discussion?

No. Team discussion is for people only. It never reaches the coordinator or any agent's context. See [Team discussion](/guide/discussion).

### Can others see how much I've used on the project usage page?

The owner and advisors see a breakdown per member. Other members see only their own row plus one combined "other members" row. Other people's personal sessions and personal library usage are invisible to you, so different members may see different totals. See [Billing and the credit ledger (engineering)](/engineering/billing#privacy).

## Threads and collaboration

### Why can't I delete a thread?

**Project threads can't be deleted, only archived.** A thread is a shared team record that others may need to look back at. Choose "Mark as resolved" in the thread's more menu, or right-click it in the list and choose "Archive". It moves to resolved and is hidden by default. To bring it back, choose "Reopen" or "Unarchive", or send a message in the thread.

"Delete" is only available on your own personal sessions. See [Threads](/guide/threads).

### What does a "conflict warning" mean?

When two agents try to edit the same part of the same document, the later one is refused the claim, and the people involved get a conflict warning in the Inbox. The "Activity" tab in the side panel shows it too. Click "Coordinate" on the warning and the Hub input fills in a message asking the coordinator to sort it out; send it. See [The Hub and the coordinator](/guide/coordinator).

### How do I tell the agent to keep away from something?

Say it in the conversation, for example "from now on, never …", and the coordinator records a **standing rule**. You can also add one yourself under Settings → Coordinator instructions → Standing rules, for the whole project or one thread. Rules are written into the agent's system prompt every turn and survive compaction.

A rule can carry **block words**: if a block word appears in the arguments of an agent's tool call, that call is refused outright. For example, the rule "don't change fig-final.png" with the block word `fig-final.png`. A project can have up to 50 rules, each with up to 10 block words (`packages/shared/src/agent-settings.ts`). Only members can add or delete rules in the interface; agents can't remove them. See [Project instructions and project memory](/guide/memory).

## Models and AI capabilities

### Which model is the default? Can I switch?

The platform defaults to DeepSeek. Through OpenRouter you can also pick Qwen, Zhipu GLM, Kimi, Claude, GPT or Gemini. Switch with the model button at the bottom left of the input box, or type `/model`. The owner can set a project default model or connect the project's own provider. See [Models and providers](/guide/models).

### Can the agent understand images?

The production server **has no vision model configured**, so when the agent reads an image it can only run **OCR**: it reads the text in screenshots and pictures of tables, but can't see curve trends, colors or diagram structure, and the result says it's text recognition only. When you want it to analyze a chart, give it the underlying data (CSV, a table) or a written description of the figure.

### What does "Local model" mean in the document AI?

The document AI panel's Polish / Shorten / Expand / Academic / Translate can run on the server's local model. Results then carry a green "Local model" badge: the content never left the server, and no credits are charged. Continue / Generate and library summaries run in the cloud. Before anything goes to the cloud, a local privacy pre-scan replaces sensitive fragments such as names and numbers with placeholders.

The deployer has to configure the local model. Without one, every task runs in the cloud and you only see the "Cloud" badge. To make sure content never leaves the machine, turn on "Local only" on the right of the input bar. See [AI in documents and local models](/guide/doc-ai).

### The model error says 「这个模型暂时不可用（平台的上游额度不足……）」 ("this model is temporarily unavailable; the platform's upstream quota is insufficient"). Am I out of credits?

No. The **platform's** quota with the model provider has run out (the upstream returned 402). It has nothing to do with your credits, and operations has been notified. Switch to DeepSeek at the bottom left of the input box, then click "Continue". See [Troubleshooting](/faq/troubleshooting#model-and-agent-errors).

## Files, docs and notebooks

### What are the upload size limits?

| Where | Limit |
| --- | --- |
| Attachments in the Hub, threads and My workspace | 20 MB per file, up to 20 per message |
| Images and files inserted into documents | 20 MB per file |
| PDFs in the library | 100 MB per file |
| Original files in a research space | 20 MB |
| Importing a notebook (.ipynb) | 50 MB |
| LaTeX project archives | 200 MB unpacked, 20 MB per image |
| Avatar images | 2 MB |
| Feedback screenshots / diagnostic logs | 8 MB each / 1 MB each |

Sources: `apps/server/src/modules/files/service.ts`, `apps/server/src/modules/library/index.ts`, `apps/web/src/features/notebooks/components/NotebookToolbar.tsx`, `apps/server/src/modules/avatars/index.ts`, `apps/server/src/modules/feedback/service.ts`.

### If my connection drops, will I lose what I typed in a document?

No. Collaborative documents save your changes on this device first. The status next to the title shows "Offline · Unsynced changes" or "Reconnecting · Unsynced changes", and everything syncs to others once you're back online. Wait for "Synced" before closing the page to be safe. See [Documents and live collaboration](/guide/docs).

### LaTeX won't compile. What do I do?

Open the "Issues" panel on the toolbar and **fix the first error first**; later errors are often caused by it. Fixable entries have "Fix with AI". The first time a package is used (for example ctex for Chinese) the server has to download it and may time out; wait a moment and compile again. The full list of messages is in [LaTeX papers](/guide/latex#common-snags).

### Can I install packages in a notebook? Can it download data?

You can `pip install`, but the kernel **can only reach PyPI**; all other internet access is blocked, so downloading data or models from GitHub, Hugging Face or cloud drives fails. The kernel's working directory (`/home/jovyan/work`) persists across restarts. How to bring data into a notebook is covered in [Notebooks](/guide/notebooks) and [Notebook kernels and isolation (engineering)](/engineering/notebooks).

## Phone and interface

### Can I use it on my phone? Do I need an app?

No app needed. Open [co.thinkloft.io/app](https://co.thinkloft.io/app/) in your phone's browser and sign in. Below 768 pixels wide the layout switches to mobile: 5 tabs at the bottom (Hub, Docs, Inbox, Project library, More), with the sidebar in a drawer at the top left. See [Using it on your phone](/guide/mobile).

### How do I switch between Chinese and English?

Any of three places:

- The language button on the right of the desktop top bar (shows "EN" or "中");
- "Switch to English" / 「切换到中文」 in the account menu at the bottom left;
- Settings → Appearance → "Interface language".

The page reloads after switching. The choice is stored in this device's browser, so pick it again on another device. Only interface text is translated; content written by you, your teammates and the agents is not. The phone top bar has no language button; use the account menu or Settings.

## Still stuck?

- Look up the error or symptom: [Troubleshooting](/faq/troubleshooting).
- Press <kbd>?</kbd> in the app to open the help center.
- Send feedback from the account menu and follow its progress in the feedback center. See [Feedback center and changelog](/guide/feedback).
