/**
 * 科研计算调度的回放仿真（docs/compute.md §5.3）：用真实节点实测参数，在同一串任务上比较
 * 五种放置策略。不连网、不开云主机，只调用调度器的纯函数（planScienceJob / planScienceJobMulti）。
 *
 *   pnpm --filter @srh/server exec tsx scripts/compute-sim.ts [输出.json] [种子数]
 *
 * 实测参数（出处见 PARAMS 注释）：
 *   - 本机 PC：Intel Core Ultra 9 386H，16 核；空闲时单核分 1.0（11-25 基准 1.042 / 0.998 / 0.982），
 *     CPU 被占满时单核分 0.622（11-25 run2 基准）。
 *   - 云主机 Vultr vc2-4c-8gb：4 vCPU，单核分 0.563，开机到接入 123 秒，$0.0595/小时（按开始的小时计），
 *     32 组伊辛 CPU 511.5 秒 / 墙钟 193.1 秒 → 并行效率 0.66（11-28 线上复测）。
 *   - 任务：二维伊辛温度扫描，每组参数的耗时取 11-28 复测 32 组的真实单组秒数（换算到参考机）。
 * 假设（没有实测，写明）：本机并行效率按云端实测的 0.66；任务到达是泊松过程；每个任务组数从
 *   {8,16,32,64,128} 均匀抽；任务都不声明规模（调度器按每组 18 秒粗估，与线上 agent 的默认一致）；
 *   节点上第 3 个任务排队等待（真实节点程序会拒绝，单独计数为「会被拒」）。
 */
import { writeFileSync } from 'node:fs';
import {
  ScienceProfiles,
  hostKey,
  planScienceJobMulti,
  type ScienceObjective,
} from '../src/modules/compute/multiobj';
import {
  SCIENCE_NODE_SLOTS,
  planScienceJob,
  type CloudOffer,
  type ScienceCandidate,
  type SciencePlacement,
  type ScienceProfile,
} from '../src/modules/compute/science';

// ---------------------------------------------------------------- 实测参数

/** 11-28 复测 32 组伊辛（L=128，16000 次扫描）在 vc2-4c-8gb 上的单组秒数 */
const ISING_CASE_SEC_ON_CLOUD = [
  12.404, 12.53, 11.951, 12.325, 11.889, 13.245, 12.181, 12.976, 11.584, 12.742, 14.16, 14.333,
  13.583, 14.991, 17.028, 16.863, 18.405, 18.695, 20.41, 19.121, 18.825, 19.03, 17.083, 18.8,
  18.473, 17.66, 17.892, 18.396, 19.206, 17.716, 18.546, 18.563,
];
const PARAMS = {
  pc: { cores: 16, singleIdle: 1.0, singleBusy: 0.622, efficiency: 0.66 /* 假设：同云端 */ },
  cloud: {
    plan: 'vc2-4c-8gb',
    vcpus: 4,
    ramGb: 8,
    single: 0.563,
    efficiency: 511.5 / (4 * 193.1),
    bootRealSec: 123,
    /** 调度器自己以为的开机时间（provisioner.ts 里的常量） */
    bootPlannerSec: 240,
    hourlyUsd: 0.0595,
    idleSec: 600,
    maxInstances: 2,
  },
  budgetUsd: 2,
};
/** 参考机（单核分 1）上每组的 CPU 秒 */
const CASE_REF_SEC = ISING_CASE_SEC_ON_CLOUD.map((s) => s * PARAMS.cloud.single);

// ---------------------------------------------------------------- 随机数

