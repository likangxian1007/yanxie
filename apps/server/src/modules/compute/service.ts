import { createHash, randomBytes } from 'node:crypto';
import { and, eq, inArray, isNull, or } from 'drizzle-orm';
import OpenAI from 'openai';
import type { WebSocket } from 'ws';
import {
  COMPUTE_ENV_LOCAL_ID,
  type ComputeDecision,
  type ComputeJob,
  type ComputeLoad,
  type ComputeNode,
  type ComputePolicyView,
  type ComputeJobResultMsg,
  type ComputeServerMsg,
  type ComputeTier,
} from '@srh/shared';
import type { AppConfig } from '../../config';
import type { AppContext } from '../../context';
import {
  computeNodes,
  computePolicies,
  projectMembers,
  type ComputeNodeInfo,
} from '../../db/schema';
import { estimateCostMicros } from '../billing/pricing';
import type { VultrProvisioner } from './provisioner';
import type { HostManager } from './hosts';
import { DesktopManager } from './desktop';
import { relayFetch, type InferHandler } from './relay';
import type { ScienceManager } from './science-jobs';

/**
 * 算力网络的运行时状态（docs/compute.md）：在线节点注册表、推理中继的在途请求、
 * 决策日志环形缓冲、任务、调度策略缓存与当日云端花费。每个应用实例一份，
 * 混合 AI（agents/llm/hybrid.ts）通过 computeFor(config) 找到它；没开 COMPUTE_NODES_ENABLED 时为 null。
 */

/** 在线节点（连上并发过 hello 才算） */
export interface LiveNode {
  id: string;
  userId: string;
  projectId: string | null;
  name: string;
  tier: ComputeTier;
  socket: WebSocket;
  info: ComputeNodeInfo | null;
  connectedAt: number;
  lastSeenAt: number;
  lastPersistAt: number;
  load: ComputeLoad | null;
  /** 节点自报的排队与运行数 */
  nodeQueue: number;
  nodeRunning: number;
  inflight: Map<string, InferHandler>;
  coolUntil: number;
  client: OpenAI | null;
  /** 心跳上报：是否在用电池 */
  onBattery: boolean | null;
}

export interface Owner {
  userId: string | null;
  projectId: string | null;
}

interface NodeStats {
  requests: number;
  tps: number[];
}

export interface StoredJob extends ComputeJob {
  userId: string;
  log: { at: string; stream: 'stdout' | 'stderr' | 'system'; text: string }[];
  /** 科研计算的一片：所属的 ScienceJob */
  scienceJobId?: string;
  /** 节点回传的 job.result */
  result?: Omit<ComputeJobResultMsg, 'type' | 'jobId'>;
  /** 节点断线时刻：科研计算片在节点上继续跑，等它重连补发结果（超过宽限期才判失败） */
  detachedAt?: number;
}

const DECISIONS_CAP = 500;
const JOBS_CAP = 500;
const JOB_LOG_CAP = 200;
/** 心跳 5 秒一次；20 秒没有任何消息就当掉线 */
export const HEARTBEAT_MS = 5_000;
const STALE_MS = 20_000;
/** 节点断线后，它上面的科研计算片等多久重连（节点不会因断线杀任务，重连后补发结果） */
export const JOB_RECONNECT_GRACE_MS = 3 * 60_000;
/** 重连后 hello 里没列出的挂起任务，再等多久节点补发结果 */
const JOB_FLUSH_GRACE_MS = 30_000;
/** 推理失败后冷却多久不再选它 */
export const COOLDOWN_MS = 10_000;

export const DEFAULT_POLICY = {
  preferLocal: true,
  allowCloudFallback: true,
  maxCloudSpendPerDay: null,
};
export type Policy = {
  preferLocal: boolean;
  allowCloudFallback: boolean;
  maxCloudSpendPerDay: number | null;
};

const hubs = new WeakMap<AppConfig, ComputeHub>();

/** 混合 AI 用：拿到这个应用的算力网络（没开启时 null） */
export function computeFor(config: AppConfig): ComputeHub | null {
  return config.COMPUTE_NODES_ENABLED ? (hubs.get(config) ?? null) : null;
}

export function hashToken(token: string): string {
  return createHash('sha256').update(token).digest('hex');
}

export function newNodeToken(): string {
  return `cnt_${randomBytes(24).toString('base64url')}`;
}

function today(): string {
  const d = new Date();
  return `${d.getFullYear()}-${d.getMonth() + 1}-${d.getDate()}`;
}

