---
title: 研究空间的运行与产物
description: 研究空间如何把选中的处理步骤冻结成一次运行、按依赖图调度 AI／计算／Notebook／人工步骤，并把结果发布成带哈希、可追溯的不可变产物。
group: 科研能力
order: 550
updated: 2026-11-25
---

研究空间是一张画布：成员把材料、笔记、协作表格和处理步骤摆上去，选中若干步骤点运行，得到笔记、表格或图表产物。本页讲这一过程在服务端怎么实现：运行如何冻结输入、怎么调度、产物怎样落盘和发布、输入变了怎么提示。Notebook 内核本身见 [Notebook 内核与隔离](/engineering/notebooks)，表格产物所用工作簿的实时协同见 [协同文档（CRDT）](/engineering/collab)。代码在 `apps/server/src/modules/research/`，共享契约在 `packages/shared/src/research-*.ts`。

::diagram[research-run]

## 先说结论

- **运行只在显式启动时发生。** 画布上的普通连线（关系）只表达研究语义，不会触发执行；执行依赖由步骤的具名输入推导（`ResearchExecutionStepInput` 注释，`packages/shared/src/research-execution.ts`）。界面上的说明是：「执行依赖由处理输入自动确定；普通关联不会触发执行。单步使用固定的上游产物版本。」
- **启动即冻结。** 步骤定义、Notebook 代码、所有输入材料的完整正文都在启动时快照，之后成员再改原件也不影响这次运行（`snapshots.ts`、`recipes.ts`）。
- **产物不可覆盖。** 每个产物版本的字节写进项目隔离目录，读时校验 SHA-256；只有成功尝试真正引用的产物才算发布（`artifacts.ts`）。
- **过期是算出来的，不改历史。** 输入变了，界面提示「输入已变化，结果待复核。」，旧运行和旧产物保持原样（`runStaleness`，`execution.ts`）。

## 数据模型

| 表 | 存什么 | 出处 |
| --- | --- | --- |
| `research_workspace_items` | 画布条目：`note`／`resource`／`action`／`group`／`draft`／`table`／`figure`，正文版本 `version` 与位置版本 `positionVersion` 分开 | `packages/shared/src/research-workspace.ts` |
| `research_workspace_relations` | 条目间的普通关系，只有标签，无执行语义 | `workspace.ts` |
| `research_runs` | 一次运行的完整 JSON（步骤、尝试、输入快照、设置）及 `revision` | `execution-store.ts` |
| `research_run_keys` | 启动请求的幂等键：（项目, 研究, 发起者, 键）→ 运行 ID 与请求哈希 | `execution-store.ts` |
| `research_recipe_versions` | 可复用流程（recipe）的不可变版本，内含冻结后的步骤定义 | `execution-store.ts` |
| `research_artifact_versions` | 产物版本元数据；字节在磁盘 `STORAGE_DIR/.research-artifacts/<projectId>/<artifactId>` | `artifacts.ts` |

行动条目（`kind: 'action'`）的配置 `ResearchAction` 是运行的原料：

| 字段 | 含义 | 上限 |
| --- | --- | --- |
| `kind` | `ai`／`notebook`／`human` | — |
| `operation` | `free`／`organize`／`extract_table`／`transform_table`／`chart` | — |
| `inputs` | 具名输入，来源是内容条目（可选草稿素材块）或上游步骤的某个输出槽，可钉到固定产物版本 `artifactVersionId` | 100 个 |
| `outputs` | 声明的输出槽 `{key, kind: note|table|figure}` | 20 个 |
| `processing` | `{mode: auto|fixed, expectedOutputs, locks}`，`expectedOutputs` 最多 3 项 | — |
| `instructions` | 给 AI 的要求 | 20000 字符 |
| `notebookId`／`cellIds` | Notebook 步骤要跑的单元格，空表示全部代码单元格 | 100 个单元格 |

上限出自 `packages/shared/src/research-workspace.ts` 与 `packages/shared/src/research-processing.ts`。`inputs` 只要出现（哪怕是空数组）就优先于旧字段 `inputItemIds`（`stepInputs`，`execution.ts`）。

