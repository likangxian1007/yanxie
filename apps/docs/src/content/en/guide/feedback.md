---
title: "Feedback center and changelog"
description: "Hit a problem, want a feature, or not sure how something works? Press Alt+B on any page to send feedback, and Thinkloft Support replies in a ticket. How to submit, follow up on tickets, vote on ideas, and where to read the changelog."
group: "Settings & Admin"
order: 560
updated: 2026-11-25
---

The feedback center is the channel between you and Thinkloft Support. Every piece of feedback becomes a **ticket** numbered like `YX-12`; support replies and updates its status there, and you are notified when a fix ships.

The feedback center has three tabs:

| Tab | What it shows |
|---|---|
| Tickets | Everything you have submitted and its progress |
| Ideas | Feature ideas from everyone, open for voting |
| Changelog | What shipped in each release |

## Sending feedback

### Opening the dialog

From any page in Thinkloft:

- press <kbd>Alt</kbd> + <kbd>B</kbd> (<kbd>⌥</kbd> + <kbd>B</kbd> on a Mac); press again to close;
- click your avatar at the bottom left and choose "Send feedback";
- click "Send feedback" at the top right of the Help center;
- click "Send feedback" on the Tickets or Ideas tab, or press <kbd>N</kbd> on the ticket list.

If another dialog is open, <kbd>Alt</kbd> + <kbd>B</kbd> does not stack a second one on top; close the current dialog first.

### Filling it in

:::steps
1. **Pick a type**: "Issues" (something broke or behaves wrongly), "Idea" (a feature you want), "Question" (not sure how to use something).
2. **Write a title**: a one-line summary, required, up to 120 characters.
3. **Write a description**: what happened and what you expected. Up to 10,000 characters. You can paste screenshots straight in.
4. **Add screenshots** (optional): paste them, drag them into the dialog, or click "Add screenshot".
5. **Decide on diagnostics**: on by default; see below.
6. **Click "Submit"**.
:::

On success a toast says "Submitted YX-12"; click "View" in it to open the ticket.

:::tip Feedback that gets fixed fastest
- Say **which page, what you clicked, what you saw**, and what you wanted to happen.
- For errors, attach a screenshot that shows the error text.
- Leave "Include diagnostics" on. Support can then see which project and thread you were in and the browser's recent errors.
:::

### Screenshot limits

| Limit | Value |
|---|---|
| Count | Up to 5 |
| Size | 8 MB each at most |
| Formats | PNG, JPEG, GIF, WebP |

Going over shows "Up to 5 screenshots", "Each image must be 8 MB or less", or "Only PNG, JPEG, GIF and WebP images are supported".

### What diagnostics contain

With "Include diagnostics" on, a snapshot taken **the moment you opened the dialog** is submitted too. Click "View contents" to see it first:

| Item | Contents |
|---|---|
| Page | The current page path |
| Projects | The current project, if any |
| Conversation | The current thread, if any |
| Browser | The browser's user agent |
| Window | Window size, e.g. 1440x900 |
| Theme | Your appearance settings |
| Version | The Thinkloft web app version |
| Recent errors | Recent front-end errors in the browser |

The page address is cut at `?` or `#`, so link parameters are never sent. Diagnostics are also stored as a text log attached to the ticket, **visible only to you and administrators**; the ticket notes how many diagnostic logs are attached and that only administrators and the reporter can see them.

If you would rather not send them, switch it off; everything else is submitted as normal.

## Following up on tickets

![The ticket list in the Feedback center](shots/feedback.webp)

### Where to find them

- Avatar menu → "Feedback center";
- the bell in the top bar → "Open feedback center" at the bottom;
- the address `https://co.thinkloft.io/app/feedback`.

### The ticket list

