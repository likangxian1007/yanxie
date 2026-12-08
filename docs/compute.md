# 研协算力网络（算力节点与调度）

> 中文在前，English below.

研协把每一台能算的机器（同学的 Intel AI PC、学校算力登录节点、租来的云 GPU）都变成「算力节点」挂到研协上。节点主动外连主站（只出不进，校园网 / 家庭宽带后面也能接入），上报 CPU / 核显 / NPU / GPU 的硬件与负载；混合 AI 的本地调用由调度器在 `.env` 本机模型与各节点之间挑选，每次决策写一条日志。

- 服务端开关：`COMPUTE_NODES_ENABLED=true`（默认关）。关闭时 `/api/v1/compute/*` 全部 404，混合 AI 与以前完全一样只用 `LOCAL_LLM_BASE_URL`。
- 代码：`apps/server/src/modules/compute/`（注册表、调度器、推理中继、任务、REST、节点 WebSocket），`apps/server/src/agents/llm/hybrid.ts`（混合 AI 经调度器选本地算力），`packages/shared/src/compute.ts`（类型与协议），`tools/compute-node/`（节点程序）。
- 成员自己的电脑推荐装「研协本机助手」（节点程序的桌面模式：一次性配对码绑定、能力开关只在本机改、电脑控制），见 [desktop-client.md](desktop-client.md)。

## 1. REST API（`/api/v1/compute`，需登录）

节点属于创建它的用户；可选 `projectId`（该课题成员发起的调用也能用这个节点）。所有接口在 `COMPUTE_NODES_ENABLED` 关闭时返回 404。

| 方法   | 路径                   | 说明                                                                                                                                                                                                                                  |
| ------ | ---------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| GET    | `/nodes`               | `{ nodes: ComputeNode[], enabled: true }`：我的节点 + 我所在课题共享的节点；配置了 `LOCAL_LLM_BASE_URL` 时第一项是内置节点 `id: "env-local"`（`builtin: true`，不能删除）                                                             |
| POST   | `/nodes`               | `{ name, projectId?, tier?: 'pc'\|'private'\|'cloud' = 'pc' }` → `ComputeNodeCreated { node, token, installCommand, installCommands: { windows, linux } }`。令牌只返回这一次，服务端只存 sha256。`projectId` 需是课题成员（访客除外） |
| DELETE | `/nodes/:id`           | 吊销令牌并立即断开该节点 → `{ ok: true }`。只有创建者能删                                                                                                                                                                             |
| GET    | `/decisions?limit=50`  | `{ decisions: ComputeDecision[] }`，新的在前，`limit` ≤ 500。进程内环形缓冲（最多 500 条，重启清零）；只返回本人发起的调用和系统调用（不属于任何人）的决策                                                                            |
| GET    | `/policy`              | `{ policy: ComputePolicyView }`                                                                                                                                                                                                       |
| PUT    | `/policy`              | `{ preferLocal: boolean, allowCloudFallback: boolean, maxCloudSpendPerDay?: number \| null }` → `{ policy }`。按用户持久化（表 `compute_policies`）                                                                                   |
| GET    | `/jobs`                | `{ jobs: ComputeJob[] }`（本人的任务，新的在前，最多 100 条，进程内）                                                                                                                                                                 |
| POST   | `/jobs`                | `{ nodeId?, template, params: Record<string, string\|number\|boolean> }` → `{ job }`。只接受节点 hello 里声明过的模板与参数；不传 `nodeId` 时选一个在线且有该模板的节点。节点离线 409，模板 / 参数不在白名单 422                      |
| GET    | `/jobs/:id`            | `{ job, log: string }`，`log` 为最近约 200 行（换行分隔）                                                                                                                                                                             |
| POST   | `/jobs/:id/cancel`     | → `{ job }`。已结束的任务原样返回                                                                                                                                                                                                     |
| —      | 科研计算 / 云端 / 网关 | `/science-jobs`、`/nodes/:id/benchmark`、`/cloud`、`/enroll`、`/gateway/token`，见 §5–§6                                                                                                                                              |
| GET    | `/ws`（WebSocket）     | 节点连接，见 §2。头 `Authorization: Bearer <节点令牌>`                                                                                                                                                                                |

### 类型（`@srh/shared`）

