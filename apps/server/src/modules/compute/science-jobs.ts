import { readFile } from 'node:fs/promises';
import {
  ApiError,
  SCIENCE_MAX_CASES,
  SCIENCE_TEMPLATE_BENCHMARK,
  SCIENCE_TEMPLATE_SCRIPT,
  ScienceJobCreateInput,
  newId,
  type ActorRef,
  type ComputeDataPrivacy,
  type ComputeDecision,
  type ScienceJob,
  type ScienceResultFile,
  type ScienceSlice,
} from '@srh/shared';
import { diskPath, getFileByPath, writeProjectFile } from '../files/service';
import type { VultrProvisioner } from './provisioner';
import {
  expandGrid,
  fmtSec,
  mergeResults,
  planScienceJob,
  summarizeResults,
  type CaseParams,
  type CloudOffer,
  type ScienceCandidate,
  type SciencePlacement,
} from './science';
import type { ComputeHub, LiveNode, StoredJob } from './service';
import { ScienceProfiles, hostKey, planScienceJobMulti, scriptKey } from './multiobj';

/**
 * 科研计算任务（docs/compute.md §5）：校验 → 展开参数网格 → 调度（本机 / 云端节点 / 临时开机）
 * → 切片下发（python-script / science-benchmark 模板）→ 各片结果合并 → 结果文件写回课题 → 摘要。
 * 任务只在内存里（与 ComputeJob 一样，重启清零）；决策写进算力网络的决策日志。
 */

const SCIENCE_CAP = 200;
const INPUT_BYTES_MAX = 8 << 20;
const LOG_LINES = 400;

interface SciencePart {
  sliceIndex: number;
  placement: SciencePlacement;
}

export interface ScienceRec extends ScienceJob {
  userId: string;
  actor: ActorRef;
  cases: CaseParams[];
  script: string | null;
  inputs: { name: string; base64?: string; localPath?: string }[];
  timeoutSec: number;
  parts: SciencePart[];
  provisionRowId: string | null;
  /** 性能画像用：脚本指纹 */
  scriptKey: string | null;
  fileData: Map<string, Buffer>;
  sysLog: string[];
  onDone: ((j: ScienceRec) => void | Promise<void>)[];
  cancelled: boolean;
}

export interface ScienceCreateOpts {
  userId: string;
  actor: ActorRef;
  /** 已在路由 / 工具里验过访问权限的课题 */
  projectId: string | null;
  kind?: 'script' | 'benchmark';
  onDone?: (j: ScienceRec) => void | Promise<void>;
  /**
   * 调度结果需要临时租云主机时是否直接开机（默认 true，网页上成员自己提交）。
   * agent 提交时传 false：要开机就抛 conflict（details.provision 带套餐与预计费用），
   * 不建任务、不开机，等成员在确认卡片上点了再带 true 重交。
   */
  allowProvision?: boolean;
}

export class ProvisionNeedsConfirmation extends ApiError {
  constructor(
    message: string,
    readonly provision: {
      plan: string;
      vcpus: number;
      ramGb: number;
      hourlyUsd: number;
      estimateSec: number | null;
      estimateCostUsd: number | null;
      reason: string;
    },
  ) {
    super('conflict', message, { provision });
  }
}

const TERMINAL = new Set(['succeeded', 'failed', 'cancelled']);

export function publicScience(j: ScienceRec): ScienceJob {
  return {
    id: j.id,
    kind: j.kind,
    title: j.title,
    projectId: j.projectId,
    status: j.status,
    privacy: j.privacy,
    caseCount: j.caseCount,
    slices: j.slices,
    decisionId: j.decisionId,
    estimate: j.estimate,
    metrics: j.metrics,
    results: j.results,
    files: j.files,
    summary: j.summary,
    error: j.error,
    createdAt: j.createdAt,
    startedAt: j.startedAt,
    finishedAt: j.finishedAt,
  };
}

