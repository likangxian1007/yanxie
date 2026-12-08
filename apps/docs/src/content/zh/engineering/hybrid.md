---
title: 本机模型与云端协同、隐私护栏
description: 混合 AI 如何按任务把调用分给本机模型或云端、怎样探活与回退、「仅本地」如何保证内容不出本机，以及上云前的脱敏规则、占位符与流式还原
group: 混合 AI 与隐私
order: 600
updated: 2026-11-25
---

研协的大多数 AI 调用走云端模型。但课题组的文稿里常有未发表的数据、样本编号、合作者姓名，有些单位也要求内容不出本校机器。混合 AI 层（`apps/server/src/agents/llm/hybrid.ts`）解决两件事：

1. **分流**：润色、翻译、总结、上下文压缩这类高频小任务，优先交给部署方在本机配置的推理服务；长内容生成、组会汇报交给云端。
2. **隐私护栏**：必须上云的文本，先在本地把敏感片段换成占位符，云端结果回来后再在本地换回原文。

用户侧怎么用见 [文档里的 AI 与本地模型](/guide/doc-ai)。本页讲机制。成员也可以用 [研协本机助手](/guide/desktop-client) 把自己电脑上的本地模型交给研协调度，实现见 [研协本机助手：架构与安全模型](/engineering/desktop-client)。

::diagram[hybrid-routing]

## 部署前提

整个模块由环境变量开关（`apps/server/src/config.ts`）：

| 变量 | 默认 | 作用 |
| --- | --- | --- |
| `LOCAL_LLM_BASE_URL` | 空 | 本机推理服务的 OpenAI 兼容地址，例如 OpenVINO Model Server、Ollama、LM Studio |
| `LOCAL_LLM_MODEL` | 空 | 本地模型名 |
| `LOCAL_LLM_API_KEY` | 空 | 本机服务需要鉴权时用 |
| `LOCAL_LLM_DEVICE` | 空 | 跑在什么硬件上，只用于诊断页展示 |
| `LOCAL_LLM_MAX_INPUT_CHARS` | 24000 | 本地一次能吃下的最大输入（字符），超过交给云端 |
| `HYBRID_ROUTES` | 空 | 覆盖默认分流规则的 JSON |
| `HYBRID_REDACT` | `true` | 上云前是否脱敏 |