```ts
ComputeNode {
  id; name; status: 'online'|'offline'; tier: 'pc'|'private'|'cloud'; builtin: boolean;
  projectId: string|null; createdAt: string|null; lastSeenAt: string|null;
  agentVersion: string|null; os: string|null;
  hardware: { cpu; cores; memoryGb; gpus: [{ vendor; name; memoryGb: number|null }]; npu: { name }|null } | null; // 从未连接过为 null
  devices: string[];            // OpenVINO 可见设备 ["CPU","GPU","NPU"]
  services: [{ kind: 'llm'|'embedding'|'kernel-gateway'; model: string|null; device: string|null }];
  executors: string[]; labels: string[];
  templates: [{ name; description?; params?: [{ name; label?; required? }] }];
  load: { cpu: number|null; memory: number|null; gpu: [{ util: number|null; memUsedGb: number|null }]; npu: number|null } | null; // 离线为 null
  queue: number;                // 主站正在发给它的推理请求数
  stats: { requests: number; avgTokPerSec: number|null };
}
ComputeDecision {
  id; at; task;                 // HybridTask（doc-rewrite / doc-translate / doc-summary / doc-generate / compact / report / redact / pdf-translate）或 'embedding'
  privacy: 'local-only'|'private'|'cloud-ok';
  chosen: { kind: 'node'|'cloud'; nodeId?; nodeName?; device? };   // 内置本机模型 nodeId = "env-local"
  reason: string;               // 中文理由
  candidates: [{ nodeId; name; score: number|null; rejected?: string }];
  latencyMs: number|null; ok: boolean; fallback: boolean;
}
ComputePolicyView { preferLocal; allowCloudFallback; maxCloudSpendPerDay: number|null; cloudSpentToday: number } // 美元（估算）
ComputeJob { id; nodeId; nodeName; template; params: Record<string,string>;
  status: 'queued'|'running'|'succeeded'|'failed'|'cancelled'; exitCode: number|null; error: string|null;
  createdAt; startedAt: string|null; finishedAt: string|null }
```

## 2. 节点协议 v1

连接 `GET /api/v1/compute/ws`，头 `Authorization: Bearer <节点令牌>`（无效 / 已吊销令牌在握手阶段 401；同一节点再次连接会顶掉旧连接）。每条消息是一个 JSON 对象，`type` 区分。

节点 → 主站：

- `hello` `{ protocol: 1, agentVersion, name?, os, hardware, devices, services: [{ kind, model?, device? }], executors, labels, templates: [{ name, description?, params }] }`：连上后先发；服务的 `baseUrl` 只留在节点本地，不发给主站。
- `heartbeat`（每 5 秒）`{ load: { cpu, memory, gpu: [{ util, memUsed }], npu }, queue, running }`，百分比 0–100、显存 GB，未知填 null。
- `infer.chunk` `{ id, data }`：`data` 是一条 OpenAI 流式分块（`chat.completion.chunk`）。
- `infer.done` `{ id, response? }`：结束；非流式请求带完整响应 JSON。
- `infer.error` `{ id, message, status? }`。
- `job.log` `{ jobId, stream: 'stdout'|'stderr'|'system', text }`，`job.status` `{ jobId, status: 'running'|'succeeded'|'failed'|'cancelled', exitCode?, error? }`。

主站 → 节点：

- `welcome` `{ nodeId, name, heartbeatMs }`：收到 hello 后回复。
- `infer` `{ id, service: 'llm'|'embedding', body, stream }`：`body` 为 OpenAI 兼容请求（`chat/completions` 或 `embeddings`），节点转发到本机声明的服务；`infer.cancel` `{ id }` 调用方中途取消。
- `job.start` `{ jobId, template, params }` / `job.cancel` `{ jobId }`。

安全：节点只把推理请求转发给自己配置里声明的服务；任务只能跑节点本地配置里声明的模板，参数必须是模板声明过的名字且值只允许安全字符（不经过 shell）；主站也会先按 hello 里的模板白名单拒绝。令牌按用户 / 课题归属，可随时吊销。

## 3. 调度器

每次混合 AI 调用（文档内嵌 AI、上下文压缩、脱敏实体识别、整篇 PDF 翻译）先由调度器决定：

1. 任务规则（`HYBRID_ROUTES`，默认改写 / 翻译 / 摘要 / 压缩 auto，汇报 / 生成 cloud）与用户策略：`preferLocal: false` 时 auto 任务直接走云端；规则为 cloud 的任务直接走云端。
2. 隐私级别：请求方选「仅本地」= `local-only`（只用 `pc` 层：.env 本机模型与个人电脑节点）；脱敏实体识别看的是原文，也只用 `local-only`；其余 = `cloud-ok`。`private` 层（学校 / 租用 GPU）只在 `private`、`cloud-ok` 下可用，公有云节点只在 `cloud-ok` 下可用。
3. 候选：.env 本机模型（`env-local`）+ 我的 / 本课题共享的在线节点。排除：离线、没有所需服务（llm / embedding）、隐私层级不允许、刚失败在冷却中（10 秒）、排队已满（≥ 4）。
4. 评分（越高越好）：预计速度 = 实测 tok/s（没有实测时按设备估：GPU 20、NPU 12、CPU 6）÷ (1 + 排队数) × (1 − GPU/CPU 占用 / 200)；`pc` 层在 `preferLocal` 时 ×1.2。按分数从高到低依次尝试（最多 3 个）。
5. 回退链：首选失败 → 下一个候选 → 云端模型；`local-only`、规则为 local、或策略 `allowCloudFallback: false`、或今日云端花费已达 `maxCloudSpendPerDay` 时不回退云端，直接报错。已经输出了一部分的流式调用不再重试。
6. 每次调用写一条 `ComputeDecision`：选了谁、为什么、所有候选的分数或排除原因、耗时、是否成功、是否回退。