## 一次运行的生命周期

:::steps
1. 前端或 Agent 提交 `POST …/records/:recordId/runs`，带选中的步骤（1–100 个）和幂等键（8–64 位 `[A-Za-z0-9_-]`）（`packages/shared/src/research-execution.ts`）。
2. 同一发起者同一键已存在：请求哈希一致直接返回原运行，不一致报「幂等键已用于其他运行请求」（`findRunByKey`，`execution-store.ts`）。
3. 冻结步骤定义，校验依赖图无环，为每个 AI 步骤解析模型，为所有输入材料写快照（`prepareRun`，`execution.ts`）。
4. 运行行与幂等键在同一事务插入，记 `research.run.created` 事件，然后在后台启动调度器（`insertRun`，`execution-store.ts`）。
5. 调度器循环挑出依赖都已成功的步骤并发执行，每步把产物发布到画布，直到没有可执行步骤（`drive`，`execution.ts`）。
6. 根据各步状态收尾成 `succeeded`／`failed`／`waiting`／`cancelled`／`interrupted`。
:::

### 冻结定义

`freezeDefinitions` 逐个读取行动条目，生成 `ResearchExecutionDefinition`：记下 `itemVersion`、标题、完整 `action`，以及 Notebook 步骤的冻结代码 `{notebookId, cells, hash}`，其中 `hash` 是单元格数组的 SHA-256（`recipes.ts`）。依赖 `dependsOn` 在用户给出的基础上自动补上：凡是连到上游输出槽、又没钉固定版本的输入，上游步骤必须也在本次选中范围内，否则报「「标题」缺少上游产物，请先运行上游或选择固定版本」。

依赖图校验（`validateGraph`，`recipes.ts`）会拒绝这几种情况：

| 情况 | 报错 |
| --- | --- |
| 同一行动选两次 | 同一个行动不能重复加入片段 |
| 依赖重复 | 执行依赖不能重复 |
| 依赖指向未选中的步骤 | 执行依赖必须在选定片段中 |
| 有环（DFS 检测） | 执行依赖包含循环 |
| 启动时带了 `expectedItemVersion` 而条目已改 | 行动配置已改变，请重新检查后启动 |

### 冻结输入

所有步骤的条目输入按 `(itemId, 排序后的 blockIds)` 去重，每份写成一个产物版本，`origin` 为 `member_report`，元数据带 `bindingKey`（`snapshotInputs`，`snapshots.ts`）。读取规则：

- 正文按每页 50000 字符分页读全，跨页时版本变了报「材料「X」在读取时发生变化」；读完再比一次条目版本，变了要求重试（`fullText`、`snapshotItem`，`snapshots.ts`）。
- 表格条目读 Y.Doc 工作簿的冻结副本，保存完整行列和单元格来源；工作簿类型的文档资源同样按结构化表格保存（`readResearchTable`，`tables.ts`）。
- 混合草稿按块展开：文字块原样，资源块和摘录块各自读全文，任何一块读不出来就拒绝启动。
- 行动和分组不能当输入：「行动或分组不能当作材料输入」。

运行 JSON 里的 `inputSnapshots[].content` 只内联不超过 200000 字符的内容；更长的只留前 20000 字符加一句「（完整输入保存在固定产物快照中）」，执行时从产物文件读完整字节（`snapshotItem`、`resolveSnapshot`，`snapshots.ts`）。

### 选择模型

每个 AI 步骤（基础表格计算和绘图除外）在启动时解析一次模型：步骤自己的 `model/effort/profile` 优先，否则用运行设置；Agent 发起时运行设置取自会话（`prepareRun`，`execution.ts`；`research_workspace` 工具，`apps/server/src/agents/tools/research-workspace.ts`）。不可用时直接拒绝启动，而不是跑到一半失败（`selectModel`，`execution-runners.ts`）：

| 报错 | 原因 |
| --- | --- |
| 指定模型不可用，请重新选择模型 | 解析出的模型和请求的不一致 |
| 指定模型没有可用凭据 | 对应 provider 没有密钥 |
| 指定模型不支持所选推理强度 | effort 不在模型声明的列表里 |
| 所选 profile 不可用 | profile slug 对当前用户不可见 |

