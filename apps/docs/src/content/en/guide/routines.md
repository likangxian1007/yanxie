---
title: "Scheduled tasks"
description: "Have the coordinator or a thread start work on a schedule, such as summarizing new papers on weekday mornings or drafting the group meeting report every Friday. The three schedule formats, what happens when a task fires, who can change it, and common errors."
group: "Settings & Admin"
order: 530
updated: 2026-11-25
---

Scheduled tasks let agents do recurring work on time: when the scheduled moment arrives, Thinkloft wakes the coordinator (or a thread you choose) and hands it the instructions you wrote, as if someone had posted that message in the Hub right on schedule.

| You want | Set |
|---|---|
| A summary of yesterday's new papers at 9 a.m. on weekdays | Schedule `0 9 * * 1-5`, target "Coordinator (default)" |
| A draft group meeting report every Friday afternoon | `0 16 * * 5` |
| An experiment thread to check training logs every 6 hours | `every:21600000`, target that experiment thread |
| A reminder to check formatting the day before the deadline | `at:2026-12-14T09:00:00+08:00`, runs once |

## Where to find it

Click **Scheduled tasks** under "Resources → Tools" in the sidebar (or avatar at the bottom left → "Project settings" → "Agents" group → "Scheduled tasks"). The page lists every scheduled task in the project.

![Settings → Scheduled tasks](shots/settings-routines.webp)

Only **project owners and advisors** can create, edit, pause, run and delete tasks here; everyone else can see the list.

## Creating a scheduled task

:::steps
1. **Click "New scheduled task"**.
2. **Task name**: e.g. "Sort new papers daily", up to 80 characters.
3. **Schedule**: click a preset below the field ("Weekdays 9:00", "Daily 21:00", "Mondays 10:00", "Every 6 hours") or write your own (see the next section). A valid schedule is translated into plain words underneath, e.g. "Will: Weekdays at 09:00".
4. **Target thread**: "Coordinator (default)", or any unresolved thread in the project.
5. **Instructions for the Coordinator**: what to do when it fires, written as if you were asking in the conversation yourself, up to 10,000 characters. For example: "Search arXiv for new papers related to this project from the past 24 hours, pick 3, and post summaries to the Hub."
6. **Click "New scheduled task"**; you see "Created scheduled task "…"".
:::

## The three schedule formats

| Format | Meaning | Example |
|---|---|---|
| 5-field cron | minute hour day month weekday, interpreted in **China Standard Time** (Asia/Shanghai) | `0 9 * * 1-5` = weekdays at 9:00 |
| `every:<milliseconds>` | At a fixed interval counted from the last run (or creation), at least 60000 (1 minute) | `every:3600000` = hourly |
| `at:<ISO time>` | Runs once at that moment; never again once it has passed | `at:2026-11-01T09:00:00+08:00` |

A schedule can be at most 100 characters.

### Cron cheat sheet

The five fields are minute (0–59), hour (0–23), day (1–31), month (1–12), weekday (0–6, 0 is Sunday). `*` means any, `1-5` a range, `0,6` a list, `*/15` every 15.

| Expression | Meaning |
|---|---|
| `0 9 * * 1-5` | Weekdays at 9:00 |
| `0 21 * * *` | Daily at 21:00 |
| `0 10 * * 1` | Mondays at 10:00 |
| `30 8 * * 0,6` | Weekends at 8:30 |
| `0 * * * *` | Every hour on the hour |
| `*/30 9-18 * * 1-5` | Every half hour, 9:00–18:59, on weekdays |
| `0 9 1 * *` | The 1st of every month at 9:00 |

:::tip Working out the every number
1 minute = 60000, 1 hour = 3600000, 1 day = 86400000. "Every 6 hours" is 6 × 3600000 = `every:21600000`.
:::

### Messages when the schedule is wrong

| Message | Cause |
|---|---|
| Enter a schedule | It is empty |
| Schedule can be up to 100 characters | Too long |
| every: must be followed by milliseconds, at least 60000 (1 minute) | Something like `every:1h`, or under a minute |
| at: must be followed by an ISO time, e.g. at:2026-11-01T09:00:00+08:00 | The time format is not recognized |
| A cron expression needs 5 fields (min hour day month weekday), e.g. 0 9 * * 1-5 | Wrong number of fields, e.g. a 6-field cron with seconds |

Some errors are only caught by the server when saving and start with "Invalid schedule rule:", for example "This cron expression will never fire." (such as February 30).

## Target: coordinator or thread

| Target | When it fires | Good for |
|---|---|---|
| Coordinator (default) | Wakes the coordinator, which decides whether to do it or hand it to a thread | Summaries, check-ins and drafts that need the big picture |
| A thread | Wakes that thread's agent directly; the instructions are posted in the thread | Recurring work that only concerns that thread, such as watching an experiment |

Resolved threads are not listed. If the target thread was later deleted, editing the task shows "Original thread (not found)"; pick another target.

## What the list shows

Each task is a card with:

- the name, plus a "Paused" badge if paused;
- the schedule in plain words, e.g. "Weekdays at 09:00", "Every 6 hours", "Runs once at …";
- the target: "Wakes: Coordinator", or the thread it wakes;
- "Last run:" some minutes ago, or "Never run";
- "Next run:" e.g. "in 3 h", "Tomorrow 09:00"; "Paused" when paused; "None" when an `at:` task has already run.

On the right of the card:

| Action | Effect |
|---|---|
| Switch | Pause / enable. When off, the task is kept but won't run on schedule |
| Run now | Runs once immediately; you see "Started running "…"" |
| ⋯ → Edit | Change name, schedule, target or instructions |
| ⋯ → Delete | It won't run on schedule any more; messages and outputs already produced are kept |

## What happens when it fires

1. The server checks for due tasks every 30 seconds, so the actual start can be a few tens of seconds late.
2. The target (coordinator or thread agent) wakes and receives your instructions along with the task name.
3. It works just as it would on a normal message: reads files, looks things up, writes documents, replies in the Hub or the thread. See the result in the Hub (coordinator target) or in that thread.
4. The next run time is recalculated from this run.

"Run now" also updates "Last run", and for `every:` the next run is counted from that moment.

:::warning Scheduled tasks cost credits too
Scheduled tasks use platform models and are billed just like messages you send, charged to the **project creator** (background calls have no requester). A task that runs every minute runs 1,440 times a day, so choose the frequency you actually need. See [Credits, top-up and usage](/guide/billing).
:::

## FAQ

**It's time but nothing happened.**
Check whether the task is "Paused" and what "Next run" says. The server checks every 30 seconds, so give it a moment. If the target is busy with another message, this wake-up waits its turn. If credits ran out, the agent stops; see [Credits, top-up and usage](/guide/billing#faq).

**The time is 8 hours off.**
Cron is interpreted in China Standard Time regardless of your computer's time zone. For `at:`, always include the offset, e.g. `+08:00`; without one, the result depends on the server's interpretation.

**I can see scheduled tasks but there's no create button.**
Only project owners and advisors manage scheduled tasks. Ask them to create it, or ask the coordinator to pass it on.

**An `at:` task is still listed after it ran.**
Yes, it stays, with "Next run" showing "None". Delete it if you no longer need it, or set a new time to run it again.

**Can a task report only in one thread without disturbing the Hub?**
Set its target to that thread.

## Related pages

- [Credits, top-up and usage](/guide/billing)
- [Project instructions and project memory](/guide/memory)
