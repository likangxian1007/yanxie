import { z } from 'zod';

/**
 * 研协算力网络（docs/compute.md）：端（Intel AI PC）- 边（私域 GPU / 学校算力）- 云 三层算力。
 * 任意机器上运行 tools/compute-node，用节点令牌主动连主站 /api/v1/compute/ws，上报硬件与负载，
 * 接收推理请求（中继到节点本机的 OpenAI 兼容服务）与白名单任务；调度器按隐私、负载、实测速度选节点，
 * 每次决策记一条日志。服务端开关 COMPUTE_NODES_ENABLED（默认关）。
 */

/** 节点协议版本（hello.protocol） */
export const COMPUTE_PROTOCOL_VERSION = 1;
/** 节点 WebSocket 路径（完整路径，带 /api/v1 前缀） */
export const COMPUTE_WS_PATH = '/api/v1/compute/ws';
/** .env 里的本机模型（LOCAL_LLM_BASE_URL）在节点列表里显示成这个内置节点 */
export const COMPUTE_ENV_LOCAL_ID = 'env-local';
/** 一个科研计算任务最多多少组参数 */
export const SCIENCE_MAX_CASES = 5000;
/** 每片最多带回几个结果文件（out/ 目录，单个 ≤ 1 MB，合计 ≤ 2.5 MB） */
export const SCIENCE_MAX_FILES = 20;

/** 节点所在层：pc = 个人电脑（端），private = 私域算力（学校 / 租用 GPU，边），cloud = 公有云 */
export const ComputeTier = z.enum(['pc', 'private', 'cloud']);
export type ComputeTier = z.infer<typeof ComputeTier>;

export const ComputeServiceKind = z.enum(['llm', 'embedding', 'kernel-gateway']);
export type ComputeServiceKind = z.infer<typeof ComputeServiceKind>;

/** 任务的隐私级别：仅本机（端）/ 私域可（端 + 边）/ 可上云 */
export const ComputePrivacy = z.enum(['local-only', 'private', 'cloud-ok']);
export type ComputePrivacy = z.infer<typeof ComputePrivacy>;

export interface ComputeGpu {
  vendor: string;
  name: string;
  /** 显存 GB；核显共享内存时为 null */
  memoryGb: number | null;
}

export interface ComputeHardware {
  cpu: string;
  cores: number;
  memoryGb: number;
  gpus: ComputeGpu[];
  npu: { name: string } | null;
}

export interface ComputeService {
  kind: ComputeServiceKind;
  model: string | null;
  /** 跑在什么设备上：CPU / GPU / NPU / cuda:0 … */
  device: string | null;
}

export interface ComputeLoad {
  /** 0–100 */
  cpu: number | null;
  /** 内存占用 0–100 */
  memory: number | null;
  gpu: { util: number | null; memUsedGb: number | null }[];
  /** NPU 占用 0–100 */
  npu: number | null;
}

/** 节点本地配置里声明的任务模板（只有这些能跑，参数也只接受声明过的） */
export interface ComputeJobTemplate {
  name: string;
  description?: string;
  params?: { name: string; label?: string; required?: boolean }[];
}

export interface ComputeNode {
  id: string;
  name: string;
  status: 'online' | 'offline';
  tier: ComputeTier;
  /** 内置节点（.env 本机模型），不能删除、没有令牌 */
  builtin: boolean;
  projectId: string | null;
  createdAt: string | null;
  lastSeenAt: string | null;
  agentVersion: string | null;
  os: string | null;
  /** 从未连上过的节点为 null */
  hardware: ComputeHardware | null;
  /** OpenVINO 可见设备，如 ["CPU","GPU","NPU"] */
  devices: string[];
  services: ComputeService[];
  executors: string[];
  labels: string[];
  templates: ComputeJobTemplate[];
  /** 最近一次心跳的负载；离线为 null */
  load: ComputeLoad | null;
  /** 节点上排队 / 正在处理的推理请求数（主站视角） */
  queue: number;
  stats: { requests: number; avgTokPerSec: number | null };
  /** 科研计算（§5）：节点配置的 Python 环境；没有 / 探测失败为 null */
  python?: ComputePython | null;
  /** 节点主人是否允许跑 Agent 写的 Python 脚本（节点配置 allowScripts） */
  allowScripts?: boolean;
  /** 最近一次基准测试（science-benchmark）的结果 */
  benchmark?: ComputeBenchmark | null;
  /** 云节点的小时单价（美元，节点配置或自动开机时写入）；本机为 null */
  pricePerHourUsd?: number | null;
  /** 是否在用电池（null = 不知道 / 台式机） */
  onBattery?: boolean | null;
}