后台调用拿不到触发人，模型费用记在项目上（`billing: { projectId, note: 'research' }`，`execution-runners.ts`）。

## 调度与状态

运行和步骤共用一组状态，界面文案取自 `apps/web/src/features/research/components/WorkspaceExecution.tsx`：

| 状态 | 界面 | 含义 |
| --- | --- | --- |
| `queued` | 排队中 | 等调度器取走 |
| `running` | 运行中 | 正在执行 |
| `waiting` | 等待人工确认 | 人工步骤待确认，或自动处理在等澄清回答 |
| `succeeded` | 已完成 | 全部步骤成功 |
| `failed` | 失败 | 有步骤失败 |
| `cancelled` | 已停止 | 被成员或 Agent 停止 |
| `interrupted` | 已中断 | 进程退出或重启，结果未定 |

所有状态写入都经过 `changeRun`：读出整行、用纯函数算出新状态、按 `revision` 做 CAS 更新并在同一事务记 `research.run.updated`。冲突就用最新版本重算，最多 100 次，仍失败报「运行状态正被更新，请重试」（`execution-store.ts`）。所以变换函数不能有副作用。

```ts
// drive 的骨架（execution.ts）
run.status = 'running';
for (;;) {
  run = await getRun(...);
  if (run.cancelRequested) return finishCancelled(run);
  const ready = run.steps.filter(s => s.status === 'queued'
    && s.definition.dependsOn.every(id => step(id).status === 'succeeded'));
  if (ready.length) { await Promise.all(ready.map(performStep)); continue; }
  run.status = anyFailed ? 'failed' : anyWaiting ? 'waiting'
    : allSucceeded ? 'succeeded' : 'interrupted';
  return;
}
```

几个细节：

- **停止。** `cancelRun` 只置 `cancelRequested`；本进程在跑就 abort 对应的 `AbortController`。取消请求可能落在另一个应用进程，所以调度器每 1000 ms 轮询一次持久化状态（`launch`，`execution.ts`）。已结束的运行再停报「这次运行已经结束」。停止过程中界面显示「正在停止」。
- **重启。** 服务启动时（`onReady`）把所有 `queued`／`running` 的运行标成 `interrupted`，运行中的尝试写上「服务重启，执行结果未确定；请核对副作用后再重试」。不会自动重做，因为步骤可能已经产生副作用（`interruptUnfinishedRuns`，`execution-store.ts`；`execution-routes.ts`）。
- **衔接。** 调度器退出时再读一次运行：期间有人确认了人工步骤或答了澄清问题、运行回到 `queued`，就再拉起一个调度器（`launch`，`execution.ts`）。
- **跳转。** 有待人工处理的步骤时，运行的 `webUrl` 带 `?item=<步骤ID>`，从通知点进来直接聚焦到那一步（`withRunUrl`，`execution-store.ts`）。

## 各类步骤怎么执行

每次执行一个步骤都会新开一条尝试（attempt），记录开始结束时间、日志、错误和产物；失败后重试是在同一步骤上追加尝试（`performStep`，`execution.ts`）。

### AI 步骤

固定语义的 AI 步骤把冻结输入、上游产物、声明的输出槽和一份 JSON Schema 发给模型，要求只返回 `{outputs: [...]}`（`ai`，`execution-runners.ts`）：

- 每次 1–20 个产物，标题 1–200 字符，笔记正文 8–200000 字符；表格用 `table` 字段。
- 声明了输出槽而模型返回的 key、类型或数量不对，会把错误回给模型修正一次；两次都不对就报「AI 产物与声明不匹配：…」。
- 只回一句「已完成」「done」之类的，报「模型没有提供可读取的实际产物」。
- 系统提示要求模型区分成员报告、AI 草稿和实际计算，不得声称执行过计算；单元格来源的 `verification` 一律填 `unverified`。

AI 生成的表格还要过两道服务端处理（`execution.ts`）：