仅 `pdf-translate`（外部 pdf2zh 服务需要一个可直连的 OpenAI 地址）目前只在 `env-local` 与云端之间选择，节点不参与；决策照样记录。

嵌入：`embedLocal(config, texts, { owner })`（`agents/llm/hybrid.ts`）按同样的规则在声明了 `embedding` 服务的节点之间选择（例如跑在 Intel NPU 上的 OpenVINO 嵌入模型），决策 `task = 'embedding'`；没有可用节点返回 `null`，不回退云端。目前还没有业务调用方接入。

决策 `reason` 的几种写法（服务端中文，英文见 `apps/web/src/i18n/en/server.json`）：`选中「X」：评分最高（N）`、`「X」调用失败，改用「Y」`、`本地算力调用失败，回退云端`、`「X」调用失败，按隐私或策略不回退云端`、`没有配置本地算力，直接走云端`、`规则为云端任务，直接走云端`、`策略设为不优先本地，直接走云端`、`没有可用的本地算力，回退云端`、`输入过长，交给云端`、`今日云端预算已用完，不回退云端`。

## 4. 节点程序 `tools/compute-node`

零构建的 Node.js（≥ 22，自带 WebSocket）程序，没有依赖。

```bash
# 1) 在研协「算力」页添加节点，复制安装命令；或手动：
node tools/compute-node/index.mjs --server https://研协地址 --token <节点令牌>
# 2) 带本机服务与任务模板（推荐）：
node tools/compute-node/index.mjs --config tools/compute-node/config.json
```

`config.json`（示例见 `tools/compute-node/config.example.json`）：

```json
{
  "server": "http://127.0.0.1:8787",
  "token": "cnt_…",
  "name": "我的 Ultra 笔记本",
  "labels": ["intel", "core-ultra"],
  "services": [
    { "kind": "llm", "baseUrl": "http://127.0.0.1:8000/v3", "model": "qwen3-4b", "device": "GPU" },
    {
      "kind": "embedding",
      "baseUrl": "http://127.0.0.1:8001/v3",
      "model": "bge-small-zh",
      "device": "NPU"
    }
  ],
  "jobs": {
    "ov-benchmark": {
      "description": "OpenVINO benchmark_app 测某个 IR 模型在指定设备上的时延",
      "command": ["benchmark_app", "-m", "{model}", "-d", "{device}", "-t", "{seconds}"],
      "params": { "model": "path", "device": ["CPU", "GPU", "NPU"], "seconds": "int" }
    }
  }
}
```

- 命令行参数覆盖配置文件：`--server`、`--token`、`--name`、`--llm <baseUrl>,<model>,<device>`、`--embedding <baseUrl>,<model>,<device>`、`--once`（打印 hello 后退出，用于自检）。也可用环境变量 `SRH_SERVER`、`SRH_NODE_TOKEN`。
- 硬件探测：Windows 用 PowerShell CIM（CPU / 内存 / 显卡）与 `Get-PnpDevice`（NPU，如 Intel(R) AI Boost），有 `nvidia-smi` 时读 NVIDIA 显卡；Linux 读 `/proc`、`lspci`、`nvidia-smi`。OpenVINO 设备用 `python -c "import openvino as ov; print(ov.Core().available_devices)"`，没装就跳过。
- 负载：每 5 秒上报 CPU（`os.cpus()` 差值）、内存；Windows 读 `\GPU Engine(*)\Utilization Percentage` 性能计数器按适配器汇总（Win11 上 NPU 是单独的适配器），`nvidia-smi` 读 NVIDIA 占用与显存；读不到就是 null。
- 断线按 1 s → 2 s → … → 30 s 退避重连；令牌被吊销（401 / 关闭码 4401）就退出。
- 任务参数类型：`"int"`、`"number"`、`"path"`（不含 `..` 的相对 / 绝对路径）、`"string"`（字母数字与 `._-:/@`）、或可选值数组；命令以参数数组直接启动（不经过 shell）。
- 安装脚本：`tools/compute-node/install.ps1`（Windows）、`tools/compute-node/install.sh`（Linux / macOS）检查 Node 版本并打印启动命令。

## 5. 科研计算任务（CPU：仿真、参数扫描、批处理、实验脚本）

算力网络的计算部分面向**科研计算**，不跑 LLM 推理。端侧（Core Ultra）和云端（Xeon）都是 Intel CPU，配 oneMKL 的 numpy / scipy，所以同一个脚本、同一套基准在两边都能跑。原则是「数据不动，代码动」：标记为仅本机的数据只在成员自己的电脑上算。

代码：`apps/server/src/modules/compute/science.ts`（网格展开、切片、合并、放置决策、摘要，纯函数）、`science-jobs.ts`（任务生命周期）、`provisioner.ts`（§6），节点侧 `tools/compute-node/index.mjs` 的 `runScience`。

