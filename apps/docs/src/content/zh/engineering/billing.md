---
title: 计费与积分账本
description: 一次模型调用如何定价、先扣团队积分还是个人积分、账本如何保证整数与幂等、课题用量页如何汇总
group: 模型
order: 310
updated: 2026-11-24
---

研协按实际用量计费：每次调用平台提供的模型，按上游成本乘一个倍率换算成积分，从团队或个人的余额里扣。本页讲定价公式、扣费顺序、账本结构，以及课题用量页的汇总算法。

成员视角的余额、充值和用量页见 [积分、充值与用量](/guide/billing)。

::diagram[billing-flow]

## 基本约定

| 约定 | 值 | 来源 |
| --- | --- | --- |
| 1 积分 | 0.001 美元零售价 | `apps/server/src/config.ts` |
| 零售价 | 成本 × `BILLING_MARKUP`（默认 1.6，允许 1–100） | `apps/server/src/config.ts` |
| 注册赠送 | `BILLING_SIGNUP_CREDITS`，默认 14,000（配置注释：约 ¥100） | `apps/server/src/config.ts` |
| 计费开关 | `BILLING_ENABLED`，默认关闭；关闭时不拦截、不扣费，但用量照常记账 | `apps/server/src/config.ts` |
| 计费范围 | 只对 env provider（DeepSeek、OpenRouter 等部署级 provider）计费；项目自配 provider 不收费 | `apps/server/src/modules/billing/service.ts` |
| 免扣费 | 管理员（`users.is_admin` 或在 `ADMIN_EMAILS` 里）不扣费、不拦截，但用量照记（扣 0） | `apps/server/src/modules/billing/service.ts` |

本机模型的调用不经过计费层，所以不收费（见 [本机模型与云端协同](/engineering/hybrid)）。

### 全部用整数

账本里没有浮点数：积分是 bigint，美元成本用 micro-USD（百万分之一美元）存，价目用“千分之一美元每百万 token”存，订单金额用分存。所有除法都向上取整，宁可多算一点，不出现因浮点舍入把小额调用算成 0。`apps/server/src/modules/billing/pricing.ts`、`apps/server/src/db/schema/billing.ts`

## 定价公式

### 第一步：成本

优先用上游返回的真实成本。OpenRouter 请求都带 `usage.include`，返回里有 `usage.cost`（美元）：`apps/server/src/modules/billing/pricing.ts`

```ts
costMicros = ceil(round(usd × 1e9) / 1000)     // usdToMicros
```

上游没给成本时（DeepSeek 直连），按兜底价表估算：

```ts
hit        = min(input, cachedInput)
costMicros = ceil(((input − hit) × p.input + hit × p.cachedInput + output × p.output) / 1000)
```

其中 `p.*` 是“每百万 token 的千分之一美元”整数（0.30 美元记作 300）。没有缓存价的模型，命中部分按普通输入价算。表里没有的模型按最贵一档估：输入 2.00、输出 12.00 美元每百万 token。代码注释的原则是“宁可多收一点，绝不亏钱”。