/** 节点的 Python 科学计算环境（hello 里上报） */
export interface ComputePython {
  version: string;
  numpy: string | null;
  scipy: string | null;
  /** numpy 链接的 BLAS / LAPACK：mkl / openblas / accelerate / … */
  blas: string | null;
  /** numpy 用的是 Intel MKL / oneMKL */
  mkl: boolean;
}

/** 固定的 numpy / scipy 基准（矩阵乘、FFT、线性方程组、单线程蒙特卡洛），秒数越小越快 */
export interface ComputeBenchmark {
  at: string;
  /** 相对参考机（=1）的多线程吞吐 */
  score: number;
  /** 相对参考机（=1）的单核速度（蒙特卡洛），调度器按它估算每核耗时 */
  singleScore: number;
  seconds: { matmul: number; fft: number; solve: number; montecarlo: number };
  threads: number;
  numpy: string | null;
  blas: string | null;
}

export interface ComputeNodesResponse {
  nodes: ComputeNode[];
  /** 服务端是否开启了算力节点（COMPUTE_NODES_ENABLED）；关闭时只显示内置节点 */
  enabled: boolean;
}

export const ComputeNodeCreateInput = z.object({
  name: z.string().trim().min(1).max(60),
  projectId: z.string().min(1).nullish(),
  tier: ComputeTier.default('pc'),
});
export type ComputeNodeCreateInput = z.input<typeof ComputeNodeCreateInput>;

export interface ComputeNodeCreated {
  node: ComputeNode;
  /** 节点令牌，只在创建时返回一次（服务端只存 sha256） */
  token: string;
  /** 在节点机器上运行的启动命令（含令牌） */
  installCommand: string;
  /** 分平台的安装命令：Windows PowerShell 与 Linux / macOS bash（含令牌） */
  installCommands: { windows: string; linux: string };
}

export interface ComputeDecisionCandidate {
  nodeId: string;
  name: string;
  /** 评分（越高越好）；被排除时为 null */
  score: number | null;
  /** 被排除的原因（中文） */
  rejected?: string;
}

export interface ComputeDecision {
  id: string;
  at: string;
  /** HybridTask（doc-rewrite / compact / redact …） */
  task: string;
  privacy: ComputePrivacy;
  chosen: { kind: 'node' | 'cloud'; nodeId?: string; nodeName?: string; device?: string };
  /** 中文、可读的决策理由 */
  reason: string;
  candidates: ComputeDecisionCandidate[];
  latencyMs: number | null;
  ok: boolean;
  /** 本该走本地 / 首选节点，但失败或不可用，改走了别的 */
  fallback: boolean;
  /** 科研计算任务的决策（task = 'science-job' / 'science-benchmark'）才有下面几项 */
  jobId?: string;
  /** 预计墙钟耗时（秒） */
  estimateSec?: number | null;
  /** 预计云端费用（美元） */
  estimateCostUsd?: number | null;
  /** 参数网格怎么分：每个节点几组；provision = 需要临时开的云主机套餐 */
  placements?: { nodeId: string | null; nodeName: string; cases: number; provision?: string }[];
}

export const ComputePolicy = z.object({
  /** 「自动」类任务优先用本地 / 自己的节点 */
  preferLocal: z.boolean(),
  /** 本地算力不可用时允许回退云端模型 */
  allowCloudFallback: z.boolean(),
  /** 每天云端模型花费上限（美元，估算）；null = 不限 */
  maxCloudSpendPerDay: z.number().min(0).max(10_000).nullish(),
});
export type ComputePolicyInput = z.input<typeof ComputePolicy>;

export interface ComputePolicyView {
  preferLocal: boolean;
  allowCloudFallback: boolean;
  maxCloudSpendPerDay: number | null;
  /** 今天（服务器本地日期）已估算花在云端模型上的美元，进程内统计 */
  cloudSpentToday: number;
}

export const ComputeJobStatus = z.enum(['queued', 'running', 'succeeded', 'failed', 'cancelled']);
export type ComputeJobStatus = z.infer<typeof ComputeJobStatus>;

export const ComputeJobCreateInput = z.object({
  nodeId: z.string().min(1).nullish(),
  template: z.string().trim().min(1).max(80),
  params: z.record(z.string(), z.union([z.string(), z.number(), z.boolean()])).default({}),
});
export type ComputeJobCreateInput = z.input<typeof ComputeJobCreateInput>;