The "Tickets" tab lists **the tickets you submitted** (other people's issues and questions are not visible to you; feature ideas are public, see [Ideas](#ideas)).

- Search: by title, content or number (such as `YX-12`). Press <kbd>/</kbd> on the list to jump into the search box.
- Scope: "All", "Awaiting me" (support replied and it is your turn, with a count), "Mine".
- Each row shows status, type and latest activity; tickets with a new reply are marked "New reply".

Tickets have four statuses:

| Status | Meaning |
|---|---|
| Pending | Submitted, nobody on it yet |
| In progress | Support is working on it |
| Done | Resolved, or shipped in a release |
| Closed | Won't be done, or you closed it yourself |

The list refreshes every 15 seconds, and pauses while the page is in the background.

### Ticket details

Open a ticket to see the conversation on the left and "Ticket info" on the right (status, priority, owner, type, project, reporter and time, plus diagnostics).

- **Reply**: type in the box at the bottom; <kbd>Enter</kbd> sends, <kbd>Shift</kbd> + <kbd>Enter</kbd> adds a line. You can paste images.
- **Read receipts**: under your last message you see "Delivered" or "Read".
- **New messages**: the page refreshes every 5 seconds. If something arrives while you are scrolled up, a "New messages" button appears at the bottom.
- **Close ticket**: when it is solved or no longer needed, click "Close ticket" next to the status.
- **Reopening**: replying to a "Done" or "Closed" ticket reopens it automatically (back to "Pending"), with a note "The reporter replied, so the ticket was reopened".

Grey **system messages** record changes to status, priority and owner along the way.

Only the reporter and administrators can reply in a ticket.

## Ideas

The "Ideas" tab shows every **feature idea** (tickets of type "Idea"), grouped by progress and sorted by votes:

| Group | Meaning |
|---|---|
| Planned | Scheduled |
| In development | Being built |
| Shipped | Done |
| Under review | Not scheduled yet |

Closed ideas are hidden.

**Voting**: click the up arrow and count on the left to vote; click again to take it back. One vote per person per idea. If someone already asked for the feature you want, voting helps more than submitting a duplicate.

Click a title to see the idea's discussion and progress. You can read and vote on other people's ideas, but not reply in them.

## Changelog

The "Changelog" tab lists releases newest first: version, publish time, tags ("New", "Improved", "Fix"), title and body, plus linked tickets and PR links. A small red dot next to the tab name means there is a release you have not seen; it disappears once you open the tab (remembered on this computer).

![The changelog in the Feedback center](shots/feedback-changelog.webp)

The same changelog appears live on this site's [Changelog](/changelog) page.

### You are told when it ships

Administrators link tickets when they publish a release. At that moment:

- linked tickets become "Done", and ideas also move to "Shipped";
- the ticket gets a system message such as "Shipped in v0.3.0 …; ticket marked as done";
- you receive a notification that the issue you reported has shipped.

## The notification bell

The bell at the right of the top bar holds **personal notifications**, separate from a project's "Inbox". It tells you when:

- Thinkloft Support replied to your ticket;
- your ticket's status changed;
- something you reported shipped in a release.

Unread notifications show a red number on the bell (99+ above 99). Open it for "Unread" and "All" tabs; "Mark all read" clears them; click a notification to jump to the ticket. The bell checks every 30 seconds and is also available on mobile.

## FAQ

**Submitting says "Please enter a title".**
The title is required; a one-line summary is enough.

**Submitting fails with "Only PNG, JPEG, GIF and WebP images are supported".**
The screenshot format is wrong. Convert HEIC, BMP, PDF and the like to PNG or JPEG first.

**I can't see the issue my colleague reported.**
Issues and questions are visible only to their reporter and administrators. Only feature ideas are public, on the "Ideas" tab.

**My ticket was closed but the problem is still there.**
Reply in the ticket explaining what is happening; it reopens automatically.

**Alt+B does nothing.**
Another dialog may be open, or your input method or OS may be using that shortcut. Use "Send feedback" in the avatar menu.

**Could diagnostics leak my paper?**
No. Diagnostics only contain the page path, project and thread IDs, browser, window, theme, version and recent errors, never document or chat contents, and link parameters are stripped. Whatever you write in the description or show in screenshots is submitted as is.

## Related pages

- [Inbox and notifications](/guide/inbox): decisions, mentions and conflict alerts in a project
- [Changelog](/changelog)