### 5.1 任务

```ts
POST /compute/science-jobs  // ScienceJobCreateInput
{
  title?: string,
  projectId?: string,                 // 课题：输入可引用课题文件，结果文件写回 compute/<任务 id>/
  script: string,                     // Python；定义 run(params) -> dict 时每组参数调一次
  grid?: { [param]: (string|number|boolean)[] },   // 笛卡尔积，≤ 5000 组；为空 = 一次 run({})
  inputs?: [{ name, privacy: 'local-only'|'cloud-ok', content? | projectPath? | localPath?, encoding? }],
  estimate?: { cpuHours, memGb },     // 参考机 CPU·小时；不给按每组 18 秒粗估
  placement?: 'auto'|'local'|'cloud', nodeId?, timeoutSec = 3600, cores?, maxSlices = 8
}
→ 201 { job: ScienceJob }（调度失败 409，消息就是理由；输入不合法 422）
```

- 输入：`content` 直接给内容；`projectPath` 由主站读出课题文件发给节点（合计 ≤ 8 MB）；`localPath` 是节点本机上的文件（必须在节点配置 `dataDirs` 之内），内容不经过主站，隐含 `local-only`。任意一个输入是 `local-only`，整个任务就是 `local-only`。
- 节点工作目录：每片任务一个独立临时目录（`workRoot`，默认系统临时目录 `srh-compute-jobs/job-*`），里面 `job.py`、`inputs/`、`out/`，结束即删除（`keepWorkDirs: true` 保留）。子进程环境去掉 `SRH_*` 与名字含 TOKEN / SECRET / PASSWORD / API_KEY 的变量，`shell: false` 直接启动 Python。
- 运行器：有 `run(params)` 时按核数开进程池并行（每个进程 BLAS 线程设为 1），只有一组时 BLAS 用满分配的核；没有 `run()` 时整个脚本跑一遍，`out/result.json` 作为结果。超时（`timeoutSec`）杀进程树；`cores` / 节点 `maxCores` 限制核数（线程数环境变量 + CPU 亲和性）。stdout / stderr 流式回传。
- 结果：逐组 `{ index, ok, value | error, seconds }`，`out/` 下的小文件（单个 ≤ 1 MB、每片 ≤ 20 个、合计 ≤ 2.5 MB；整条结果超过 4.5 MB 时先丢文件再截断较长的结果值）base64 带回；指标 `wallSec`、`cpuSec`、`maxRssMb`、`cores`。多片时按全局 `index` 合并、文件名加 `sliceN/` 前缀。
- 断线：节点断线不杀科研计算进程。主站把该节点上的片挂起（不判失败），节点重连时 hello 带 `runningJobs`，列出的接回继续；科研片的 `job.result` 与终态在节点上保留 3 分钟，重连收到 `welcome` 后再发一遍（主站对重复终态幂等；hello 没列出的片再等 30 秒补发）。主站回每个心跳一条 `heartbeat.ack`；节点收到过 ack 后 20 秒（`SRH_SERVER_SILENT_MS`）没收到主站任何消息，就当连接半开（隧道 / NAT 断了但 TCP 没关）主动重连。挂起超过 3 分钟才判失败；吊销令牌、销毁云主机立即失败。
- 其他接口：`GET /science-jobs`（本人的，最多 100 条）、`GET /science-jobs/:id` → `{ job, log }`（各片日志合并，约 400 行）、`POST /science-jobs/:id/cancel`、`GET /science-jobs/:id/files/<name>`（下载结果文件）。任务在内存里，重启清零（结果文件已写回课题的除外）。
- 模板白名单不变：内置模板 `science-benchmark`（有 numpy 就声明）与 `python-script`（节点主人在配置里写 `allowScripts: true` 才声明）。主站只把片发给 hello 里声明了对应模板的节点；节点收到未开启的模板直接拒绝；`POST /jobs` 不接受这两个内置模板（422）。

### 5.2 调度（每次决策写进 `/decisions`，`task: 'science-job'`）

1. 硬约束：自己的、在线、有 Python + numpy、（脚本任务）开了 `allowScripts`、内存够（≤ 节点内存 90%）。
2. `local-only`（或 `placement: 'local'`）：只能去自己的个人电脑（`tier: 'pc'`）节点；没有就拒绝，**不会**上云。
3. 小任务留在本机：本机预计 ≤ 10 分钟（在用电池或 CPU > 70% 时 ≤ 2 分钟）且 `preferLocal`，不花钱。
4. 大任务 / 可并行：按吞吐（基准单核分 × 可用核数）把参数网格切成连续区间分给在线的云端 / 私域节点（最多 `maxSlices` 片），预计费用不超过今日预算才这么做。
5. 没有在线云节点：§6 开启时按报价临时开一台（含开机时间算费用），预算不够或没开启就仍在本机算。

