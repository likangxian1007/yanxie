import { createHash } from 'node:crypto';
import { z } from 'zod';
import { and, eq } from 'drizzle-orm';
import { ApiError, ComputeDataPrivacy, type ScienceJob } from '@srh/shared';
import { projectMembers } from '../../db/schema';
import { SshError } from '../../modules/compute/hosts';
import { computeFor, type ComputeHub } from '../../modules/compute/service';
import {
  ProvisionNeedsConfirmation,
  publicScience,
  type ScienceRec,
} from '../../modules/compute/science-jobs';
import { SYSTEM_ACTOR } from '../../modules/projects/service';
import { createDecision, getDecisionRow } from '../../modules/threads/service';
import { createMessage } from '../../modules/timeline/service';
import { enqueueWake } from '../runtime/wake';
import {
  ALL_ROLES,
  defineTool,
  ToolError,
  WORKER_ROLES,
  type ToolContext,
  type ToolDef,
} from './types';

/**
 * 成员自己的算力（docs/compute.md §5、§8）。
 *
 * - list_my_compute：只读。发起成员本人的云主机（租用中）、我的服务器、我的电脑（算力节点），
 *   状态与负载、最近的算力任务。只看这一个成员自己的，其他成员的主机看不到。
 * - submit_compute_job / get_compute_job：经调度器在成员的节点上跑科研计算、读回结果与日志。
 *   需要临时租云主机（花钱）时不直接开机：发一张确认卡，成员点了「租用并运行」才提交。
 * - run_host_command：在成员的服务器 / 云主机上跑一条命令。每条命令先发确认卡，
 *   只有主机主人亲手点了「运行」才执行，执行一次即作废。
 *
 * 租用、销毁、开关机等其余花钱或破坏性的操作不暴露给 agent，只能成员在「云主机与算力」页面上点。
 * 整组工具跟着 COMPUTE_NODES_ENABLED 走：关闭时不注册。
 */

const MAX_RESULTS_TO_MODEL = 40;
const STATS_HOSTS_MAX = 6;
const OUTPUT_TO_MODEL = 8000;
/** 确认卡有效期：过期要重新发卡 */
const CONFIRM_TTL_MS = 24 * 3600_000;

const enabled = (ctx: ToolContext['ctx']) => ctx.config.COMPUTE_NODES_ENABLED;

function forModel(j: ScienceJob) {
  return {
    job_id: j.id,
    status: j.status,
    privacy: j.privacy,
    cases: j.caseCount,
    estimate: j.estimate,
    metrics: j.metrics,
    slices: j.slices.map((s) => ({
      node: s.nodeName,
      cases: s.caseEnd - s.caseStart,
      status: s.status,
      wall_sec: s.metrics?.wallSec ?? null,
      error: s.error,
    })),
    summary: j.summary || null,
    error: j.error,
    results:
      j.results.length > MAX_RESULTS_TO_MODEL
        ? {
            first: j.results.slice(0, MAX_RESULTS_TO_MODEL),
            omitted: j.results.length - MAX_RESULTS_TO_MODEL,
          }
        : j.results,
    files: j.files.map((f) => f.projectPath ?? f.name),
  };
}

function hubOf(tc: ToolContext): ComputeHub {
  const hub = computeFor(tc.ctx.config);
  if (!hub?.science) throw new ToolError('服务器没有开启算力网络（COMPUTE_NODES_ENABLED）');
  return hub;
}

/**
 * 这次调用替谁看算力：本轮发起请求的成员；线程 / 个人会话里没有成员消息唤醒时（卡片回答、
 * 任务完成）退回到会话为之工作的成员。协调者没有成员发起时不替任何人看。
 * 还要确认此人仍是本课题成员。
 */
export async function memberOf(tc: ToolContext): Promise<string> {
  const userId =
    tc.requesterUserId ??
    (tc.session.role !== 'coordinator' ? (tc.session.workingForUserId ?? null) : null);
  if (!userId) throw new ToolError('这次调用没有发起成员；算力只能看、用发起请求的那位成员自己的');
  const [m] = await tc.ctx.db.db
    .select({ userId: projectMembers.userId })
    .from(projectMembers)
    .where(and(eq(projectMembers.projectId, tc.project.id), eq(projectMembers.userId, userId)));
  if (!m) throw new ToolError('发起成员已经不在这个课题里');
  return userId;
}

