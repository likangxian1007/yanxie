---
title: Inbox and notifications
description: Decisions waiting on you, @-mentions, claim conflicts and other reminders all land in the Inbox. The bell in the top bar collects platform notifications separately. How to read, handle and archive them.
group: "Collaboration"
order: 140
updated: 2026-11-24
---

When several people and several agents work at the same time, the things that need **you** end up scattered across threads, docs and comments. Thinkloft gathers them into one list called the **Inbox**. You don't have to check every thread. Open the Inbox and work down the list.

This page covers:

- where the Inbox is and what kinds of items it holds
- how to open, mark as read, archive and undo
- filters, search and keyboard use
- how the **Notifications** bell differs from the Inbox
- how to get reminders in a Feishu, WeCom or DingTalk group

## Where to find it

Four entry points lead to the same page:

![Inbox: Pending and Archived, filtered by type](shots/inbox.webp)

- **Left sidebar**: **Inbox** in the Work group. The number next to it is the count of items you haven't handled yet.
- **Top bar bell button** (desktop): its tooltip reads "Inbox (N)". A small dot appears in the corner when something is pending.
- **Mobile tab bar**: on phones the top bar doesn't show this button. The entry is in the bottom tab bar, with the same count.
- **Keyboard**: press <kbd>G</kbd>, then <kbd>I</kbd> within 1.2 seconds. See [Shortcuts and the command palette](/guide/shortcuts).

:::note Scoped to the current project
The Inbox is per project. You see the items **in the current project that are addressed to you**, never anyone else's. Items from archived projects, or from projects you have left, no longer appear.
:::

The number on the **Expand side panel** button at the far right of the top bar is the sum of conflicts plus pending Inbox items, so it can be larger than the sidebar count.

## Item types

Each item starts with a type label that says why it's addressed to you. The table is ordered by sort priority. Higher rows are shown first.

| Row label | Filter name | When it appears | Where it takes you |
|---|---|---|---|
| Awaiting your call | Decision | An agent in a thread posted a decision card and asked you to choose | The thread, scrolled to that decision card |
| Conflict alert | Conflict | Something you (or your agent) claimed overlaps someone else's claim | The thread or project where the conflict is |
| Mentioned you | Mention | Someone @-mentioned you in a message, a document body or a document comment; someone replied to your comment; someone shared a document or paper with you | That message, document or comment |
| Evidence needs recheck | Recheck | One of your group-bot notification subscriptions failed too many times in a row and was turned off | Settings → Notifications |
| Done | Done | A project thread you own was marked resolved by someone else | That thread |

Items with the same priority are sorted newest first.

### What item titles look like

Titles are generated for you. A few examples (shown here as the server writes them, in Chinese):

- An @ in a message: `张三 提到了你：…`, followed by the first ~40 characters of the message.
- An @ in a document comment: `张三 在《实验方案》的评论里提到了你：…`.
- A reply to your comment: `张三 回复了你在《实验方案》的评论：…`.
- An @ in a document body: `张三 在《实验方案》里提到了你：…`.
- A share: `张三 把文档《实验方案》分享给了你（可编辑）`, with the access level in brackets.
- A claim conflict: `「方法 · 第二节」与 李四 的认领重叠`.
- A decision: the question on the decision card.
- A finished thread: `「对比实验跑通」已完成`.
- A disabled subscription: `你的通知订阅「实验室通知群」连续失败 20 次，已自动停用，去设置里检查一下地址`.

Titles are capped at 200 characters.

:::tip One reminder per source
Until you handle it, the same source (the same decision card, the same comment thread, the same document body) keeps only **one** pending item. If you are @-mentioned several times in one document, you get one item, not a flood. A new @ after you handle it creates a new item.
:::

### Items that archive themselves

Some items move to **Archived** on their own once the source is dealt with:

- **Decision cards**: when you pick an option in the thread, or the sender withdraws the card, the item is archived.
- **Document comments**: when the comment thread is resolved or the comment is deleted, related mention and reply items are archived with it.

Everything else you archive yourself.

## Handling an item

:::steps
1. Open the Inbox. It starts on the **Pending** tab.
2. Work from the top. Unread items have a bold title and a small accent-colored dot on the left.
3. Click the row to jump to the place that needs you. Opening it also marks it as read.
4. Do what's needed there: reply, pick an option on the decision card, answer in the comment, agree on a split of work...
5. Back in the Inbox, hover the row and click the check-mark button **Archive reminder**.
6. A toast says **Reminder archived** with an **Undo** button. If you archived the wrong one, click **Undo** right away.
:::

Mention items get " · Reply" after the title, and decision items get " · Confirm", as a hint of what to do when you open them.

### Row actions

Action buttons appear on the right when you hover or keyboard-focus a row:

| Tab | Button | What it does |
|---|---|---|
| Pending | Mark as read / Mark as unread | Only changes the bold title and the dot; the item stays in the list |
| Pending | Archive reminder (check mark) | Moves it to Archived and marks it read |
| Archived | Move back to pending | Puts it back in Pending |

On touch devices there is no hover, so the buttons are always shown under each row.

