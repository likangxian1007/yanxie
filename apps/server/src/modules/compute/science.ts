import {
  SCIENCE_MAX_CASES,
  type ComputeDataPrivacy,
  type ComputeDecisionCandidate,
  type ComputeTier,
  type ScienceCaseResult,
} from '@srh/shared';

/**
 * 科研计算任务的纯函数部分（docs/compute.md §5）：参数网格展开、按节点吞吐切片、结果合并、
 * 放置决策（本机 / 云端节点 / 临时开云主机）与结果摘要。不碰网络与数据库，便于单测。
 */

export type GridValue = string | number | boolean;
export type CaseParams = Record<string, GridValue>;

/** 参数网格做笛卡尔积（按键的书写顺序，最后一个键变化最快）；空网格 = 一组空参数 */
export function expandGrid(grid: Record<string, GridValue[]> | null | undefined): CaseParams[] {
  const keys = Object.keys(grid ?? {});
  if (!keys.length) return [{}];
  let total = 1;
  for (const k of keys) {
    const n = grid![k]!.length;
    if (!n) throw new Error(`参数 ${k} 没有取值`);
    total *= n;
    if (total > SCIENCE_MAX_CASES)
      throw new Error(`参数网格共 ${total} 组以上，超过上限 ${SCIENCE_MAX_CASES}`);
  }
  let out: CaseParams[] = [{}];
  for (const k of keys) {
    const next: CaseParams[] = [];
    for (const base of out) for (const v of grid![k]!) next.push({ ...base, [k]: v });
    out = next;
  }
  return out;
}

/**
 * 把 n 组参数按权重切成连续区间 [start, end)。权重 = 节点吞吐；每片至少 1 组，
 * 组数少于节点数时只用权重最高的那几个。返回与 weights 同序（未分到的为 null）。
 */
export function sliceCases(n: number, weights: number[]): ([number, number] | null)[] {
  const out: ([number, number] | null)[] = weights.map(() => null);
  if (n <= 0 || !weights.length) return out;
  const order = weights
    .map((w, i) => ({ w: Math.max(w, 1e-6), i }))
    .sort((a, b) => b.w - a.w || a.i - b.i)
    .slice(0, Math.min(n, weights.length));
  const sum = order.reduce((s, x) => s + x.w, 0);
  // 每片先给 1 组，剩下的按权重用最大余数法分
  const rest = n - order.length;
  const exact = order.map((x) => (rest * x.w) / sum);
  const counts = exact.map((e) => 1 + Math.floor(e));
  let left = n - counts.reduce((s, c) => s + c, 0);
  const byRemainder = exact
    .map((e, k) => ({ r: e - Math.floor(e), k }))
    .sort((a, b) => b.r - a.r || a.k - b.k);
  for (const { k } of byRemainder) {
    if (left <= 0) break;
    counts[k]! += 1;
    left -= 1;
  }
  // 区间按原节点顺序排，结果可读
  const assigned = order.map((x, k) => ({ i: x.i, c: counts[k]! })).sort((a, b) => a.i - b.i);
  let start = 0;
  for (const a of assigned) {
    out[a.i] = [start, start + a.c];
    start += a.c;
  }
  return out;
}

/** 合并各片结果：按全局 index 排序、去重（同一组以先到的为准），补上参数 */
export function mergeResults(
  parts: {
    index: number;
    ok: boolean;
    value?: unknown;
    error?: string | null;
    seconds?: number | null;
  }[][],
  cases: CaseParams[],
): ScienceCaseResult[] {
  const seen = new Map<number, ScienceCaseResult>();
  for (const part of parts)
    for (const r of part) {
      if (r.index < 0 || r.index >= cases.length || seen.has(r.index)) continue;
      seen.set(r.index, {
        index: r.index,
        params: cases[r.index]!,
        ok: r.ok,
        ...(r.value !== undefined ? { value: r.value } : {}),
        ...(r.error ? { error: r.error } : {}),
        ...(r.seconds !== undefined && r.seconds !== null ? { seconds: r.seconds } : {}),
      });
    }
  return [...seen.values()].sort((a, b) => a.index - b.index);
}