- 估时：`cpuHours × 3600 ÷ (单核分 × min(核数, 组数))`；单核分来自基准测试，没测过时本机按 1、云端按 0.8；本机按 `1 − CPU 负载` 折算可用核。决策记录 `reason`、`estimateSec`、`estimateCostUsd`、`placements`（每个节点分几组）。

**多目标规划（`objective: 'fast' | 'balanced' | 'cheap'`，`multiobj.ts`）**：上面 3–5 是按顺序命中的规则（`objective: 'rules'`，默认值由 `COMPUTE_SCIENCE_OBJECTIVE` 决定，缺省 `rules`）。多目标规划先列出所有可行方案（本机、已有云/私域节点 1…k 台切片、本机 + 节点、临时开机、本机 + 临时开机，最后一种找两边同时结束的切分点），对每个方案预测墙钟 T 与费用 C，选

`J = w_T · T / T_最快方案 + w_C · C / 一台云主机一小时的价格`

最小的方案（偏快 0.8/0.2、均衡 0.5/0.5、省钱 0.2/0.8），超预算的方案直接剔除；已在跑 2 个任务的节点不参与（节点程序会拒第 3 个）。决策理由里写出所选方案和次优方案的 T、C、J。指定节点 / 仅本机时只有一种选择，仍走规则。

**节点性能画像（`ScienceProfiles`）**：每片真实跑完后记录 ① 同一脚本（按脚本 sha1）每组参数的参考机 CPU 秒（= CPU 秒 × 单核分 ÷ 组数，EWMA）；② 每台节点 / 每种临时开机套餐（`plan:<名字>`）的实测单核分与并行效率（CPU 秒 ÷ (核数 × 墙钟)）。多目标规划优先用画像估规模和速度，其次才用声明的 `cpuHours` 或每组 18 秒粗估。画像只在内存里，主站重启清零。不做能耗与结果质量两个目标：没有功耗测量，同一脚本在不同节点上结果相同。

**回放仿真**：`apps/server/scripts/compute-sim.ts` 用真实节点实测参数（本机 Ultra 9 386H、Vultr vc2-4c-8gb 的基准分、开机 123 秒、11-28 复测 32 组伊辛的单组耗时、价格）在同一串任务上比较本地优先、云端优先、轮询、现有规则与多目标；运行 `pnpm --filter @srh/server exec tsx scripts/compute-sim.ts` 可复现。

### 5.3 基准测试

`POST /compute/nodes/:id/benchmark` → 201 `{ job }`。固定负载：2048² 矩阵乘 ×3、2²² 点复数 FFT ×5、2000² 线性方程组 ×3（全部线程），单线程蒙特卡洛 2×10⁷ 点估 π。分数 = 参考秒数 ÷ 实测（参考机 = 1）：`score` 为前三项的几何平均（多线程吞吐），`singleScore` 为蒙特卡洛（单核）。结果存进节点信息（`ComputeNode.benchmark`，跨重连保留），调度器用它估速，「算力」页用它做本机 vs 云端对比。节点 hello 还上报 `python: { version, numpy, scipy, blas, mkl }`，`mkl` 取自 numpy 的构建配置（`np.show_config(mode="dicts")` 里的 BLAS 名含 mkl）。

### 5.4 Agent 工具

`submit_compute_job`（线程 / 个人 agent；`COMPUTE_NODES_ENABLED` 开启时出现）：`{ title, script, grid?, inputs?[{ name, privacy, content? | project_path? | local_path? }], cpu_hours?, mem_gb?, placement?, timeout_sec?, wait_seconds = 90 }`。跑在**发起成员**自己的节点上；最多等 `wait_seconds`，算完直接返回摘要与逐组结果（> 40 组只给前 40 组）；没算完就返回任务 id 与调度理由，算完后在线程里贴一条系统消息（摘要：成功 / 失败数、耗时、每个数值字段的最小 / 最大 / 平均与对应参数组、首个错误、结果文件路径）并唤醒该会话（`compute-job-done`）。`get_compute_job { job_id, log_lines? }` 查状态、结果与日志。

### 5.5 本机网关

节点配置 `gateway.enabled: true`（或 `--gateway`）时，在 `127.0.0.1:47831`（`gateway.port`）开一个 HTTP 服务，网页直连本机算力，原文不经过服务器：

| 方法 | 路径                       | 说明                                                                                           |
| ---- | -------------------------- | ---------------------------------------------------------------------------------------------- |
| GET  | `/health`                  | 不需令牌：节点 id、硬件、OpenVINO 设备、Python、本机服务、是否有转写、负载                     |
| POST | `/v1/chat/completions`     | 转发到节点配置的本机 `llm` 服务（流式原样透传），没给 `model` 时补上                           |
| POST | `/v1/embeddings`           | 转发到本机 `embedding` 服务                                                                    |
| POST | `/v1/audio/transcriptions` | 配了 `gateway.whisperUrl`（OVMS `/v3/audio/transcriptions`，whisper-large-v3-turbo）时原样转发 |
| POST | `/jobs`                    | 只在本机跑的科研任务 `{ script, grid?, inputs?, timeoutSec?, cores? }` → 202 `{ job: { id } }` |
| GET  | `/jobs/:id`                | `{ job: { status, log, result, error } }`                                                      |