1. **来源核对**（`verifyTableLineage`）。对每个非空单元格，找模型声明的来源条目和引文；只有在来源正文里精确找到这段引文，才记 `verification: 'matched'` 并写入字符区间，否则一律 `unverified`，不替模型虚构位置。
2. **稳定列身份**（`normalizeAiTable`）。模型给的列 ID 不可靠，按 NFKC 规范化后的列名、类型、单位算出 `c_` 加 24 位十六进制的 ID（`stableResearchColumnId`，`tables.ts`）。同一步骤重跑时列集合变了，报「提取表格的列名、类型或单位已改变；请检查输出并重新配置下游列映射」。

### 自动处理

`processing.mode === 'auto'` 的 AI 步骤先让模型出一份处理计划，再逐步调用确定性服务执行（`executeProcessing`，`processing.ts`）。计划只能用四种操作：`organize`（笔记）、`extract_table`（表格）、`transform_table`（表格）、`chart`（图），最多 100 步、1–20 个输出（`packages/shared/src/research-processing.ts`）。

```ts
// processing.ts 的主流程
fingerprint = sha256(canonical({ 输入结构, instructions, processing 配置 }));
if (!replan && 没有澄清回答 && 上次成功计划.fingerprint === fingerprint)
  plan = validate(上次计划);            // 复用，界面标注沿用
else
  plan = 模型规划(输入摘要);             // 表格给列、总行数和前 5 行，其余给前 4000 字符
for (step of plan.steps) {
  draft = transform_table / chart ? 确定性计算 : AI 单步产出一份;
  publishIntermediate(draft);           // 中间结果也落成固定产物
}
return plan.outputs.map(o => drafts[o.stepId]);
```

- **复用。** 指纹对表格只看列结构，对未知格式看正文哈希；输入值变了但结构相同，复用计划但重新计算并产生新产物（`processingFingerprint`，`processing.ts`）。
- **校验。** 计划会被拒绝的情况：引用不存在的输入键、步骤间有与输出无关的孤立步骤、改动或遗漏了锁定的表格／绘图配置、漏掉要求的产物类型、和已声明的输出槽不一致（`validateProcessingPlan`，`processing.ts`）。校验失败给模型重来一次，两次都不行则步骤失败。
- **澄清。** 模型可以不出计划而反问；列名有多个匹配或不存在时，执行器也会把它转成问题。步骤进入 `waiting`，界面显示问题和「提交回答」。回答带 `baseVersion` 和幂等键：同键不同内容报「回答幂等键已用于不同内容」，版本过期报「澄清问题已更新，请重新查看」。答完在原尝试里从规划阶段继续（`answerStep`，`execution.ts`）。只有成员本人能回答。
- **新输出槽。** 计划新增的输出槽会在成功后写回行动条目，成为下游可连线的稳定输出；行动在此期间被人改过就放弃写回，并发编辑优先（`performStep`，`execution.ts`）。

### 表格计算与绘图

`transform_table` 和 `chart` 是确定性计算，不调模型，结果 `origin` 为 `computation`（`composable.ts`）。两者都要求「此步骤需要恰好一个已固定的表格输入」，且快照必须完整（`totalRows` 等于行数）。

表格处理的顺序固定：筛选 → 排序 → 去重 → 分组聚合（`count`／`sum`／`mean`）。缺失值不会当成 0，单位不做换算；数值列混入文本时排序、筛选、求和都会报错，而不是静默跳过（`transformResearchTable`，`composable.ts`）。只有一对一来自源行的输出行继承单元格来源，聚合行不继承。

绘图支持柱图、折线图、散点图（`ResearchChartSpec`，`packages/shared/src/research-content.ts`）：

| 规则 | 值 | 出处 |
| --- | --- | --- |
| 纵轴列数 | 1–20 | `packages/shared/src/research-content.ts` |
| 最多绘制行数 | 10000 | `composable.ts` |
| SVG 画布 | 960 × 640 | `composable.ts` |
| PNG | 同一 SVG 经离线 Chromium 截图，`deviceScaleFactor` 2，禁用脚本和网络，加载超时 60000 ms | `composable.ts` |
| 缺失值 | `omit`（默认，跳过该行）或 `error` | `packages/shared/src/research-content.ts` |
| 多列单位不同 | 拒绝：「纵轴列单位不同，不能直接绘制在同一坐标轴」 | `composable.ts` |

