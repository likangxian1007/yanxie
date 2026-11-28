---
title: "Credits, top-up and usage"
description: "Platform models are charged in credits by actual usage. Where to see your balance, whether team or personal credits are used first, how to top up and move credits to a team, how to set member caps, and every number on the project usage page."
group: "Settings & Admin"
order: 550
updated: 2026-11-25
---

AI calls in Thinkloft are billed by actual usage: every call to a platform-provided model is converted from tokens into **credits** and deducted. 1 credit = US$0.001, and new accounts get 14,000 credits on signup.

This page has two halves: the money (balances, team credits, top-up) and the accounting (the project usage page). For the pricing formula and ledger design, see [Billing and the credit ledger (engineering)](/engineering/billing).

::diagram[billing-flow]

## Three things to know first

| Question | Answer |
|---|---|
| What costs credits | Platform-provided models (DeepSeek, plus Qwen, Zhipu GLM, Kimi, Claude, GPT, Gemini and others via OpenRouter) |
| What is free | Providers and models your project **configures itself** under Settings → Model (your own keys); Document AI tasks that run on the local model |
| Which wallet pays | Inside a project, **team credits** first; when they run out or you pass your monthly cap, your **personal credits**. Personal chats and the personal library only use personal credits |

:::note Billing may be off
Billing is a deployment switch. When it is off you see "Billing off": nothing is charged and nothing is blocked, but usage is still recorded and the usage page still works. Admin accounts show "Admin (not charged)" and are never charged either.
:::

## Where to see your balance

- **The coin in the top bar**: a small coin with a number at the top right is your personal balance. It turns red at zero or below. Click it to open "Balance & top-up".
- **Next to the chat composer**: beside the model picker there is a credits indicator showing which wallet will pay and its balance, e.g. "Team 8,200". It turns yellow below 200, and red with "Out of credits · Top up" when both team and personal are empty.
- **The account menu**: click your avatar at the bottom left and choose "Balance & top-up".

When billing is off, or your account is not charged, neither the top bar nor the composer indicator appears.

### The composer credits indicator

Click it to see:

- Two rows, **Team credits** and **Personal credits**; the one being charged is marked "· in use". If an owner set a monthly cap for you, the team row shows "used / cap" for this month.
- The rule: in a project, "Team credits are used first, then personal credits once they run out or you pass your monthly cap."; in a personal chat, "Personal chats only use your personal credits."
- The current model's price, e.g. "DeepSeek V4.1 Flash: input 480 · output 1,920 credits / 1M tokens". If the current model is one your project configured, it says "This model is configured by your project and is not charged".
- A "Balance & top-up" link.

### What each turn cost

Under an agent reply, the run details show the turn's input / output tokens and "Used N credits", so you can tell which requests are expensive.

## The Balance & top-up page

Reach it as above; the address is `https://co.thinkloft.io/app/billing`. From top to bottom:

![Balance & top-up](shots/billing.webp)

### Personal credits

The large number is your personal balance with its dollar value (e.g. "14,000 credits ≈ $14.00"), followed by:

> 1 credit = US$0.001. When your balance runs out, platform-provided models pause; models configured by your project are never charged.

### Team credits

The team wallets of your projects. Regular members only see projects whose **team balance is non-zero or that set a cap for you**; owners and advisors see every project they manage. Each project card shows:

- the team balance;
- "You used N team credits this month", written as "N / cap" when you have a cap;
- the charging rule.

