import { createHash } from 'node:crypto';
import {
  DEFAULT_CASE_CPU_HOURS,
  DEFAULT_SINGLE,
  SCIENCE_NODE_SLOTS,
  estimateSec,
  filterScienceCandidates,
  fmtSec,
  planScienceJob,
  round,
  sliceCases,
  usableCores,
  type CloudOffer,
  type ScienceCandidate,
  type SciencePlacement,
  type SciencePlan,
  type SciencePolicy,
  type ScienceProfile,
} from './science';

/**
 * 科研计算的多目标规划（docs/compute.md §5.3）与节点性能画像。
 *
 * 旧规划（planScienceJob）是按顺序命中的规则：本机 ≤ 10 分钟就本机算，否则切给云节点，
 * 再不行临时开机。这里改成：先列出所有可行放置方案（本机、已有云/私域节点按 1…k 台切片、
 * 本机 + 云节点、临时开机、本机 + 临时开机），对每个方案用画像预测墙钟时间 T 和费用 C，
 * 选 J = w_T·T/T_best + w_C·C/C_unit 最小的方案：
 *   T/T_best  = 比最快方案慢几倍（≥ 1）
 *   C/C_unit  = 花了几个「一台云主机一小时」的钱
 * 权重按目标取：fast 0.8/0.2、balanced 0.5/0.5、cheap 0.2/0.8。
 * 节点已跑满 SCIENCE_NODE_SLOTS 个任务的不参与（旧规划会派过去然后被节点拒掉）。
 *
 * 画像来自真实运行记录（ScienceProfiles.observe）：同一脚本每组参数的参考机 CPU 秒数、
 * 每台节点 / 每种云套餐的实测单核分与并行效率。没有历史时退回声明值或默认粗估。
 * 不做能耗与结果质量两项：我们没有功耗测量；同一脚本在哪台机器跑结果一样，质量不随节点变。
 */

export type ScienceObjective = 'rules' | 'fast' | 'balanced' | 'cheap';

export const OBJECTIVE_WEIGHTS: Record<
  Exclude<ScienceObjective, 'rules'>,
  { time: number; cost: number }
> = {
  fast: { time: 0.8, cost: 0.2 },
  balanced: { time: 0.5, cost: 0.5 },
  cheap: { time: 0.2, cost: 0.8 },
};

const OBJECTIVE_LABEL: Record<Exclude<ScienceObjective, 'rules'>, string> = {
  fast: '偏快',
  balanced: '均衡',
  cheap: '省钱',
};

/** 没有云报价时一个「计费单位」按这个价格折算（美元） */
const FALLBACK_COST_UNIT_USD = 0.06;

// ---------------------------------------------------------------- 性能画像

/** 画像里一台机器（节点 id，或临时开机的云套餐 plan:<名字>） */
export interface HostStat {
  /** 实测单核分（来自节点基准测试） */
  single: number | null;
  /** 并行效率 = CPU 秒 ÷ (核数 × 墙钟秒)，EWMA */
  efficiency: number;
  samples: number;
}

export interface ScriptStat {
  /** 每组参数在参考机（单核分 1）上的 CPU 秒数，EWMA */
  caseRefSec: number;
  samples: number;
}

/** 规划用的画像快照 */
export interface Calibration {
  script: ScriptStat | null;
  host: (key: string) => HostStat | null;
}

export const NO_CALIBRATION: Calibration = { script: null, host: () => null };

const EWMA = 0.3;
const ewma = (old: number, x: number, n: number) => (n === 0 ? x : old * (1 - EWMA) + x * EWMA);

export function scriptKey(script: string | null): string | null {
  return script ? createHash('sha1').update(script).digest('hex').slice(0, 16) : null;
}

export function hostKey(nodeId: string | null, plan?: string | null): string {
  return plan ? `plan:${plan}` : `node:${nodeId}`;
}

/** 一次真实运行（一片）的观测 */
export interface RunObservation {
  scriptKey: string | null;
  hostKey: string;
  cases: number;
  cores: number;
  wallSec: number;
  cpuSec: number | null;
  /** 这台机器的实测单核分；不知道时用预估值 */
  single: number;
}

/**
 * 节点性能画像：只在内存里（与科研任务表一样，主站重启清零），按真实运行结果更新。
 */
export class ScienceProfiles {
  readonly scripts = new Map<string, ScriptStat>();
  readonly hosts = new Map<string, HostStat>();

  observe(o: RunObservation) {
    if (!(o.wallSec > 0) || o.cases <= 0) return;
    const cpu = o.cpuSec ?? o.wallSec * Math.min(o.cores, o.cases);
    if (o.scriptKey) {
      const s = this.scripts.get(o.scriptKey) ?? { caseRefSec: 0, samples: 0 };
      s.caseRefSec = ewma(s.caseRefSec, (cpu * o.single) / o.cases, s.samples);
      s.samples += 1;
      this.scripts.set(o.scriptKey, s);
    }
    const par = Math.max(1, Math.min(o.cores, o.cases));
    const eff = Math.min(1, Math.max(0.05, cpu / (par * o.wallSec)));
    const h = this.hosts.get(o.hostKey) ?? { single: null, efficiency: 1, samples: 0 };
    h.efficiency = ewma(h.efficiency, eff, h.samples);
    h.single = o.single;
    h.samples += 1;
    this.hosts.set(o.hostKey, h);
  }