export interface ComputeJob {
  id: string;
  nodeId: string;
  nodeName: string;
  template: string;
  params: Record<string, string>;
  status: ComputeJobStatus;
  exitCode: number | null;
  error: string | null;
  createdAt: string;
  startedAt: string | null;
  finishedAt: string | null;
}

export interface ComputeJobsResponse {
  jobs: ComputeJob[];
}
export interface ComputeJobResponse {
  job: ComputeJob;
}
/** GET /jobs/:id：任务与最近的日志（最多约 200 行，换行分隔） */
export interface ComputeJobDetail {
  job: ComputeJob;
  log: string;
}
export interface ComputeDecisionsResponse {
  decisions: ComputeDecision[];
}
export interface ComputePolicyResponse {
  policy: ComputePolicyView;
}

// ---------------------------------------------------------------- 节点协议 v1（§4）

const HardwareMsg = z.object({
  cpu: z.string().max(200).default(''),
  cores: z.number().int().min(0).max(4096).default(0),
  memoryGb: z.number().min(0).max(1e6).default(0),
  gpus: z
    .array(
      z.object({
        vendor: z.string().max(80).default(''),
        name: z.string().max(200).default(''),
        memoryGb: z.number().min(0).max(1e5).nullish(),
      }),
    )
    .max(32)
    .default([]),
  npu: z
    .object({ name: z.string().max(200) })
    .nullish()
    .default(null),
});

export const ComputeHelloMsg = z.object({
  type: z.literal('hello'),
  protocol: z.number().int().default(COMPUTE_PROTOCOL_VERSION),
  agentVersion: z.string().max(40).default(''),
  name: z.string().max(60).optional(),
  os: z.string().max(200).default(''),
  hardware: HardwareMsg.default({
    cpu: '',
    cores: 0,
    memoryGb: 0,
    gpus: [],
    npu: null,
  }),
  devices: z.array(z.string().max(40)).max(32).default([]),
  services: z
    .array(
      z.object({
        kind: ComputeServiceKind,
        model: z.string().max(200).nullish(),
        device: z.string().max(40).nullish(),
        // baseUrl 只在节点内部用，主站不接收也不存
      }),
    )
    .max(32)
    .default([]),
  executors: z.array(z.string().max(40)).max(16).default([]),
  labels: z.array(z.string().max(40)).max(32).default([]),
  /** 断线重连时节点上仍在跑的任务 id：主站据此把断线期间挂起的任务接回来 */
  runningJobs: z.array(z.string().max(80)).max(64).default([]),
  templates: z
    .array(
      z.object({
        name: z.string().max(80),
        description: z.string().max(300).optional(),
        params: z
          .array(
            z.union([
              z.string().max(40),
              z.object({
                name: z.string().max(40),
                label: z.string().max(80).optional(),
                required: z.boolean().optional(),
              }),
            ]),
          )
          .max(32)
          .default([]),
      }),
    )
    .max(64)
    .default([]),
  /** 科研计算：节点配置的 Python（numpy / scipy / 是否 MKL） */
  python: z
    .object({
      version: z.string().max(40),
      numpy: z.string().max(40).nullish(),
      scipy: z.string().max(40).nullish(),
      blas: z.string().max(80).nullish(),
      mkl: z.boolean().default(false),
    })
    .nullish(),
  science: z
    .object({
      /** 节点主人允许跑 Agent 写的 Python 脚本（python-script 模板） */
      allowScripts: z.boolean().default(false),
      /** 单个任务最多用几个核 */
      maxCores: z.number().int().min(1).max(4096).nullish(),
      pricePerHourUsd: z.number().min(0).max(1000).nullish(),
      /** 自动开机的云主机：主站下发的实例记录 id */
      cloudInstanceId: z.string().max(80).nullish(),
    })
    .nullish(),
  /** 研协本机助手（桌面客户端，docs/desktop-client.md）：本机主人打开了哪些能力 */
  desktop: z
    .object({
      platform: z.string().max(40).default(''),
      capabilities: z
        .object({
          inference: z.boolean().default(false),
          scripts: z.boolean().default(false),
          computerUse: z.boolean().default(false),
        })
        .default({ inference: false, scripts: false, computerUse: false }),
    })
    .nullish(),
});
export type ComputeHelloMsg = z.infer<typeof ComputeHelloMsg>;

const pct = z.number().min(0).max(100).nullish();

export const ComputeHeartbeatMsg = z.object({
  type: z.literal('heartbeat'),
  load: z
    .object({
      cpu: pct,
      memory: pct,
      gpu: z
        .array(z.object({ util: pct, memUsed: z.number().min(0).nullish() }))
        .max(32)
        .default([]),
      npu: pct,
    })
    .default({ gpu: [] }),
  queue: z.number().int().min(0).default(0),
  running: z.number().int().min(0).default(0),
  /** 是否在用电池；null = 不知道 */
  onBattery: z.boolean().nullish(),
});