/** 脚本是否定义了顶层 run(params)（粗略的文本检查，节点上还会真正检查） */
export function definesRun(script: string): boolean {
  return /^def\s+run\s*\(/mu.test(script);
}

export class ScienceManager {
  readonly jobs = new Map<string, ScienceRec>();
  /** 节点性能画像：每片真实运行结束后更新，供多目标规划预测时间 */
  readonly profiles = new ScienceProfiles();
  private waiters = new Map<string, (() => void)[]>();

  constructor(
    readonly hub: ComputeHub,
    readonly provisioner: VultrProvisioner,
  ) {
    hub.jobListeners.push((j) => this.sliceFinished(j));
    hub.readyListeners.push((n) => void this.nodeReady(n).catch(() => undefined));
  }

  private log(j: ScienceRec, text: string) {
    j.sysLog.push(`[研协] ${text}`);
    if (j.sysLog.length > LOG_LINES) j.sysLog.splice(0, j.sysLog.length - LOG_LINES);
  }

  /** 发起人的在线节点 → 调度候选 */
  candidates(userId: string): ScienceCandidate[] {
    return [...this.hub.live.values()]
      .filter((n) => n.info)
      .map((n) => {
        const info = n.info!;
        return {
          id: n.id,
          name: n.name,
          tier: n.tier,
          mine: n.userId === userId,
          online: true,
          hasPython: Boolean(info.python?.numpy),
          allowScripts: Boolean(info.science?.allowScripts),
          cores: info.hardware.cores,
          memoryGb: info.hardware.memoryGb,
          maxCores: info.science?.maxCores ?? null,
          cpuLoad: n.load?.cpu ?? null,
          running: this.hub.activeJobs(n.id),
          singleScore: info.benchmark?.singleScore ?? null,
          pricePerHourUsd: info.science?.pricePerHourUsd ?? null,
          onBattery: n.onBattery,
        };
      })
      .filter((c) => c.mine);
  }

  async create(raw: unknown, opts: ScienceCreateOpts): Promise<ScienceRec> {
    const parsed = ScienceJobCreateInput.safeParse(raw ?? {});
    if (!parsed.success)
      throw new ApiError(
        'validation_failed',
        parsed.error.issues.map((i) => `${i.path.join('.')}: ${i.message}`).join('；'),
      );
    const input = parsed.data;
    const kind = opts.kind ?? 'script';
    let cases: CaseParams[];
    try {
      cases = expandGrid(input.grid ?? null);
    } catch (err) {
      throw new ApiError('validation_failed', (err as Error).message);
    }
    if (kind === 'script' && cases.length > 1 && !definesRun(input.script))
      throw new ApiError(
        'validation_failed',
        '参数网格需要脚本在顶层定义 run(params) 函数，每组参数调用一次',
      );

    // 输入文件：课题文件由主站读出；本机文件只把路径发给节点（隐含仅本机）
    let bytes = 0;
    let privacy: ComputeDataPrivacy = 'cloud-ok';
    const inputs: ScienceRec['inputs'] = [];
    for (const i of input.inputs) {
      if (i.localPath !== undefined) {
        privacy = 'local-only';
        inputs.push({ name: i.name, localPath: i.localPath });
        continue;
      }
      if (i.privacy === 'local-only') privacy = 'local-only';
      let buf: Buffer;
      if (i.projectPath !== undefined) {
        if (!opts.projectId)
          throw new ApiError(
            'validation_failed',
            `输入 ${i.name} 引用了课题文件，但任务没有 projectId`,
          );
        const row = await getFileByPath(this.hub.ctx, opts.projectId, i.projectPath);
        if (!row) throw new ApiError('not_found', `课题文件不存在：${i.projectPath}`);
        buf = await readFile(diskPath(this.hub.ctx, opts.projectId, row.path));
      } else buf = Buffer.from(i.content ?? '', i.encoding === 'base64' ? 'base64' : 'utf8');
      bytes += buf.length;
      if (bytes > INPUT_BYTES_MAX)
        throw new ApiError(
          'validation_failed',
          '输入文件合计超过 8 MB；大数据请放在节点本机（localPath）',
        );
      inputs.push({ name: i.name, base64: buf.toString('base64') });
    }

    const memGb = input.estimate?.memGb ?? 1;
    const cpuHours = kind === 'benchmark' ? 0.002 : (input.estimate?.cpuHours ?? null);
    const policy = await this.hub.policy(opts.userId);
    let offer: CloudOffer | null = null;
    let budgetLeft: number | null = policy.maxCloudSpendPerDay;
    if (
      kind === 'script' &&
      privacy === 'cloud-ok' &&
      input.placement !== 'local' &&
      !input.nodeId &&
      this.provisioner.enabled()
    ) {
      offer = await this.provisioner.offerFor(input.cores ?? Math.min(cases.length, 8), memGb);
      const left = await this.provisioner.budgetLeft();
      budgetLeft = budgetLeft === null ? left : Math.min(budgetLeft, left);
    }
    const sKey = kind === 'script' ? scriptKey(input.script) : null;
    const objective =
      kind === 'benchmark'
        ? 'rules'
        : (input.objective ?? this.hub.ctx.config.COMPUTE_SCIENCE_OBJECTIVE);
    const sProfile = {
      kind,
      privacy,
      cpuHours,
      memGb,
      cases: cases.length,
      placement: input.placement,
      nodeId: input.nodeId ?? null,
      maxSlices: input.maxSlices,
      cores: input.cores ?? null,
    };
    const sPolicy = {
      preferLocal: policy.preferLocal,
      allowCloud: policy.allowCloudFallback || input.placement === 'cloud',
      cloudBudgetLeftUsd: budgetLeft,
    };
    const plan =
      objective === 'rules'
        ? planScienceJob(sProfile, this.candidates(opts.userId), sPolicy, offer)
        : planScienceJobMulti(
            sProfile,
            this.candidates(opts.userId),
            sPolicy,
            offer,
            objective,
            this.profiles.calibration(sKey),
          );

    const id = newId('scienceJob');
    const decision: ComputeDecision = {
      id: newId('computeDecision'),
      at: new Date().toISOString(),
      task: kind === 'benchmark' ? 'science-benchmark' : 'science-job',
      privacy,
      chosen: plan.placements[0]
        ? plan.placements[0].provision
          ? { kind: 'cloud', nodeName: plan.placements[0].nodeName }
          : {
              kind: 'node',
              nodeId: plan.placements[0].nodeId!,
              nodeName: plan.placements[0].nodeName,
            }
        : { kind: 'node' },
      reason: plan.reason,
      candidates: plan.candidates,
      latencyMs: null,
      ok: plan.ok,
      fallback: false,
      jobId: id,
      estimateSec: plan.estimateSec,
      estimateCostUsd: plan.estimateCostUsd,
      placements: plan.placements.map((p) => ({
        nodeId: p.nodeId,
        nodeName: p.nodeName,
        cases: p.cases,
        ...(p.provision ? { provision: p.provision.plan } : {}),
      })),
    };
    if (plan.ok && opts.allowProvision === false) {
      const p = plan.placements.find((x) => x.provision)?.provision;
      if (p)
        throw new ProvisionNeedsConfirmation('这次计算要临时租一台云主机，需要成员确认', {
          plan: p.plan,
          vcpus: p.vcpus,
          ramGb: p.ramGb,
          hourlyUsd: p.hourlyUsd,
          estimateSec: plan.estimateSec,
          estimateCostUsd: plan.estimateCostUsd,
          reason: plan.reason,
        });
    }
    this.hub.recordDecision(decision, opts.userId);
    if (!plan.ok) throw new ApiError('conflict', plan.reason);

    let start = 0;
    const slices: ScienceSlice[] = [];
    const parts: SciencePart[] = [];
    plan.placements.forEach((p, i) => {
      slices.push({
        index: i,
        nodeId: p.nodeId,
        nodeName: p.nodeName,
        jobId: null,
        caseStart: start,
        caseEnd: start + p.cases,
        status: 'waiting',
        metrics: null,
        error: null,
      });
      parts.push({ sliceIndex: i, placement: p });
      start += p.cases;
    });
    const now = new Date().toISOString();
    const rec: ScienceRec = {
      id,
      kind,
      title: input.title,
      projectId: opts.projectId,
      status: 'queued',
      privacy,
      caseCount: cases.length,
      slices,
      decisionId: decision.id,
      estimate: {
        cpuHours: plan.cpuHours,
        memGb,
        wallSec: plan.estimateSec,
        costUsd: plan.estimateCostUsd,
      },
      metrics: { wallSec: null, cpuSec: null },
      results: [],
      files: [],
      summary: '',
      error: null,
      createdAt: now,
      startedAt: null,
      finishedAt: null,
      userId: opts.userId,
      actor: opts.actor,
      cases,
      script: kind === 'script' ? input.script : null,
      inputs,
      timeoutSec: input.timeoutSec,
      parts,
      provisionRowId: null,
      scriptKey: sKey,
      fileData: new Map(),
      sysLog: [],
      onDone: opts.onDone ? [opts.onDone] : [],
      cancelled: false,
    };
    this.add(rec);
    this.log(rec, `调度：${plan.reason}`);

    for (const part of parts) {
      const p = part.placement;
      if (p.provision) {
        rec.status = 'provisioning';
        void this.provision(rec, part, p.provision, plan.reason);
        continue;
      }
      const node = this.hub.live.get(p.nodeId!);
      if (node) this.dispatch(rec, part, node);
      else this.failSlice(rec, part.sliceIndex, '节点刚刚离线');
    }
    return rec;
  }

  private add(rec: ScienceRec) {
    this.jobs.set(rec.id, rec);
    if (this.jobs.size > SCIENCE_CAP)
      for (const [k, old] of this.jobs) {
        if (this.jobs.size <= SCIENCE_CAP) break;
        if (TERMINAL.has(old.status)) this.jobs.delete(k);
      }
  }

  private dispatch(rec: ScienceRec, part: SciencePart, node: LiveNode) {
    const slice = rec.slices[part.sliceIndex]!;
    const template =
      rec.kind === 'benchmark' ? SCIENCE_TEMPLATE_BENCHMARK : SCIENCE_TEMPLATE_SCRIPT;
    // 模板白名单：节点 hello 里没声明（没开 allowScripts / 没有 numpy）就不发
    if (!node.info?.templates.some((t) => t.name === template))
      return this.failSlice(
        rec,
        part.sliceIndex,
        `节点「${node.name}」没有声明 ${template} 模板，已拒绝`,
      );
    const job: StoredJob = {
      id: newId('computeJob'),
      userId: rec.userId,
      nodeId: node.id,
      nodeName: node.name,
      template,
      params: {},
      status: 'queued',
      exitCode: null,
      error: null,
      createdAt: new Date().toISOString(),
      startedAt: null,
      finishedAt: null,
      log: [],
      scienceJobId: rec.id,
    };
    this.hub.addJob(job);
    slice.nodeId = node.id;
    slice.nodeName = node.name;
    slice.jobId = job.id;
    slice.status = 'queued';
    rec.status = 'running';
    rec.startedAt ??= new Date().toISOString();
    this.hub.jobLog(
      job,
      'system',
      `科研任务「${rec.title}」第 ${slice.index + 1}/${rec.slices.length} 片，${slice.caseEnd - slice.caseStart} 组参数`,
    );
    const sent = this.hub.send(node, {
      type: 'job.start',
      jobId: job.id,
      template,
      params: {},
      payload: {
        ...(rec.script !== null ? { script: rec.script } : {}),
        cases: rec.cases
          .slice(slice.caseStart, slice.caseEnd)
          .map((params, k) => ({ index: slice.caseStart + k, params })),
        inputs: rec.inputs,
        timeoutSec: rec.timeoutSec,
        cores: part.placement.cores,
        sliceIndex: slice.index,
        sliceCount: rec.slices.length,
      },
    });
    if (!sent) this.hub.finishJob(job, 'failed', null, '算力节点连接已关闭');
  }

  private failSlice(rec: ScienceRec, i: number, error: string) {
    const s = rec.slices[i]!;
    if (TERMINAL.has(s.status)) return;
    s.status = 'failed';
    s.error = error;
    this.log(rec, `第 ${i + 1} 片失败：${error}`);
    this.maybeFinish(rec);
  }

  /** 临时开云主机；失败时（数据可上云的任务）退回本机 */
  private async provision(rec: ScienceRec, part: SciencePart, offer: CloudOffer, reason: string) {
    try {
      const row = await this.provisioner.create(rec.userId, offer, reason, rec.id);
      rec.provisionRowId = row.id;
      this.log(
        rec,
        `已向 Vultr 申请 ${offer.plan}（${row.instanceId}），等待开机并接入（约 ${fmtSec(offer.bootSec)}）`,
      );
    } catch (err) {
      this.log(rec, `自动开机失败：${(err as Error).message}`);
      this.fallbackLocal(rec, part, '自动开机失败');
    }
  }

  private fallbackLocal(rec: ScienceRec, part: SciencePart, why: string) {
    if (rec.cancelled) return;
    const local = this.candidates(rec.userId)
      .filter((c) => c.tier === 'pc' && c.hasPython && c.allowScripts)
      .sort((a, b) => b.cores - a.cores)[0];
    const node = local ? this.hub.live.get(local.id) : null;
    if (!node) return this.failSlice(rec, part.sliceIndex, `${why}，也没有可用的本机节点`);
    this.log(rec, `${why}：改在本机「${node.name}」上算`);
    const d = this.hub.decisions.find((x) => x.id === rec.decisionId);
    if (d) d.fallback = true;
    this.dispatch(rec, part, node);
  }

  /** 节点上线：如果是为某个任务开的云主机，把等着的片发给它 */
  private async nodeReady(node: LiveNode) {
    const rowId = node.info?.science?.cloudInstanceId;
    if (!rowId) return;
    if (!(await this.provisioner.nodeReady(rowId, node.id))) return;
    for (const rec of this.jobs.values()) {
      if (rec.provisionRowId !== rowId || rec.cancelled) continue;
      for (const part of rec.parts)
        if (part.placement.provision && rec.slices[part.sliceIndex]!.status === 'waiting') {
          this.log(rec, `云主机已接入：节点「${node.name}」`);
          this.dispatch(rec, part, node);
        }
    }
  }

  /** 云主机被销毁（开机超时、超预算…）：还在等它的片退回本机 */
  instanceGone(rowId: string, why: string) {
    for (const rec of this.jobs.values()) {
      if (rec.provisionRowId !== rowId) continue;
      for (const part of rec.parts)
        if (rec.slices[part.sliceIndex]!.status === 'waiting')
          this.fallbackLocal(rec, part, `云主机${why}`);
    }
  }

  private sliceFinished(j: StoredJob) {
    if (!j.scienceJobId) return;
    const rec = this.jobs.get(j.scienceJobId);
    if (!rec) return;
    const s = rec.slices.find((x) => x.jobId === j.id);
    if (!s) return;
    s.status = j.status;
    s.error = j.error;
    const m = j.result?.metrics;
    if (m)
      s.metrics = {
        wallSec: m.wallSec,
        cpuSec: m.cpuSec ?? null,
        maxRssMb: m.maxRssMb ?? null,
        cores: m.cores,
      };
    this.maybeFinish(rec);
  }

  private maybeFinish(rec: ScienceRec) {
    if (TERMINAL.has(rec.status) || !rec.slices.every((s) => TERMINAL.has(s.status))) return;
    void this.finish(rec).catch((err: unknown) => {
      console.error('[compute] 合并科研任务结果失败', err);
      rec.status = 'failed';
      rec.error = (err as Error).message;
    });
  }

  /** 把每片的真实耗时记进性能画像（基准测试与失败的片不记） */
  private observe(rec: ScienceRec) {
    if (rec.kind !== 'script') return;
    for (const part of rec.parts) {
      const s = rec.slices[part.sliceIndex]!;
      if (s.status !== 'succeeded' || !s.metrics || !s.nodeId) continue;
      const live = this.hub.live.get(s.nodeId);
      const single = live?.info?.benchmark?.singleScore ?? part.placement.single ?? null;
      if (!single) continue;
      this.profiles.observe({
        scriptKey: rec.scriptKey,
        hostKey: hostKey(s.nodeId, part.placement.provision?.plan),
        cases: s.caseEnd - s.caseStart,
        cores: s.metrics.cores ?? part.placement.cores,
        wallSec: s.metrics.wallSec,
        cpuSec: s.metrics.cpuSec,
        single,
      });
    }
  }

  private async finish(rec: ScienceRec) {
    this.observe(rec);
    const parts = rec.slices.map((s) => (s.jobId ? this.hub.jobs.get(s.jobId) : undefined));
    rec.results = mergeResults(
      parts.map((j) => j?.result?.results ?? []),
      rec.cases,
    ).slice(0, SCIENCE_MAX_CASES);
    // 结果文件：同名的加片号前缀；有课题就写回课题 compute/<任务 id>/
    const files: ScienceResultFile[] = [];
    for (const [i, j] of parts.entries()) {
      for (const f of j?.result?.files ?? []) {
        const name = rec.slices.length > 1 ? `slice${i + 1}/${f.name}` : f.name;
        const buf = Buffer.from(f.base64, 'base64');
        rec.fileData.set(name, buf);
        let projectPath: string | null = null;
        if (rec.projectId) {
          try {
            const w = await writeProjectFile(
              this.hub.ctx,
              rec.actor,
              rec.projectId,
              `compute/${rec.id}/${name}`,
              buf,
            );
            projectPath = w.file.path;
          } catch (err) {
            this.log(rec, `结果文件 ${name} 写回课题失败：${(err as Error).message}`);
          }
        }
        files.push({ name, size: buf.length, sliceIndex: i, projectPath });
      }
    }
    rec.files = files;
    const cpu = rec.slices.reduce<number | null>(
      (s, x) => (x.metrics?.cpuSec != null ? (s ?? 0) + x.metrics.cpuSec : s),
      null,
    );
    const startMs = rec.startedAt ? Date.parse(rec.startedAt) : Date.parse(rec.createdAt);
    rec.finishedAt = new Date().toISOString();
    rec.metrics = {
      wallSec: Math.round((Date.parse(rec.finishedAt) - startMs) / 100) / 10,
      cpuSec: cpu === null ? null : Math.round(cpu * 10) / 10,
    };
    const allOk = rec.slices.every((s) => s.status === 'succeeded');
    rec.status = rec.cancelled ? 'cancelled' : allOk ? 'succeeded' : 'failed';
    if (!allOk && !rec.cancelled)
      rec.error = rec.slices
        .filter((s) => s.status !== 'succeeded')
        .map((s) => `第 ${s.index + 1} 片（${s.nodeName ?? '未分配'}）：${s.error ?? s.status}`)
        .join('；');
    const where = rec.slices
      .map(
        (s) =>
          `${s.nodeName ?? '?'} ${s.caseEnd - s.caseStart} 组${s.metrics ? ` ${fmtSec(s.metrics.wallSec)}` : ''}`,
      )
      .join('、');
    rec.summary =
      rec.kind === 'benchmark'
        ? benchmarkSummary(rec)
        : `${summarizeResults(rec.results, rec.caseCount, rec.metrics.wallSec, rec.metrics.cpuSec)}\n执行：${where}；预计 ${fmtSec(rec.estimate.wallSec)}${rec.estimate.costUsd ? `、约 $${rec.estimate.costUsd}` : ''}` +
          (files.length
            ? `\n结果文件：${files.map((f) => f.projectPath ?? f.name).join('、')}`
            : '');
    const d = this.hub.decisions.find((x) => x.id === rec.decisionId);
    if (d) {
      d.latencyMs = Math.round((rec.metrics.wallSec ?? 0) * 1000);
      d.ok = rec.status === 'succeeded';
    }
    this.log(rec, `结束（${rec.status}）`);
    for (const fn of this.waiters.get(rec.id) ?? []) fn();
    this.waiters.delete(rec.id);
    for (const fn of rec.onDone)
      await Promise.resolve(fn(rec)).catch((err: unknown) =>
        console.warn('[compute] 科研任务回调失败', err),
      );
    await this.provisioner.jobDone(rec.id, rec.status).catch(() => undefined);
  }

  /** 等任务结束（最多 ms 毫秒）；返回是否已结束 */
  waitFor(id: string, ms: number): Promise<boolean> {
    const rec = this.jobs.get(id);
    if (!rec) return Promise.resolve(false);
    if (TERMINAL.has(rec.status) && rec.finishedAt) return Promise.resolve(true);
    return new Promise((res) => {
      const t = setTimeout(() => {
        const list = this.waiters.get(id) ?? [];
        this.waiters.set(
          id,
          list.filter((f) => f !== done),
        );
        res(false);
      }, ms);
      const done = () => {
        clearTimeout(t);
        res(true);
      };
      this.waiters.set(id, [...(this.waiters.get(id) ?? []), done]);
    });
  }

  async cancel(rec: ScienceRec) {
    if (TERMINAL.has(rec.status)) return;
    rec.cancelled = true;
    this.log(rec, '已取消');
    for (const s of rec.slices) {
      if (s.status === 'waiting') {
        s.status = 'cancelled';
        continue;
      }
      const j = s.jobId ? this.hub.jobs.get(s.jobId) : undefined;
      if (j && (j.status === 'queued' || j.status === 'running')) {
        const node = this.hub.live.get(j.nodeId);
        if (node) this.hub.send(node, { type: 'job.cancel', jobId: j.id });
        this.hub.finishJob(j, 'cancelled', null, null);
      }
    }
    if (rec.provisionRowId)
      await this.provisioner.destroy(rec.provisionRowId, '任务取消').catch(() => undefined);
    this.maybeFinish(rec);
  }

  /** 各片日志合并 */
  logOf(rec: ScienceRec): string {
    const lines = [...rec.sysLog];
    for (const s of rec.slices) {
      const j = s.jobId ? this.hub.jobs.get(s.jobId) : undefined;
      if (!j) continue;
      const tag = rec.slices.length > 1 ? `[${s.index + 1}·${s.nodeName}] ` : '';
      for (const l of j.log) lines.push(`${tag}${l.stream === 'system' ? '[研协] ' : ''}${l.text}`);
    }
    return lines.slice(-LOG_LINES).join('\n');
  }
}

function benchmarkSummary(rec: ScienceRec): string {
  const r = rec.results[0];
  const v = (r?.ok ? r.value : null) as {
    score?: number;
    singleScore?: number;
    seconds?: Record<string, number>;
    blas?: string;
  } | null;
  if (!v?.seconds) return `基准测试失败：${rec.error ?? r?.error ?? '没有结果'}`;
  const s = v.seconds;
  return `「${rec.slices[0]?.nodeName}」基准：多线程分 ${v.score}，单核分 ${v.singleScore}（参考机 = 1）；矩阵乘 ${s.matmul}s、FFT ${s.fft}s、解方程 ${s.solve}s、蒙特卡洛 ${s.montecarlo}s；BLAS ${v.blas ?? '未知'}`;
}