图表产物同时保存 SVG 和 PNG 两个文件，并记下所用表格产物的 ID（`dataArtifactId`），图永远绑定画它的那一版数据（`outputItem`，`execution.ts`）。

### Notebook 步骤

启动时就检查服务器有没有内核，没有报「服务器未配置 Notebook 内核，无法执行计算」（`checkNotebook`，`execution-runners.ts`）。执行时新建一个名为「运行快照 · 步骤标题」的 Notebook，第一格注入 `research_inputs`（输入与上游产物的 JSON），后面接冻结的代码单元格，在这份副本上跑，成员之后改原 Notebook 不影响这次运行。任一单元格报错或没有输出都算失败；输出超过 200000 字符时报错并指向保留在项目里的运行快照（`notebook`，`execution-runners.ts`）。Notebook 步骤只能声明笔记输出（`checkItemLinks`，`workspace.ts`）。内核的排队与隔离见 [Notebook 内核与隔离](/engineering/notebooks)。

### 人工检查

`human` 步骤进入 `waiting`，只有成员本人能确认，Agent 调用会被拒绝：「只有成员本人可以确认人工检查」（`confirmStep`，`execution.ts`）。确认时必须写说明（1–200000 字符，`packages/shared/src/research-execution.ts`）：

- 没声明输出槽：说明本身成为一份「成员报告」笔记产物。
- 声明了输出槽：成员为每个槽选一个不同的候选条目，只能从本步骤实际绑定的笔记或表格里选；服务端为候选的当前版本再拍一次快照，作为该槽的 `member_report` 产物，说明另存一份。下游只消费这份固定版本。

人工步骤只能确认笔记或表格，声明图表输出会被拒绝：「人工检查首轮仅支持确认笔记或表格」（`checkItemLinks`，`workspace.ts`）。

## 产物：落盘、发布与可见性

### 写入

`saveArtifact` 的步骤（`artifacts.ts`）：

:::steps
1. 用 `requestKey` 查重；已存在且字节哈希相同就直接返回，哈希不同报「产物幂等键已用于不同内容」。
2. 生成 `rart_<ulid>`，以 `wx` 标志写入 `STORAGE_DIR/.research-artifacts/<projectId>/<artifactId>`。这个目录不在项目文件接口能写的范围内，成员没法用普通文件路径覆盖历史产物。
3. 事务里 `FOR UPDATE` 锁住所属条目，取该条目最大版本号加 1，插入元数据。
4. 事务失败就删掉刚写的文件，再查一次是否有并发赢家。
:::

读取时同时比对字节长度和 SHA-256，任一不符报「产物快照校验失败，无法读取」；文件丢失报「固定产物文件不可用」（`readArtifact`，`artifacts.ts`）。下载接口统一加 `X-Content-Type-Options: nosniff` 和 `Content-Security-Policy: default-src 'none'; sandbox`；只有图表的 SVG／PNG 在 `?inline=1` 时内联显示，其余一律作为附件（`workspace-routes.ts`）。

每份产物都写明出处 `origin`，界面标签见 `WorkspaceExecution.tsx`：

| `origin` | 界面 | 产物正文前缀 |
| --- | --- | --- |
| `ai_draft` | AI 草稿 | 来源：AI 草稿（待人工确认） |
| `computation` | 计算产物 | 来源：实际计算输出 |
| `member_report` | 成员记录 | 来源：成员人工检查报告 |

前缀里还带运行 ID、步骤名和第几次尝试（`outputItem`，`execution.ts`）。正文加前缀后超过 200000 字符报「产物超过研究条目可保存的大小」。

### 发布

产物先创建为画布条目、再落盘，但这时还**不算发布**。判定标准只有一条：某次运行里该步骤有一个 `succeeded` 的尝试，并且它的 `outputs` 引用了这个产物 ID（`publishedArtifactCondition`，`artifacts.ts`）。

由此得到几条性质：