// ---------------------------------------------------------------- 放置决策

export interface ScienceCandidate {
  id: string;
  name: string;
  tier: ComputeTier;
  /** 节点属于发起人 */
  mine: boolean;
  online: boolean;
  /** 有 Python + numpy */
  hasPython: boolean;
  /** 节点主人允许跑脚本（基准测试不需要） */
  allowScripts: boolean;
  cores: number;
  memoryGb: number;
  maxCores: number | null;
  cpuLoad: number | null;
  running: number;
  /** 基准测试的单核分（参考机 = 1）；没测过为 null */
  singleScore: number | null;
  pricePerHourUsd: number | null;
  onBattery: boolean | null;
}

/** 预算允许时可以临时开的云主机 */
export interface CloudOffer {
  plan: string;
  vcpus: number;
  ramGb: number;
  hourlyUsd: number;
  /** 开机 + 装环境大约多久 */
  bootSec: number;
}

export interface ScienceProfile {
  kind: 'script' | 'benchmark';
  privacy: ComputeDataPrivacy;
  /** 参考机 CPU·小时；null = 没给，按组数粗估 */
  cpuHours: number | null;
  memGb: number;
  cases: number;
  placement: 'auto' | 'local' | 'cloud';
  nodeId: string | null;
  maxSlices: number;
  cores: number | null;
  /** cpuHours 来自历史画像时的说明（写进决策理由） */
  cpuHoursNote?: string;
}

export interface SciencePolicy {
  preferLocal: boolean;
  /** 允许用云端（已有云节点与临时开机） */
  allowCloud: boolean;
  /** 今天还能花在云主机上的钱；null = 不限 */
  cloudBudgetLeftUsd: number | null;
}

export interface SciencePlacement {
  nodeId: string | null;
  nodeName: string;
  cases: number;
  cores: number;
  estimateSec: number;
  costUsd: number;
  /** nodeId 为 null 时：要临时开的云主机 */
  provision?: CloudOffer;
  /** 预估时用的单核分（性能画像记录实测时对照用） */
  single?: number;
}

export interface SciencePlan {
  ok: boolean;
  placements: SciencePlacement[];
  reason: string;
  estimateSec: number | null;
  estimateCostUsd: number | null;
  cpuHours: number;
  candidates: ComputeDecisionCandidate[];
}

/** 没给规模时每组参数按参考机 18 秒（0.005 CPU·小时）粗估 */
export const DEFAULT_CASE_CPU_HOURS = 0.005;
/** 本机算得完的「小任务」：预计 ≤ 10 分钟；用电池或本机繁忙时 ≤ 2 分钟 */
export const SMALL_LOCAL_SEC = 600;
export const SMALL_LOCAL_SEC_CONSTRAINED = 120;
/** 节点程序同时最多跑几个计算任务（tools/compute-node MAX_SCIENCE_JOBS） */
export const SCIENCE_NODE_SLOTS = 2;
/** 云端共享 vCPU 没测过时按参考机的 0.8 估 */
export const DEFAULT_SINGLE: Record<ComputeTier, number> = { pc: 1, private: 1, cloud: 0.8 };

export function fmtSec(s: number | null): string {
  if (s === null || !Number.isFinite(s)) return '未知';
  if (s < 90) return `${Math.max(1, Math.round(s))} 秒`;
  if (s < 5400) return `${Math.round(s / 60)} 分钟`;
  return `${(s / 3600).toFixed(1)} 小时`;
}

export function usableCores(c: ScienceCandidate, want: number | null, byLoad = true): number {
  let n = Math.max(1, c.cores || 1);
  if (c.maxCores) n = Math.min(n, c.maxCores);
  if (want) n = Math.min(n, want);
  // 本机正忙时只算空闲的那部分（基准测试除外：它量的是这台机器，核数要固定，分数才可比）
  if (byLoad && c.tier === 'pc' && c.cpuLoad !== null)
    n = Math.max(1, Math.round(n * (1 - c.cpuLoad / 100)));
  return n;
}