**Mark all as read** at the top right marks every unread item read at once. It's greyed out when nothing is unread. It only changes read state. It never archives anything.

:::warning Read is not handled
Marking as read just records that you've seen it. The item stays in Pending and the sidebar and top-bar counts don't go down. Only **archiving** removes it from Pending and lowers the count.
:::

## Pending and Archived

The page has two tabs:

- **Pending**: the number next to it is how many items are not archived. The page opens here.
- **Archived**: everything you've handled. Times shown are the archive times. It loads the first time you switch to it, so you may see a brief loading state.

To put something back on your list, switch to **Archived**, hover the row and click **Move back to pending**.

## Filters and search

### Filter by type

Below the tabs is a row of filter buttons: **All** plus one per type (Decision, Conflict, Mention, Recheck, Done...), each with its count. **A type only appears when it has items.** With no conflicts, there's no Conflict button.

Click a type to see only that type. Click **All** to go back. If a type you're filtering on runs out of items, you'll see "No "Conflict" items" with a **View all** button.

### Search

The search box (placeholder **Search items**) matches item **titles**, case-insensitively. Type a document title, for example, to find every reminder about that document.

### Filters live in the URL

The current tab, type and search term are kept in the address bar (`tab`, `kind` and `q`). You can bookmark a view such as "all my decisions", and a refresh keeps it.

:::note Switching tabs resets filters
Moving between Pending and Archived clears the type filter and the search term.
:::

## Keyboard

With focus in the list:

| Key | Action |
|---|---|
| <kbd>↑</kbd> / <kbd>↓</kbd> | Previous / next item |
| <kbd>Home</kbd> / <kbd>End</kbd> | First / last item |
| <kbd>Enter</kbd> | Open the focused item |
| <kbd>E</kbd> | Archive the focused item (Pending tab only) |

These keys do nothing while <kbd>Ctrl</kbd>, <kbd>Alt</kbd> or <kbd>⌘</kbd> is held, or while an input method is composing text, so you won't trigger them by accident.

## The list is live

No refresh needed. When someone @-mentions you, a decision card is addressed to you or a conflict appears, the item shows up immediately, and the sidebar, top bar and mobile tab bar counts update with it. Archive something in another browser tab and this one follows.

## Status messages

| What you see | Meaning |
|---|---|
| Nothing pending | Nothing in this project needs you right now. |
| No archived reminders | You haven't archived anything yet. |
| No matching items | Your search matched no titles. |
| No "…" items | The selected type has no items left. Click **View all**. |
| Couldn't load your inbox | A network or server problem. Click **Retry**. |

## The Notifications bell is something else

The top bar has two bell-like buttons:

- **Inbox** (everything above): only **collaboration items in the current project that need you**.
- **Notifications**: a pop-over for platform-level messages: replies and status changes on feedback you submitted, and the changelog. It has **Unread** and **All** tabs and **Mark all read** at the top. Clicking an entry opens the related page and marks it read. More than 99 unread shows as "99+".

On phones the Notifications bell stays in the top bar while the Inbox is in the bottom tab bar.

## Push reminders to a group chat

To find out that something needs you without opening Thinkloft, go to **Settings → Notifications** and add a **Group bot notification**. It pushes events to your own Feishu, WeCom or DingTalk group. Messages carry only a short description and a link, never the content itself. The content needs a sign-in to read.

:::steps
1. Open **Settings → Notifications** and click **New notification subscription**.
2. Pick the platform your group uses, copy the bot's webhook address from the group settings as the page explains, and paste it in.
3. Under **Notify me about**, tick the events you want. The first one, **Mentions, decisions, and claim conflicts**, is exactly "a new Inbox item".
4. Save. Open the subscription's **Delivery log** to see whether the last 50 pushes went through.
:::

:::warning Broken addresses are turned off automatically
If pushes **fail 20 times in a row** (the bot was removed, the address is wrong...), the subscription is turned off and you get an **Evidence needs recheck** item in the Inbox. It links straight to Settings → Notifications. Fix the address and switch the subscription's **Enable** toggle back on.
:::

## FAQ

**Someone @-mentioned me but nothing arrived.**
Check that they mentioned you and that you're a member of this project. Thinkloft doesn't notify the author, and doesn't notify non-members. If you already have an unhandled item from the same source, a new @ doesn't create a second one. Look at the existing item.

**The sidebar count never goes down.**
It counts items in Pending. Marking as read doesn't change it. Archive items when you're done, or press <kbd>E</kbd> in the list.

**I already answered the decision card. Why is it still here?**
It's normally archived automatically. If you answered on another device, give the live update a moment, or refresh the page.

**Can I get back something I archived by mistake?**
Yes. Click **Undo** in the toast. If it's gone, find the item under **Archived** and click **Move back to pending**.

**I mentioned someone several times in one document and they got only one item.**
That's by design. Mentions in the same document body keep a single pending item until the recipient handles it.

## Related pages

- [Side panel: threads, to-dos, activity and usage](/guide/side-panel): the **Needs your action** group in the thread panel shows the same things from the thread side.
- [Threads](/guide/threads): decision cards, plan cards and thread status.
- [Shortcuts and the command palette](/guide/shortcuts)