- 只监听 127.0.0.1；`Host` 不是 127.0.0.1 / localhost 时 421（防 DNS rebinding）。
- CORS：`Origin` 必须在 `gateway.origins` 白名单里，否则 403 且不回 CORS 头；预检带 `Access-Control-Request-Private-Network: true` 时回 `Access-Control-Allow-Private-Network: true`。
- 鉴权：除 `/health` 外都要 `Authorization: Bearer gwt.<nodeId>.<userId>.<过期毫秒>.<签名>`。网页用 `GET /compute/gateway/token?nodeId=`（只签给自己的 `pc` 节点，12 小时）取得；签名密钥 = HMAC(节点令牌的 sha256, "srh-gateway-v1")，主站存着哈希、节点有原令牌，双方各自推出，不需要额外传输。
- 网页：`apps/web/src/lib/local-gateway.ts` 探测网关（缓存 1 分钟）；文档 AI 打开「仅本地」时先 `POST P/docs/:docId/ai/prompt` 只取提示词，再经网关流式调用本机模型，状态行显示「本地模型（本机直连）」；网关不在或调用前失败就回退原来的服务器路径。组会录音转写见下。

**组会录音转写**（组会汇报详情页 →「录音转写」，`apps/web/src/features/reports/`）：录音文件由浏览器直接 `POST /v1/audio/transcriptions` 给本机网关（multipart：`file`、`model`、`language=zh`），网关转发 OVMS Whisper（`start-whisper.ps1`，默认 NPU、端口 8002）。录音不经过研协服务器，也**不回退云端**（原始录音属于本机数据）：网关不在或没配 `gateway.whisperUrl` 时界面显示「本机转写服务未启动」。完成后显示芯片（来自 `/health.transcriptionDevice`，即节点配置 `gateway.whisperDevice`）、录音时长、转写用时和实时率（RTF = 用时 / 时长）；可选用本机模型经网关整理成纪要（讨论要点 / 结论与决定 / 待办），确认后作为「组会录音转写」一节追加到汇报正文末尾，走正文同一套乐观并发保存。

## 6. 云端按需开机（Vultr）

默认关闭。同时配置 `VULTR_API_KEY` 与 `COMPUTE_CLOUD_BUDGET_USD_PER_DAY > 0` 才开启；其他配置：`COMPUTE_CLOUD_REGION`（默认 `nrt`）、`COMPUTE_CLOUD_OS_ID`（默认 2284 Ubuntu 24.04）、`COMPUTE_CLOUD_IDLE_MINUTES`（默认 10）、`COMPUTE_CLOUD_MAX_INSTANCES`（默认 2）、`COMPUTE_CLOUD_TAG`（默认 `srh-compute`）、`VULTR_API_PROXY`（Vultr 请求走的 HTTP 代理；API 密钥开了 IP 白名单而本机出口会变时，用它把开机与销毁固定到同一出口）。`COMPUTE_SERVER_URL` 必须是云主机能从公网访问到的主站地址（cloud-init 用它下载节点程序、注册、连 WebSocket）。

- Vultr 请求重试（2 秒、5 秒）：`401 Unauthorized IP` 与 429 任何方法都重试；网络错误与 5xx 只对 GET / DELETE 重试，`POST /instances` 不重试（免得重复开机）。

