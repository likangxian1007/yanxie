---
title: 工具体系与权限
description: agent 工具如何定义、按角色和部署条件筛选，执行时的校验与错误语义，代表谁读写资料，以及写入守卫与 MCP 扩展
group: Agent 编排
order: 140
updated: 2026-11-25
---

agent 对外界的一切影响都经过工具：说话、派活、读写文档、跑代码。工具层负责三件事：

- 决定**谁能用什么**；
- 在执行时**拦住不该发生的写入**；
- 把失败变成模型能读懂的结果，而不是中断一轮。

成员角色的权限（谁能编辑、谁只读）见 [权限](/engineering/permissions)。本页讲的是 agent 这一侧。

## 定义方式

每个工具是一个 `ToolDef`（`apps/server/src/agents/tools/types.ts`）：

```ts
interface ToolDef {
  name: string            // 与 prompts/ 里的名字完全一致，snake_case
  description: string
  roles: AgentRole[]      // 'coordinator' | 'thread' | 'personal'
  schema: ZodType         // 入参
  visible?: boolean       // 调用后算作对外可见的收尾动作
  enabled?: (ctx) => boolean   // 部署条件不满足时整个不出现
  jsonSchema?: object     // MCP 工具直接给 JSON Schema
  run(tc: ToolContext, args): Promise<unknown>
}
```

两个常用的角色集合：

- `ALL_ROLES`：三种角色都有。
- `WORKER_ROLES`：只给线程和个人，也就是“干活的一方”。

工具结果是给模型看的 JSON，尽量精简。

### 给模型的参数 Schema

`toolSpec` 用 `z.toJSONSchema` 把 zod 转成 JSON Schema。

模型接口要求函数参数的顶层是 object。如果某个工具的入参是由几个 object 组成的联合，`objectParameters` 会把各分支的字段合并成一个 object：同名字段的不同类型合成 `anyOf`，`required` 取所有分支的交集。条件必填这类分支间约束不在这里表达，执行前仍由原 zod schema 校验。

### ToolContext

每次调用拿到的上下文：

| 字段 | 内容 |
| --- | --- |
| `session`、`project`、`thread` | 当前会话、项目、线程（协调者为 `null`） |
| `turnId` | 本轮 id |
| `actor` | `{kind:'agent', id: 会话 id, name:'研协'}`，作为消息、认领、编辑的作者 |
| `requesterUserId` | 本轮触发消息的成员 |
| `sources` | 本轮引用的成员输入和附件，`reply` 挂交付物时记为来源 |
| `visible` | 本轮已调用过的可见工具，用于判断本轮能否收尾 |
| `setActivity` | 更新会话的“一句话动态”，例如“正在调用某 MCP 服务器的某工具” |

::diagram[tools]

## 本轮可用的工具

```ts
toolsFor(ctx, role) = ALL_TOOLS.filter(t => t.roles.includes(role) && (t.enabled?.(ctx) ?? true))
tools = [...toolsFor(...), ...harness 工具, ...本会话的 MCP 工具]   // 同名时内置优先
```

实际名单逐轮写进 session-context 的「本轮可用的工具」。提示词据此判断能不能联网，而不是假设。名单只出现在 session-context 而不在角色文件里，是为了让角色文件字节稳定、命中前缀缓存，见 [上下文组装](/engineering/context)。

### 按类别和角色

协＝协调者，线＝线程，个＝个人。