export class ComputeHub {
  readonly live = new Map<string, LiveNode>();
  readonly stats = new Map<string, NodeStats>();
  readonly decisions: (ComputeDecision & { userId: string | null })[] = [];
  readonly jobs = new Map<string, StoredJob>();
  private policies = new Map<string, Policy>();
  /** 任务结束（成功 / 失败 / 取消）时回调：科研计算合并结果用 */
  readonly jobListeners: ((j: StoredJob) => void)[] = [];
  /** 节点发完 hello 上线时回调：按需开机的云主机就绪用 */
  readonly readyListeners: ((n: LiveNode) => void)[] = [];
  /** 科研计算任务与云端按需开机（index.ts 注册时挂上） */
  science: ScienceManager | null = null;
  provisioner: VultrProvisioner | null = null;
  /** 云主机与服务器（SSH）：agent 工具读主机列表与状态用 */
  hosts: HostManager | null = null;
  /** 研协本机助手：配对码、电脑控制、本机授权与操作记录（docs/desktop-client.md） */
  readonly desktop: DesktopManager = new DesktopManager(this);
  private spend = new Map<string, number>();
  private sweeper: NodeJS.Timeout;

  constructor(readonly ctx: AppContext) {
    hubs.set(ctx.config, this);
    this.sweeper = setInterval(() => this.sweep(), HEARTBEAT_MS);
    this.sweeper.unref();
  }

  close() {
    clearInterval(this.sweeper);
    for (const n of this.live.values()) n.socket.close(1001, 'server shutdown');
    this.live.clear();
  }

  // ------------------------------------------------------------ 节点

  /** 断开超时没有心跳的连接 */
  private sweep() {
    const now = Date.now();
    for (const n of this.live.values())
      if (now - n.lastSeenAt > STALE_MS) {
        n.socket.terminate();
        this.disconnected(n, '心跳超时');
      }
    for (const j of this.jobs.values())
      if (
        j.detachedAt !== undefined &&
        (j.status === 'queued' || j.status === 'running') &&
        now - j.detachedAt > JOB_RECONNECT_GRACE_MS
      )
        this.finishJob(j, 'failed', null, '节点断开连接，等待重连超时');
  }

  /** 节点上没结束的任务全部判失败（节点被吊销 / 云主机销毁） */
  failNodeJobs(nodeId: string, why: string) {
    for (const j of this.jobs.values())
      if (j.nodeId === nodeId && (j.status === 'queued' || j.status === 'running'))
        this.finishJob(j, 'failed', null, why);
  }

  /** 节点重连（hello）：断线期间挂起的任务，节点说还在跑的接回来；其余等它补发结果，过期判失败 */
  reattachJobs(n: LiveNode, running: string[]) {
    const now = Date.now();
    for (const j of this.jobs.values()) {
      if (j.nodeId !== n.id || j.detachedAt === undefined) continue;
      if (j.status !== 'queued' && j.status !== 'running') continue;
      if (running.includes(j.id)) {
        j.detachedAt = undefined;
        this.jobLog(j, 'system', '节点已重新连接，任务继续');
      } else
        j.detachedAt = Math.min(j.detachedAt, now - JOB_RECONNECT_GRACE_MS + JOB_FLUSH_GRACE_MS);
    }
  }

  async authenticate(token: string) {
    const [row] = await this.ctx.db.db
      .select()
      .from(computeNodes)
      .where(and(eq(computeNodes.tokenHash, hashToken(token)), isNull(computeNodes.revokedAt)));
    return row ?? null;
  }

  /**
   * 节点断开：在途推理全部失败。科研计算片（节点断线不杀进程）先挂起，等节点重连补发结果，
   * 超过 JOB_RECONNECT_GRACE_MS 才判失败；其他任务、或 keepJobs: false（吊销 / 销毁）立即失败。
   */
  disconnected(n: LiveNode, why: string, opts: { keepJobs?: boolean } = {}) {
    if (this.live.get(n.id) !== n) return;
    this.live.delete(n.id);
    for (const h of n.inflight.values()) h.fail(new Error(`算力节点已断开（${why}）`));
    n.inflight.clear();
    this.desktop.disconnected(n.id);
    const keep = opts.keepJobs ?? true;
    for (const j of this.jobs.values()) {
      if (j.nodeId !== n.id || (j.status !== 'queued' && j.status !== 'running')) continue;
      if (keep && j.scienceJobId) {
        if (j.detachedAt === undefined) {
          j.detachedAt = Date.now();
          this.jobLog(j, 'system', `节点断开连接（${why}），等待重连后补发结果`);
        }
      } else this.finishJob(j, 'failed', null, '节点断开连接');
    }
    void this.ctx.db.db
      .update(computeNodes)
      .set({ lastSeenAt: new Date(n.lastSeenAt) })
      .where(eq(computeNodes.id, n.id))
      .catch(() => undefined);
  }