export const ComputeInferChunkMsg = z.object({
  type: z.literal('infer.chunk'),
  id: z.string(),
  /** 一条 OpenAI 流式分块（chat.completion.chunk） */
  data: z.unknown(),
});
export const ComputeInferDoneMsg = z.object({
  type: z.literal('infer.done'),
  id: z.string(),
  /** 非流式请求的完整响应（OpenAI 兼容 JSON） */
  response: z.unknown().optional(),
});
export const ComputeInferErrorMsg = z.object({
  type: z.literal('infer.error'),
  id: z.string(),
  message: z.string().max(2000).default(''),
  status: z.number().int().optional(),
});
export const ComputeJobLogMsg = z.object({
  type: z.literal('job.log'),
  jobId: z.string(),
  stream: z.enum(['stdout', 'stderr', 'system']).default('stdout'),
  text: z.string().max(64_000),
});
export const ComputeJobStatusMsg = z.object({
  type: z.literal('job.status'),
  jobId: z.string(),
  status: z.enum(['running', 'succeeded', 'failed', 'cancelled']),
  exitCode: z.number().int().nullish(),
  error: z.string().max(2000).nullish(),
});

/** 科研计算任务的结果（在 job.status succeeded / failed 之前发） */
export const ComputeJobResultMsg = z.object({
  type: z.literal('job.result'),
  jobId: z.string(),
  metrics: z
    .object({
      wallSec: z.number().min(0),
      cpuSec: z.number().min(0).nullish(),
      maxRssMb: z.number().min(0).nullish(),
      cores: z.number().int().min(0).default(1),
    })
    .default({ wallSec: 0, cores: 1 }),
  results: z
    .array(
      z.object({
        index: z.number().int().min(0),
        ok: z.boolean(),
        value: z.unknown().optional(),
        error: z.string().max(4000).nullish(),
        seconds: z.number().min(0).nullish(),
      }),
    )
    .max(SCIENCE_MAX_CASES)
    .default([]),
  /** out/ 目录里的小文件（base64） */
  files: z
    .array(
      z.object({
        name: z.string().max(200),
        size: z.number().int().min(0),
        base64: z.string().max(6_000_000),
      }),
    )
    .max(SCIENCE_MAX_FILES)
    .default([]),
  benchmark: z
    .object({
      score: z.number().min(0),
      singleScore: z.number().min(0),
      seconds: z.object({
        matmul: z.number().min(0),
        fft: z.number().min(0),
        solve: z.number().min(0),
        montecarlo: z.number().min(0),
      }),
      threads: z.number().int().min(0),
      numpy: z.string().max(40).nullish(),
      blas: z.string().max(80).nullish(),
    })
    .nullish(),
});
export type ComputeJobResultMsg = z.infer<typeof ComputeJobResultMsg>;

// ---------------------------------------------------------------- 本机助手：电脑控制（docs/desktop-client.md）

/** 电脑控制的动作（主站 → 本机助手 cu.action.action） */
export const DesktopActionKind = z.enum([
  'observe',
  'screenshot',
  'click',
  'double_click',
  'right_click',
  'move',
  'drag',
  'scroll',
  'type',
  'key',
  'focus_window',
  'open',
]);
export type DesktopActionKind = z.infer<typeof DesktopActionKind>;

/** 本机助手执行完一个电脑控制动作 */
export const DesktopCuResultMsg = z.object({
  type: z.literal('cu.result'),
  id: z.string().max(80),
  ok: z.boolean(),
  /** 动作结果：observe 的窗口 / 元素、screenshot 的图片（base64）等 */
  result: z.unknown().optional(),
  error: z.string().max(2000).nullish(),
  /** 被拒绝的原因类别：本机没开 / 主人拒绝 / 超时没确认 / 发起人不是主人 */
  denied: z.enum(['disabled', 'declined', 'not-owner', 'stopped']).nullish(),
});

const DesktopGrantMsg = z.object({
  sessionId: z.string().max(80),
  label: z.string().max(200),
  requester: z.string().max(80),
  expiresAt: z.string().max(40),
});

/** 本机助手的状态：能力开关与正在生效的授权（变化时立即发，重连后也发一次） */
export const DesktopStateMsg = z.object({
  type: z.literal('desk.state'),
  capabilities: z.object({
    inference: z.boolean(),
    scripts: z.boolean(),
    computerUse: z.boolean(),
  }),
  grants: z.array(DesktopGrantMsg).max(32).default([]),
});