- 套餐：从 `GET /v2/plans` 里只取 Intel 型（`vc2-*`、`vhf-*`、`vhp-*-intel`），选该机房里核数、内存（+512 MB）装得下的最便宜的（至多 8 核）。
- 开机：`POST /v2/instances`，`label: srh-<记录 id>`、`tags: [COMPUTE_CLOUD_TAG]`；cloud-init 装 python3-numpy / scipy 与 Node 22，从 `GET /compute/node.mjs` 下载节点程序，以 systemd 服务用一次性注册码（`POST /compute/enroll { code }` → `{ nodeId, token }`，2 小时有效、用过作废）换节点令牌后接入（`tier: 'cloud'`、`allowScripts: true`、带单价）。API 密钥不进 user-data。
- 销毁：任务做完且节点空闲立即销毁；否则每分钟检查——空闲超过 N 分钟、开机 20 分钟未就绪、节点掉线 5 分钟、今日预算用完都销毁。销毁前先 `GET /v2/instances/:id` 核对标签与 label 前缀，不符就拒绝；**只碰自己创建的、带标签的实例**。销毁后吊销该节点令牌。
- 费用：表 `compute_cloud_instances` 记录套餐、单价、开机 / 就绪 / 销毁时间；费用 = 开始的小时数（不足 1 小时按 1 小时）× 小时单价（月价 ÷ 672，与 Vultr 账单一致；`/plans` 的 hourly_cost 是月价 ÷ 730，偏低），计入今日花费（与预算比较）。`GET /compute/cloud` → `ComputeCloudStatus`（开关、预算、今日花费、实例列表），`POST /compute/cloud/instances/:id/destroy` 手动销毁。
- 测试只用假 Vultr API（`apps/server/test/compute-science.test.ts`）。真机端到端：`tools/compute-node/e2e-vultr.mjs`（主站需公网可达，例如临时 Cloudflare quick tunnel 设为 `COMPUTE_SERVER_URL`）。
- 真机测试记录（2026-11-25，nrt，vc2-4c-8gb）：调用 `POST /instances` 到云节点接入约 2 分钟（cloud-init 装 numpy / scipy / Node 22）；开机 / 接入 / 派片 / 自动销毁都通，期间暴露并修复了出口 IP 白名单（`VULTR_API_PROXY`）、隧道半开（`heartbeat.ack`）、断线即判失败（重连宽限）、费用低估（整小时计费）四个问题。基准：云端 4 vCPU 多线程分 1.22、单核分 0.39（Ubuntu 自带 numpy 1.26 + 通用 BLAS，不是 oneMKL）；本机 Core Ultra 9 限 4 核 1.1 / 1.0。

### 节点配置（科研计算相关）

```jsonc
{
  "python": "C:/Users/me/miniforge3/python.exe", // 优先选带 numpy / scipy（最好 oneMKL）的环境
  "allowScripts": false, // true 才接 Agent 写的脚本（python-script）
  "maxCores": 6,
  "dataDirs": ["D:/research-data"], // localPath 输入只能在这些目录里
  "workRoot": null, // 任务临时目录的上级，默认系统临时目录
  "pricePerHourUsd": null, // 自己的云节点可填单价，调度器估费用
  "gateway": {
    "enabled": true,
    "port": 47831,
    "origins": ["https://srh.example.com"],
    "whisperUrl": null, // 例：http://127.0.0.1:8002/v3/audio/transcriptions
    "whisperModel": null, // OVMS 里的模型名，例：whisper
    "whisperDevice": null, // 只用于界面显示：NPU / GPU / CPU
  },
}
```

命令行：`--python <路径>`、`--allow-scripts`、`--max-cores <n>`、`--gateway`、`--gateway-port <n>`、`--price <美元/小时>`、`--enroll <注册码>`（或 `SRH_ENROLL`，令牌存进 `--state` 状态文件）。

## 7. 算力页（网页）与数据表

- 入口：侧栏「算力」（`apps/web/src/features/compute/`），页面在前台时每 3 秒轮询。功能关闭（接口 404 或 `enabled: false`）时只显示怎么开启。
- 内容自上而下：概览（在线节点、可调度设备、今日调度、本地完成占比）→ 端 / 边 / 云三层拓扑与节点卡片（硬件芯片、负载、服务、基准分数，在线且有 Python 的节点可「跑基准测试」→ `POST /nodes/:id/benchmark`）→ 调度决策日志（可展开候选与排除原因）+ 策略 → 科研计算任务（`GET /science-jobs`，状态、参数组数、切片节点、预估费用，可取消）+「本机 vs 云端」基准对比（各取基准分最高的 `pc` 节点与非 `pc` 节点，比较多线程 / 单核分与四项耗时）+ 云端按需开机（`GET /cloud`：开关、今日花费 / 预算、云主机列表，可手动销毁）→ 模板任务（`/jobs`）。
- 数据表：`compute_nodes`、`compute_policies`（迁移 `0035_compute_nodes`）、`compute_cloud_instances`（迁移 `0036_compute_cloud_instances`）。决策日志、模板任务与科研计算任务都在进程内，重启清零。

---

# Thinkloft compute network (nodes and scheduling)

