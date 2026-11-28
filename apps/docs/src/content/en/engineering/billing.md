---
title: Billing and the credit ledger
description: How a model call is priced, whether team or personal credits are charged first, how the ledger stays integer and idempotent, and how the project usage page aggregates
group: Models
order: 310
updated: 2026-11-24
---

Yanxie bills by actual usage. Each call to a platform-provided model is priced at its upstream cost times a markup, converted to credits, and deducted from a team or personal balance. This page covers the pricing formula, the deduction order, the ledger structure, and the aggregation behind the project usage page.

The member's view of balance, top-ups and usage is in [Credits, top-ups and usage](/guide/billing).

::diagram[billing-flow]

## Basic conventions

| Convention | Value | Source |
| --- | --- | --- |
| 1 credit | 0.001 USD at retail | `apps/server/src/config.ts` |
| Retail price | Cost × `BILLING_MARKUP` (default 1.6, allowed 1–100) | `apps/server/src/config.ts` |
| Sign-up grant | `BILLING_SIGNUP_CREDITS`, default 14,000 (the config comment says about ¥100) | `apps/server/src/config.ts` |
| Billing switch | `BILLING_ENABLED`, off by default; when off, nothing is blocked or charged, but usage is still recorded | `apps/server/src/config.ts` |
| What is billed | Only env providers (deployment-level ones such as DeepSeek and OpenRouter); project-configured providers are free | `apps/server/src/modules/billing/service.ts` |
| Exempt | Admins (`users.is_admin` or listed in `ADMIN_EMAILS`) are neither charged nor blocked, but their usage is still recorded (charged 0) | `apps/server/src/modules/billing/service.ts` |

Local-model calls do not pass through the billing layer, so they are free (see [Local model and cloud](/engineering/hybrid)).

### Integers throughout

The ledger contains no floating point: credits are bigint, USD costs are stored in micro-USD (millionths of a dollar), prices are stored as "thousandths of a dollar per million tokens", and order amounts in cents. Every division rounds up, so the platform may charge a tiny bit more but a small call is never rounded down to 0. `apps/server/src/modules/billing/pricing.ts`, `apps/server/src/db/schema/billing.ts`

## Pricing formula

### Step 1: cost

The real upstream cost is preferred. Every OpenRouter request includes `usage.include`, so the response carries `usage.cost` (USD): `apps/server/src/modules/billing/pricing.ts`

```ts
costMicros = ceil(round(usd × 1e9) / 1000)     // usdToMicros
```

When upstream gives no cost (direct DeepSeek), it is estimated from the fallback price table:

```ts
hit        = min(input, cachedInput)
costMicros = ceil(((input − hit) × p.input + hit × p.cachedInput + output × p.output) / 1000)
```

`p.*` are integers in "thousandths of a dollar per million tokens" (0.30 USD is stored as 300). For models without a cache price, the hit portion is charged at the normal input price. Models not in the table are estimated at the most expensive tier: 2.00 USD input and 12.00 USD output per million tokens. The code comment states the principle: better to charge a little more than ever to lose money.