/** 本机助手的一条操作记录（本机也写一份带哈希链的审计日志） */
export const DesktopAuditMsg = z.object({
  type: z.literal('desk.audit'),
  at: z.string().max(40),
  /** 谁：发起会话的标签（课题 / 线程）与发起人 */
  session: z.string().max(200).nullish(),
  requester: z.string().max(80).nullish(),
  /** 做了什么：动作名与一句话摘要（输入的文字只记长度，不记内容） */
  action: z.string().max(40),
  summary: z.string().max(300).default(''),
  ok: z.boolean(),
});
export type DesktopAuditMsg = z.infer<typeof DesktopAuditMsg>;

/** 节点 → 主站 */
export const ComputeNodeMsg = z.discriminatedUnion('type', [
  ComputeHelloMsg,
  ComputeHeartbeatMsg,
  ComputeInferChunkMsg,
  ComputeInferDoneMsg,
  ComputeInferErrorMsg,
  ComputeJobLogMsg,
  ComputeJobStatusMsg,
  ComputeJobResultMsg,
  DesktopCuResultMsg,
  DesktopStateMsg,
  DesktopAuditMsg,
]);
export type ComputeNodeMsg = z.infer<typeof ComputeNodeMsg>;

/** 主站 → 节点 */
export type ComputeServerMsg =
  | { type: 'welcome'; nodeId: string; name: string; heartbeatMs: number }
  | {
      type: 'infer';
      id: string;
      service: 'llm' | 'embedding';
      /** OpenAI 兼容请求体（chat/completions 或 embeddings） */
      body: Record<string, unknown>;
      stream: boolean;
    }
  | { type: 'infer.cancel'; id: string }
  | {
      type: 'job.start';
      jobId: string;
      template: string;
      params: Record<string, string>;
      /** 科研计算模板（python-script / science-benchmark）的任务内容 */
      payload?: SciencePayload;
    }
  | { type: 'job.cancel'; jobId: string }
  /** 回应节点心跳：节点据此发现「连接看似开着、其实不通」（隧道 / NAT 半开）并重连 */
  | { type: 'heartbeat.ack' }
  /**
   * 电脑控制（本机助手）。requester 是发起会话为之工作的成员；本机核对它是不是电脑主人，
   * 再按 session 查本机授权，没有就弹窗请主人确认。
   */
  | {
      type: 'cu.action';
      id: string;
      action: DesktopActionKind;
      args: Record<string, unknown>;
      requester: { userId: string; name: string };
      session: { id: string; label: string };
    }
  /** 网页上「立即收回」：收回某个会话（或全部）的电脑控制授权 */
  | { type: 'cu.revoke'; sessionId?: string };

/** 研协本机助手：网页面板看到的一台电脑 */
export interface DesktopNode {
  nodeId: string;
  name: string;
  status: 'online' | 'offline';
  agentVersion: string | null;
  os: string | null;
  platform: string | null;
  /** 本机主人打开的能力（只能在本机改） */
  capabilities: { inference: boolean; scripts: boolean; computerUse: boolean } | null;
  /** 正在生效的电脑控制授权 */
  grants: { sessionId: string; label: string; requester: string; expiresAt: string }[];
  /** 最近的操作记录（新的在前，进程内，最多 200 条） */
  audit: Omit<DesktopAuditMsg, 'type'>[];
  lastSeenAt: string | null;
}

export interface DesktopNodesResponse {
  nodes: DesktopNode[];
  /** 服务器上可下载的客户端安装包 */
  downloads: { name: string; platform: 'windows' | 'mac'; size: number; url: string }[];
}

/** POST /compute/desktop/pair-codes：客户端首次配对用的一次性配对码 */
export interface DesktopPairCode {
  code: string;
  expiresAt: string;
}

export const DesktopPairInput = z.object({
  code: z.string().trim().min(4).max(20),
  name: z.string().trim().min(1).max(60).optional(),
  platform: z.string().max(40).optional(),
});
export type DesktopPairInput = z.input<typeof DesktopPairInput>;

export interface DesktopPairResult {
  nodeId: string;
  name: string;
  token: string;
  /** 电脑主人（本机据此核对电脑控制的发起人） */
  userId: string;
}

// ---------------------------------------------------------------- 科研计算任务（§5）