Every machine that can compute (a student's Intel AI PC, a university cluster login node, a rented cloud GPU) can be attached to Thinkloft as a **compute node**. The node dials out to the main site (outbound only, works behind NAT / campus firewalls), reports CPU / iGPU / NPU / GPU hardware and load, and the scheduler picks where each hybrid-AI local call runs — the `.env` local model or one of your nodes — logging every decision.

- Server flag: `COMPUTE_NODES_ENABLED=true` (default off). When off, every `/api/v1/compute/*` route returns 404 and hybrid AI behaves exactly as before (only `LOCAL_LLM_BASE_URL`).
- REST API (`/api/v1/compute`, session auth): `GET/POST /nodes`, `DELETE /nodes/:id`, `GET /decisions?limit=`, `GET/PUT /policy`, `GET/POST /jobs`, `GET /jobs/:id`, `POST /jobs/:id/cancel`, WebSocket `GET /ws` for nodes. Shapes as in §1 above (types in `packages/shared/src/compute.ts`).
- Node protocol v1: `hello` / `heartbeat` (5 s) / `infer.chunk` / `infer.done` / `infer.error` / `job.log` / `job.status` from the node; `welcome` / `infer` / `infer.cancel` / `job.start` / `job.cancel` from the server. Bearer node token; only the sha256 is stored; revocable.
- Scheduler: hard constraints (online, has the service, privacy tier, cooldown, queue) then score = measured tok/s (or a device estimate) ÷ (1 + queue) × (1 − load/200), ×1.2 for `pc` tier when `preferLocal`. Tries up to 3 candidates in order, then the cloud model unless privacy is local-only, the route is `local`, `allowCloudFallback` is false, or today's cloud spend reached `maxCloudSpendPerDay`.
- Node program: `node tools/compute-node/index.mjs --server <url> --token <token>` or `--config config.json` (see `config.example.json`). Zero dependencies, Node ≥ 22. Jobs run only templates declared in the node's local config, with typed, whitelisted parameters and no shell.
- Desktop client: on members' own computers, the node's desktop mode (“研协本机助手”, Thinkloft Desktop Assistant) pairs with a one-time code, keeps capability switches local-only and adds owner-only computer control; see [desktop-client.md](desktop-client.md).

## Science computing (CPU), on-demand cloud, local gateway

- **Science jobs** (§5, CPU work like simulations, parameter sweeps, batch processing and experiment scripts; not LLM inference). `POST /compute/science-jobs { script, grid?, inputs?[{ name, privacy: 'local-only'|'cloud-ok', content|projectPath|localPath }], estimate?: { cpuHours, memGb }, placement?, timeoutSec?, cores? }`. The script defines `run(params) -> dict`, which is called once per grid point.
  - Each slice runs in an isolated temp work dir with the configured Python. It enforces a timeout and a core limit, streams stdout/stderr, and returns per-case results, small `out/` files and metrics (wall time, CPU time, max RSS).
  - Grids are split by node throughput and the results are merged by global index.
  - Endpoints: `GET /science-jobs`, `GET /science-jobs/:id` (with log), `POST /science-jobs/:id/cancel`, `GET /science-jobs/:id/files/*`.
  - The built-in templates are `science-benchmark` and `python-script`. A node declares `python-script` only when its owner sets `allowScripts: true`.
- **Scheduling.** Local-only data never leaves the owner's PC node. Small jobs (≤ 10 min locally, or ≤ 2 min on battery or when busy) stay on the PC. Large jobs are sliced across online cloud/private nodes, or run on an on-demand instance when the budget allows. Every decision is logged with its reason, estimated time, estimated cost and the per-node split.
- **Benchmark.** `POST /compute/nodes/:id/benchmark` runs a fixed numpy/scipy workload: matmul, FFT, linear solve and a single-thread Monte Carlo. The result is stored on the node and drives the speed estimates. The node's hello reports `python.mkl`, read from numpy's build config.
- **Agent tools.** `submit_compute_job` waits up to `wait_seconds`. If the job finishes later, the summary is posted to the thread and the session is woken. `get_compute_job` returns the job details.
- **Vultr** (§6). Off unless both `VULTR_API_KEY` and `COMPUTE_CLOUD_BUDGET_USD_PER_DAY` are set.
  - Picks the cheapest Intel plan that fits (vc2 / vhf / vhp-intel).
  - cloud-init installs the node, which enrolls with a one-time code.
  - The instance is destroyed when its job is done or after idle timeout, boot timeout, node loss or budget exhaustion. Cost is recorded as duration × hourly price.
  - Only instances carrying the configured tag are touched; the tag is verified before every delete.
- **Local gateway** (§5.5). `127.0.0.1:47831` exposes `/health`, `/v1/chat/completions`, `/v1/embeddings`, `/v1/audio/transcriptions` (OVMS whisper) and `/jobs`. Meeting reports have a **Transcribe recording** action: the browser posts the audio straight to the gateway (OVMS Whisper, NPU by default), the audio never reaches the server and there is no cloud fallback; the UI shows the chip, duration, elapsed time and real-time factor, can turn the transcript into minutes with the local model, and appends it to the report.
  - CORS is allow-listed with Private Network Access headers. The `Host` header is checked.
  - Auth uses an HMAC pairing token from `GET /compute/gateway/token`.
  - The web doc AI "Local only" mode calls the gateway directly and falls back to the server path.
- **Compute page** (§7, `apps/web/src/features/compute/`, sidebar "Compute"). Overview, PC / edge / cloud topology with node cards (hardware, load, services, benchmark score and a "Run benchmark" action), the decision log and policy, science jobs (`GET /science-jobs`), a local-vs-cloud benchmark comparison, on-demand cloud status (`GET /cloud`: budget, spend today, instances) and template jobs. Polls every 3 s while visible.
- **Tables.** `compute_nodes` and `compute_policies` (migration `0035_compute_nodes`), `compute_cloud_instances` (migration `0036_compute_cloud_instances`). Decisions and jobs are in-process and reset on restart.