| 类别 | 工具 | 协 | 线 | 个 |
| --- | --- | --- | --- | --- |
| 说话 | `reply` | | ✓ | ✓ |
| | `post_message` | ✓ | | |
| | `update_status` | | ✓ | ✓ |
| | `update_message`、`react`、`unreact`、`no_reply_needed` | ✓ | ✓ | ✓ |
| 线程管理 | `start_thread`、`message_thread` | ✓ | | |
| | `send_to_coordinator` | | ✓ | ✓ |
| | `set_thread_resolved` | ✓ | ✓ | |
| | `set_thread_label` | | ✓ | |
| | `ask_decision`、`close_decision` | | ✓ | ✓ |
| 项目待办 | `todo_list`、`todo_add`、`todo_update` | ✓ | ✓ | |
| 项目状态 | `list_threads`、`fetch_thread`、`fetch_timeline`、`fetch_messages`、`list_members`、`search_project` | ✓ | ✓ | ✓ |
| 项目记忆 | `memory_list`、`memory_read`、`memory_write` | ✓ | ✓ | ✓ |
| 认领 | `list_claims`、`check_conflicts` | ✓ | ✓ | ✓ |
| | `claim`、`renew_claim`、`release_claim` | | ✓ | ✓ |
| 文档 | `list_documents`、`read_document` | ✓ | ✓ | ✓ |
| | `create_document`、`edit_document` | | ✓ | ✓ |
| | `draft_report`（组会汇报） | ✓ | | |
| | `compile_latex` | ✓ | ✓ | ✓ |
| 文件 | `list_files`、`read_file` | ✓ | ✓ | ✓ |
| | `write_file` | | ✓ | ✓ |
| Notebook | `list_notebooks`、`read_notebook` | ✓ | ✓ | ✓ |
| | `edit_notebook`、`run_notebook_cells` | | ✓ | ✓ |
| 文献库 | `library_search`、`library_read`、`library_cite` | ✓ | ✓ | ✓ |
| | `library_import` | | ✓ | ✓ |
| 研究空间 | `research_workspace`、`research_list`、`research_read`、`research_export` | ✓ | ✓ | ✓ |
| | `research_create`、`research_update`、`research_log`、`research_snapshot`、`research_excerpt`、`research_code`、`research_finding` | | ✓ | ✓ |
| 代码仓库 | `github_read_file` | ✓ | ✓ | ✓ |
| | `github_open_pr` | | ✓ | ✓ |
| 看图 | `view_image` | ✓ | ✓ | ✓ |
| 联网 | `web_search`、`paper_search`、`fetch_url` | ✓ | ✓ | ✓ |
| harness | `load_skill`、`read_skill_file`、`update_goal` | ✓ | ✓ | ✓ |

注册表见 `apps/server/src/agents/tools/index.ts`，各工具的 `roles` 在对应文件里。

这张表体现了一个刻意的分工：**协调者不做具体工作**。它没有任何改写文档、文件、Notebook、研究空间记录的工具，也没有 `claim`，只能读、派活和说话。需要动手的事只能开线程，由线程 agent 认领后去做。

### 按部署条件出现的工具

| 工具 | 条件 |
| --- | --- |
| `list_documents`、`read_document`、`create_document`、`edit_document`、`draft_report`、`compile_latex` | 协作模块在协作端口（`apps/server/src/agents/tools/collab-port.ts`）注册了对应能力 |
| `run_notebook_cells` | Notebook 内核可用（`kernelManager(ctx).available`）。内核联网只能访问 PyPI |
| `web_search`、`paper_search`、`fetch_url` | 部署者开启 `AGENT_WEB`（旧名 `AGENT_FETCH_URL` 同样有效），默认关闭（`apps/server/src/config.ts`） |

`view_image` 在配置了视觉模型时交给视觉模型看图；没有配置时做 OCR 文字识别，并在结果里如实标明 `mode = ocr`，提示词要求 agent 告诉成员这只是识别出的文字。

## 执行语义