function rng(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// ---------------------------------------------------------------- 模型

interface SimJob {
  id: number;
  arrive: number;
  caseCost: number[]; // 每组参考机 CPU 秒
}

interface Task {
  job: SimJob;
  cases: number[]; // 每组参考机 CPU 秒
  cores: number;
  /** 调度器对这一片执行时间的预估（秒）；不预估的策略为 null */
  predSec: number | null;
}

interface SimNode {
  id: string;
  name: string;
  tier: 'pc' | 'cloud';
  cores: number;
  single: number;
  efficiency: number;
  readyAt: number;
  createdAt: number;
  destroyedAt: number | null;
  running: { task: Task; end: number }[];
  queue: Task[];
  lastBusy: number;
}

interface Scenario {
  name: string;
  pcLoad: number; // 0–1，组员自己在用电脑的占用
  jobs: number;
  meanGapSec: number;
}

const SCENARIOS: Scenario[] = [
  { name: '本机空闲', pcLoad: 0.1, jobs: 40, meanGapSec: 360 },
  { name: '本机正忙（组员在用电脑，CPU 80%）', pcLoad: 0.8, jobs: 40, meanGapSec: 360 },
];

type PolicyName =
  | 'local-first'
  | 'cloud-first'
  | 'round-robin'
  | 'rules'
  | 'multi-nohist'
  | 'multi'
  | 'multi-fast'
  | 'multi-cheap';

const POLICIES: { name: PolicyName; label: string }[] = [
  { name: 'local-first', label: '本地优先' },
  { name: 'cloud-first', label: '云端优先' },
  { name: 'round-robin', label: '轮询' },
  { name: 'rules', label: '现有规则（贪心）' },
  { name: 'multi-nohist', label: '多目标（无画像）' },
  { name: 'multi', label: '多目标 + 画像（均衡）' },
  { name: 'multi-fast', label: '多目标 + 画像（偏快）' },
  { name: 'multi-cheap', label: '多目标 + 画像（省钱）' },
];

function makeJobs(sc: Scenario, seed: number): SimJob[] {
  const r = rng(seed);
  const sizes = [8, 16, 32, 64, 128];
  const jobs: SimJob[] = [];
  let t = 0;
  for (let i = 0; i < sc.jobs; i++) {
    t += -Math.log(1 - r()) * sc.meanGapSec;
    const n = sizes[Math.floor(r() * sizes.length)]!;
    const caseCost = Array.from(
      { length: n },
      () => CASE_REF_SEC[Math.floor(r() * CASE_REF_SEC.length)]!,
    );
    jobs.push({ id: i, arrive: t, caseCost });
  }
  return jobs;
}

function taskDuration(node: SimNode, task: Task): number {
  const par = Math.max(1, Math.min(task.cores, task.cases.length));
  const work = task.cases.reduce((s, x) => s + x, 0);
  return work / (node.single * par * node.efficiency);
}

interface Result {
  policy: PolicyName;
  scenario: string;
  seed: number;
  meanSec: number;
  p95Sec: number;
  costUsd: number;
  instances: number;
  wouldReject: number;
  /** 每一片：调度器预估的执行时间与实际执行时间的平均相对误差（只对会预估的策略） */
  predErr: number | null;
  pcCpuHours: number;
}

function simulate(sc: Scenario, policyName: PolicyName, seed: number): Result {
  const jobs = makeJobs(sc, seed);
  const pc: SimNode = {
    id: 'cnd_pc',
    name: '本机 PC',
    tier: 'pc',
    cores: Math.max(1, Math.round(PARAMS.pc.cores * (1 - sc.pcLoad))),
    single: sc.pcLoad >= 0.5 ? PARAMS.pc.singleBusy : PARAMS.pc.singleIdle,
    efficiency: PARAMS.pc.efficiency,
    readyAt: 0,
    createdAt: 0,
    destroyedAt: null,
    running: [],
    queue: [],
    lastBusy: 0,
  };
  const nodes: SimNode[] = [pc];
  const profiles = new ScienceProfiles();
  let spent = 0;
  let instances = 0;
  let wouldReject = 0;
  let rr = 0;
  let pcCpuSec = 0;
  const predErrs: number[] = [];
  const finish = new Map<number, number>();
  const pending = new Map<number, number>(); // job → 未完成片数

  const offer: CloudOffer = {
    plan: PARAMS.cloud.plan,
    vcpus: PARAMS.cloud.vcpus,
    ramGb: PARAMS.cloud.ramGb,
    hourlyUsd: PARAMS.cloud.hourlyUsd,
    bootSec: PARAMS.cloud.bootPlannerSec,
  };
  const billOf = (n: SimNode, until: number) =>
    PARAMS.cloud.hourlyUsd * Math.max(1, Math.ceil((until - n.createdAt) / 3600 - 1e-9));

  const clouds = () => nodes.filter((n) => n.tier === 'cloud' && n.destroyedAt === null);
  const newCloud = (t: number): SimNode | null => {
    if (clouds().length >= PARAMS.cloud.maxInstances) return null;
    if (spent + PARAMS.cloud.hourlyUsd > PARAMS.budgetUsd) return null;
    instances += 1;
    const n: SimNode = {
      id: `cnd_cloud${instances}`,
      name: `Vultr ${PARAMS.cloud.plan}（自动 ${instances}）`,
      tier: 'cloud',
      cores: PARAMS.cloud.vcpus,
      single: PARAMS.cloud.single,
      efficiency: PARAMS.cloud.efficiency,
      readyAt: t + PARAMS.cloud.bootRealSec,
      createdAt: t,
      destroyedAt: null,
      running: [],
      queue: [],
      lastBusy: t + PARAMS.cloud.bootRealSec,
    };
    spent += PARAMS.cloud.hourlyUsd; // 先按 1 小时记，销毁时按实际补齐
    nodes.push(n);
    return n;
  };

  // 调度时节点快照
  const snapshot = (t: number): ScienceCandidate[] =>
    nodes
      .filter((n) => n.destroyedAt === null && n.readyAt <= t)
      .map((n) => ({
        id: n.id,
        name: n.name,
        tier: n.tier,
        mine: true,
        online: true,
        hasPython: true,
        allowScripts: true,
        cores: n.tier === 'pc' ? PARAMS.pc.cores : n.cores,
        memoryGb: n.tier === 'pc' ? 63 : 7.7,
        maxCores: null,
        cpuLoad: n.tier === 'pc' ? sc.pcLoad * 100 : 0,
        running: n.running.length + n.queue.length,
        singleScore: n.single,
        pricePerHourUsd: n.tier === 'cloud' ? PARAMS.cloud.hourlyUsd : null,
        onBattery: false,
      }));

  const enqueue = (n: SimNode, task: Task, t: number) => {
    if (n.readyAt <= t && n.running.length + n.queue.length >= SCIENCE_NODE_SLOTS) wouldReject += 1;
    n.queue.push(task);
    pending.set(task.job.id, (pending.get(task.job.id) ?? 0) + 1);
  };

  const pickCloud = (t: number): SimNode | null => {
    const live = clouds().sort(
      (a, b) => a.running.length + a.queue.length - (b.running.length + b.queue.length),
    );
    const idle = live.find((n) => n.running.length + n.queue.length === 0);
    return idle ?? newCloud(t) ?? live[0] ?? null;
  };

  const place = (job: SimJob, t: number) => {
    const all = job.caseCost;
    const whole = (n: SimNode, cores = n.cores) =>
      enqueue(n, { job, cases: all, cores, predSec: null }, t);
    if (policyName === 'local-first') return whole(pc);
    if (policyName === 'cloud-first') return whole(pickCloud(t) ?? pc);
    if (policyName === 'round-robin') {
      rr += 1;
      return whole(rr % 2 === 0 ? pc : (pickCloud(t) ?? pc));
    }
    const profile: ScienceProfile = {
      kind: 'script',
      privacy: 'cloud-ok',
      cpuHours: null,
      memGb: 1,
      cases: all.length,
      placement: 'auto',
      nodeId: null,
      maxSlices: 8,
      cores: null,
    };
    const canOpen =
      clouds().length < PARAMS.cloud.maxInstances &&
      spent + PARAMS.cloud.hourlyUsd <= PARAMS.budgetUsd;
    const policy = {
      preferLocal: true,
      allowCloud: true,
      cloudBudgetLeftUsd: Math.max(0, PARAMS.budgetUsd - spent),
    };
    const snap = snapshot(t);
    const plan =
      policyName === 'rules'
        ? planScienceJob(profile, snap, policy, canOpen ? offer : null)
        : planScienceJobMulti(
            profile,
            snap,
            policy,
            canOpen ? offer : null,
            (policyName === 'multi-fast'
              ? 'fast'
              : policyName === 'multi-cheap'
                ? 'cheap'
                : 'balanced') as Exclude<ScienceObjective, 'rules'>,
            policyName === 'multi-nohist' ? undefined : profiles.calibration('ising'),
          );
    if (!plan.ok || !plan.placements.length) return whole(pc);
    let start = 0;
    for (const p of plan.placements as SciencePlacement[]) {
      const cases = all.slice(start, start + p.cases);
      start += p.cases;
      let n: SimNode | null;
      if (p.provision) n = newCloud(t) ?? pickCloud(t) ?? pc;
      else n = nodes.find((x) => x.id === p.nodeId) ?? pc;
      // 本机可用核按当前占用折算（与调度器 usableCores 一致）
      enqueue(n, { job, cases, cores: Math.min(p.cores, n.cores), predSec: p.estimateSec }, t);
    }
  };

  // 事件推进：每个节点 FIFO，最多 SCIENCE_NODE_SLOTS 个并行
  const startTasks = (t: number) => {
    for (const n of nodes) {
      if (n.destroyedAt !== null || n.readyAt > t) continue;
      while (n.running.length < SCIENCE_NODE_SLOTS && n.queue.length) {
        const used = n.running.reduce((s, r) => s + r.task.cores, 0);
        const task = n.queue[0]!;
        const cores = Math.min(task.cores, n.cores - used);
        if (cores < 1) break;
        n.queue.shift();
        task.cores = cores;
        n.running.push({ task, end: t + taskDuration(n, task) });
      }
    }
  };

  const events: number[] = jobs.map((j) => j.arrive);
  let ji = 0;
  let t = 0;
  for (let guard = 0; guard < 1_000_000; guard++) {
    startTasks(t);
    // 下一个时间点：任务到达 / 片结束 / 云主机就绪 / 空闲销毁
    const cand: number[] = [];
    if (ji < jobs.length) cand.push(jobs[ji]!.arrive);
    for (const n of nodes) {
      if (n.destroyedAt !== null) continue;
      for (const r of n.running) cand.push(r.end);
      if (n.readyAt > t) cand.push(n.readyAt);
      if (n.tier === 'cloud' && !n.running.length && !n.queue.length && n.readyAt <= t)
        cand.push(n.lastBusy + PARAMS.cloud.idleSec);
    }
    if (!cand.length) break;
    t = Math.max(t, Math.min(...cand));
    // 片结束
    for (const n of nodes) {
      const done = n.running.filter((r) => r.end <= t + 1e-9);
      n.running = n.running.filter((r) => r.end > t + 1e-9);
      for (const r of done) {
        n.lastBusy = t;
        const work = r.task.cases.reduce((s, x) => s + x, 0);
        const cpuSec = work / n.single;
        if (n.tier === 'pc') pcCpuSec += cpuSec;
        const dur = taskDuration(n, r.task);
        if (r.task.predSec !== null) predErrs.push(Math.abs(r.task.predSec - dur) / dur);
        profiles.observe({
          scriptKey: 'ising',
          hostKey: n.tier === 'pc' ? hostKey(n.id) : hostKey(null, PARAMS.cloud.plan),
          cases: r.task.cases.length,
          cores: r.task.cores,
          wallSec: dur,
          cpuSec,
          single: n.single,
        });
        const left = (pending.get(r.task.job.id) ?? 1) - 1;
        pending.set(r.task.job.id, left);
        if (left === 0) finish.set(r.task.job.id, t);
      }
      if (n.running.length || n.queue.length) n.lastBusy = t;
    }
    // 空闲销毁
    for (const n of nodes)
      if (
        n.tier === 'cloud' &&
        n.destroyedAt === null &&
        n.readyAt <= t &&
        !n.running.length &&
        !n.queue.length &&
        t >= n.lastBusy + PARAMS.cloud.idleSec - 1e-9
      ) {
        n.destroyedAt = t;
        spent += billOf(n, t) - PARAMS.cloud.hourlyUsd;
      }
    // 到达
    while (ji < jobs.length && jobs[ji]!.arrive <= t + 1e-9) {
      place(jobs[ji]!, jobs[ji]!.arrive);
      ji += 1;
    }
    if (ji >= jobs.length && finish.size === jobs.length && !clouds().length) break;
  }
  void events;
  const end = t;
  for (const n of clouds()) {
    n.destroyedAt = end;
    spent += billOf(n, end) - PARAMS.cloud.hourlyUsd;
  }
  const lat = jobs.map((j) => (finish.get(j.id) ?? end) - j.arrive).sort((a, b) => a - b);
  return {
    policy: policyName,
    scenario: sc.name,
    seed,
    meanSec: lat.reduce((s, x) => s + x, 0) / lat.length,
    p95Sec: lat[Math.min(lat.length - 1, Math.floor(lat.length * 0.95))]!,
    costUsd: Math.round(spent * 10000) / 10000,
    instances,
    wouldReject,
    predErr: predErrs.length ? predErrs.reduce((s, x) => s + x, 0) / predErrs.length : null,
    pcCpuHours: pcCpuSec / 3600,
  };
}

// ---------------------------------------------------------------- 运行

const out = process.argv[2] ?? 'compute-sim-results.json';
const seeds = Number(process.argv[3] ?? 30);
const rows: Result[] = [];
for (const sc of SCENARIOS)
  for (const p of POLICIES)
    for (let s = 1; s <= seeds; s++) rows.push(simulate(sc, p.name, 1000 + s));

const mean = (xs: number[]) => xs.reduce((s, x) => s + x, 0) / xs.length;
const sd = (xs: number[]) => {
  const m = mean(xs);
  return Math.sqrt(mean(xs.map((x) => (x - m) ** 2)));
};
const summary = SCENARIOS.flatMap((sc) =>
  POLICIES.map((p) => {
    const r = rows.filter((x) => x.scenario === sc.name && x.policy === p.name);
    const pe = r.map((x) => x.predErr).filter((x): x is number => x !== null);
    return {
      scenario: sc.name,
      policy: p.name,
      label: p.label,
      runs: r.length,
      meanMin: +(mean(r.map((x) => x.meanSec)) / 60).toFixed(2),
      meanMinSd: +(sd(r.map((x) => x.meanSec)) / 60).toFixed(2),
      p95Min: +(mean(r.map((x) => x.p95Sec)) / 60).toFixed(2),
      costUsd: +mean(r.map((x) => x.costUsd)).toFixed(4),
      costUsdSd: +sd(r.map((x) => x.costUsd)).toFixed(4),
      instances: +mean(r.map((x) => x.instances)).toFixed(2),
      wouldReject: +mean(r.map((x) => x.wouldReject)).toFixed(2),
      predErrPct: pe.length ? +(mean(pe) * 100).toFixed(1) : null,
      pcCpuHours: +mean(r.map((x) => x.pcCpuHours)).toFixed(2),
    };
  }),
);
writeFileSync(
  out,
  JSON.stringify({ params: PARAMS, scenarios: SCENARIOS, seeds, summary, rows }, null, 2),
);
// eslint-disable-next-line no-console -- 命令行脚本打印结果表
console.table(summary.map(({ runs: _r, policy: _p, ...x }) => x));