/** 运行 Agent 写的 Python 脚本；节点配置 allowScripts: true 才接 */
export const SCIENCE_TEMPLATE_SCRIPT = 'python-script';
/** 固定的 numpy / scipy 基准，任何有 Python + numpy 的节点都能跑 */
export const SCIENCE_TEMPLATE_BENCHMARK = 'science-benchmark';

/** 数据隐私：仅本机（只在主人自己的个人电脑节点上算）/ 可上云 */
export const ComputeDataPrivacy = z.enum(['local-only', 'cloud-ok']);
export type ComputeDataPrivacy = z.infer<typeof ComputeDataPrivacy>;

export const ScienceInputSpec = z
  .object({
    /** 放进工作目录 inputs/ 下的文件名 */
    name: z.string().regex(/^[\w.-]{1,100}$/u, '文件名只能含字母数字与 ._-'),
    privacy: ComputeDataPrivacy.default('cloud-ok'),
    /** 直接给内容（文本，或 encoding=base64 的二进制） */
    content: z.string().max(4_000_000).optional(),
    encoding: z.enum(['utf8', 'base64']).default('utf8'),
    /** 课题文件路径（主站读出来发给节点） */
    projectPath: z.string().max(500).optional(),
    /** 节点本机上的文件（节点配置 dataDirs 之内）；隐含 local-only，内容不经过主站 */
    localPath: z.string().max(500).optional(),
  })
  .refine(
    (i) =>
      [i.content !== undefined, i.projectPath !== undefined, i.localPath !== undefined].filter(
        Boolean,
      ).length === 1,
    { message: 'content / projectPath / localPath 必须且只能给一个' },
  );
export type ScienceInputSpec = z.input<typeof ScienceInputSpec>;

const GridValue = z.union([z.string().max(200), z.number(), z.boolean()]);

export const ScienceJobCreateInput = z.object({
  title: z.string().trim().min(1).max(120).default('科研计算'),
  /** 在哪个课题里（输入 projectPath、结果文件写回都在这个课题） */
  projectId: z.string().min(1).nullish(),
  /**
   * Python 脚本。约定：定义 run(params: dict) -> dict（返回可 JSON 序列化的结果），
   * 每组参数调用一次；没有 run() 时整个脚本跑一遍。输入在 inputs/，要带回的小文件写到 out/。
   */
  script: z.string().min(1).max(200_000),
  /** 参数网格：每个参数一组取值，做笛卡尔积；为空 = 只跑一次 run({}) */
  grid: z
    .record(z.string().regex(/^[A-Za-z_]\w{0,39}$/u), z.array(GridValue).min(1).max(1000))
    .nullish(),
  inputs: z.array(ScienceInputSpec).max(20).default([]),
  /** 规模估计：参考机上的 CPU·小时与内存；不给就按参数组数粗估 */
  estimate: z
    .object({
      cpuHours: z.number().min(0).max(100_000),
      memGb: z.number().min(0).max(4096).default(1),
    })
    .nullish(),
  /** auto = 调度器决定；local = 只在我的个人电脑；cloud = 只在云端 / 私域节点 */
  placement: z.enum(['auto', 'local', 'cloud']).default('auto'),
  nodeId: z.string().min(1).nullish(),
  timeoutSec: z.number().int().min(10).max(86_400).default(3600),
  /** 每个节点最多用几个核；不给 = 节点上限 */
  cores: z.number().int().min(1).max(4096).nullish(),
  maxSlices: z.number().int().min(1).max(32).default(8),
  /**
   * 调度目标：rules = 按规则（小任务留本机…）；fast / balanced / cheap = 多目标规划，
   * 按历史画像预测时间与费用后加权选方案。不给 = 服务器默认（COMPUTE_SCIENCE_OBJECTIVE）。
   */
  objective: z.enum(['rules', 'fast', 'balanced', 'cheap']).nullish(),
});
export type ScienceJobCreateInput = z.input<typeof ScienceJobCreateInput>;

/** 主站发给节点的一片任务 */
export interface SciencePayload {
  script?: string;
  /** 这一片要跑的参数组（index 是全局编号） */
  cases: { index: number; params: Record<string, string | number | boolean> }[];
  inputs: { name: string; base64?: string; localPath?: string }[];
  timeoutSec: number;
  cores: number | null;
  sliceIndex: number;
  sliceCount: number;
}

export interface ScienceMetrics {
  wallSec: number;
  cpuSec: number | null;
  maxRssMb: number | null;
  cores: number;
}

export interface ScienceCaseResult {
  index: number;
  params: Record<string, string | number | boolean>;
  ok: boolean;
  value?: unknown;
  error?: string | null;
  seconds?: number | null;
}