- 运行生成的条目用 `rout_` 加 48 位十六进制的幂等键创建；在有已发布产物之前，这类条目不出现在画布列表和研究搜索里（`visibleWorkspaceItemCondition`，`artifacts.ts`；`listWorkspaceItems`、`searchWorkspaceItems`，`workspace.ts`）。
- 失败尝试和自动处理的中间结果不会被下游拿到；下游钉固定版本时也会校验「选择的产物版本不属于指定的上游输出」（`stepInputs`，`execution.ts`）。
- 同一输出槽每次重跑都新建条目和产物，但沿用最近一次已发布产物的画布位置和所在分组；分组已失效就退回画布根级（`previousOutputLayout`，`execution.ts`）。
- 新条目没有指定位置时，自动放进第一个空格：`x = 80 + (slot % 3) × 270`，`y = 80 + ⌊slot / 3⌋ × 240`，与已有卡片横向至少相距 250、纵向 220（`createWorkspaceItem`，`workspace.ts`）。

表格产物会新建一个团队空间的工作簿文档，行列身份稳定，下游按列 ID 绑定。写入时以 `=` 或 `'` 开头的文本加前缀 `'` 保存为字面量，不会被当作公式执行（`literal`，`tables.ts`）。

## 过期检查与重试

`GET …/runs/:runId/staleness` 对每个输入重新物化当前内容，和冻结时的条目版本、内容版本、哈希逐一比较（`runStaleness`、`snapshotIsCurrent`，`execution.ts`、`snapshots.ts`）：

| 状态 | 说明文字 |
| --- | --- |
| `current` | 无变化 |
| `changed` | 材料或原件已更新，产物待复核／上游产物已修改，后续结果待复核 |
| `unavailable` | 读取失败的原因 |

人工确认过的步骤，检查的是成员确认的那份固定版本，而不是候选条目的实时内容。检查只读，不会创建新版本。

重试只针对 `failed`／`interrupted` 的运行，规则（`retryRun`，`execution.ts`）：

- 已成功的步骤保留，只把失败和中断的步骤重新排队。
- 先重新检查模型和内核是否可用。
- 任一冻结输入已不是当前内容，报「输入内容已改变，请新建运行」。重试必须和原运行用同一份输入，否则结果就不可追溯了。

## 可复用流程（recipe）

把一组选中步骤保存成 recipe 时，服务端冻结同样的步骤定义，存为新版本：首次为 v1，之后每次保存加 1；版本发布后不可修改（`publishRecipe`，`recipes.ts`）。实例化时可以用 `bindings` 把原来的输入条目换成别的条目，只允许替换 recipe 实际用到的输入；之后走和普通启动相同的冻结与调度流程，运行记下 `recipeId`／`recipeVersion`（`instantiateRecipe`，`execution.ts`）。recipe 的列表、读取和实例化都在 `execution-routes.ts`。

## 归档与导出

`captureWorkspaceArchive` 在一个 `repeatable read`、只读事务里一次读出条目、关系、recipe、运行、产物和证据，保证各部分属于同一时刻（`workspace-archive.ts`）：

- 产物：所有已发布产物，加上沿 `inputs`、`pngArtifactId`、`reportArtifactId` 递归收集到的中间产物，让多级计算链完整可查。
- 证据：本研究自己的摘录、发现，加上被引用的来源及其全部快照，按引用闭包递归收集，不带上无关研究的证据。
- 表格：对每个当前表格再固定一份数据快照（`purpose: 'workspace_capture'`）；读取期间表格配置变了报「表格内容设置在捕获时发生变化，请重试」。
- 清单：每个对象的 ID、版本、SHA-256，再整体算出 `contentHash`；`schemaVersion` 为 1。卡片位置单独放在 `layout` 字段，不参与内容摘要，所以挪动卡片不改变内容哈希。

导出接口支持 `json`／`markdown`／`csv`，三种都包含这份归档（`exportResearch`，`export.ts`）。CSV 前置 BOM、`\r\n` 换行，跳过前导空白后以 `=`、`+`、`@`、`-` 开头的文本加 `'`，防止被表格软件当作公式（`csvCell`，`export.ts`）；单张表格的 CSV 导出用同样规则，并在表头写出列 ID 和单位（`researchTableCsv`，`tables.ts`）。