/** 在这个节点上用 cores 个核跑 cases 组、总量 cpuHours 的预计墙钟秒数 */
export function estimateSec(
  single: number,
  cores: number,
  cpuHours: number,
  cases: number,
  totalCases: number,
): number {
  const share = totalCases > 0 ? cpuHours * (cases / totalCases) : cpuHours;
  const par = Math.max(1, Math.min(cores, cases));
  return (share * 3600) / (Math.max(single, 0.05) * par);
}

export const round = (x: number, d = 4) => Math.round(x * 10 ** d) / 10 ** d;

/** 硬约束过滤（两种规划共用）：不满足的写进候选表并注明原因 */
export function filterScienceCandidates(
  profile: Pick<ScienceProfile, 'kind' | 'memGb' | 'nodeId' | 'privacy' | 'placement'>,
  nodes: ScienceCandidate[],
): { ok: ScienceCandidate[]; candidates: ComputeDecisionCandidate[] } {
  const candidates: ComputeDecisionCandidate[] = [];
  const ok: ScienceCandidate[] = [];
  for (const n of nodes) {
    const reject = (why: string) =>
      candidates.push({ nodeId: n.id, name: n.name, score: null, rejected: why });
    if (!n.mine) reject('不是你的节点');
    else if (!n.online) reject('离线');
    else if (!n.hasPython) reject('没有可用的 Python + numpy');
    else if (profile.kind === 'script' && !n.allowScripts) reject('节点主人没有开启 allowScripts');
    else if (n.memoryGb > 0 && profile.memGb > n.memoryGb * 0.9)
      reject(`内存不够（需要 ${profile.memGb} GB）`);
    else if (profile.nodeId && n.id !== profile.nodeId) reject('指定了别的节点');
    else if ((profile.privacy === 'local-only' || profile.placement === 'local') && n.tier !== 'pc')
      reject(profile.privacy === 'local-only' ? '数据仅本机，不能上云' : '指定只在本机算');
    else if (profile.placement === 'cloud' && n.tier === 'pc') reject('指定在云端算');
    else ok.push(n);
  }
  return { ok, candidates };
}