export interface ScienceSlice {
  index: number;
  nodeId: string | null;
  nodeName: string | null;
  /** 节点上的 ComputeJob id */
  jobId: string | null;
  caseStart: number;
  caseEnd: number;
  status: ComputeJobStatus | 'waiting';
  metrics: ScienceMetrics | null;
  error: string | null;
}

export interface ScienceResultFile {
  name: string;
  size: number;
  sliceIndex: number;
  /** 写回课题后的路径 */
  projectPath: string | null;
}

export const ScienceJobStatus = z.enum([
  'queued',
  'provisioning',
  'running',
  'succeeded',
  'failed',
  'cancelled',
]);
export type ScienceJobStatus = z.infer<typeof ScienceJobStatus>;

export interface ScienceJob {
  id: string;
  kind: 'script' | 'benchmark';
  title: string;
  projectId: string | null;
  status: ScienceJobStatus;
  privacy: ComputeDataPrivacy;
  caseCount: number;
  slices: ScienceSlice[];
  decisionId: string | null;
  estimate: { cpuHours: number; memGb: number; wallSec: number | null; costUsd: number | null };
  metrics: { wallSec: number | null; cpuSec: number | null };
  /** 合并后的逐组结果（按 index 排序，最多 SCIENCE_MAX_CASES 组） */
  results: ScienceCaseResult[];
  files: ScienceResultFile[];
  /** 一段可读的结果摘要（Agent 与页面用） */
  summary: string;
  error: string | null;
  createdAt: string;
  startedAt: string | null;
  finishedAt: string | null;
}

export interface ScienceJobsResponse {
  jobs: ScienceJob[];
}
export interface ScienceJobDetail {
  job: ScienceJob;
  /** 各片日志合并（最近约 400 行） */
  log: string;
}

// ---------------------------------------------------------------- 云端按需开机（Vultr）

export interface ComputeCloudInstance {
  id: string;
  provider: 'vultr';
  instanceId: string | null;
  plan: string;
  region: string;
  status: 'creating' | 'booting' | 'ready' | 'destroying' | 'destroyed' | 'failed';
  nodeId: string | null;
  hourlyUsd: number;
  /** 已花费（开机到现在 / 到销毁），美元 */
  costUsd: number;
  reason: string;
  error: string | null;
  createdAt: string;
  readyAt: string | null;
  destroyedAt: string | null;
  /** 成员在「可租规格」手动租的 */
  manual: boolean;
  label: string | null;
  mainIp: string | null;
  vcpus: number | null;
  ramMb: number | null;
  diskGb: number | null;
  power: string | null;
  autoDestroyAt: string | null;
  /** 对应的云主机（终端、存储用）；自动开机的实例没有 */
  hostId: string | null;
}

export interface ComputeCloudStatus {
  /** 配置了 VULTR_API_KEY 且每日预算 > 0 */
  enabled: boolean;
  provider: 'vultr' | null;
  budgetPerDayUsd: number;
  spentTodayUsd: number;
  region: string;
  idleMinutes: number;
  instances: ComputeCloudInstance[];
}

/** GET /compute/gateway/token：浏览器直连本机网关用的配对令牌 */
export interface ComputeGatewayToken {
  nodeId: string;
  token: string;
  expiresAt: string;
}

/** 本机网关默认端口（tools/compute-node 的 gateway.port） */
export const COMPUTE_GATEWAY_PORT = 47831;

// ---------------------------------------------------------------- 云主机与服务器（docs/compute.md §8）

export type ComputeHostKind = 'vultr' | 'ssh';
/** 学校算力 / Slurm 登录节点、自有服务器、租来的云主机 */
export type ComputeHostCategory = 'school' | 'server' | 'cloud';
/** srh-key = 成员的研协密钥；password / private-key = 成员填的（加密存服务端） */
export type ComputeHostAuthType = 'srh-key' | 'password' | 'private-key';

export interface ComputeHostInfo {
  os?: string;
  kernel?: string;
  hostname?: string;
  cpus?: number;
  cpuModel?: string;
  memMb?: number;
  /** 有 Slurm 时的分区（sinfo） */
  slurm?: { partition: string; avail: string; nodes: number; cpus: string; memMb: string }[];
}

export interface ComputeHost {
  id: string;
  kind: ComputeHostKind;
  category: ComputeHostCategory;
  name: string;
  host: string | null;
  port: number;
  username: string;
  authType: ComputeHostAuthType;
  /** 服务端存了密码 / 私钥（内容永远不返回） */
  hasSecret: boolean;
  hostKeySha256: string | null;
  info: ComputeHostInfo | null;
  lastCheckAt: string | null;
  lastCheckOk: boolean | null;
  lastCheckMessage: string | null;
  cloud: ComputeCloudInstance | null;
  createdAt: string;
}