## 证据层速览

产物之外，研究空间还复用一套证据对象，都存在 `researchEntities` 表（`service.ts`）：

| 对象 | 关键规则 |
| --- | --- |
| 来源 `source` | 项目级共享，可被多个研究关联；每个研究最多关联 200 个（`linkSource`，`workspace.ts`） |
| 快照 `snapshot` | `complete` 保存完整原件，`external` 只给远程链接，摘录快照只存文字；字节在 `STORAGE_DIR/research-snapshots/<projectId>/<snapshotId>` |
| 摘录 `excerpt` | 只有文字定位、完整快照、且所指段落确实包含引文时才算已核对；PDF 页、表格区域和手工定位一律不核对 |
| 发现 `finding` | AI 不能确认，也不能清除待复核状态 |

上游文件、文档、Notebook、论文发生更新或删除时，事件钩子把对应来源和它派生的发现标为待复核；同一上游对象的事件按顺序处理，旧快照和摘录保持原样（`startResearchSourceHooks`，`hooks.ts`）。个人空间的文档或论文不能直接作为来源，要先转到团队空间：「请先将个人文档或论文转到团队空间，再用于项目科研」（`service.ts`）。

## 常见问题

**点了运行，报「「X」缺少上游产物，请先运行上游或选择固定版本」。** 这一步的输入连着另一个步骤的输出槽，但那个步骤没在本次选中。要么把上游一起选上，要么在输入配置里钉到上游某个已发布的产物版本（`freezeDefinitions`，`recipes.ts`）。

**报「此步骤需要恰好一个已固定的表格输入」。** 表格处理和绘图只接受一个表格：可以是表格条目，也可以是上游输出的表格产物，不能多也不能少（`tableInput`，`execution.ts`）。

**绘图步骤报「服务器未配置 Chromium，无法导出 PNG」。** 图表产物必须同时有 SVG 和 PNG，PNG 用离线 Chromium 渲染。服务器没配 Chromium，绘图步骤就无法完成，请管理员配置（`chartPng`，`composable.ts`）。

**报「基础图表最多绘制 10000 行，请先筛选数据或使用 Notebook」。** 先接一个表格处理步骤做筛选或聚合，或者改用 Notebook 自己画（`composable.ts`）。

**重试报「输入内容已改变，请新建运行」。** 重试必须用原运行冻结的同一份输入。材料改过了，就新建一次运行；旧运行和它的产物仍可查看（`retryRun`，`execution.ts`）。

**重启后运行显示「已中断」，错误是「服务重启，执行结果未确定；请核对副作用后再重试」。** 服务端无法判断重启前步骤做到哪一步，比如 Notebook 可能已经写了文件。确认没有重复副作用后再点「重试」（`interruptUnfinishedRuns`，`execution-store.ts`）。

**AI 表格的单元格来源大多是 `unverified`。** 只有模型给出的引文在来源正文里能精确找到，才会标为 `matched`；来源是表格、图表或无法定位时一律 `unverified`。这是有意的设计：不替模型编造位置（`verifyTableLineage`，`execution.ts`）。

**重跑提取步骤，报「提取表格的列名、类型或单位已改变；请检查输出并重新配置下游列映射」。** 下游按列 ID 绑定，列身份由列名、类型、单位算出。同一步骤配置没改、列集合却变了，说明下游映射可能已失效，需要先检查再继续（`validateAiTableSchema`，`execution.ts`）。

**Agent 想替我确认人工检查。** 不行。确认和回答澄清问题都要求发起者是成员本人，Agent 只能启动、查询、停止和重试（`confirmStep`、`answerStep`，`execution.ts`；`research_workspace` 工具，`apps/server/src/agents/tools/research-workspace.ts`）。

**下载产物报「产物快照校验失败，无法读取」。** 磁盘上的字节和登记的长度或 SHA-256 对不上，说明文件被外部改动或损坏。服务端拒绝返回这份内容，请从备份恢复 `STORAGE_DIR/.research-artifacts/` 下的对应文件（`readArtifact`，`artifacts.ts`）。