  calibration(key: string | null): Calibration {
    const script = key ? (this.scripts.get(key) ?? null) : null;
    return { script, host: (k) => this.hosts.get(k) ?? null };
  }
}

// ---------------------------------------------------------------- 规划

export interface MultiOption {
  label: string;
  placements: SciencePlacement[];
  timeSec: number;
  costUsd: number;
  objective?: number;
}

export interface MultiPlan extends SciencePlan {
  objective: ScienceObjective;
  options: MultiOption[];
}

export function planScienceJobMulti(
  profile: ScienceProfile,
  nodes: ScienceCandidate[],
  policy: SciencePolicy,
  offer: CloudOffer | null,
  objective: Exclude<ScienceObjective, 'rules'>,
  cal: Calibration = NO_CALIBRATION,
): MultiPlan {
  // 1. 规模：有同一脚本的历史就用实测，其次声明值，最后默认粗估
  const histHours = cal.script ? (cal.script.caseRefSec * profile.cases) / 3600 : null;
  const cpuHours = histHours ?? profile.cpuHours ?? profile.cases * DEFAULT_CASE_CPU_HOURS;
  const sizeNote =
    histHours !== null
      ? `规模按同一脚本 ${cal.script!.samples} 次实测：每组约 ${round(cal.script!.caseRefSec, 1)} 参考机 CPU 秒`
      : profile.cpuHours !== null
        ? '规模按声明值'
        : '规模没有声明也没有历史，按每组 18 秒粗估';
  const calibrated: ScienceProfile = {
    ...profile,
    cpuHours,
    cpuHoursNote: histHours !== null ? `（${sizeNote}）` : '',
  };

  // 指定节点 / 仅本机 / 指定本机：可选方案只有一种，沿用规则规划（但用校正后的规模）
  if (profile.nodeId || profile.privacy === 'local-only' || profile.placement === 'local') {
    const plan = planScienceJob(calibrated, nodes, policy, offer);
    return { ...plan, objective, options: [] };
  }

  const { ok, candidates } = filterScienceCandidates(profile, nodes);
  const avail: ScienceCandidate[] = [];
  for (const n of ok) {
    if (n.running >= SCIENCE_NODE_SLOTS) {
      candidates.push({
        nodeId: n.id,
        name: n.name,
        score: null,
        rejected: `已在跑 ${n.running} 个任务（节点上限 ${SCIENCE_NODE_SLOTS}）`,
      });
      continue;
    }
    avail.push(n);
  }

  const hostOf = (n: ScienceCandidate) => cal.host(hostKey(n.id));
  const singleOf = (n: ScienceCandidate) =>
    n.singleScore ?? hostOf(n)?.single ?? DEFAULT_SINGLE[n.tier];
  const effOf = (n: ScienceCandidate) => hostOf(n)?.efficiency ?? 1;
  /** 正在跑 1 个任务的节点只算一半的核 */
  const coresOf = (n: ScienceCandidate) => {
    const c = usableCores(n, profile.cores);
    return n.running > 0 ? Math.max(1, Math.floor(c / (1 + n.running))) : c;
  };
  const rate = (n: ScienceCandidate) => singleOf(n) * coresOf(n) * effOf(n);
  for (const n of avail) candidates.push({ nodeId: n.id, name: n.name, score: round(rate(n), 2) });

  const place = (n: ScienceCandidate, cases: number): SciencePlacement => {
    const cores = coresOf(n);
    const est = estimateSec(singleOf(n), cores, cpuHours, cases, profile.cases) / effOf(n);
    return {
      nodeId: n.id,
      nodeName: n.name,
      cases,
      cores,
      estimateSec: round(est, 1),
      costUsd: round(((n.pricePerHourUsd ?? 0) * est) / 3600),
      single: singleOf(n),
    };
  };
  const split = (list: ScienceCandidate[]): SciencePlacement[] => {
    const ranges = sliceCases(profile.cases, list.map(rate));
    return list
      .map((n, i) => (ranges[i] ? place(n, ranges[i]![1] - ranges[i]![0]) : null))
      .filter((p): p is SciencePlacement => p !== null);
  };

  // 临时开机：单核分与并行效率按这个套餐的历史实测，没有就按默认
  const offerHost = offer ? cal.host(hostKey(null, offer.plan)) : null;
  const offerSingle = offerHost?.single ?? DEFAULT_SINGLE.cloud;
  const offerEff = offerHost?.efficiency ?? 1;
  const provisionPlacement = (cases: number): SciencePlacement => {
    const cores = Math.min(offer!.vcpus, profile.cores ?? offer!.vcpus);
    const est = estimateSec(offerSingle, cores, cpuHours, cases, profile.cases) / offerEff;
    const cost = offer!.hourlyUsd * Math.max(1, Math.ceil((est + offer!.bootSec) / 3600 - 1e-9));
    return {
      nodeId: null,
      nodeName: `Vultr ${offer!.plan}（临时开机）`,
      cases,
      cores,
      estimateSec: round(est, 1),
      costUsd: round(cost),
      provision: offer!,
      single: offerSingle,
    };
  };

  const locals = avail.filter((n) => n.tier === 'pc');
  const remotes = avail.filter((n) => n.tier !== 'pc').sort((a, b) => rate(b) - rate(a));
  const local = [...locals].sort((a, b) => rate(b) - rate(a))[0] ?? null;
  const allowLocal = profile.placement !== 'cloud';
  const cloudOk = policy.allowCloud;

  const options: MultiOption[] = [];
  const add = (label: string, placements: SciencePlacement[]) => {
    if (!placements.length) return;
    const timeSec = Math.max(...placements.map((p) => p.estimateSec + (p.provision?.bootSec ?? 0)));
    const costUsd = placements.reduce((s, p) => s + p.costUsd, 0);
    if (policy.cloudBudgetLeftUsd !== null && costUsd > policy.cloudBudgetLeftUsd + 1e-9) return;
    options.push({ label, placements, timeSec: round(timeSec, 1), costUsd: round(costUsd) });
  };

  if (local && allowLocal) add(`本机「${local.name}」`, [place(local, profile.cases)]);
  if (cloudOk) {
    const kMax = Math.min(profile.maxSlices, profile.cases, remotes.length);
    for (let k = 1; k <= kMax; k++) {
      const use = remotes.slice(0, k);
      add(`云/私域节点 ${k} 台`, split(use));
      if (local && allowLocal && k + 1 <= profile.maxSlices && profile.cases > k)
        add(`本机 + 云/私域节点 ${k} 台`, split([local, ...use]));
    }
    const offerFits = offer && profile.memGb <= offer.ramGb * 0.9;
    if (offerFits) {
      add(`临时开一台 ${offer.plan}`, [provisionPlacement(profile.cases)]);
      // 本机先算，云主机开好后分担一部分：找让两边同时结束的切分点
      if (local && allowLocal && profile.cases > 1 && profile.maxSlices >= 2) {
        let best: SciencePlacement[] | null = null;
        let bestT = Infinity;
        for (let x = 1; x < profile.cases; x++) {
          const pl = [place(local, profile.cases - x), provisionPlacement(x)];
          const t = Math.max(pl[0]!.estimateSec, pl[1]!.estimateSec + offer.bootSec);
          if (t < bestT - 1e-9) {
            bestT = t;
            best = pl;
          }
        }
        if (best) add(`本机 + 临时开一台 ${offer.plan}`, best);
      }
    }
  }

  const w = OBJECTIVE_WEIGHTS[objective];
  const fail = (reason: string): MultiPlan => ({
    ok: false,
    placements: [],
    reason,
    estimateSec: null,
    estimateCostUsd: null,
    cpuHours: round(cpuHours),
    candidates,
    objective,
    options,
  });
  if (!options.length)
    return fail(
      !cloudOk && !local
        ? '策略不允许用云端，且没有可用的本机节点'
        : '没有可行的放置方案（节点不可用、跑满，或云端费用超出今日预算）',
    );

  const tBest = Math.min(...options.map((o) => o.timeSec));
  const cUnit = offer?.hourlyUsd ?? Math.max(0, ...remotes.map((n) => n.pricePerHourUsd ?? 0));
  const unit = cUnit > 0 ? cUnit : FALLBACK_COST_UNIT_USD;
  for (const o of options)
    o.objective = round(w.time * (o.timeSec / Math.max(tBest, 1)) + w.cost * (o.costUsd / unit), 3);
  options.sort(
    (a, b) =>
      a.objective! - b.objective! ||
      a.costUsd - b.costUsd ||
      a.placements.length - b.placements.length,
  );
  const pick = options[0]!;
  const alt = options
    .slice(1, 3)
    .map((o) => `${o.label} ${fmtSec(o.timeSec)}/$${o.costUsd}（J=${o.objective}）`)
    .join('；');
  const where = pick.placements.map((p) => `「${p.nodeName}」${p.cases} 组`).join('、');
  return {
    ok: true,
    placements: pick.placements,
    reason:
      `多目标（${OBJECTIVE_LABEL[objective]}，时间权重 ${w.time}、费用权重 ${w.cost}）：` +
      `选 ${pick.label}（${where}），预计 ${fmtSec(pick.timeSec)}、约 $${pick.costUsd}，J=${pick.objective}` +
      `${alt ? `；其次 ${alt}` : ''}。${sizeNote}`,
    estimateSec: pick.timeSec,
    estimateCostUsd: pick.costUsd,
    cpuHours: round(cpuHours),
    candidates,
    objective,
    options,
  };
}