Owners and advisors also get a management area below; see [Managing team credits](#managing-team-credits).

### Top up personal credits

Three packs:

| Price | Credits | Note |
|---|---|---|
| $5 | 5,000 | |
| $10 | 10,500 | labelled "+500 bonus" |
| $30 | 33,000 | labelled "+3,000 bonus" |

:::steps
1. **Pick a pack**: click "Pay" on its card.
2. **Pay**: you are taken to the checkout page; follow its steps.
3. **Back in Thinkloft**: after paying you return to "Balance & top-up", which shows "Confirming your payment. Your balance will update automatically once it arrives…".
4. **Credited**: it then changes to "Top-up successful: N credits added." and the balance updates.
:::

Closing the page midway is fine: the server checks unfinished orders with the payment provider every 2 minutes, so a completed payment is always credited, and never twice.

If the deployment has no online payment configured, you see "Online top-up is not available yet" and the buttons are disabled. Ask your project owner to move team credits, or contact the deployment operator.

### Model prices

Approximate credits per 1M tokens (input and output) for the platform models. The page notes that "the upstream price is what counts": OpenRouter models are billed on the real cost returned by the upstream, so actual numbers can differ slightly.

### Recent activity

The latest 50 credit changes, each with type, time and amount:

| Type | Meaning |
|---|---|
| Signup bonus | Credits given to a new account |
| Model usage | One model call, with the model name and input / output tokens |
| Top up | An online top-up |
| Refund | Credits taken back after a refund |
| Manual adjustment | Changed by an administrator |
| Move to team | You moved personal credits to a project |

Entries paid from a team wallet carry a "Team" badge.

## Managing team credits

Project **owners** and **advisors** can do three things below each project card on "Balance & top-up".

### Move personal credits to the team

:::steps
1. Type a whole number into "Move personal credits to the team" (the placeholder says "Up to N", N being your personal balance).
2. Click "Move to team" or press <kbd>Enter</kbd>.
3. You see "Moved N credits"; your personal balance drops, the team balance rises, and both sides record a "Move to team" entry.
:::

A move cannot be undone, and team credits cannot be moved back to personal.

### Top up team credits

Under "Top up team credits" are the same three packs (e.g. "$10 · 10,500 credits"). After payment the credits go straight into the team wallet.

### Set a monthly cap per member

"Member usage this month" lists how many team credits each member used this month, with a monthly cap field on the right:

- type a whole number and click elsewhere or press <kbd>Enter</kbd> to save;
- clear it for "No limit";
- members who have hit their cap show a yellow "Cap reached" badge.

A member over the cap is **not blocked**; their calls simply switch to their own personal credits. Months are counted in UTC and reset on the 1st (UTC).

:::tip When to set a cap
Team credits are shared. If someone is running very long tasks, a cap keeps one person from draining the team balance so everyone else can keep using it.
:::

## The project usage page

The usage page answers "where did this project's AI spend go". It counts the tokens and credits used by agents and AI features **in this project**.

![Project usage: token breakdown, by model, daily trend and per-thread ranking](shots/usage.webp)

### How to open it

- Account menu → "Project usage";
- "Usage" in the "Project" group of the Settings sidebar;
- the "Usage" tab of the side panel (same content, narrower); see [Side panel](/guide/side-panel#usage);
- type `/usage` in the coordinator or thread composer.

The address is `/p/<project>/usage`. Everyone in the project, guests included, can open it.

### The header

"This project" on the left, with a "Billing off" badge if billing is off. On the right:

- the range: "7 days", "30 days" (default), "All";
- "Copy summary": copies a plain-text summary, handy for meeting notes. It contains thread count, tokens (input / output), cache hit rate, coordinator share, credits spent (team / personal) and the per-model shares.

### Five numbers

| Card | Meaning |
|---|---|
| Threads | Project threads with usage in this range |
| Total tokens | Input + output tokens, with the number of calls below |
| Cache hit rate | Share of input served from cache; cached input is much cheaper |
| Coordinator share | The coordinator's share of all tokens |
| Credits spent | Total credits, split into "Team" and "Personal" |

Large numbers are abbreviated (36.7M); hover to see the exact value.

### Token breakdown and by model

A three-colour bar: input (uncached), input (cache hit), output.

"By model" below lists each model's input, cache hit rate, output, credits and share. Narrow layouts show only credits and share.

:::tip Why the cache hit rate matters
Every agent turn resends the earlier conversation, and most of it hits the cache at a fraction of the normal input price. A high hit rate means the conversation is reusing context steadily, which is good.
:::

### Daily trend

One bar per day; hover to see that day's tokens and credits. The top right shows the peak day. The 7- and 30-day ranges show 7 and 30 bars; "All" starts from the first recorded day, up to 90 days.

### By thread

One row per thread with tokens, cache hit, credits and share. "Coordinator" is always the first row. You may also see:

| Row | What it is |
|---|---|
| My personal sessions | All your personal chats combined, with a lock icon, "N sessions, visible only to you" |
| Library / Literature Q&A / Paper translation | AI calls in the literature library |
| Document AI | Polishing, continuing etc. in documents |
| Research space / Group meeting report / Image reading | Calls from those features |
| Context compaction | Calls made when an agent compacts its context |
| Deleted sessions | The session is gone but its usage remains |

Sort with the dropdown: "By share", "By tokens", "By credits", "By recent". Click a thread name to open it.

### By member

Credits count toward whoever made the request (background calls such as routines count toward the project creator). Each row shows tokens, calls, credits, and how much was paid from team vs personal.

- **Owners and advisors** see every member, with "Credits count toward whoever made the request";
- **everyone else** sees only themselves (with a "Me" badge) and one "Other members (N)" row.

### Privacy and how numbers are counted

- **Other people's personal chats never appear**: not in totals, models, members or the trend. Two people looking at the same project can therefore see different totals. That is expected.
- 7 / 30 days: counted from billing records only. Project-configured models are free and do not appear.
- All: each session's tokens use its full running total since creation (including free calls such as project-configured models); credits, models, members and the trend still use billing records. The small print at the bottom states which rule applies.

## FAQ

**"Insufficient credits. Please top up first" and the agent stopped.**
The wallet that should pay is empty: team credits are 0 (or you are past your monthly cap) and your personal credits are ≤ 0. The agent's run log shows "Stopped on error · Insufficient credits. Please top up first" with a "Top up" link, and a toast also appears. Fix it by topping up personal credits, asking an owner to move or top up team credits or raise your cap, or switching the composer to a project-configured model (free). Then send your message again.

**Why is my balance negative?**
The system only checks "is the balance above 0" before a call; it does not estimate the cost first. The last call can therefore leave a small negative balance, and the next call is blocked. A top-up fills the negative amount first.

**I paid but my balance did not change.**
Wait a minute or two: unfinished orders are checked every 2 minutes. If it still has not arrived and the page says "This order was not completed. If you were charged, please contact us.", send [feedback](/guide/feedback) with the payment time.

**I cannot see a team credits card.**
Regular members only see a project's card when its team balance is non-zero or an owner set a cap for them. With a zero team balance your calls go straight to personal credits.

**The usage page says "Other members (3)". Who are they?**
Only project owners and advisors can see each member's details.

**Why does my usage page show a different total from the owner's?**
Personal chats are visible only to their owner, so each person's total includes only their own personal chats.

**The usage page says "Billing off" but still shows numbers.**
Right: with billing off, no credits are charged, but token usage is still recorded; the credits column is all 0.

## Related pages

- [Models and providers](/guide/models): project-configured providers are free
- [Side panel: Usage tab](/guide/side-panel#usage)
- [Billing and the credit ledger (engineering)](/engineering/billing)
