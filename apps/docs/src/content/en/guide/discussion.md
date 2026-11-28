---
title: Team discussion
description: Team discussion is a channel for people only. Teammates can talk things over there and the coordinator and every agent stay out of it. This page covers where to open it, how to post, how to carry a conclusion over to an agent, and how it differs from the Hub and threads.
group: "Collaboration"
order: 130
updated: 2026-11-25
---

Every message on the Hub or in a thread goes to an agent. The coordinator reads the Hub, and a thread agent treats whatever is said in its thread as instructions. Often, though, you just want to check something with teammates, like "should we show this result to the advisor first?" or "who takes section 3?", without the agents hearing it or acting on it. That's what **Team discussion** is for.

Team discussion messages are for people only: **they never reach the coordinator and never enter any agent's context**. The coordinator won't reply, won't open a thread because of them, and won't write them into project memory.

| | Team discussion | Hub | Thread discussion |
| --- | --- | --- | --- |
| Who can see it | Project members | Project members | Project members |
| Do agents read it | No | The coordinator does | The thread agent does |
| What happens when you post | Teammates see it; agents do nothing | The coordinator triages it, maybe opens a thread | The thread agent carries on with what you said |
| Slash commands | Sent as plain text | Available | Available |

## Two kinds of team discussion

There are two kinds. They work the same way and differ only in scope:

- **The project's team discussion**: one per project, for anything not tied to a particular thread.
- **A thread's team discussion**: one per project thread, attached to it, for talking about that piece of work, e.g. "do we adopt this thread's result?".

They're separate: what's said in a thread's team discussion doesn't appear in the project's, and vice versa. Personal sessions have no team discussion.

## Where to open it

Team discussion opens in the side panel on the right, titled **Team discussion**.

![Team discussion opens on the right, next to the Hub](shots/discussion.webp)

| Entry point | Opens |
| --- | --- |
| **Discuss with team** at the top of the Hub | The project's team discussion |
| The team discussion button in the top bar (two speech bubbles) | On the Hub, the thread list and similar pages: the project's discussion. On a thread page, or while a thread is open in the side panel: that thread's discussion |
| The team discussion button at the far left of a thread opened in the side panel | That thread's discussion |
| **Discuss with team** in a message's **More actions** | The discussion that message belongs to (a Hub message → the project's; a thread message → that thread's), with the quote filled into the input |

My workspace and Settings have no team discussion button.

:::note New messages
A small dot on the top-bar team discussion button means the current discussion has messages you haven't seen (the tooltip says "Team discussion, new messages"). It clears once you open the discussion and scroll to the bottom. This read state is kept in the current browser only and is recalculated after a page refresh.
:::

## Posting

:::steps
1. **Open the team discussion** from any entry point above. A thread's team discussion has a **Back to thread** button and the thread title at the top, so you know where you are.
2. **Write your message**: the input says "Send to team discussion...". <kbd>Enter</kbd> sends, <kbd>Shift</kbd> + <kbd>Enter</kbd> adds a line.
3. **@-mention teammates or attach files** if needed: type `@` to mention someone; click the attachment button, drag files in or paste them. As on the Hub, up to 20 attachments per message, each up to 20 MB.
4. **Send**: the message appears in the discussion for every project member.
:::

An empty discussion shows "No discussion yet".

Things to know:

- A leading `/` isn't treated as a command. Text such as `/plan` is sent as an ordinary message. Use commands on the Hub or in a thread.
- Mentioned teammates get a reminder in their Inbox; clicking it opens that discussion message directly. The reminder title includes the start of the message and is visible only to the person mentioned.
- Unsent drafts are kept per discussion and don't interfere with drafts in the Hub or thread inputs.
- If sending fails, "Failed to send: " and the reason appear above the input; click **Keep editing**, fix it and send again.
- Guests can read only; the input shows "Guests can only view".

## Actions on a message

Hover a discussion message to reveal its toolbar (always visible on touch screens):

| Action | What it does |
| --- | --- |
| Quote in agent chat | Quotes the message into the agent's input; see the next section |
| Add reaction | Pick an emoji |
| More actions | **Ask AI about this passage** or **Analyze this source**, **Discuss with team**, **Use in meeting draft**, **Copy link (project members)**, **Copy text**; your own text messages also have **Edit** and **Delete** |

## Carrying a conclusion over to an agent

Once the team settles something in a discussion, the agent still doesn't know. To have it act, carry the words over yourself:

:::steps
1. Find the message with the conclusion and click **Quote in agent chat** on its toolbar.
2. The side panel closes and you're taken to the matching conversation: the project's discussion goes back to the Hub, a thread's discussion goes to that thread's page.
3. The input is pre-filled with "Quoting <name>:", the quoted text and an **Open original discussion** link, with the cursor in the input.
4. Add what you want the agent to do and send.
:::

The agent reads only the passage you deliberately carried over. The rest of the discussion stays visible to people only.

:::tip The other way round: discuss an agent's reply
To talk over an agent's reply on the Hub or in a thread, choose **Discuss with team** in that message's More actions. The quote (only the highlighted part, if you highlighted some) is filled into the matching discussion's input; add your view and send.
:::

## Closing and going back

- Click × **Close side panel** at the top right of the panel, or click **Collapse side panel** in the top bar. In narrow windows you can also click the backdrop or press <kbd>Esc</kbd>.
- If you opened the discussion from a button on another page, closing takes you back to where you were.
- In a thread's team discussion, **Back to thread** switches the side panel to that thread's details.

A team discussion's URL carries `?discussion=project` (project) or `?discussion=<thread>` (thread). Send the link to a teammate and the same discussion opens in their side panel.

## FAQ

**Is it true the coordinator can't read it?**
Yes. Team discussion messages are stored as "not visible to agents". The coordinator, thread agents and personal agents all filter them out when reading messages, and these messages never wake an agent. An agent sees only what you carry over with **Quote in agent chat**.

**Why does `/goal` do nothing in team discussion?**
There's no agent in team discussion, so text starting with `/` is posted as a normal message. Set goals on the Hub or in a thread.

**Is a thread's team discussion still there after the thread is archived?**
Yes. It belongs to the thread; reopen the thread, or open it from Resolved, and its team discussion is available from the thread's header.

**Can I delete messages?**
Your own text messages can be edited or deleted from **More actions**. Deleting asks "Delete this message?" first; once deleted, no one can see it.

## Troubleshooting

| You see | Why | What to do |
| --- | --- | --- |
| Can't open the team discussion for this thread | The thread doesn't exist, you can't view it, or the link points at a personal session | Click **Retry**; check you're a project member |
| "Loading discussion..." doesn't go away | Slow network | Wait, or close and reopen the side panel |
| Guests can only view | You're a guest in this project | Ask the owner to make you a Member |
| Failed to send: | Network or server problem | Click **Keep editing**, check your connection and resend |
| Files can't exceed 20 MB | A single file is too large | Compress or split it |
| You can add up to 20 attachments per message. | More than 20 attachments | Split across several messages |
| No team discussion button in the top bar | You're in My workspace, Settings, or a work page with its own panel such as a document or research space | Go back to the Hub or a thread page |

## Related pages

- [Hub and coordinator](/guide/coordinator): what the coordinator reads and doesn't.
- [Threads](/guide/threads): a thread's discussion vs. its team discussion.
- [Side panel](/guide/side-panel)
- [My workspace and sharing](/guide/workspace): use a personal session to think on your own.
- [Inbox](/guide/inbox): @-mention reminders show up here.