export function planScienceJob(
  profile: ScienceProfile,
  nodes: ScienceCandidate[],
  policy: SciencePolicy,
  offer: CloudOffer | null,
): SciencePlan {
  const cpuHours = profile.cpuHours ?? profile.cases * DEFAULT_CASE_CPU_HOURS;
  const guessNote =
    profile.cpuHours === null ? '（未给规模，按每组 18 秒粗估）' : (profile.cpuHoursNote ?? '');
  const { ok, candidates } = filterScienceCandidates(profile, nodes);
  const single = (n: ScienceCandidate) => n.singleScore ?? DEFAULT_SINGLE[n.tier];
  const throughput = (n: ScienceCandidate) => single(n) * usableCores(n, profile.cores);
  for (const n of ok)
    candidates.push({ nodeId: n.id, name: n.name, score: round(throughput(n), 2) });

  const place = (n: ScienceCandidate, cases: number): SciencePlacement => {
    const cores = usableCores(n, profile.cores, profile.kind !== 'benchmark');
    const est = estimateSec(single(n), cores, cpuHours, cases, profile.cases);
    return {
      nodeId: n.id,
      nodeName: n.name,
      cases,
      cores,
      estimateSec: round(est, 1),
      costUsd: round(((n.pricePerHourUsd ?? 0) * est) / 3600),
      single: single(n),
    };
  };
  const done = (placements: SciencePlacement[], reason: string): SciencePlan => {
    const est = Math.max(...placements.map((p) => p.estimateSec + (p.provision?.bootSec ?? 0)));
    const cost = placements.reduce((s, p) => s + p.costUsd, 0);
    return {
      ok: true,
      placements,
      reason,
      estimateSec: round(est, 1),
      estimateCostUsd: round(cost),
      cpuHours: round(cpuHours),
      candidates,
    };
  };
  const fail = (reason: string): SciencePlan => ({
    ok: false,
    placements: [],
    reason,
    estimateSec: null,
    estimateCostUsd: null,
    cpuHours: round(cpuHours),
    candidates,
  });
  const best = (list: ScienceCandidate[]) =>
    [...list].sort((a, b) => throughput(b) - throughput(a))[0] ?? null;

  // 指定节点（基准测试、或成员点名）
  if (profile.nodeId) {
    const n = ok.find((x) => x.id === profile.nodeId);
    if (!n) return fail('指定的节点不能执行这个任务（见候选的排除原因）');
    const p = place(n, profile.cases);
    return done([p], `按指定在「${n.name}」上执行，预计 ${fmtSec(p.estimateSec)}`);
  }

  const locals = ok.filter((n) => n.tier === 'pc');
  const remotes = ok.filter((n) => n.tier !== 'pc');
  const local = best(locals);

  if (profile.privacy === 'local-only' || profile.placement === 'local') {
    if (!local)
      return fail(
        profile.privacy === 'local-only'
          ? '数据标记为「仅本机」，只能在你自己的个人电脑节点上算，但没有在线且允许脚本的个人电脑节点'
          : '指定只在本机算，但没有在线且可用的个人电脑节点',
      );
    const p = place(local, profile.cases);
    return done(
      [p],
      `${profile.privacy === 'local-only' ? '数据仅本机，原始数据不出本机' : '指定本机'}：在「${local.name}」上用 ${p.cores} 核计算，预计 ${fmtSec(p.estimateSec)}${guessNote}`,
    );
  }

  // 小任务：本机就算完，不花钱
  if (local && profile.placement === 'auto') {
    const constrained = local.onBattery === true || (local.cpuLoad ?? 0) > 70;
    const limit = constrained ? SMALL_LOCAL_SEC_CONSTRAINED : SMALL_LOCAL_SEC;
    const p = place(local, profile.cases);
    if (p.estimateSec <= limit && policy.preferLocal)
      return done(
        [p],
        `小任务（约 ${round(cpuHours, 3)} CPU·小时${guessNote}，本机预计 ${fmtSec(p.estimateSec)}，不超过 ${fmtSec(limit)}${constrained ? '；本机在用电池或正忙，门槛降低' : ''}）：在「${local.name}」上算，不花钱`,
      );
  }

  const busy = local ? (local.cpuLoad ?? 0) > 70 : false;
  const why = local
    ? `本机「${local.name}」预计 ${fmtSec(place(local, profile.cases).estimateSec)}，超过${local.onBattery || busy ? `本机${local.onBattery ? '在用电池' : `正忙（CPU ${Math.round(local.cpuLoad ?? 0)}%）`}时的 ${fmtSec(SMALL_LOCAL_SEC_CONSTRAINED)}` : ` ${fmtSec(SMALL_LOCAL_SEC)}`}小任务门槛`
    : '没有可用的个人电脑节点';

  // 大任务 / 可并行：分给在线的云端 / 私域节点
  if (remotes.length && policy.allowCloud) {
    const use = [...remotes]
      .sort((a, b) => throughput(b) - throughput(a))
      .slice(0, Math.min(profile.maxSlices, profile.cases));
    const ranges = sliceCases(profile.cases, use.map(throughput));
    const placements = use
      .map((n, i) => (ranges[i] ? place(n, ranges[i]![1] - ranges[i]![0]) : null))
      .filter((p): p is SciencePlacement => p !== null);
    const plan = done(
      placements,
      `${why}：参数网格 ${profile.cases} 组切成 ${placements.length} 片，分给 ${placements.map((p) => `「${p.nodeName}」${p.cases} 组`).join('、')}${guessNote}`,
    );
    if (
      policy.cloudBudgetLeftUsd === null ||
      (plan.estimateCostUsd ?? 0) <= policy.cloudBudgetLeftUsd
    )
      return {
        ...plan,
        reason: `${plan.reason}，预计 ${fmtSec(plan.estimateSec)}、约 $${plan.estimateCostUsd}`,
      };
  }

  // 没有在线云节点：预算允许就临时开一台
  if (offer && policy.allowCloud && profile.memGb <= offer.ramGb * 0.9) {
    const cores = Math.min(offer.vcpus, profile.cores ?? offer.vcpus);
    const est = estimateSec(DEFAULT_SINGLE.cloud, cores, cpuHours, profile.cases, profile.cases);
    // 按开始的小时计费：不足 1 小时也按 1 小时
    const cost = offer.hourlyUsd * Math.max(1, Math.ceil((est + offer.bootSec) / 3600 - 1e-9));
    if (policy.cloudBudgetLeftUsd === null || cost <= policy.cloudBudgetLeftUsd) {
      const p: SciencePlacement = {
        nodeId: null,
        nodeName: `Vultr ${offer.plan}（临时开机）`,
        cases: profile.cases,
        cores,
        estimateSec: round(est, 1),
        costUsd: round(cost),
        provision: offer,
      };
      const plan = done([p], '');
      return {
        ...plan,
        reason: `${why}，且没有在线云节点：临时开一台 Vultr ${offer.plan}（${offer.vcpus} vCPU / ${offer.ramGb} GB，$${offer.hourlyUsd}/小时），开机约 ${fmtSec(offer.bootSec)}，计算预计 ${fmtSec(est)}，约 $${plan.estimateCostUsd}，算完空闲即销毁${guessNote}`,
      };
    }
  }

  if (local && profile.placement === 'auto') {
    const p = place(local, profile.cases);
    const cloudWhy = !policy.allowCloud
      ? '策略不允许用云端'
      : remotes.length || offer
        ? '云端预计费用超出今日预算'
        : '没有在线云节点、也没开启按需开机';
    return {
      ...done([p], ''),
      reason: `${why}，但${cloudWhy}：仍在本机算，预计 ${fmtSec(p.estimateSec)}${guessNote}`,
    };
  }
  return fail(
    !policy.allowCloud
      ? '策略不允许用云端，且没有可用的本机节点'
      : '没有可用的云端节点，按需开机未开启或超出预算',
  );
}