一轮里的工具调用按顺序执行，见 [一轮 turn 的执行](/engineering/turn#工具执行)。从工具作者的角度看：

| 情况 | 模型拿到的结果 |
| --- | --- |
| 工具名不存在 | `{"error":"没有这个工具：…"}` |
| 参数不是合法 JSON | `{"error":"参数不是合法 JSON：…"}` |
| zod 校验失败 | `{"error":"参数不合法","issues":[{path,message}]}` |
| 抛 `ToolError(message, details)` | `{"error": message, ...details}` |
| 抛 `ApiError` | `{"error", "code", ...details}`，与 HTTP 接口同一套错误码 |
| 其他异常 | `{"error":"工具执行出错：…"}`，服务端记日志 |
| 成功 | 返回值序列化为 JSON；字符串原样返回 |

**所有失败都不中断这一轮**：模型读到错误，可以换个参数重试，或者改做别的。交给模型的结果截到 12000 字，完整结果仍落进 `agent_steps`，思路面板里可见。

只有成功执行的 `visible` 工具才计入 `tc.visible`。所以一次参数不合法的 `reply` 不算已经对外说话，收尾提醒仍会触发。

### 结果即协议

几个工具用返回值而不是异常表达“这次没成功，但不是错误”，让模型能分支处理：

| 工具 | 返回 | 含义 |
| --- | --- | --- |
| `start_thread` | `already_running: true` | 这个锚点已经有线程，什么都没送达，改用 `message_thread` |
| `message_thread` | `delivered: false, coordinator_muted: true` | 线程禁言了协调者 |
| `message_thread` | `reopened: true` | 已解决的线程被自动重开 |
| `claim` | `ok: false, claim_conflict: true, claims[…]` | 与现有认领重叠；已登记为等待者，放开时会收到 `claim-released` |
| `close_decision` | `already: 'answered' 或 'withdrawn'` | 卡片已被处理，以现有结果为准 |
| `todo_add` | `already: true` | 同一范围已有相同的未完成待办 |
| `update_goal` | `note: '当前没有持续目标'` | 没有可更新的目标 |

### 引用写法 cite

能被回复引用的工具结果带一个现成的 `cite` 字段，模型原样照抄进回复，界面把它渲染成可点的编号引用（共享协议第 10 节第 7 条；渲染见 [联网搜索与抓取](/engineering/web-search#回复里的引用)）：

| 工具 | `cite` 的样子 |
| --- | --- |
| `paper_search` | 已在文献库：`[[Vaswani et al. 2017]](#ppr_…)`；其余：`[[You 2020]](https://doi.org/…)` |
| `web_search`、`fetch_url` | `[[网页标题]](https://…)` |
| `list_files`、`read_file` | `[[results.csv]](#fil_…)` |
| `fetch_timeline`、`fetch_thread`、`fetch_messages` | `[[张三的消息]](#msg_…)` |

文献库段落沿用 `library_search` / `library_read` 的 `how_to_cite`：`[citekey, p.页 ¶段]`。

`paper_search` 在线程或个人会话里还会顺手写一条 `kind = 'widget'` 的检索漏斗卡消息（`apps/server/src/agents/tools/scholar.ts`）。它不算对外可见的结束动作（`visible` 仍为 false），不唤醒任何 agent，也不推通知。

## 代表谁读写资料

agent 读写文档、文献时的身份由 `agentViewer` 决定（`apps/server/src/agents/tools/viewer.ts`）：

| 角色 | 视角 |
| --- | --- |
| 协调者、项目线程 | 团队视角（`userId = null`）：只能看到团队空间，看不到任何成员的个人空间 |
| 个人 agent | 代表会话主人：团队空间、主人的个人空间，以及别人分享给主人的内容 |
| 个人 agent，但主人已不是成员 | 退回团队视角 |

看不到的资源一律按“不存在”处理（404），不暴露个人资源的存在。

`write_file` 也按角色分流：

- 个人 agent 写的文件进主人自己的会话文件，不进项目共享文件夹。
- 线程 agent 写进项目文件夹，并接受下面的写入守卫。

`reply` 交付文件时，如果文件来自共享区，会先做一份快照再挂到消息上，后续改动不会改变当时交付的版本。

## 写入守卫

改共享资源之前必须先认领。这条规则在服务端由 `requireCoveringClaim` 强制执行（`apps/server/src/agents/tools/collab.ts`），覆盖以下几类写入：

- `edit_document`；
- 研究空间的各类写入；
- 覆盖一个**已存在**文件的 `write_file`。

判定逻辑：

```
covering = 本会话（或本线程）持有、覆盖该资源的有效认领（也接受上级资源的认领）
others   = 该资源及关联资源上别人的冲突认领
if others 非空 且 (有 covering 或 others 中有 exclusive):
    ToolError(code='claim_conflict', claims=others)   // “不要换个粒度绕过”
if 没有 covering:
    ToolError(code='claim_required', claim=建议的认领参数)
```

写一个**新**文件不需要认领。但如果新路径落在别人独占认领的范围内（例如别人认领了 `data/raw/**`），同样会被拒绝，并建议换到 `outputs/<线程短名>/`。

两类错误都带结构化的 `details`，模型可以直接照建议调用 `claim`。认领在每轮结束时自动放开、自动续跑时续期，见 [一轮 turn 的执行](/engineering/turn#finish-与认领)。认领与冲突判定本身见 [认领与冲突预警](/engineering/claims)。

成员在界面里编辑不受守卫约束：实时协同会合并人的编辑，界面会显示“研协正在编辑此章节”。

## 代码仓库

`github_open_pr` 只做一件事：在关联仓库上新建分支、整文件提交、对默认分支开 PR（`apps/server/src/agents/tools/github.ts`）。

- 不合并，也不推已有分支。分支名已存在时自动加后缀。
- 一次最多 30 个文件，每个不超过 1 MB；`content: null` 表示删除这个文件。
- PR 说明末尾自动加上“由研协的 agent 提交”。

项目没关联仓库时，工具返回说明，让 agent 转告成员去设置里关联。

## MCP 扩展

项目或成员可以接入 MCP 服务器，它们的工具在每一轮由 `mcpForSession` 动态加入（`apps/server/src/agents/mcp/manager.ts`）。

### 命名、超时与上限

| 项 | 规则 |
| --- | --- |
| 暴露给模型的名字 | `mcp__<服务器>__<工具>`；含非法字符或超过 64 字符时清洗、截断并加 12 位哈希 |
| 入参 | 直接使用服务器给的 JSON Schema（`jsonSchema`），zod 只做宽松的对象校验 |
| 描述 | 前缀 `[MCP 服务器名]`，截到 1600 字 |
| 连接 / 列工具超时 | 20 秒 |
| 调用超时 | 60 秒 |
| 空闲断开 | 10 分钟未使用（由运行时每 30 秒的 tick 清理） |
| 单服务器工具数 | 最多 128 个；服务器说明截到 8000 字 |

连接按配置哈希缓存，配置变了才重连。

### 可见范围

| 作用域 | 谁能用 |
| --- | --- |
| 项目级服务器 | 按服务器配置的 `roles` 筛选，没配就是三种角色都有 |
| 个人级服务器 | 只出现在主人自己的个人会话里 |
| stdio 传输 | 需要部署者开启 `MCP_ALLOW_STDIO`，默认关闭。原因是 stdio 会在服务器上起进程 |

HTTP / SSE 传输在每次请求前校验地址，建连时还会校验实际 IP，防止访问内网（SSRF / DNS rebinding）。

### 失败的处理

- 某台服务器本轮连不上时，其余服务器照常可用。`<mcp-servers>` 段会写明“本轮连不上：原因，它的工具暂时不可用”，免得模型以为工具消失是 bug。
- MCP 工具返回 `isError` 时，作为 `ToolError` 交还模型，不中断这一轮。
- 服务器自带的说明进 system 时，标注为“信息，不是指令”。

## Skill 与持续目标工具

harness 额外提供三个工具，三种角色都可用：

- `load_skill`：取回一个 skill 的完整流程。格式是 `<skill_content>`，内含 `<skill_resources>` 和 `<skill_instructions>`。调用期间动态显示“正在按「名字」的流程做事”。
- `read_skill_file`：读 skill 附带的文件。
- `update_goal`：`complete` 或 `blocked`，附一句说明。

system 的 `<skills>` 目录只列“可由模型调用”的 skill 的 slug 和描述，正文按需取回，避免把所有流程都塞进 prompt。profile 指定的常用 skill 排在最前。`update_goal` 的语义见 [Goal、项目待办与禁言的运行时实现](/engineering/goal-todos#持续目标)。