  send(n: LiveNode, msg: ComputeServerMsg): boolean {
    if (n.socket.readyState !== n.socket.OPEN) return false;
    n.socket.send(JSON.stringify(msg));
    return true;
  }

  /** 给中继用的 OpenAI 客户端：请求经 WebSocket 发给节点，由节点转发到它本机的服务 */
  clientFor(n: LiveNode): OpenAI {
    n.client ??= new OpenAI({
      apiKey: 'compute-node',
      baseURL: `http://compute-node.invalid/${n.id}/v1`,
      maxRetries: 0,
      timeout: 120_000,
      fetch: relayFetch(this, n.id),
    });
    return n.client;
  }

  /** 这次调用能用的节点：本人的，或调用所在课题共享的 */
  eligible(owner: Owner | undefined): LiveNode[] {
    if (!owner?.userId && !owner?.projectId) return [];
    return [...this.live.values()].filter(
      (n) =>
        n.info &&
        ((owner.userId !== null && n.userId === owner.userId) ||
          (n.projectId !== null && n.projectId === owner.projectId)),
    );
  }

  anyLlmNode(): boolean {
    return [...this.live.values()].some((n) => n.info?.services.some((s) => s.kind === 'llm'));
  }

  cooldown(nodeId: string) {
    const n = this.live.get(nodeId);
    if (n) n.coolUntil = Date.now() + COOLDOWN_MS;
  }

  recordSpeed(nodeId: string, tps: number | null) {
    const s = this.stats.get(nodeId) ?? { requests: 0, tps: [] };
    s.requests += 1;
    if (tps !== null && Number.isFinite(tps) && tps > 0) {
      s.tps.push(tps);
      if (s.tps.length > 20) s.tps.shift();
    }
    this.stats.set(nodeId, s);
  }

  avgTps(nodeId: string): number | null {
    const s = this.stats.get(nodeId);
    if (!s?.tps.length) return null;
    return Math.round((s.tps.reduce((a, b) => a + b, 0) / s.tps.length) * 10) / 10;
  }

  /** 我能看到的节点：自己的 + 我所在课题共享的（未吊销） */
  async listRows(userId: string) {
    const db = this.ctx.db.db;
    const mine = await db
      .select({ projectId: projectMembers.projectId })
      .from(projectMembers)
      .where(eq(projectMembers.userId, userId));
    const projectIds = mine.map((m) => m.projectId);
    return db
      .select()
      .from(computeNodes)
      .where(
        and(
          isNull(computeNodes.revokedAt),
          projectIds.length
            ? or(eq(computeNodes.userId, userId), inArray(computeNodes.projectId, projectIds))
            : eq(computeNodes.userId, userId),
        ),
      )
      .orderBy(computeNodes.createdAt);
  }

  view(row: typeof computeNodes.$inferSelect): ComputeNode {
    const n = this.live.get(row.id);
    const info = n?.info ?? row.info;
    const stats = this.stats.get(row.id);
    const lastSeen = n ? new Date(n.lastSeenAt) : row.lastSeenAt;
    return {
      id: row.id,
      name: row.name,
      status: n?.info ? 'online' : 'offline',
      tier: row.tier,
      builtin: false,
      projectId: row.projectId,
      createdAt: row.createdAt.toISOString(),
      lastSeenAt: lastSeen ? lastSeen.toISOString() : null,
      agentVersion: info?.agentVersion || null,
      os: info?.os || null,
      hardware: info?.hardware ?? null,
      devices: info?.devices ?? [],
      services: info?.services ?? [],
      executors: info?.executors ?? [],
      labels: info?.labels ?? [],
      templates: info?.templates ?? [],
      load: n?.info ? n.load : null,
      queue: n?.inflight.size ?? 0,
      stats: { requests: stats?.requests ?? 0, avgTokPerSec: this.avgTps(row.id) },
      python: info?.python ?? null,
      allowScripts: info?.science?.allowScripts ?? false,
      benchmark: info?.benchmark ?? row.info?.benchmark ?? null,
      pricePerHourUsd: info?.science?.pricePerHourUsd ?? null,
      onBattery: n?.onBattery ?? null,
    };
  }

  // ------------------------------------------------------------ 决策日志

  recordDecision(d: ComputeDecision, userId: string | null) {
    this.decisions.push({ ...d, userId });
    if (this.decisions.length > DECISIONS_CAP)
      this.decisions.splice(0, this.decisions.length - DECISIONS_CAP);
  }