// ---------------------------------------------------------------- 确认卡

type DistributiveOmit<T, K extends PropertyKey> = T extends unknown ? Omit<T, K> : never;

type Pending =
  | {
      kind: 'command';
      ownerUserId: string;
      sessionId: string;
      projectId: string;
      hostId: string;
      digest: string;
      expiresAt: number;
    }
  | {
      kind: 'provision';
      ownerUserId: string;
      sessionId: string;
      projectId: string;
      digest: string;
      expiresAt: number;
    };

/** 确认卡 id → 卡片发出时的参数摘要（进程内；服务重启后要重新发卡） */
const pending = new Map<string, Pending>();

/** 测试用 */
export function resetComputeConfirmations() {
  pending.clear();
}

function digestOf(x: unknown): string {
  return createHash('sha256').update(JSON.stringify(x)).digest('hex');
}

const APPROVE = 0;

async function askConfirmation(
  tc: ToolContext,
  entry: DistributiveOmit<Pending, 'sessionId' | 'projectId' | 'expiresAt'>,
  card: {
    question: string;
    context: string;
    approve: string;
    approveConsequence: string;
    reason?: string;
  },
) {
  if (!tc.thread)
    throw new ToolError(
      '这一步要成员在确认卡上点确认，协调者没有自己的线程发不了卡：用 start_thread 交给线程去做',
    );
  const d = await createDecision(tc.ctx, {
    projectId: tc.project.id,
    threadId: tc.thread.id,
    actor: tc.actor,
    question: card.question,
    context: card.context.slice(0, 1200),
    options: [
      { label: card.approve, consequence: card.approveConsequence },
      { label: '不要', consequence: '什么都不做' },
    ],
    recommended: APPROVE,
    reason: card.reason?.slice(0, 200),
    notifyUserId: entry.ownerUserId,
  });
  pending.set(d.id, {
    ...entry,
    sessionId: tc.session.id,
    projectId: tc.project.id,
    expiresAt: Date.now() + CONFIRM_TTL_MS,
  } as Pending);
  tc.visible.add('ask_decision');
  return d;
}

/**
 * 核对确认卡：同一会话发的、参数没变、没过期、主机主人本人（不是 agent）点了确认。
 * 通过后立刻作废（一张卡只放行一次）。
 */
async function consumeConfirmation(
  tc: ToolContext,
  decisionId: string,
  want: { kind: Pending['kind']; digest: string; hostId?: string },
): Promise<Pending> {
  const p = pending.get(decisionId);
  if (
    !p ||
    p.kind !== want.kind ||
    p.sessionId !== tc.session.id ||
    p.projectId !== tc.project.id ||
    (p.kind === 'command' && p.hostId !== want.hostId)
  )
    throw new ToolError(
      '找不到这张确认卡（用过一次、或服务重启过）；去掉 confirm_decision_id 再调一次会重新发卡',
    );
  if (p.digest !== want.digest)
    throw new ToolError('参数和确认卡上的不一样；成员确认的是卡上那一份，改了就要重新发卡');
  if (Date.now() > p.expiresAt) {
    pending.delete(decisionId);
    throw new ToolError('确认卡已过期，重新发卡');
  }
  const row = await getDecisionRow(tc.ctx, tc.project.id, decisionId);
  if (!row) throw new ToolError('确认卡不存在');
  if (row.state === 'open')
    throw new ToolError('成员还没在确认卡上点选；等成员回答（会唤醒你），不要自己替成员确认');
  const by = row.chosenBy;
  if (row.state !== 'answered' || row.chosen !== APPROVE) {
    pending.delete(decisionId);
    throw new ToolError('成员没有同意（选了「不要」或撤回了卡片），不能执行');
  }
  if (!by || by.kind !== 'user' || by.id !== p.ownerUserId)
    throw new ToolError('只有主机的主人亲手点确认才算数；用文字回答的请他直接点卡片');
  pending.delete(decisionId);
  return p;
}

// ---------------------------------------------------------------- 主机与节点

async function hostOf(hub: ComputeHub, userId: string, hostId: string) {
  if (!hub.hosts) throw new ToolError('服务器没有开启云主机与服务器');
  try {
    return await hub.hosts.own(userId, hostId);
  } catch (err) {
    if (err instanceof ApiError)
      throw new ToolError('主机不存在，或不是这位成员的（用 list_my_compute 查）');
    throw err;
  }
}