价表本身见 [模型路由](/engineering/models#为什么默认用-deepseek)。表里 DeepSeek 的缓存命中价按未命中价的 1/5 计（代码注释记录实际约为 1/10）；注释还记录 agent 多轮调用里约 85% 的输入是缓存命中，若按全价计会多扣好几倍。

### 第二步：积分

```ts
markupMilli = max(1000, round(markup × 1000))          // 1.6 → 1600
credits     = ceil(costMicros × markupMilli / 1_000_000)
if (tokens > 0) credits = max(1, credits)              // 有用量最少 1 积分
```

倍率小于 1 会被抬到 1，不会低于成本卖。

### 算例

一次 `deepseek-flash` 调用：输入 100,000 token，其中 85,000 命中缓存，输出 2,000 token，倍率 1.6。

| 项 | 计算 | 结果 |
| --- | --- | --- |
| 未命中输入 | 15,000 × 300 | 4,500,000 |
| 命中输入 | 85,000 × 60 | 5,100,000 |
| 输出 | 2,000 × 1,200 | 2,400,000 |
| 成本 | ceil(12,000,000 / 1,000) | 12,000 micro-USD = 0.012 美元 |
| 积分 | ceil(12,000 × 1,600 / 1,000,000) | 20 积分 |

同样的调用若不计缓存，成本是 0.0324 美元，约 52 积分。

### 价目表展示

`GET /billing/me` 返回的价目只列 `deepseek` 与 `openrouter` 两个 provider 的模型，换算成“每百万 token 的零售积分”：`ceil(priceMilli × markupMilli / 1000)`。例如 `deepseek-flash` 在倍率 1.6 下是输入 480、输出 1,920 积分每百万 token。界面上注明这是大致值，实际以上游报价为准。`apps/server/src/modules/billing/index.ts`

## 谁付钱

每次模型调用都带一个 `BillingContext`：`apps/server/src/modules/billing/service.ts`

| 字段 | 含义 |
| --- | --- |
| `payerUserId` | 触发这次调用的成员；后台、定时任务传空 |
| `projectId` | 所在项目 |
| `scope` | `personal` 表示只能扣个人积分（个人会话、个人文献库） |
| `note` | 来源说明：`agent`、`agent-compact`、`library` 等 |
| `turnRef` | agent 一轮的 turn id，用来算“这一轮消耗多少积分” |
| `sessionId` | 发起调用的 agent 会话，用量页按它归行 |

agent 每一轮的付款人是本轮的请求人：直接发消息的成员，或协调者转达消息里引用的第一位成员。`apps/server/src/agents/runtime/turn.ts`、`apps/server/src/agents/runtime/wake.ts`

付款人为空时（定时任务、后台唤醒）由项目找到创建者付款。`resolvePayer` 返回空（既无请求人也无项目）时，这次调用不拦截也不记账。

### 扣哪个钱包

两个钱包：个人积分（`credit_balances`，每人一行）和团队积分（`project_credit_balances`，每项目一行）。`resolveWallet` 的规则：

```text
if 有 projectId 且 scope != personal:
    team = 团队余额
    if team > 0:
        cap  = 该成员在本项目的月上限（没有设置 = 不限）
        used = 本月（UTC）该成员的团队 usage 流水之和
        if cap 为空 或 used < cap:
            扣团队积分
扣付款人的个人积分
```

也就是：**团队积分 → 成员月上限 → 个人积分**。

- 月上限按（项目, 成员）设置，月份按 UTC 计；留空表示不限。超过上限的成员改扣自己的个人积分。
- 个人会话和个人文献库（`scope: personal`）始终只扣个人积分，不碰团队余额。
- 团队余额只有在 `> 0` 时才会被选中；选中后单次调用可以把它扣成小负数（见下）。
- 团队流水的 `user_id` 记付款成员，这样才能算每人本月用了多少团队积分。

负责人和导师可以把个人积分转入团队：一个事务写两条 `transfer` 流水（个人 −N、团队 +N），先 `SELECT … FOR UPDATE` 锁住个人余额行，余额不够整笔拒绝。`apps/server/src/modules/billing/service.ts`

## 调用前的余额闸门

`billed` 包装器在每次调用模型之前跑 `assertCanSpend`，调用结束后跑 `chargeUsage`。这是全站唯一的扣费点。`apps/server/src/agents/llm/complete.ts`

```text
assertCanSpend:
  计费关闭 / 项目自配 provider / 无付款人 / 管理员 → 放行
  wallet = resolveWallet()
  wallet.balance <= 0 → 402 insufficient_credits「余额不足，请先充值」
```

闸门只看“余额是否大于 0”，不预估这次调用要花多少。所以一次调用可以把余额扣成小负数，下一次调用会被挡住。这样不用为每次调用预授权额度，代价是可能透支一次调用的费用。

## 调用后扣费

```text
chargeUsage(billing, usage):
  非 env provider            → 返回 0，不记账
  无付款人                    → 返回 0
  无 token 且无上游成本        → 返回 0
  costMicros = 上游成本 ? usdToMicros : estimateCostMicros
  credits    = creditsFor(costMicros, markup, tokens)
  charge     = 计费开启且非管理员 ? credits : 0
  wallet     = charge > 0 ? resolveWallet() : 个人
  写一条 kind=usage 的流水，delta = −charge
```

`apps/server/src/modules/billing/service.ts`

- 计费关闭或管理员时照样写流水，只是 `delta = 0`。用量页因此在计费关闭时也能显示 token 用量。
- 流水的 `model` 记成 `<providerId>/<model>`，并记录输入、输出、缓存命中 token 和 micro-USD 成本。
- 扣费失败只打日志，不影响成员拿到结果；已经花出去的钱靠流水对账。

## 账本

`credit_ledger` 一行一笔变动：`apps/server/src/db/schema/billing.ts`

| 字段 | 说明 |
| --- | --- |
| `delta` | 正数入账，负数扣费 |
| `kind` | `signup` / `usage` / `topup` / `refund` / `adjust` / `transfer` |
| `ref` | 幂等键，唯一索引；usage 行为空 |
| `wallet` | `personal` 或 `team` |
| `model`、`input_tokens`、`output_tokens`、`cached_tokens`、`cost_usd_micros` | usage 行的用量 |
| `project_id`、`turn_ref`、`session_id`、`scope`、`note` | 归属信息 |

### 事务与幂等

`applyLedgerTx` 在一个事务里先插流水，再用 `INSERT … ON CONFLICT DO UPDATE SET balance = balance + delta` 更新对应钱包。带 `ref` 的流水撞上唯一索引时插入被忽略、函数返回 false，余额也不动。重复到达的 webhook、重试的请求因此只记一次。`apps/server/src/modules/billing/service.ts`

| 场景 | ref |
| --- | --- |
| 注册赠送 | `signup:<userId>` |
| 赠送额调高后的补差 | `signup-topup:<userId>` |
| 充值入账 | `topup:<订单 ref>` |
| 退款扣回 | `refund:<退款 id>` |
| 管理员调整 | `adjust:<id>` |
| 个人转团队 | `transfer:<id>:out` / `transfer:<id>:in` |

### 注册赠送

赠送不在注册时发，而是在第一次读余额时懒发放。判断依据是 `signup` 类流水，而不是“有没有余额行”，因为计费关闭时的 0 元用量行可能先把余额行建出来。赠送额被调高后，已领过的账号补差一次（每人最多一次）。`apps/server/src/modules/billing/service.ts`

### 充值

充值走 KyrenPay 收银台，部署没配 key 时充值入口隐藏。三个充值包：`apps/server/src/modules/billing/pricing.ts`

| sku | 价格 | 到账积分 |
| --- | --- | --- |
| `credits-5` | 5.00 美元 | 5,000 |
| `credits-10` | 10.00 美元 | 10,500 |
| `credits-30` | 30.00 美元 | 33,000 |

入账只认验签通过、金额、币种、商品全部对上的 `order.paid` 事件；对不上的记 `review_note` 留人工复核。订单状态用“单赢家更新”（`created → paid` 带状态条件），加上流水 `ref` 唯一，webhook 与成功页查单同时到达也只入账一次。webhook 未必收到、成员也未必回到成功页，所以服务端每 2 分钟向 KyrenPay 核对一次未完成的订单。退款按退款金额占原价的比例扣回积分（向上取整），余额可以为负。负责人和导师可以直接给团队充值。`apps/server/src/modules/billing/topup.ts`、`apps/server/src/modules/billing/index.ts`

### 每轮消耗

`GET /billing/projects/:id/turns?ids=…` 按 `turn_ref` 对 usage 流水求和，一次最多 100 个 turn，界面据此在 agent 回复上显示这一轮花了多少积分。`apps/server/src/modules/billing/index.ts`

## 课题用量页的汇总

`GET /projects/:projectId/usage?range=7d|30d|all&tz=<分钟>` 把本项目的 usage 流水按会话、模型、成员、日期汇总。项目成员（含访客）都能看。`range` 默认 30 天，`tz` 是本地相对 UTC 的分钟数，只影响按天分桶。`apps/server/src/modules/billing/usage.ts`

### 每组数字

```ts
UsageAmounts = { input, output, cached, tokens = input + output,
                 hitRate = cached / 已知缓存情况的 input,  credits, requests }
```

旧流水的 `cached_tokens` 为空（未知），不计入命中率的分母，否则会把命中率拉低。`credits` 是 `max(0, −delta)` 的和，计费关闭或管理员免扣时为 0。

### 归行规则

每条流水归到一行：

| 情况 | 归到 |
| --- | --- |
| `session_id` 指向协调者会话 | 协调者（这一行始终显示） |
| 指向项目线程会话 | 该线程一行，可点进线程 |
| 指向个人会话 | 若会话主人是查看者，归“我的个人会话”合并行；否则不可见 |
| 看起来是 agent 调用但会话已不存在 | `scope = project` 归“其他 / agent”；否则只有付款人自己看得到，算进其个人会话 |
| 非会话调用（文献库、文档 AI、研究空间等） | 按 `note` 分到“其他”的各行；`scope = personal` 且付款人不是查看者时不可见 |

旧流水没有 `session_id`：先按 `turn_ref` 在 `agent_steps` 里找会话，找不到再查 `agent_wakeups.consumed_turn_id`，每批 500 个。

### 隐私

- 别人的个人会话和别人 `scope = personal` 的调用对查看者完全不存在：不进总数、模型、成员和走势。因此不同成员看到的总数可能不同。
- 个人会话合并成一行，不返回标题。
- 成员明细只给负责人和导师；其他人只看到自己一行，加一行“其他成员”合并行（带人数）。

### all 范围的特殊处理

7d / 30d 只按带时间的流水算。`all` 时，每个会话行的 token 取“流水之和”与 `agent_sessions.token_usage` 中较大的一个：`token_usage` 是会话从建立起的完整累计，包含项目自配模型这类不记账的调用，也包含没有缓存数据的旧流水。取较大者时，三个分量各自取 max，命中率按会话累计重算。积分、按模型、按成员、按天走势始终只按流水。

### 排序与走势

- 线程表按 tokens 倒序，同 tokens 按积分；`share` 是占总 tokens 的比例。总计里还有协调者占比、团队 / 个人钱包分别付的积分。
- 按模型只按流水算，`share` 是占流水 tokens 的比例。
- 按成员：有积分时 `share` 按积分算，否则按 tokens。
- 按天：7d / 30d 各 7 / 30 天；`all` 从第一条可见流水所在日起，至少 7 天、最多 90 天。

## 取舍

| 选择 | 放弃了什么 | 理由 |
| --- | --- | --- |
| 优先上游真实成本，表价兜底 | 价格不完全可预知 | OpenRouter 的路由和缓存会改变实际成本，用它最准确 |
| 闸门只看余额 > 0，不预授权 | 可能透支一次调用 | 预估一次 agent 调用的花费不可靠；透支额有限 |
| 团队优先、月上限兜底 | 规则多一层 | 团队出钱是常态，月上限防止个别成员用光团队余额 |
| 计费关闭时照样写 0 元流水 | 多一些写入 | 用量页和对账不依赖计费开关 |
| 整数与向上取整 | 每笔多收不到 1 积分 | 账本可精确对账，小额调用不会算成 0 |
| 项目自配 provider 不收费 | — | 平台没有为这些调用付钱 |

## 相关代码

- `apps/server/src/modules/billing/pricing.ts`：价表、成本与积分换算、充值包
- `apps/server/src/modules/billing/service.ts`：钱包选择、闸门、扣费、账本
- `apps/server/src/modules/billing/usage.ts`：课题用量汇总
- `apps/server/src/modules/billing/index.ts`、`topup.ts`：接口与充值
- `apps/server/src/agents/llm/complete.ts`：`billed` 包装器
- `apps/server/src/db/schema/billing.ts`：表结构