`LOCAL_LLM_BASE_URL` 和 `LOCAL_LLM_MODEL` 都非空才算启用（`hybridEnabled`）。**没启用时一切走云端，而且不做脱敏**——脱敏的入口 `prepareCloud` 要求混合 AI 已启用（`apps/server/src/modules/collab-common/llm.ts`）。这一点在 [发往云端前的脱敏](/guide/doc-ai#发往云端前的脱敏) 里也对用户写明了。

本地模型不经过计费，云端调用照常按 provider 计费（见 [计费与积分账本](/engineering/billing)）。

## 任务与分流规则

可分流的任务类型定义在 `packages/shared/src/hybrid.ts`，默认规则在 `DEFAULT_ROUTES`（`apps/server/src/agents/llm/hybrid.ts`）：

| 任务 | 谁会触发 | 默认 |
| --- | --- | --- |
| `doc-rewrite` | 文档 AI：润色、精简、扩写、改成学术语气 | `auto` |
| `doc-translate` | 文档 AI：译成英文、译成中文 | `auto` |
| `doc-summary` | 文档 AI：总结、生成大纲 | `auto` |
| `doc-generate` | 文档 AI：续写、按指令修改、生成表格 / 幻灯片、LaTeX 修复与写小节 | `cloud` |
| `compact` | agent 上下文压缩摘要（见 [上下文压缩](/engineering/compaction)） | `auto` |
| `report` | 组会汇报生成 | `cloud` |
| `redact` | 脱敏时的实体识别 | `local`（它看的是原文，只能在本地） |
| `pdf-translate` | 整篇 PDF 翻译（见 [整篇 PDF 保版式翻译](/engineering/pdf-translate)） | `auto` |

文档 AI 动作到任务的映射在 `docAiTask`（`apps/server/src/modules/documents/index.ts`）。三种策略的含义：

- `local`：只走本地，本地不可用就报错。
- `cloud`：只走云端。
- `auto`：本地可用且输入不超长就走本地，否则回退云端。

部署方可以用 `HYBRID_ROUTES` 改任意一项，例如 `{"report":"auto"}`。不认识的键或值记一条日志后忽略，整串不是合法 JSON 也只是忽略、回到默认（`hybridRoutes`）。

取舍：本地常见的是 4B 级别的小模型，跑改写、翻译、摘要这类“输入决定输出”的任务效果接近云端；续写、组会汇报要综合大量上下文、做推理，小模型质量差距明显，所以默认放云端。

## 决策

每次调用先问 `decide(task, inputChars, privacy)`（`apps/server/src/agents/llm/hybrid.ts`）：

```ts
route = privacy === 'local_only' ? 'local' : routes[task]
if 未启用混合 AI:
    if privacy === 'local_only': 报错「这台服务器没有配置本地模型，不能使用「仅本地」」
    return cloud
if route === 'cloud': return cloud
h = localHealth()                      // 有缓存的探活
fits = inputChars <= LOCAL_LLM_MAX_INPUT_CHARS
if h.up && (fits || route === 'local'): return local
if route === 'local': 报错「本地模型现在不可用，内容设为仅本地处理，没有发往云端」
return cloud（fallback = true）
```

两个细节：

- **`local` 不受长度限制**。成员要求内容不出本机时，宁可让本地模型处理一段超长输入（可能被截断或变慢），也不能因为“太长”就送去云端。
- **`inputChars` 是 system + user 的总字符数**。文档 AI 会把文档上下文一起带上，上下文最多截取末尾 12000 字符（`aiUserPrompt`，`apps/server/src/modules/documents/ai.ts`），所以选区本身不长、文档很长时，也可能因为超过 24000 而回退云端。

## 探活与熔断

```ts
localHealth():
  缓存有效期：上次结果为可用 → 30 秒；不可用 → 10 秒
  GET {LOCAL_LLM_BASE_URL}/models，3 秒超时
  并发的探活请求共用同一个 Promise
```

数字见 `HEALTH_TTL_UP`、`HEALTH_TTL_DOWN`、`AbortSignal.timeout(3000)`（`apps/server/src/agents/llm/hybrid.ts`）。不可用时缓存更短，本机服务恢复后最多 10 秒就能被重新用上。

真正调用本地模型时如果出错，`markLocalDown` 立刻把状态标成不可用。之后 10 秒内的请求不再尝试本地、直接走云端，相当于一个简单的熔断器，避免每个请求都先在一个坏掉的服务上等超时。本地客户端不做重试（`maxRetries: 0`），单次超时 120 秒（`localClient`）。

诊断页「混合 AI 运行诊断」上的「检测」按钮调用 `GET /hybrid/status?refresh=1`，强制重新探活（`apps/server/src/modules/hybrid/index.ts`）。

## 调用路径与回退

协作模块（文档 AI、组会汇报）统一经 `completeText` / `streamText`（`apps/server/src/modules/collab-common/llm.ts`）；agent 的上下文压缩用更轻的 `tryLocal`。

| 情形 | 行为 |
| --- | --- |
| 决定走本地，调用成功 | 返回本地结果，不计费 |
| 决定走本地，调用失败，策略是 `auto` | 标记本地不可用，**整次调用改由云端完成**，标为回退 |
| 决定走本地，调用失败，策略是 `local`（含「仅本地」） | 报错「本地模型调用失败，内容设为仅本地处理，没有发往云端」 |
| 流式输出时本地已经吐出一部分再失败 | 直接报错，不换云端重来——否则用户会看到前半段本地、后半段云端拼接的结果 |
| 用户中途取消 | 原样抛出取消，不回退 |

本地模型的几处适配：

- 系统提示末尾追加 `/no_think`，让 Qwen3 这类混合思考模型在小任务上关掉思考，省时间（`localSystemSuffix`）。
- 输出里可能出现的 `<think>…</think>` 段一律去掉；流式时先攒住开头，确认不是思考段再往外推（`stripThink`、`streamLocal`）。
- 部分本机服务流式不报 usage，统计时按约 1.6 字符 / token 估算输出 token（`streamLocal`）。
- 本地默认 `max_tokens` 2048；云端默认 4096（`completeLocal`、`completeCloud`）。

## 告诉前端走了哪边

文档 AI 是流式纯文本接口（`POST P/docs/:docId/ai`），在写响应头时带上三个字段（`routeHeaders`，`apps/server/src/modules/documents/index.ts`）：

| 响应头 | 值 |
| --- | --- |
| `x-srh-ai-route` | `local` / `cloud` |
| `x-srh-ai-fallback` | `1` 表示本该本地优先、实际回退了云端 |
| `x-srh-ai-redacted` | 上云前替换了几处敏感片段 |

为了让这些头可靠，服务端先取到第一块输出再写响应头：模型未配置、Key 无效这类错误在第一块之前抛出，仍能按统一 JSON 错误格式返回。前端据此显示标记（`routeLabel`，`apps/web/src/features/docs/ai/useDocAi.ts`）：绿色「本地模型」、灰色「云端」、「云端 · 已脱敏 N 处」或「云端（本地不可用，已回退）」。

「仅本地」开关存在浏览器里，打开后请求带 `privacy: 'local_only'`（`apps/web/src/features/docs/ai/useDocAi.ts`）。服务端把它当作 `local` 策略处理，见上面的决策伪代码。整篇 PDF 翻译对话框里也有同名开关。

## 隐私护栏：脱敏

### 什么时候脱敏

同时满足：调用带了任务类型（文档 AI、组会汇报）、混合 AI 已启用、`HYBRID_REDACT` 为真、这次决定走云端（`prepareCloud`）。只脱敏用户消息（文档内容、选区、指令），系统提示是平台写的固定文本，不含用户数据。

不经过这条路径的云端调用不脱敏，包括 agent 的对话轮次、文献库的总结与问答、压缩摘要回退到云端的那一次。这些调用的隐私边界是 provider 本身（见 [模型路由与选择考量](/engineering/models)）。

### 两层识别

**第一层：确定性规则。** 按顺序匹配，先长后短，避免“数值”规则把手机号、身份证号吃掉（`RULES`，`apps/server/src/agents/llm/hybrid.ts`）：

| 类别 | 占位符 | 规则要点 |
| --- | --- | --- |
| 邮箱 | `〔邮箱1〕` | 常规邮箱格式 |
| 证件号 | `〔证件号1〕` | 18 位、末位可为 X，前后不是数字 |
| 电话 | `〔电话1〕` | 中国大陆手机号，可带 `+86` |
| 编号 | `〔编号1〕` | 1–6 个大写字母 + 至少 2 位数字，如 `S-2031`、`BATCH07`、`P0012` |
| 数值 | `〔数值1〕` | 小数（可带 `<>≤≥=±` 和常见单位，如 mg、mL、μM、°C、nm、Hz、MPa）、百分数；整数年份和序号不动 |

科研文稿里最敏感的往往是**实验数值**：未发表的测量值、显著性、浓度。所以数值规则覆盖小数和带单位、带比较符的数，但刻意不碰整数——年份、图号、样本量被遮掉会让云端模型看不懂上下文。

**中文人名规则。** 人名不能只靠小模型。规则分三种（`NAME_RULES`）：

1. 常见姓 + 1–2 个名字用字，后面紧跟“在、和、提出、测得、重跑……”或标点：`张伟在…`、`让李娜重跑…`。
2. 任意姓 + 称谓：`王老师`、`欧阳同学`。
3. 强上下文之后的人名：`作者：王小明`、`联系人张伟`。

姓分两组：很少当普通词词头的“干净姓”（张、刘、陈……）用宽松规则；也常是普通词词头的姓（高、方、程、温……，对应“高斯、方法、程序、温度”）只在称谓或“作者：”这类强上下文里认。再配一张停用词表（张量、王国、欧拉、鲁棒、高斯……），命中的不算人名（`NAME_STOPLIST`）。原则写在注释里：宁可多遮一点，也不能漏掉人名。

**第二层：本地模型识别。** 本地模型可用、文本不超过长度上限时，让它找规则抓不到的实体：人名（person）、机构（org）、未公开的项目或样品代号（term），输出 JSON 数组（`localEntities`）。温度 0、`max_tokens` 400、30 秒超时；返回的片段必须在原文里逐字出现、长度 2–40 字。模型失败只记日志，退回只用规则，**绝不因此阻塞调用**。

两层合并时的规则（`redact`）：

- 模型找到的东西如果大部分（≥60%）能被规则覆盖，交给规则，标签更准；模型只补人名、机构、术语。
- 模型给出的“人名”命中停用词表的丢掉（小模型偶尔把“张量分解”“高斯分布”当人名），但“王国维”这类三字真名照样遮。
- 规则人名兜底**总是运行**，不管模型找没找到。
- 替换时先跑规则，规则命中的区间受保护，模型实体只能落在剩余空隙里。否则模型把邮箱域名 `lab.cn` 当机构先替掉，邮箱规则就认不出整个地址，用户名反而泄露。
- 实体按长度降序替换，短名字不会先替掉长名字的一部分。
- 同一原文在多段文本里用同一个占位符，编号按类别递增。

### 占位符与还原

云端系统提示末尾追加一段说明，要求模型把 `〔数值1〕` 这类占位符当普通词语使用、逐字原样保留（`REDACT_NOTE`）。结果回来后按对照表替换回原文（`restore`）。

流式输出时，一个占位符可能被切在两个分块之间。`createRestorer` 维护一个尾部缓冲：如果当前累计文本里最后一个 `〔` 之后还没有出现 `〕`，且这段不超过 12 个字符，就先扣住不发，等下一块拼上再还原；结束时冲刷剩余部分。

对照表只存在这次请求的内存里，不写库、不写日志。

### 试运行

诊断页的「隐私护栏试运行」调用 `POST /hybrid/redact-preview`（登录即可用，文本最多 20000 字符，`HybridRedactPreviewInput`，`packages/shared/src/hybrid.ts`），左边显示「云端看到的内容」，右边是「只留在本机的对照表」。本地模型没启用时页面标注「仅规则识别（本机模型未启用）」。

## 统计与诊断

每次调用记一条：任务、本地 / 云端、模型、是否回退、脱敏数、耗时、首 token 延迟、输入输出 token、输出速度（`recordCall`）。只保留最近 300 条，**只在进程内存里，重启清零**（`MAX_CALLS`）。记录里不含任何正文，所以诊断页对所有登录用户开放（`apps/server/src/modules/hybrid/index.ts`）。

`GET /hybrid/status` 汇总出：本地端状态与延迟、每类任务的规则与本地 / 云端次数、回退次数、累计脱敏数、本地处理的 token 数，以及“省下的云端费用”——用云端主模型的价格估算本地处理的那些 token 本来要花多少钱（`estimateCostMicros`），最近 50 条调用倒序列出。入口在 设置页左侧导航底部的「混合 AI 运行诊断」（路由 `/hybrid`）。

## 常见问题

**标记一直是「云端」，没出现过「本地模型」。** 服务器没配本机模型，或这类任务的规则是 `cloud`。去「混合 AI 运行诊断」看「本地端」卡片和「分流规则」表。

**本机模型在线，却显示「云端（本地不可用，已回退）」。** 输入（含文档上下文）超过了 `LOCAL_LLM_MAX_INPUT_CHARS`，或本机模型刚出过错、正处在 10 秒的不可用缓存里。

**「已脱敏」的结果里还留着占位符。** 云端模型改写了占位符（比如翻译成英文或拆开），还原时对不上。重试一般能解决；对内容保密有要求时直接用「仅本地」。

**打开「仅本地」后报错。** 三种报错分别对应：服务器没配本机模型、本机模型离线、这次调用失败。任何一种情况内容都没有发往云端。
