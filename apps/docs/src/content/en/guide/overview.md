---
title: What is Thinkloft
description: Thinkloft is a multi-person AI agent collaboration platform for research teams. This page introduces the core concepts (project, coordinator, thread, My workspace) and what each area of the interface is for.
group: "Getting Started"
order: 10
updated: 2026-11-24
---

Thinkloft is a collaboration platform for research groups. The whole group shares one project space where you raise requests, hand over materials and discuss results. The platform's AI agents break requests apart, go off in parallel to search the literature, organize data and edit documents, and when they're done they attach the results back under the original discussion.

The web address is [co.thinkloft.io/app](https://co.thinkloft.io/app/). It works in desktop and mobile browsers; there's no app to install. If you want to lend your computer's local models to Thinkloft, or let an agent operate your computer, you can additionally install the [Thinkloft Desktop Assistant](/guide/desktop-client) (Windows for now).

:::tip First time here
To get going right away, read [Five-minute quickstart](/guide/quickstart): sign up, create a project, invite people, raise your first request, and follow it all the way to a deliverable.
:::

## How it works, in one example

In the **Hub** you say "Survey the work since 2023 on graph contrastive learning for molecular property prediction and put it into the literature review". Here's what happens next:

:::steps
1. **The coordinator takes the request**: every project has one coordinator agent, and every message in the Hub goes to it. It decides this is a new piece of work and attaches a thread card to your message.
2. **A thread agent starts work**: the coordinator opens a thread, "Graph contrastive learning literature survey", and hands it to a dedicated thread agent. The thread card shows which step it's on and how far along it is.
3. **It asks you when you need to decide**: if there's a fork only you can decide, such as classifying by method or by task, an "Awaiting your decision" card appears in the thread and also lands in your Inbox.
4. **It delivers**: when it's done, the thread agent replies in the thread with a one-line conclusion and a document link, and the output appears in the thread's **Outputs** tab.
:::

Several things can run at once. If three people in the group each raise a request, three threads move forward in parallel, and the coordinator watches the big picture: who is editing which document, which two jobs collide, which thread has stalled.

::diagram[coordinator-dispatch]

## Core concepts

### Project

A project corresponds to one research project or one research group. Members, documents, the library, research spaces and threads in a project are all shared. One account can join several projects; switch between them with the project switcher at the top of the sidebar.

### Coordinator

The coordinator is the single agent of each project, like the group's dispatcher. It:

- Gives every request posted in the Hub an immediate acknowledgement, such as opening a thread, replying with a line, or adding a reaction.
- Splits new work into threads, and checks before dispatching whether someone is already editing the same material.
- Answers project questions that take one or two lookups, such as "What learning rate did exp-07 end up using?"
- Remembers the group's conventions, such as citation style, group meeting time, and how much reporting each person wants.
- Drafts group meeting reports on request.

The coordinator **does not do the work itself**, and it doesn't post in threads. Anything that needs reading material, writing, or analyzing data goes to a thread. See [How the coordinator works](/guide/coordinator).

### Thread

A thread is one concrete piece of work split off by the coordinator, and each thread has its own dedicated thread agent. A thread has its own discussion, plan checklist, execution log and outputs. In a thread you can add conditions and answer decisions so it can keep going. See [Threads](/guide/threads).

### My workspace

My workspace is your private set of sessions. Nobody else in the project, and not the coordinator, can see it. Use it to think a problem through on your own first, rework a passage, or try an idea. When you want the team to take over, use **Share to workspace** to send out the selected content. See [My workspace](/guide/workspace).

### Team discussion

Team discussion is a channel for people only. Nothing said there is sent to any agent or enters any agent's context. Use Team discussion for talking things over, chatting, and agreeing on who does what, without worrying that the coordinator will chime in. See [Team discussion](/guide/discussion).

### Inbox

Everything that needs you personally goes to the **Inbox**: decisions in threads waiting for your answer, someone @-mentioning you, a thread you started finishing, claim conflict warnings, and so on. See [Inbox](/guide/inbox).

## Interface layout

On a computer, an open project has three columns.

![The Hub: sidebar navigation on the left, the shared conversation in the middle, the composer at the bottom](shots/hub.webp)

| Area | Position | What's in it |
| --- | --- | --- |
| Sidebar | Left | Project switcher, search, main navigation, pinned items, settings and help, account menu |
| Main area | Center | The current page: Hub, threads, documents and so on |
| Side panel | Right | Threads, To-dos, Activity and Usage tabs; Team discussion also opens here |

The sidebar is 224 pixels wide. Click **Collapse sidebar** on the left of the top bar to shrink it to 60 pixels with icons only; hover to see names. Open the side panel with **Expand side panel** on the right of the top bar. When the window is narrower than 1280 pixels, it becomes a drawer over the content. See [Side panel](/guide/side-panel).

### Sidebar navigation

The sidebar has two groups:

- **Work**: Hub, My workspace (with **Personal library** under it), Inbox, Journals and Conferences (opens inside the project; the sidebar stays).
- **Resources**: Threads; **Skill library**, **Project memory** and **Scheduled tasks** under Tools (expanded by default, collapsible); **Docs** and **Project library** under Materials; **Research spaces**, **Group meeting report** and **Results** under Research.

The skill library, project memory and scheduled tasks are used day to day, so they are reachable from the sidebar; the same entries remain in Settings.

Below them is the **Pinned** area. Right-click a thread, session or document and choose **Pinned** to put it here so the ones you use often are a click away. When nothing is pinned, this area is hidden.

At the bottom of the sidebar are **Settings**, **Help** and the feedback entry. At the very bottom, click your avatar to open the account menu: Profile & appearance, Project settings, Project usage, switch language, My manuscripts, Balance & top-up, and Sign out.

### Search and commands

Press <kbd>Ctrl</kbd>+<kbd>K</kbd> (<kbd>⌘</kbd>+<kbd>K</kbd> on a Mac), or click **Search** in the sidebar, to open the command palette. You can search pages, threads and documents, and run commands directly. Common jump keys:

| Keys | Goes to |
| --- | --- |
| <kbd>G</kbd> then <kbd>T</kbd> | Hub |
| <kbd>G</kbd> then <kbd>I</kbd> | Inbox |
| <kbd>G</kbd> then <kbd>W</kbd> | My workspace |
| <kbd>?</kbd> | Help |
| <kbd>Esc</kbd> | Close dialogs and drawers |

The full list is in [Shortcuts](/guide/shortcuts).

## Roles and permissions

Each member has a role in the project that decides what they can do.

| Role | What they can do |
| --- | --- |
| Owner | Everything, including managing members, sending invites, and configuring agent tools and models |
| Advisor / senior student | Post and edit like a member; can also invite and manage members |
| Member | Raise requests in the Hub, reply in threads, edit documents, use My workspace |
| Guest | View only: can't post, can't answer decisions, can't create personal sessions |

When a guest opens the Hub, the input box shows "Guests can view but can't post". To let a guest edit, ask the owner to change their role to **Member** in Settings → Members. Member management details are in [Members and invites](/guide/members).

## Who can see what

Content in Thinkloft has three kinds of visibility, and this is the key to deciding where to say something.

| Where you say it | Project members | Coordinator and thread agents | Goes into group meeting reports |
| --- | --- | --- | --- |
| Hub | Can see it | The coordinator reads and handles it | Yes |
| Thread discussion | Can see it | That thread's agent reads it; the coordinator is informed | Yes |
| Team discussion | Can see it | No agent can read it | Not by default |
| My workspace | Only you | Only that session's personal agent | No |

:::note Sharing to the Hub doesn't make the whole session public
What you share from My workspace is only the excerpt you kept in the share dialog, your note, and the attachments you ticked. The coordinator sees only that share card; it can't read your personal session itself.
:::

## Credits and models

Every round of agent work uses credits. New accounts get 14,000 credits on sign-up (1 credit = US$0.001). Below the input box you'll see roughly how many credits this send will cost; after each round, the work log shows how many credits that round actually used.

The default model is DeepSeek, and you can also pick models on OpenRouter. The owner can change the project's default model in settings; you can also switch the model for a single thread or personal session in the session settings of the input box. See [Models](/guide/models) and [Balance and top-up](/guide/billing).

## Limits

Knowing what agents can't do saves detours:

- **Images: text only**: when an agent receives an image it can only do text recognition (OCR). It can't understand curves, structures or colors in the image. To have it analyze a chart, give it the raw data too.
- **Notebooks can only reach PyPI**: Notebook kernels in research spaces can install packages from PyPI only. They can't reach any other external address, and there's no GPU. Run large-scale training on your own server, upload the logs to the project, and let the agent read the logs, plot and run tests.
- **Threads can't be deleted**: project threads are the team's shared record. They can only be archived (marked as resolved), not deleted. Only your own personal sessions in My workspace can be deleted.

## Next steps

- [Five-minute quickstart](/guide/quickstart): from sign-up to your first deliverable.
- [Using Thinkloft on your phone](/guide/mobile): the bottom tab bar and how things differ on a phone.
- [How the coordinator works](/guide/coordinator): how to write requests and how the coordinator responds.
- [Threads](/guide/threads): check progress, add conditions, get outputs.
- [Common questions](/faq/common)