The table itself is in [Model routing](/engineering/models#why-deepseek-is-the-default). It prices DeepSeek's cache hits at 1/5 of the miss price (the code comment records the real ratio as about 1/10). Another comment records that about 85% of input in multi-round agent calls is a cache hit, and that pricing it all at full rate would overcharge several times over.

### Step 2: credits

```ts
markupMilli = max(1000, round(markup × 1000))          // 1.6 → 1600
credits     = ceil(costMicros × markupMilli / 1_000_000)
if (tokens > 0) credits = max(1, credits)              // any usage costs at least 1 credit
```

A markup below 1 is raised to 1, so nothing is sold below cost.

### Worked example

One `deepseek-flash` call: 100,000 input tokens of which 85,000 hit the cache, 2,000 output tokens, markup 1.6.

| Item | Calculation | Result |
| --- | --- | --- |
| Cache-miss input | 15,000 × 300 | 4,500,000 |
| Cache-hit input | 85,000 × 60 | 5,100,000 |
| Output | 2,000 × 1,200 | 2,400,000 |
| Cost | ceil(12,000,000 / 1,000) | 12,000 micro-USD = 0.012 USD |
| Credits | ceil(12,000 × 1,600 / 1,000,000) | 20 credits |

Ignoring the cache, the same call would cost 0.0324 USD, about 52 credits.

### The displayed price list

The prices returned by `GET /billing/me` list only models of the `deepseek` and `openrouter` providers, converted to retail credits per million tokens: `ceil(priceMilli × markupMilli / 1000)`. At markup 1.6, `deepseek-flash` shows 480 credits input and 1,920 credits output per million tokens. The UI notes that these are approximate and the upstream quote is what counts. `apps/server/src/modules/billing/index.ts`

## Who pays

Every model call carries a `BillingContext`: `apps/server/src/modules/billing/service.ts`

| Field | Meaning |
| --- | --- |
| `payerUserId` | The member who triggered the call; empty for background and scheduled work |
| `projectId` | The project |
| `scope` | `personal` means personal credits only (personal sessions, personal library) |
| `note` | Origin label: `agent`, `agent-compact`, `library`, and so on |
| `turnRef` | The agent turn id, used to show how many credits a turn cost |
| `sessionId` | The agent session that made the call; the usage page groups rows by it |

The payer for an agent turn is that turn's requester: the member who sent the message directly, or the first member cited in a message relayed by the coordinator. `apps/server/src/agents/runtime/turn.ts`, `apps/server/src/agents/runtime/wake.ts`

When the payer is empty (scheduled tasks, background wakeups), the project's creator pays. If `resolvePayer` comes back empty (no requester and no project), the call is neither blocked nor recorded.

### Which wallet

There are two wallets: personal credits (`credit_balances`, one row per user) and team credits (`project_credit_balances`, one row per project). `resolveWallet`:

```text
if there is a projectId and scope != personal:
    team = team balance
    if team > 0:
        cap  = this member's monthly cap in the project (none = unlimited)
        used = sum of this member's team usage rows this month (UTC)
        if cap is empty or used < cap:
            charge team credits
charge the payer's personal credits
```

In short: **team credits → member monthly cap → personal credits**.

- Monthly caps are set per (project, member) and months are UTC; empty means unlimited. A member over their cap is charged to their own personal credits.
- Personal sessions and the personal library (`scope: personal`) always charge personal credits only and never touch the team balance.
- The team balance is chosen only when it is `> 0`; once chosen, a single call may push it slightly negative (see below).
- Team ledger rows record the paying member in `user_id`, which is how each member's team usage this month is computed.

Owners and advisors can move personal credits into the team: one transaction writes two `transfer` rows (personal −N, team +N), after locking the personal balance row with `SELECT … FOR UPDATE`; if the personal balance is short, the whole transfer is rejected. `apps/server/src/modules/billing/service.ts`

## The balance gate before a call

The `billed` wrapper runs `assertCanSpend` before every model call and `chargeUsage` after it. This is the only charge point on the site. `apps/server/src/agents/llm/complete.ts`

```text
assertCanSpend:
  billing off / project-configured provider / no payer / admin → allow
  wallet = resolveWallet()
  wallet.balance <= 0 → 402 insufficient_credits "Insufficient credits. Please top up first"
```

The gate only checks that the balance is above 0; it does not estimate what this call will cost. One call can therefore take the balance slightly negative, and the next call is blocked. This avoids pre-authorizing every call, at the cost of possibly overdrawing by one call's worth.

## Charging after a call

```text
chargeUsage(billing, usage):
  not an env provider             → return 0, no row
  no payer                        → return 0
  no tokens and no upstream cost  → return 0
  costMicros = upstream cost ? usdToMicros : estimateCostMicros
  credits    = creditsFor(costMicros, markup, tokens)
  charge     = billing on and not admin ? credits : 0
  wallet     = charge > 0 ? resolveWallet() : personal
  write one kind=usage row with delta = −charge
```

`apps/server/src/modules/billing/service.ts`

- With billing off, or for admins, the row is still written with `delta = 0`. That is why the usage page shows token usage even when billing is off.
- The row's `model` is `<providerId>/<model>`, and it records input, output and cache-hit tokens and the micro-USD cost.
- A failed charge is only logged and does not affect the result the member receives; money already spent is reconciled from the ledger.

## The ledger

`credit_ledger` has one row per change: `apps/server/src/db/schema/billing.ts`

| Field | Notes |
| --- | --- |
| `delta` | Positive credits, negative charges |
| `kind` | `signup` / `usage` / `topup` / `refund` / `adjust` / `transfer` |
| `ref` | Idempotency key with a unique index; empty on usage rows |
| `wallet` | `personal` or `team` |
| `model`, `input_tokens`, `output_tokens`, `cached_tokens`, `cost_usd_micros` | Usage of a usage row |
| `project_id`, `turn_ref`, `session_id`, `scope`, `note` | Attribution |

### Transactions and idempotency

`applyLedgerTx` inserts the ledger row and then updates the wallet with `INSERT … ON CONFLICT DO UPDATE SET balance = balance + delta`, all in one transaction. A row with a `ref` that hits the unique index is ignored, the function returns false, and the balance does not move. Duplicate webhooks and retried requests are therefore recorded once. `apps/server/src/modules/billing/service.ts`

| Case | ref |
| --- | --- |
| Sign-up grant | `signup:<userId>` |
| Top-up after the grant is raised | `signup-topup:<userId>` |
| Top-up credited | `topup:<order ref>` |
| Refund clawback | `refund:<refund id>` |
| Admin adjustment | `adjust:<id>` |
| Personal-to-team transfer | `transfer:<id>:out` / `transfer:<id>:in` |

### Sign-up grant

The grant is not issued at sign-up but lazily, on the first balance read. Whether it was given is judged from `signup` ledger rows, not from the existence of a balance row, because with billing off a zero-charge usage row may create the balance row first. When the grant is raised, accounts that already received it get the difference once (at most once per person). `apps/server/src/modules/billing/service.ts`

### Top-ups

Top-ups go through a KyrenPay checkout; when the deployment has no key, the top-up entry is hidden. There are three packs: `apps/server/src/modules/billing/pricing.ts`

| sku | Price | Credits |
| --- | --- | --- |
| `credits-5` | 5.00 USD | 5,000 |
| `credits-10` | 10.00 USD | 10,500 |
| `credits-30` | 30.00 USD | 33,000 |

Credits are added only for an `order.paid` event whose signature verifies and whose amount, currency and product all match; mismatches get a `review_note` for manual review. The order status uses a single-winner update (`created → paid` with a status condition), which, together with the unique ledger `ref`, means credits are added once even when the webhook and the success-page check arrive together. Webhooks may not arrive and members may not return to the success page, so the server checks unfinished orders with KyrenPay every 2 minutes. Refunds claw back credits in proportion to the refunded share of the price (rounded up), and the balance may go negative. Owners and advisors can top up the team wallet directly. `apps/server/src/modules/billing/topup.ts`, `apps/server/src/modules/billing/index.ts`

### Cost per turn

`GET /billing/projects/:id/turns?ids=…` sums usage rows by `turn_ref`, up to 100 turns per request; the UI uses it to show how many credits a turn cost on the agent's reply. `apps/server/src/modules/billing/index.ts`

## Aggregation on the project usage page

`GET /projects/:projectId/usage?range=7d|30d|all&tz=<minutes>` aggregates the project's usage rows by session, model, member and date. Every project member, guests included, can view it. `range` defaults to 30 days; `tz` is the local offset from UTC in minutes and affects only the daily buckets. `apps/server/src/modules/billing/usage.ts`

### The numbers in each group

```ts
UsageAmounts = { input, output, cached, tokens = input + output,
                 hitRate = cached / input with known cache data,  credits, requests }
```

Older rows have `cached_tokens` empty (unknown) and are left out of the hit-rate denominator; otherwise they would drag the rate down. `credits` sums `max(0, −delta)` and is 0 when billing is off or the payer is exempt.

### Row assignment

Each usage row lands in one row of the table:

| Case | Row |
| --- | --- |
| `session_id` points to the coordinator session | Coordinator (always shown) |
| Points to a project thread session | That thread, clickable |
| Points to a personal session | "My personal sessions" if the viewer owns it; otherwise invisible |
| Looks like an agent call but the session no longer exists | `scope = project` goes to "other / agent"; otherwise only the payer sees it, as part of their personal sessions |
| Not a session call (library, document AI, research spaces, …) | One "other" row per `note`; invisible if `scope = personal` and the payer is not the viewer |

Older rows have no `session_id`: the session is looked up by `turn_ref` in `agent_steps`, then in `agent_wakeups.consumed_turn_id`, in batches of 500.

### Privacy

- Other people's personal sessions and other people's `scope = personal` calls do not exist for the viewer: they are left out of totals, models, members and the trend. Different members may therefore see different totals.
- Personal sessions are merged into one row with no title.
- Per-member detail is shown only to owners and advisors; everyone else sees their own row plus one merged "other members" row with a head count.

### The all range

7d and 30d use only time-stamped ledger rows. For `all`, each session row takes the larger of "the sum of its ledger rows" and `agent_sessions.token_usage`. `token_usage` is the session's complete running total since creation, including calls that are not recorded in the ledger (project-configured models) and older rows without cache data. When the larger value is taken, each of the three components takes its own max and the hit rate is recomputed from the session total. Credits, per-model, per-member and the daily trend always use ledger rows only.

### Ordering and trend

- The thread table is sorted by tokens descending, then by credits; `share` is the fraction of total tokens. Totals also include the coordinator's share and the credits paid from team vs personal wallets.
- Per-model uses ledger rows only; `share` is the fraction of ledger tokens.
- Per-member: `share` is by credits when any were charged, otherwise by tokens.
- Daily: 7 or 30 days for 7d / 30d; for `all`, from the day of the first visible row, at least 7 and at most 90 days.

## Trade-offs

| Choice | What it gives up | Reason |
| --- | --- | --- |
| Real upstream cost first, table as fallback | Prices are not fully predictable | OpenRouter's routing and caching change actual cost; using it is the most accurate |
| Gate checks only balance > 0, no pre-authorization | One call may overdraw | Estimating an agent call's cost in advance is unreliable; the overdraft is bounded |
| Team first, monthly cap as backstop | One more rule | Teams paying is the norm; caps keep one member from draining the team balance |
| Zero-charge rows written even with billing off | A few more writes | The usage page and reconciliation don't depend on the billing switch |
| Integers and rounding up | Under 1 credit extra per row | The ledger reconciles exactly and small calls are never 0 |
| Project-configured providers are free | — | The platform did not pay for those calls |

## Related code

- `apps/server/src/modules/billing/pricing.ts`: price table, cost and credit conversion, top-up packs
- `apps/server/src/modules/billing/service.ts`: wallet choice, gate, charging, ledger
- `apps/server/src/modules/billing/usage.ts`: project usage aggregation
- `apps/server/src/modules/billing/index.ts`, `topup.ts`: endpoints and top-ups
- `apps/server/src/agents/llm/complete.ts`: the `billed` wrapper
- `apps/server/src/db/schema/billing.ts`: table definitions