const sshMessage = (err: unknown) =>
  err instanceof SshError || err instanceof ApiError
    ? err.message
    : String((err as Error)?.message ?? err);

const clip = (s: string, n = OUTPUT_TO_MODEL) =>
  s.length > n ? `${s.slice(0, n)}\n…（还有 ${s.length - n} 字符没显示）` : s;

export const computeTools: ToolDef[] = [
  defineTool({
    name: 'list_my_compute',
    description:
      '查看发起请求的成员本人的算力：租用中的云主机、「我的服务器」（学校登录节点、自有服务器，SSH 接入）、「我的电脑」（装了研协算力节点的本机），' +
      '以及在线状态、CPU/内存负载、最近的算力任务。只能看这一位成员自己的，看不到其他成员的。' +
      'with_stats=true 时会用 SSH 实时读服务器 / 云主机的负载、内存和磁盘（只读，最多 6 台，慢几秒）。' +
      '成员问「你能看到我的云主机 / 服务器吗」「我的机器忙不忙」时用它。租用、销毁、开关机只能成员自己在「云主机与算力」页面操作，你不能做。',
    roles: ALL_ROLES,
    enabled,
    schema: z.object({
      with_stats: z.boolean().default(false).describe('实时读服务器与云主机的负载（SSH，只读）'),
    }),
    async run(tc, args) {
      const hub = hubOf(tc);
      const userId = await memberOf(tc);
      const hosts = hub.hosts ? await hub.hosts.list(userId) : [];
      const stats = new Map<string, unknown>();
      if (args.with_stats && hub.hosts) {
        await tc.setActivity('读取主机负载');
        const targets = hosts.filter((h) => h.host).slice(0, STATS_HOSTS_MAX);
        await Promise.all(
          targets.map(async (h) => {
            try {
              const s = await hub.hosts!.stats(userId, h.id);
              stats.set(h.id, {
                load_1_5_15: s.load,
                mem_used_mb: s.memUsedMb,
                mem_total_mb: s.memTotalMb,
                uptime_sec: s.uptimeSec,
                disks: s.disks.map((d) => ({
                  mount: d.mount,
                  used_pct: d.sizeKb ? Math.round((d.usedKb / d.sizeKb) * 100) : null,
                  size_gb: Math.round(d.sizeKb / 1024 / 1024),
                })),
              });
            } catch (err) {
              stats.set(h.id, { error: sshMessage(err) });
            }
          }),
        );
      }
      const nodes = (await hub.listRows(userId)).filter((r) => r.userId === userId);
      const jobs = [...hub.science!.jobs.values()]
        .filter((j) => j.userId === userId)
        .slice(-10)
        .reverse();
      return {
        member_user_id: userId,
        cloud_hosts: hosts
          .filter((h) => h.category === 'cloud')
          .map((h) => ({
            host_id: h.id,
            name: h.name,
            plan: h.cloud?.plan ?? null,
            region: h.cloud?.region ?? null,
            status: h.cloud?.status ?? null,
            power: h.cloud?.power ?? null,
            ip: h.host,
            vcpus: h.cloud?.vcpus ?? null,
            ram_mb: h.cloud?.ramMb ?? null,
            hourly_usd: h.cloud?.hourlyUsd ?? null,
            cost_so_far_usd: h.cloud?.costUsd ?? null,
            auto_destroy_at: h.cloud?.autoDestroyAt ?? null,
            ...(stats.has(h.id) ? { live: stats.get(h.id) } : {}),
          })),
        servers: hosts
          .filter((h) => h.category !== 'cloud')
          .map((h) => ({
            host_id: h.id,
            name: h.name,
            kind: h.category === 'school' ? '学校算力' : '自有服务器',
            address: `${h.username}@${h.host}:${h.port}`,
            cpus: h.info?.cpus ?? null,
            cpu_model: h.info?.cpuModel ?? null,
            mem_mb: h.info?.memMb ?? null,
            slurm_partitions: h.info?.slurm?.map((p) => p.partition) ?? [],
            last_check: h.lastCheckAt
              ? { at: h.lastCheckAt, ok: h.lastCheckOk, message: h.lastCheckMessage }
              : null,
            ...(stats.has(h.id) ? { live: stats.get(h.id) } : {}),
          })),
        pcs: nodes.map((r) => {
          const v = hub.view(r);
          return {
            node_id: v.id,
            name: v.name,
            status: v.status,
            cpu: v.hardware?.cpu ?? null,
            cores: v.hardware?.cores ?? null,
            memory_gb: v.hardware?.memoryGb ?? null,
            npu: v.hardware?.npu?.name ?? null,
            load_pct: v.load ? { cpu: v.load.cpu, memory: v.load.memory, npu: v.load.npu } : null,
            on_battery: v.onBattery,
            runs_scripts: v.allowScripts,
            queue: v.queue,
            last_seen_at: v.lastSeenAt,
          };
        }),
        recent_jobs: jobs.map((j) => ({
          job_id: j.id,
          title: j.title,
          status: j.status,
          cases: j.caseCount,
          created_at: j.createdAt,
        })),
        note: '科研计算用 submit_compute_job；在某台服务器上跑命令用 run_host_command（要成员点确认）。租用 / 销毁只能成员自己在页面上操作。',
      };
    },
  }),

  defineTool({
    name: 'submit_compute_job',
    description:
      '把一段 Python 科研计算（数值仿真、参数扫描、批量数据处理、实验脚本）交给算力网络，在发起成员自己的节点上执行：' +
      '调度器按规模与数据隐私决定在成员的本机 Intel 电脑上算，还是切片分给云端 CPU 节点，并记录理由、预计耗时与费用。' +
      '如果要临时租一台云主机（会花钱），不会直接开机：会在线程里发一张确认卡，返回 needs_confirmation 和 decision_id；' +
      '成员点了「租用并运行」后你会被唤醒，再用完全相同的参数加 confirm_decision_id 调一次才会提交。成员选「不要」就改成 placement=local 或停下。' +
      '脚本约定：在顶层定义 run(params: dict) -> dict（返回可 JSON 序列化的数字 / 字符串），参数网格的每一组调用一次；' +
      '没有网格时可以不定义 run，整段脚本跑一遍并把结果写到 out/result.json。输入文件在 inputs/ 下，要带回的小文件（图、CSV，单个 ≤1 MB）写到 out/。' +
      '可用 numpy / scipy；不要联网、不要读写工作目录以外的文件。成员说数据不能出本机时，把输入标成 local-only（或给 local_path）。' +
      '最多等 wait_seconds 秒；没算完就返回任务 id，算完会在线程里贴摘要并唤醒你，也可以用 get_compute_job 查。',
    roles: ALL_ROLES,
    enabled,
    schema: z.object({
      title: z.string().min(1).max(120).describe('一句话说明这次计算做什么'),
      script: z.string().min(1).max(200_000).describe('Python 脚本（定义 run(params) 或直接执行）'),
      grid: z
        .record(
          z.string(),
          z
            .array(z.union([z.string(), z.number(), z.boolean()]))
            .min(1)
            .max(1000),
        )
        .optional()
        .describe('参数网格，如 {"T": [1,2,3], "seed": [0,1]}，做笛卡尔积，最多 5000 组'),
      inputs: z
        .array(
          z.object({
            name: z.string().describe('放进 inputs/ 的文件名'),
            privacy: ComputeDataPrivacy.default('cloud-ok'),
            content: z.string().optional().describe('文件内容（文本）'),
            project_path: z.string().optional().describe('课题文件路径'),
            local_path: z
              .string()
              .optional()
              .describe('成员电脑上的文件路径（仅本机，内容不经过服务器）'),
          }),
        )
        .max(20)
        .default([]),
      cpu_hours: z.number().min(0).max(100_000).optional().describe('估计总量：参考机 CPU·小时'),
      mem_gb: z.number().min(0).max(4096).optional().describe('单个进程大约要多少内存（GB）'),
      placement: z.enum(['auto', 'local', 'cloud']).default('auto'),
      timeout_sec: z.number().int().min(10).max(86_400).default(3600),
      wait_seconds: z.number().int().min(0).max(600).default(90),
      confirm_decision_id: z
        .string()
        .optional()
        .describe('成员已在租用确认卡上点了「租用并运行」时，传那张卡的 decision_id'),
    }),
    async run(tc, args) {
      const hub = hubOf(tc);
      const science = hub.science!;
      // 卡片回答后的唤醒没有成员消息：放行的是卡片主人，不是当前请求人
      const confirmId = args.confirm_decision_id;
      // 确认卡核对的是「算什么、在哪算」；等待时长不算
      const digest = digestOf({
        project: tc.project.id,
        title: args.title,
        script: args.script,
        grid: args.grid ?? null,
        inputs: args.inputs,
        cpu_hours: args.cpu_hours ?? null,
        mem_gb: args.mem_gb ?? null,
        placement: args.placement,
        timeout_sec: args.timeout_sec,
      });
      let userId: string;
      if (confirmId) {
        const p = await consumeConfirmation(tc, confirmId, { kind: 'provision', digest });
        userId = p.ownerUserId;
      } else userId = await memberOf(tc);
      await tc.setActivity(`提交算力任务：${args.title}`);
      // 工具等待期间结束的任务直接把结果返回给模型，不再在线程里重复贴
      const state = { waiting: true };
      const onDone = async (j: ScienceRec) => {
        if (state.waiting) return;
        const text = `算力任务「${j.title}」${j.status === 'succeeded' ? '已完成' : j.status === 'cancelled' ? '已取消' : '失败'}（${j.id}）\n${j.summary}`;
        if (tc.thread)
          await createMessage(tc.ctx, {
            projectId: tc.project.id,
            threadId: tc.thread.id,
            author: SYSTEM_ACTOR,
            body: text,
            meta: { computeJob: { id: j.id, status: j.status } },
          });
        await enqueueWake(tc.ctx, tc.session, 'compute-job-done', {
          type: 'system-note',
          text: `${text}\n用 get_compute_job 看逐组结果，再向成员说明结论。`,
        });
      };
      let rec: ScienceRec;
      try {
        rec = await science.create(
          {
            title: args.title,
            projectId: tc.project.id,
            script: args.script,
            grid: args.grid ?? null,
            inputs: args.inputs.map((i) => ({
              name: i.name,
              privacy: i.local_path ? 'local-only' : i.privacy,
              ...(i.local_path !== undefined
                ? { localPath: i.local_path }
                : i.project_path !== undefined
                  ? { projectPath: i.project_path }
                  : { content: i.content ?? '' }),
            })),
            estimate:
              args.cpu_hours !== undefined
                ? { cpuHours: args.cpu_hours, memGb: args.mem_gb ?? 1 }
                : null,
            placement: args.placement,
            timeoutSec: args.timeout_sec,
          },
          {
            userId,
            actor: tc.actor,
            projectId: tc.project.id,
            onDone,
            // 花钱的开机只有成员点过确认卡才放行
            allowProvision: Boolean(confirmId),
          },
        );
      } catch (err) {
        if (err instanceof ProvisionNeedsConfirmation) {
          const p = err.provision;
          const mins = p.estimateSec ? Math.max(1, Math.round(p.estimateSec / 60)) : null;
          const d = await askConfirmation(
            tc,
            { kind: 'provision', ownerUserId: userId, digest },
            {
              question: `租一台云主机来跑「${args.title}」？`,
              context:
                `套餐 ${p.plan}（${p.vcpus} 核 ${p.ramGb} GB），$${p.hourlyUsd}/小时` +
                `${p.estimateCostUsd !== null ? `，预计约 $${p.estimateCostUsd}` : ''}` +
                `${mins ? `，约 ${mins} 分钟` : ''}。算完自动销毁。\n调度理由：${p.reason}`,
              approve: '租用并运行',
              approveConsequence: `按上面的套餐开机计算，费用从你的云算力预算里扣`,
            },
          );
          return {
            needs_confirmation: true,
            decision_id: d.id,
            provision: p,
            note: '已发租用确认卡，什么都还没开。告诉成员要租什么、大约多少钱；成员点「租用并运行」后会唤醒你，再用相同参数加 confirm_decision_id 调一次。不想花钱可以改 placement=local 重交。',
          };
        }
        if (err instanceof ApiError) throw new ToolError(`算力任务没有提交：${err.message}`);
        throw err;
      }
      const decision = hub.decisions.find((d) => d.id === rec.decisionId);
      const finished =
        args.wait_seconds > 0 ? await science.waitFor(rec.id, args.wait_seconds * 1000) : false;
      state.waiting = false;
      const view = forModel(publicScience(rec));
      return {
        ...view,
        decision: decision?.reason ?? null,
        note: finished
          ? '已算完：根据 summary / results 向成员说明结论'
          : '还在算：算完会贴摘要并唤醒你；先告诉成员已提交、在哪算、预计多久',
      };
    },
  }),

  defineTool({
    name: 'get_compute_job',
    description:
      '查看 submit_compute_job 提交的算力任务：状态、各片进度、合并后的逐组结果、摘要与最近日志。只能看发起成员自己的任务。',
    roles: ALL_ROLES,
    enabled,
    schema: z.object({
      job_id: z.string().min(1),
      log_lines: z.number().int().min(0).max(200).default(30),
    }),
    async run(tc, args) {
      const science = hubOf(tc).science!;
      const userId = await memberOf(tc);
      const job = science.jobs.get(args.job_id);
      if (!job || job.userId !== userId)
        throw new ToolError('算力任务不存在（服务重启后任务记录会清空）');
      const log = args.log_lines
        ? science.logOf(job).split('\n').slice(-args.log_lines).join('\n')
        : '';
      return { ...forModel(publicScience(job)), log };
    },
  }),

  defineTool({
    name: 'run_host_command',
    description:
      '在发起成员自己的一台服务器或云主机（list_my_compute 里的 host_id）上用 SSH 执行一条 shell 命令，返回退出码和输出。' +
      '每条命令都要成员确认：第一次调用（不传 confirm_decision_id）只在线程里发一张确认卡，把命令原样给成员看，返回 decision_id，不执行；' +
      '成员亲手点了「运行」后你会被唤醒，再用完全相同的 host_id 和 command 加 confirm_decision_id 调一次才执行，一张卡只放行一次。' +
      '成员选「不要」就别再提同一条命令。只读查看（nvidia-smi、squeue、ls、df）也要走确认。' +
      '单条命令最长 20 秒，适合查看状态、提交 Slurm 作业（sbatch）、启动后台任务（nohup … &）；要长时间算的东西用 submit_compute_job。不要用它租用或销毁机器。',
    roles: WORKER_ROLES,
    enabled,
    schema: z.object({
      host_id: z.string().min(1).describe('list_my_compute 返回的 host_id'),
      command: z
        .string()
        .min(1)
        .max(4000)
        .describe('要执行的 shell 命令（成员会在卡片上看到原文）'),
      reason: z.string().max(200).optional().describe('为什么要跑这条命令，一句话'),
      confirm_decision_id: z
        .string()
        .optional()
        .describe('成员已在确认卡上点了「运行」时，传那张卡的 decision_id'),
    }),
    async run(tc, args) {
      const hub = hubOf(tc);
      const digest = digestOf({ host: args.host_id, command: args.command });
      if (!args.confirm_decision_id) {
        const userId = await memberOf(tc);
        const row = await hostOf(hub, userId, args.host_id);
        const d = await askConfirmation(
          tc,
          { kind: 'command', ownerUserId: userId, hostId: row.id, digest },
          {
            question: `在「${row.name}」上运行这条命令？`,
            context: `主机：${row.name}（${row.username}@${row.host ?? '还没有 IP'}）\n命令：\n${args.command}`,
            approve: '运行',
            approveConsequence: '研协用你的身份 SSH 到这台机器执行一次上面的命令',
            ...(args.reason ? { reason: args.reason } : {}),
          },
        );
        return {
          needs_confirmation: true,
          decision_id: d.id,
          note: '已发确认卡，命令还没有执行。等成员点「运行」（会唤醒你）后，用相同的 host_id、command 加 confirm_decision_id 再调一次。',
        };
      }
      const p = await consumeConfirmation(tc, args.confirm_decision_id, {
        kind: 'command',
        digest,
        hostId: args.host_id,
      });
      const row = await hostOf(hub, p.ownerUserId, args.host_id);
      await tc.setActivity(`在 ${row.name} 上运行命令`);
      const t0 = Date.now();
      try {
        const r = await hub.hosts!.with(row, (c) => hub.hosts!.exec(c, args.command));
        return {
          host: row.name,
          exit_code: r.code,
          stdout: clip(r.out),
          stderr: clip(r.err, 4000),
          duration_ms: Date.now() - t0,
        };
      } catch (err) {
        throw new ToolError(`命令没有跑成：${sshMessage(err)}`);
      }
    },
  }),
];