// ---------------------------------------------------------------- 摘要

function isNum(x: unknown): x is number {
  return typeof x === 'number' && Number.isFinite(x);
}

/** 给 Agent / 页面的一段结果摘要：成功失败数、耗时、数值结果的范围与最优参数组 */
export function summarizeResults(
  results: ScienceCaseResult[],
  total: number,
  wallSec: number | null,
  cpuSec: number | null,
): string {
  const okN = results.filter((r) => r.ok).length;
  const lines = [
    `${total} 组参数：成功 ${okN}，失败 ${results.length - okN}${results.length < total ? `，缺 ${total - results.length} 组` : ''}；墙钟 ${fmtSec(wallSec)}${cpuSec !== null ? `，CPU ${fmtSec(cpuSec)}` : ''}`,
  ];
  const vals = results.filter(
    (r) => r.ok && r.value && typeof r.value === 'object' && !Array.isArray(r.value),
  );
  const keys = new Set<string>();
  for (const r of vals)
    for (const [k, v] of Object.entries(r.value as object)) if (isNum(v)) keys.add(k);
  const fmt = (p: object) => JSON.stringify(p);
  for (const k of [...keys].slice(0, 6)) {
    const xs = vals
      .map((r) => ({ v: (r.value as Record<string, unknown>)[k], p: r.params }))
      .filter((x): x is { v: number; p: CaseParams } => isNum(x.v));
    if (!xs.length) continue;
    const min = xs.reduce((a, b) => (b.v < a.v ? b : a));
    const max = xs.reduce((a, b) => (b.v > a.v ? b : a));
    const mean = xs.reduce((s, x) => s + x.v, 0) / xs.length;
    lines.push(
      `${k}：最小 ${+min.v.toPrecision(6)}（${fmt(min.p)}），最大 ${+max.v.toPrecision(6)}（${fmt(max.p)}），平均 ${+mean.toPrecision(6)}`,
    );
  }
  if (!keys.size && results.length === 1 && results[0]!.ok && results[0]!.value !== undefined)
    lines.push(`结果：${JSON.stringify(results[0]!.value).slice(0, 600)}`);
  const firstErr = results.find((r) => !r.ok);
  if (firstErr)
    lines.push(
      `首个错误（第 ${firstErr.index} 组 ${fmt(firstErr.params)}）：${(firstErr.error ?? '').slice(0, 300)}`,
    );
  return lines.join('\n');
}