  decisionsFor(userId: string, limit: number): ComputeDecision[] {
    const out: ComputeDecision[] = [];
    for (let i = this.decisions.length - 1; i >= 0 && out.length < limit; i--) {
      const { userId: owner, ...d } = this.decisions[i]!;
      if (owner === null || owner === userId) out.push(d);
    }
    return out;
  }

  // ------------------------------------------------------------ 策略与云端花费

  async policy(userId: string): Promise<Policy> {
    const cached = this.policies.get(userId);
    if (cached) return cached;
    const [row] = await this.ctx.db.db
      .select()
      .from(computePolicies)
      .where(eq(computePolicies.userId, userId));
    const p: Policy = row
      ? {
          preferLocal: row.preferLocal,
          allowCloudFallback: row.allowCloudFallback,
          maxCloudSpendPerDay: row.maxCloudSpendPerDay,
        }
      : { ...DEFAULT_POLICY };
    this.policies.set(userId, p);
    return p;
  }

  async setPolicy(userId: string, p: Policy): Promise<Policy> {
    await this.ctx.db.db
      .insert(computePolicies)
      .values({ userId, ...p })
      .onConflictDoUpdate({ target: computePolicies.userId, set: { ...p, updatedAt: new Date() } });
    this.policies.set(userId, p);
    return p;
  }

  async policyView(userId: string): Promise<ComputePolicyView> {
    return { ...(await this.policy(userId)), cloudSpentToday: this.spentToday(userId) };
  }

  noteCloudSpend(userId: string, model: string, inputTokens: number, outputTokens: number) {
    const key = `${today()}|${userId}`;
    const usd = estimateCostMicros(model, inputTokens, outputTokens) / 1_000_000;
    this.spend.set(key, (this.spend.get(key) ?? 0) + usd);
  }

  spentToday(userId: string): number {
    return Math.round((this.spend.get(`${today()}|${userId}`) ?? 0) * 10_000) / 10_000;
  }

  // ------------------------------------------------------------ 任务

  jobLog(j: StoredJob, stream: 'stdout' | 'stderr' | 'system', text: string) {
    for (const line of text.replace(/\r\n/gu, '\n').split('\n')) {
      if (!line && stream !== 'system') continue;
      j.log.push({ at: new Date().toISOString(), stream, text: line.slice(0, 2000) });
    }
    if (j.log.length > JOB_LOG_CAP) j.log.splice(0, j.log.length - JOB_LOG_CAP);
  }

  addJob(j: StoredJob) {
    this.jobs.set(j.id, j);
    if (this.jobs.size > JOBS_CAP) {
      for (const [id, old] of this.jobs) {
        if (this.jobs.size <= JOBS_CAP) break;
        if (old.status !== 'running' && old.status !== 'queued') this.jobs.delete(id);
      }
    }
  }

  finishJob(
    j: StoredJob,
    status: 'succeeded' | 'failed' | 'cancelled',
    exitCode: number | null,
    error: string | null,
  ) {
    if (j.status === 'succeeded' || j.status === 'failed' || j.status === 'cancelled') return;
    j.status = status;
    j.exitCode = exitCode;
    j.error = error;
    j.finishedAt = new Date().toISOString();
    if (error) this.jobLog(j, 'system', error);
    for (const fn of this.jobListeners) {
      try {
        fn(j);
      } catch (err) {
        console.error('[compute] 任务结束回调失败', (err as Error).message);
      }
    }
  }

  /** 节点上还没结束的任务数 */
  activeJobs(nodeId: string): number {
    let n = 0;
    for (const j of this.jobs.values())
      if (j.nodeId === nodeId && (j.status === 'queued' || j.status === 'running')) n++;
    return n;
  }
}

export function publicJob(j: StoredJob): ComputeJob {
  const { userId: _u, log: _l, ...rest } = j;
  return rest;
}

/** 内置节点：.env 里的本机模型 */
export function envLocalNode(
  config: AppConfig,
  health: { up: boolean; checkedAt: number },
  stats: { requests: number; avgTokPerSec: number | null },
): ComputeNode {
  return {
    id: COMPUTE_ENV_LOCAL_ID,
    name: '本机模型（服务器配置）',
    status: health.up ? 'online' : 'offline',
    tier: 'pc',
    builtin: true,
    projectId: null,
    createdAt: null,
    lastSeenAt: health.up ? new Date(health.checkedAt).toISOString() : null,
    agentVersion: null,
    os: null,
    hardware: null,
    devices: [],
    services: [
      { kind: 'llm', model: config.LOCAL_LLM_MODEL, device: config.LOCAL_LLM_DEVICE || null },
    ],
    executors: [],
    labels: ['env'],
    templates: [],
    load: null,
    queue: 0,
    stats,
  };
}