export interface ComputeHostsResponse {
  hosts: ComputeHost[];
}

const hostName = z
  .string()
  .trim()
  .min(1)
  .max(253)
  .regex(/^[A-Za-z0-9.:\-[\]]+$/u, '主机地址只能是域名或 IP');

const hostFields = {
  name: z.string().trim().min(1).max(60),
  category: z.enum(['school', 'server']),
  host: hostName,
  port: z.coerce.number().int().min(1).max(65535),
  username: z
    .string()
    .trim()
    .min(1)
    .max(64)
    .regex(/^[A-Za-z0-9._-]+$/u, '用户名只能包含字母、数字和 . _ -'),
  authType: z.enum(['srh-key', 'password', 'private-key']),
  /** password / private-key 时必填 */
  secret: z.string().max(20_000).optional(),
};

export const ComputeHostCreateInput = z.object({
  ...hostFields,
  category: hostFields.category.default('server'),
  port: hostFields.port.default(22),
  authType: hostFields.authType.default('srh-key'),
});
export type ComputeHostCreateInput = z.input<typeof ComputeHostCreateInput>;

// 不带默认值：PATCH 没传的字段保持原样
export const ComputeHostUpdateInput = z
  .object(hostFields)
  .partial()
  .extend({
    /** 云主机：几小时后自动销毁（0 = 不自动） */
    autoDestroyHours: z.coerce.number().min(0).max(720).optional(),
    /** 主机指纹变了（重装系统）时清掉旧指纹，下次连接重新记录 */
    resetHostKey: z.boolean().optional(),
  });
export type ComputeHostUpdateInput = z.input<typeof ComputeHostUpdateInput>;

export interface ComputeHostCheck {
  ok: boolean;
  message: string;
  latencyMs: number | null;
  host: ComputeHost;
}

/** 一次性读回的运行状态（概览页） */
export interface ComputeHostStats {
  uptimeSec: number | null;
  load: [number, number, number] | null;
  memTotalMb: number | null;
  memUsedMb: number | null;
  disks: { mount: string; fs: string; sizeKb: number; usedKb: number }[];
}

export interface ComputeFileEntry {
  name: string;
  type: 'dir' | 'file' | 'link';
  size: number;
  mtime: string;
}

export interface ComputeFilesResponse {
  path: string;
  entries: ComputeFileEntry[];
}

/** 研协 SSH 公钥（私钥永远不出服务端） */
export interface ComputeSshKey {
  publicKey: string;
  fingerprint: string;
  createdAt: string;
}

// ---------------------------------------------------------------- 可租规格

export type ComputeProviderId = 'vultr' | 'paratera' | 'school';

export interface ComputeProvider {
  id: ComputeProviderId;
  /** available = 可以直接租；disabled = 已接入但服务端没配好；pending = 待接入；ssh = 通过「我的服务器」接 */
  status: 'available' | 'disabled' | 'pending' | 'ssh';
  reason: string | null;
}

export interface ComputePlanOffer {
  id: string;
  provider: 'vultr';
  /** vc2 通用 / vhf 高频 / vhp 高性能 */
  family: 'vc2' | 'vhf' | 'vhp';
  vcpus: number;
  ramMb: number;
  diskGb: number;
  bandwidthGb: number;
  monthlyUsd: number;
  /** 实际计费的小时单价（月价 ÷ 672） */
  hourlyUsd: number;
  locations: string[];
}

export interface ComputeRegion {
  id: string;
  city: string;
  country: string;
  continent: string;
}

export interface ComputeCatalog {
  providers: ComputeProvider[];
  plans: ComputePlanOffer[];
  regions: ComputeRegion[];
  /** 读 Vultr 套餐失败时的原因（列表为空） */
  error: string | null;
  budgetPerDayUsd: number;
  spentTodayUsd: number;
  maxInstances: number;
  activeInstances: number;
  canRent: boolean;
  rentBlockedReason: string | null;
}

export const ComputeRentInput = z.object({
  plan: z.string().min(1).max(60),
  region: z.string().min(1).max(10),
  label: z.string().trim().min(1).max(40),
  /** 几小时后自动销毁（0 = 不自动，最长 72 小时） */
  autoDestroyHours: z.coerce.number().min(0).max(72).default(2),
});
export type ComputeRentInput = z.input<typeof ComputeRentInput>;

export type ComputeInstanceAction = 'reboot' | 'halt' | 'start';
