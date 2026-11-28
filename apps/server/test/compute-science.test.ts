import { createHash } from 'node:crypto';
import { request as httpRequest, createServer, type Server } from 'node:http';
import { fileURLToPath } from 'node:url';
import type { AddressInfo } from 'node:net';
import type { WebSocket } from 'ws';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import type {
  ComputeCloudStatus,
  ComputeDecision,
  ComputeNode,
  ComputeNodeCreated,
  ComputeServerMsg,
  ScienceJob,
  ScienceJobDetail,
} from '@srh/shared';
import { signGatewayToken } from '../src/modules/compute';
import {
  costOf,
  hourlyOf,
  isIntelPlan,
  pickPlan,
  retryableVultr,
  VULTR_RETRY_DELAYS_MS,
  type VultrPlan,
} from '../src/modules/compute/provisioner';
import {
  expandGrid,
  mergeResults,
  planScienceJob,
  sliceCases,
  summarizeResults,
  type ScienceCandidate,
  type ScienceProfile,
} from '../src/modules/compute/science';
import { computeFor, JOB_RECONNECT_GRACE_MS } from '../src/modules/compute/service';
import {
  createGateway,
  fitResult,
  gatewayKeyFromNodeToken,
  localJobRunner,
  runScience,
  scienceTemplates,
  scrubEnv,
  verifyGatewayToken,
} from '../../../tools/compute-node/index.mjs';
import { makeApp, signup, type Session, type TestApp } from './helpers';

const NODE_PROGRAM = fileURLToPath(
  new URL('../../../tools/compute-node/index.mjs', import.meta.url),
);

/**
 * 科研计算（docs/compute.md §5–§6）：调度决策、参数网格切片与合并、Vultr 按需开机（假 API）、
 * 本机网关鉴权与 CORS、脚本模板拒绝。全程不调用真实 Vultr，也不起 Python。
 */

// ---------------------------------------------------------------- 调度决策

const node = (over: Partial<ScienceCandidate> = {}): ScienceCandidate => ({
  id: 'cnd_local',
  name: '我的 Ultra 笔记本',
  tier: 'pc',
  mine: true,
  online: true,
  hasPython: true,
  allowScripts: true,
  cores: 8,
  memoryGb: 32,
  maxCores: null,
  cpuLoad: 10,
  running: 0,
  singleScore: 1,
  pricePerHourUsd: null,
  onBattery: false,
  ...over,
});
const cloud = (id: string, over: Partial<ScienceCandidate> = {}) =>
  node({
    id,
    name: `云 ${id}`,
    tier: 'cloud',
    cores: 4,
    cpuLoad: 0,
    pricePerHourUsd: 0.036,
    singleScore: 0.8,
    ...over,
  });

const profile = (over: Partial<ScienceProfile> = {}): ScienceProfile => ({
  kind: 'script',
  privacy: 'cloud-ok',
  cpuHours: 0.01,
  memGb: 1,
  cases: 10,
  placement: 'auto',
  nodeId: null,
  maxSlices: 8,
  cores: null,
  ...over,
});
const POLICY = { preferLocal: true, allowCloud: true, cloudBudgetLeftUsd: 5 };
const OFFER = { plan: 'vc2-4c-8gb', vcpus: 4, ramGb: 8, hourlyUsd: 0.06, bootSec: 240 };

describe('科研计算调度', () => {
  it('仅本机数据只去自己的个人电脑，哪怕任务很大、有云节点', () => {
    const plan = planScienceJob(
      profile({ privacy: 'local-only', cpuHours: 50, cases: 100 }),
      [node(), cloud('c1'), cloud('c2')],
      POLICY,
      OFFER,
    );
    expect(plan.ok).toBe(true);
    expect(plan.placements.map((p) => p.nodeId)).toEqual(['cnd_local']);
    expect(plan.reason).toContain('仅本机');
    expect(plan.candidates.find((c) => c.nodeId === 'c1')?.rejected).toContain('不能上云');
  });

  it('仅本机数据但没有可用的本机节点：拒绝，不上云', () => {
    const plan = planScienceJob(
      profile({ privacy: 'local-only' }),
      [node({ online: false }), cloud('c1')],
      POLICY,
      OFFER,
    );
    expect(plan.ok).toBe(false);
    expect(plan.reason).toContain('仅本机');
  });

  it('小任务在本机算，不花钱，并给出预计耗时', () => {
    const plan = planScienceJob(
      profile({ cpuHours: 0.2, cases: 40 }),
      [node(), cloud('c1')],
      POLICY,
      OFFER,
    );
    expect(plan.placements).toHaveLength(1);
    expect(plan.placements[0]!.nodeId).toBe('cnd_local');
    expect(plan.estimateCostUsd).toBe(0);
    expect(plan.estimateSec).toBeGreaterThan(0);
    expect(plan.reason).toContain('小任务');
  });

  it('用电池时小任务门槛降低：同一任务改去云端', () => {
    const p = profile({ cpuHours: 0.5, cases: 40 });
    expect(planScienceJob(p, [node(), cloud('c1')], POLICY, null).placements[0]!.nodeId).toBe(
      'cnd_local',
    );
    const onBattery = planScienceJob(p, [node({ onBattery: true }), cloud('c1')], POLICY, null);
    expect(onBattery.placements[0]!.nodeId).toBe('c1');
    expect(onBattery.reason).toContain('在用电池');
    const busy = planScienceJob(p, [node({ cpuLoad: 90 }), cloud('c1')], POLICY, null);
    expect(busy.reason).toContain('正忙（CPU 90%）');
  });

  it('大任务按吞吐切片分给多个云节点，记录费用', () => {
    const plan = planScienceJob(
      profile({ cpuHours: 20, cases: 100 }),
      [node(), cloud('c1', { cores: 8 }), cloud('c2', { cores: 4 })],
      POLICY,
      null,
    );
    expect(plan.placements.map((p) => p.nodeId)).toEqual(['c1', 'c2']);
    expect(plan.placements.reduce((s, p) => s + p.cases, 0)).toBe(100);
    expect(plan.placements[0]!.cases).toBeGreaterThan(plan.placements[1]!.cases);
    expect(plan.estimateCostUsd).toBeGreaterThan(0);
    expect(plan.reason).toMatch(/切成 2 片/);
  });

  it('没有在线云节点时，预算允许就临时开机；超预算则留在本机', () => {
    const big = profile({ cpuHours: 4, cases: 50 });
    const plan = planScienceJob(big, [node()], POLICY, OFFER);
    expect(plan.placements[0]!.provision?.plan).toBe('vc2-4c-8gb');
    expect(plan.reason).toContain('临时开一台');
    const poor = planScienceJob(big, [node()], { ...POLICY, cloudBudgetLeftUsd: 0.01 }, OFFER);
    expect(poor.placements[0]!.nodeId).toBe('cnd_local');
    expect(poor.reason).toContain('超出今日预算');
  });

  it('没开 allowScripts 的节点不接脚本任务，但能跑基准测试', () => {
    const n = node({ allowScripts: false });
    const script = planScienceJob(profile(), [n], POLICY, null);
    expect(script.ok).toBe(false);
    expect(script.candidates[0]!.rejected).toContain('allowScripts');
    const bench = planScienceJob(
      profile({ kind: 'benchmark', nodeId: 'cnd_local', cases: 1 }),
      [n],
      POLICY,
      null,
    );
    expect(bench.ok).toBe(true);
  });

  it('基准测试用固定核数（不按本机当前负载缩减），分数才可比', () => {
    const busy = node({ cpuLoad: 100, maxCores: null });
    const bench = planScienceJob(
      profile({ kind: 'benchmark', nodeId: 'cnd_local', cases: 1 }),
      [busy],
      POLICY,
      null,
    );
    expect(bench.placements[0]!.cores).toBe(busy.cores);
    const script = planScienceJob(profile({ placement: 'local' }), [busy], POLICY, null);
    expect(script.placements[0]!.cores).toBe(1);
  });

  it('基准分高的节点预计更快', () => {
    const slow = planScienceJob(
      profile({ cpuHours: 0.1 }),
      [node({ singleScore: 0.5 })],
      POLICY,
      null,
    );
    const fast = planScienceJob(
      profile({ cpuHours: 0.1 }),
      [node({ singleScore: 2 })],
      POLICY,
      null,
    );
    expect(fast.estimateSec!).toBeLessThan(slow.estimateSec!);
  });
});

// ---------------------------------------------------------------- 网格切片与合并

describe('参数网格', () => {
  it('笛卡尔积，最后一个键变化最快；空网格 = 一组', () => {
    expect(expandGrid({ a: [1, 2], b: ['x', 'y'] })).toEqual([
      { a: 1, b: 'x' },
      { a: 1, b: 'y' },
      { a: 2, b: 'x' },
      { a: 2, b: 'y' },
    ]);
    expect(expandGrid(null)).toEqual([{}]);
    expect(() =>
      expandGrid({
        a: Array.from({ length: 100 }, (_, i) => i),
        b: Array.from({ length: 100 }, (_, i) => i),
      }),
    ).toThrow(/上限/);
  });

  it('按权重切成连续区间，覆盖全部、不重叠；组数少于节点数时只用快的', () => {
    const r = sliceCases(10, [1, 3, 1]);
    expect(r).toEqual([
      [0, 3],
      [3, 8],
      [8, 10],
    ]);
    expect(sliceCases(2, [1, 5, 3])).toEqual([null, [0, 1], [1, 2]]);
    for (const [n, w] of [
      [97, [1.3, 0.7, 2.2, 0.1]],
      [5, [1, 1, 1, 1, 1, 1, 1]],
    ] as const) {
      const ranges = sliceCases(n, [...w]).filter(Boolean) as [number, number][];
      expect(ranges.reduce((s, [a, b]) => s + b - a, 0)).toBe(n);
      ranges.forEach(([a, b], i) => {
        expect(b).toBeGreaterThan(a);
        if (i) expect(a).toBe(ranges[i - 1]![1]);
      });
    }
  });

  it('合并：按 index 排序、去重、补参数；摘要给出最优参数组', () => {
    const cases = expandGrid({ T: [1, 2, 3] });
    const merged = mergeResults(
      [
        [
          { index: 2, ok: true, value: { energy: -3 } },
          { index: 0, ok: true, value: { energy: -1 } },
        ],
        [
          { index: 1, ok: false, error: 'boom' },
          { index: 2, ok: true, value: { energy: 99 } },
          { index: 7, ok: true },
        ],
      ],
      cases,
    );
    expect(merged.map((r) => r.index)).toEqual([0, 1, 2]);
    expect(merged[2]).toMatchObject({ params: { T: 3 }, value: { energy: -3 } });
    const s = summarizeResults(merged, 3, 12, 30);
    expect(s).toContain('成功 2，失败 1');
    expect(s).toContain('energy：最小 -3（{"T":3}）');
    expect(s).toContain('boom');
  });
});

// ---------------------------------------------------------------- Vultr（假 API）

const PLANS: VultrPlan[] = [
  {
    id: 'vc2-1c-1gb',
    vcpu_count: 1,
    ram: 1024,
    monthly_cost: 5,
    hourly_cost: 0.007,
    locations: ['nrt'],
  },
  {
    id: 'vc2-2c-4gb',
    vcpu_count: 2,
    ram: 4096,
    monthly_cost: 20,
    hourly_cost: 0.03,
    locations: ['nrt'],
  },
  {
    id: 'vc2-4c-8gb',
    vcpu_count: 4,
    ram: 8192,
    monthly_cost: 40,
    hourly_cost: 0.06,
    locations: ['nrt'],
  },
  {
    id: 'vhp-4c-8gb-amd',
    vcpu_count: 4,
    ram: 8192,
    monthly_cost: 30,
    hourly_cost: 0.045,
    locations: ['nrt'],
  },
  {
    id: 'vhp-4c-8gb-intel',
    vcpu_count: 4,
    ram: 8192,
    monthly_cost: 36,
    hourly_cost: 0.054,
    locations: ['nrt'],
  },
  { id: 'vhf-4c-16gb', vcpu_count: 4, ram: 16384, monthly_cost: 96, locations: ['ewr'] },
  { id: 'vcg-a100-1c', vcpu_count: 12, ram: 98304, monthly_cost: 1000, locations: ['nrt'] },
];

describe('Vultr 套餐选择', () => {
  it('只选 Intel 套餐里装得下的最便宜的（排除 AMD / GPU / 其他机房）', () => {
    expect(isIntelPlan('vhp-4c-8gb-amd')).toBe(false);
    expect(isIntelPlan('vcg-a100-1c')).toBe(false);
    expect(pickPlan(PLANS, 'nrt', 4, 4)?.id).toBe('vhp-4c-8gb-intel');
    expect(pickPlan(PLANS, 'nrt', 2, 2)?.id).toBe('vc2-2c-4gb');
    expect(pickPlan(PLANS, 'nrt', 4, 12)).toBeNull();
    expect(hourlyOf(PLANS[5]!)).toBeCloseTo(96 / 672, 3);
    // 真机账单：vc2-4c-8gb 月价 $40、/plans 的 hourly_cost $0.055，实际按 $0.0595/小时计
    expect(
      hourlyOf({
        id: 'vc2-4c-8gb',
        vcpu_count: 4,
        ram: 8192,
        monthly_cost: 40,
        hourly_cost: 0.055,
      }),
    ).toBe(0.0595);
  });

  it('费用 = 开始的小时数 × 单价（不足 1 小时按 1 小时）；没拿到实例 id 不计费', () => {
    const createdAt = new Date('2026-01-01T00:00:00Z');
    const destroyedAt = new Date('2026-01-01T00:30:00Z');
    expect(costOf({ hourlyUsd: 0.06, createdAt, destroyedAt, instanceId: 'i' })).toBe(0.06);
    const later = new Date('2026-01-01T01:01:00Z');
    expect(costOf({ hourlyUsd: 0.06, createdAt, destroyedAt: later, instanceId: 'i' })).toBe(0.12);
    expect(costOf({ hourlyUsd: 0.06, createdAt, destroyedAt, instanceId: null })).toBe(0);
  });
});

/** 假 Vultr：记录请求；实例带不带我们的标签由 foreign 决定 */
function fakeVultr() {
  const calls: { method: string; path: string; body: Record<string, unknown> | null }[] = [];
  const instances = new Map<string, { id: string; tags: string[]; label: string }>();
  instances.set('foreign-1', { id: 'foreign-1', tags: ['prod'], label: 'my-website' });
  let seq = 0;
  const fetchImpl = async (url: string, init?: RequestInit) => {
    const u = new URL(url);
    expect(u.host).toBe('vultr.invalid'); // 绝不打到真实 API
    const method = init?.method ?? 'GET';
    const path = u.pathname.replace(/^\/v2/u, '') + u.search;
    const body = init?.body ? (JSON.parse(String(init.body)) as Record<string, unknown>) : null;
    calls.push({ method, path, body });
    const json = (x: unknown, status = 200) =>
      new Response(JSON.stringify(x), { status, headers: { 'content-type': 'application/json' } });
    if (method === 'GET' && path.startsWith('/plans')) return json({ plans: PLANS });
    if (method === 'POST' && path === '/instances') {
      const id = `inst-${++seq}`;
      instances.set(id, { id, tags: body!.tags as string[], label: String(body!.label) });
      return json({ instance: { id } }, 202);
    }
    const m = /^\/instances\/([\w-]+)$/u.exec(path);
    if (m && method === 'GET') {
      const inst = instances.get(m[1]!);
      return inst ? json({ instance: inst }) : json({ error: 'not found' }, 404);
    }
    if (m && method === 'DELETE') {
      instances.delete(m[1]!);
      return new Response(null, { status: 204 });
    }
    return json({ error: 'unexpected' }, 400);
  };
  return { calls, instances, fetchImpl };
}

// ---------------------------------------------------------------- 主站 + 假节点

const SCI_HELLO = {
  type: 'hello',
  protocol: 1,
  agentVersion: '0.2.0',
  os: 'Windows 11',
  hardware: { cpu: 'Intel(R) Core(TM) Ultra 7 258V', cores: 8, memoryGb: 32, gpus: [], npu: null },
  devices: ['CPU'],
  services: [],
  executors: ['python'],
  labels: [],
  templates: [
    { name: 'science-benchmark', params: [] },
    { name: 'python-script', params: [] },
  ],
  python: { version: '3.12.10', numpy: '2.2.0', scipy: '1.15.0', blas: 'mkl-sdl', mkl: true },
  science: { allowScripts: true },
};

interface SciNode {
  ws: WebSocket;
  got: ComputeServerMsg[];
  send: (m: unknown) => void;
}

/** 假节点：收到 job.start 就把每组参数的 x 翻倍当结果回传（基准测试回一组固定秒数） */
async function connectSci(
  t: TestApp,
  token: string,
  hello: Record<string, unknown> = {},
  opts: { hold?: boolean } = {},
): Promise<SciNode> {
  const got: ComputeServerMsg[] = [];
  const box: { ws?: WebSocket } = {};
  const send = (x: unknown) => box.ws!.send(JSON.stringify(x));
  const ws = await t.app.injectWS(
    '/api/v1/compute/ws',
    { headers: { authorization: `Bearer ${token}` } },
    {
      onInit: (socket) =>
        socket.on('message', (raw) => {
          const m = JSON.parse(raw.toString()) as ComputeServerMsg;
          got.push(m);
          if (m.type !== 'job.start') return;
          send({ type: 'job.status', jobId: m.jobId, status: 'running' });
          if (opts.hold) return;
          send({
            type: 'job.log',
            jobId: m.jobId,
            stream: 'stdout',
            text: `got ${m.payload?.cases.length} cases`,
          });
          const bench = m.template === 'science-benchmark';
          send({
            type: 'job.result',
            jobId: m.jobId,
            metrics: { wallSec: 1.5, cpuSec: 6, cores: m.payload?.cores ?? 1 },
            results: bench
              ? [
                  {
                    index: 0,
                    ok: true,
                    value: {
                      score: 1.4,
                      singleScore: 1.2,
                      seconds: { matmul: 0.4, fft: 0.9, solve: 0.3, montecarlo: 0.5 },
                    },
                  },
                ]
              : m.payload!.cases.map((c) => ({
                  index: c.index,
                  ok: true,
                  value: { y: Number(c.params.x) * 2 },
                })),
            files: bench
              ? []
              : [
                  {
                    name: `part${m.payload!.sliceIndex}.csv`,
                    size: 3,
                    base64: Buffer.from('a,b').toString('base64'),
                  },
                ],
            ...(bench
              ? {
                  benchmark: {
                    score: 1.4,
                    singleScore: 1.2,
                    seconds: { matmul: 0.4, fft: 0.9, solve: 0.3, montecarlo: 0.5 },
                    threads: 8,
                    numpy: '2.2.0',
                    blas: 'mkl-sdl',
                  },
                }
              : {}),
          });
          send({ type: 'job.status', jobId: m.jobId, status: 'succeeded', exitCode: 0 });
        }),
    },
  );
  box.ws = ws;
  send({ ...SCI_HELLO, ...hello });
  await waitUntil(() => got.some((m) => m.type === 'welcome'));
  return { ws, got, send };
}

async function waitUntil(fn: () => boolean | Promise<boolean>, ms = 5000) {
  const end = Date.now() + ms;
  while (!(await fn())) {
    if (Date.now() > end) throw new Error('等待超时');
    await new Promise((r) => setTimeout(r, 10));
  }
}

async function addNode(s: Session, tier: 'pc' | 'cloud' = 'pc') {
  const res = await s.req('POST', '/compute/nodes', {
    name: tier === 'pc' ? '我的笔记本' : '云节点',
    tier,
  });
  expect(res.statusCode).toBe(201);
  return res.json<ComputeNodeCreated>();
}

async function jobDone(s: Session, id: string) {
  let detail: ScienceJobDetail | null = null;
  await waitUntil(async () => {
    detail = (await s.req('GET', `/compute/science-jobs/${id}`)).json<ScienceJobDetail>();
    return (
      ['succeeded', 'failed', 'cancelled'].includes(detail.job.status) &&
      Boolean(detail.job.finishedAt)
    );
  });
  return detail!;
}

describe('科研计算任务（主站 + 假节点）', () => {
  let t: TestApp;
  const vultr = fakeVultr();
  beforeAll(async () => {
    t = await makeApp({
      COMPUTE_NODES_ENABLED: 'true',
      COMPUTE_SERVER_URL: 'http://srh.test',
      VULTR_API_KEY: 'test-key-not-real',
      VULTR_API_URL: 'http://vultr.invalid/v2',
      COMPUTE_CLOUD_BUDGET_USD_PER_DAY: '1',
      COMPUTE_CLOUD_REGION: 'nrt',
    });
    computeFor(t.config)!.provisioner!.fetchImpl = vultr.fetchImpl;
  }, 60_000);
  afterAll(async () => {
    await t.close();
  });
  afterEach(() => {
    for (const n of computeFor(t.config)!.live.values()) n.socket.terminate();
  });

  it('普通任务接口拒绝内置科研模板；没开 allowScripts 的节点拒绝脚本任务并记决策', async () => {
    const s = await signup(t.app);
    const created = await addNode(s);
    await connectSci(t, created.token, {
      templates: [{ name: 'science-benchmark', params: [] }],
      science: { allowScripts: false },
    });
    const raw = await s.req('POST', '/compute/jobs', { template: 'python-script', params: {} });
    expect(raw.statusCode).toBe(422);
    const res = await s.req('POST', '/compute/science-jobs', {
      title: 't',
      script: 'print(1)',
      placement: 'local',
    });
    expect(res.statusCode).toBe(409);
    expect(res.json<{ error: { message: string } }>().error.message).toContain('本机');
    const ds = (await s.req('GET', '/compute/decisions?limit=5')).json<{
      decisions: ComputeDecision[];
    }>().decisions;
    expect(ds[0]).toMatchObject({ task: 'science-job', ok: false });
    expect(ds[0]!.candidates[0]!.rejected).toContain('allowScripts');
  });

  it('基准测试：结果存进节点信息，节点列表能看到 MKL 与分数', async () => {
    const s = await signup(t.app);
    const created = await addNode(s);
    await connectSci(t, created.token);
    const res = await s.req('POST', `/compute/nodes/${created.node.id}/benchmark`);
    expect(res.statusCode).toBe(201);
    const d = await jobDone(s, res.json<{ job: ScienceJob }>().job.id);
    expect(d.job.status).toBe('succeeded');
    expect(d.job.summary).toContain('单核分 1.2');
    const n = (await s.req('GET', '/compute/nodes'))
      .json<{ nodes: ComputeNode[] }>()
      .nodes.find((x) => x.id === created.node.id)!;
    expect(n.python?.mkl).toBe(true);
    expect(n.benchmark).toMatchObject({ score: 1.4, singleScore: 1.2, threads: 8 });
  });

  it('大参数网格切片分给两个云节点，结果按组合并、文件分片命名、决策带预计耗时与费用', async () => {
    const s = await signup(t.app);
    const a = await addNode(s, 'cloud');
    const b = await addNode(s, 'cloud');
    const na = await connectSci(t, a.token, {
      science: { allowScripts: true, pricePerHourUsd: 0.06 },
    });
    const nb = await connectSci(t, b.token, {
      science: { allowScripts: true, pricePerHourUsd: 0.06 },
    });
    const res = await s.req('POST', '/compute/science-jobs', {
      title: '扫描 x',
      script: 'def run(params):\n    return {"y": params["x"] * 2}\n',
      grid: { x: [1, 2, 3, 4, 5, 6, 7, 8, 9, 10] },
      estimate: { cpuHours: 10, memGb: 1 },
    });
    expect(res.statusCode).toBe(201);
    const d = await jobDone(s, res.json<{ job: ScienceJob }>().job.id);
    expect(d.job.status).toBe('succeeded');
    expect(d.job.slices).toHaveLength(2);
    expect(d.job.results.map((r) => r.index)).toEqual([0, 1, 2, 3, 4, 5, 6, 7, 8, 9]);
    expect(d.job.results[9]).toMatchObject({ params: { x: 10 }, value: { y: 20 } });
    expect(d.job.files.map((f) => f.name).sort()).toEqual(['slice1/part0.csv', 'slice2/part1.csv']);
    expect(d.job.summary).toContain('y：最小 2');
    expect(d.log).toContain('got 5 cases');
    // 两片各发了 5 组，且 job.start 带了脚本
    const starts = [na, nb].map((n) => n.got.find((m) => m.type === 'job.start')) as Extract<
      ComputeServerMsg,
      { type: 'job.start' }
    >[];
    expect(starts.map((m) => m.payload!.cases.length)).toEqual([5, 5]);
    expect(starts[0]!.payload!.script).toContain('def run');
    const ds = (await s.req('GET', '/compute/decisions?limit=5')).json<{
      decisions: ComputeDecision[];
    }>().decisions;
    expect(ds[0]).toMatchObject({ task: 'science-job', ok: true, jobId: d.job.id });
    expect(ds[0]!.estimateSec).toBeGreaterThan(0);
    expect(ds[0]!.estimateCostUsd).toBeGreaterThan(0);
    expect(ds[0]!.placements).toHaveLength(2);
  });

  it('仅本机输入：只发到自己的个人电脑，内容不经过云节点', async () => {
    const s = await signup(t.app);
    const pc = await addNode(s, 'pc');
    const c = await addNode(s, 'cloud');
    const npc = await connectSci(t, pc.token);
    const nc = await connectSci(t, c.token);
    const res = await s.req('POST', '/compute/science-jobs', {
      script: 'def run(params):\n    return {"y": params["x"]}\n',
      grid: { x: [1, 2] },
      inputs: [{ name: 'secret.csv', content: 'id,dose\n1,3', privacy: 'local-only' }],
      estimate: { cpuHours: 100, memGb: 1 },
    });
    expect(res.statusCode).toBe(201);
    const d = await jobDone(s, res.json<{ job: ScienceJob }>().job.id);
    expect(d.job).toMatchObject({ status: 'succeeded', privacy: 'local-only' });
    expect(npc.got.some((m) => m.type === 'job.start')).toBe(true);
    expect(nc.got.some((m) => m.type === 'job.start')).toBe(false);
  });

  it('没有云节点的大任务：用假 Vultr 临时开机（带标签），云主机注册接入后执行，算完销毁并计费；不碰别的实例', async () => {
    const s = await signup(t.app);
    const pc = await addNode(s, 'pc');
    await connectSci(t, pc.token);
    const res = await s.req('POST', '/compute/science-jobs', {
      script: 'def run(params):\n    return {"y": params["x"]}\n',
      grid: { x: [1, 2, 3] },
      estimate: { cpuHours: 3, memGb: 2 },
    });
    expect(res.statusCode).toBe(201);
    const job = res.json<{ job: ScienceJob }>().job;
    expect(job.slices[0]!.nodeName).toContain('临时开机');
    await waitUntil(() => vultr.calls.some((c) => c.method === 'POST'));
    const create = vultr.calls.find((c) => c.method === 'POST')!;
    expect(create.body).toMatchObject({ region: 'nrt', tags: ['srh-compute'] });
    expect(String(create.body!.plan)).toMatch(/^(vc2-|vhf-|vhp-.*-intel$)/u);
    expect(String(create.body!.label)).toMatch(/^srh-cci_/u);
    const userData = Buffer.from(String(create.body!.user_data), 'base64').toString('utf8');
    expect(userData).not.toContain('test-key-not-real');
    const code = /SRH_ENROLL=(cen_[\w-]+)/u.exec(userData)![1]!;
    const rowId = /"cloudInstanceId": "(cci_\w+)"/u.exec(userData)![1]!;

    // 一次性注册码换节点令牌，第二次无效
    const enr = await t.app.inject({
      method: 'POST',
      url: '/api/v1/compute/enroll',
      payload: { code },
    });
    expect(enr.statusCode).toBe(200);
    const { token, nodeId } = enr.json<{ token: string; nodeId: string }>();
    expect(
      (await t.app.inject({ method: 'POST', url: '/api/v1/compute/enroll', payload: { code } }))
        .statusCode,
    ).toBe(401);

    const vm = await connectSci(t, token, {
      science: { allowScripts: true, cloudInstanceId: rowId, pricePerHourUsd: 0.06 },
    });
    const d = await jobDone(s, job.id);
    expect(d.job.status).toBe('succeeded');
    expect(d.job.slices[0]!.nodeId).toBe(nodeId);
    expect(vm.got.some((m) => m.type === 'job.start')).toBe(true);
    await waitUntil(() => vultr.calls.some((c) => c.method === 'DELETE'));
    const st = (await s.req('GET', '/compute/cloud')).json<ComputeCloudStatus>();
    expect(st).toMatchObject({ enabled: true, provider: 'vultr', budgetPerDayUsd: 1 });
    expect(st.instances[0]).toMatchObject({ id: rowId, status: 'destroyed' });
    expect(st.instances[0]!.costUsd).toBeGreaterThanOrEqual(0);
    // 别的实例从没被 GET / DELETE 过；销毁后节点令牌已吊销
    expect(vultr.calls.filter((c) => c.path.includes('foreign-1'))).toEqual([]);
    expect(vultr.instances.has('foreign-1')).toBe(true);
    const nodes = (await s.req('GET', '/compute/nodes')).json<{ nodes: ComputeNode[] }>().nodes;
    expect(nodes.some((n) => n.id === nodeId)).toBe(false);
  });

  it('销毁前核对标签：没有 srh-compute 标签的实例拒绝销毁', async () => {
    const hub = computeFor(t.config)!;
    const prov = hub.provisioner!;
    const s = await signup(t.app);
    const row = await prov.create(
      s.user.id,
      { plan: 'vc2-1c-1gb', vcpus: 1, ramGb: 1, hourlyUsd: 0.007, bootSec: 1 },
      '测试',
    );
    // 有人把实例的标签改掉了
    vultr.instances.get(row.instanceId!)!.tags = ['prod'];
    await expect(prov.destroy(row.id, '测试')).rejects.toThrow(/拒绝销毁/);
    expect(vultr.instances.has(row.instanceId!)).toBe(true);
    vultr.instances.get(row.instanceId!)!.tags = ['srh-compute'];
    await prov.destroy(row.id, '测试');
    expect(vultr.instances.has(row.instanceId!)).toBe(false);
  });

  it('Vultr 拒绝出口 IP（401 Unauthorized IP）时重试；POST 网络错误不重试（免得重复开机）', async () => {
    const prov = computeFor(t.config)!.provisioner!;
    const s = await signup(t.app);
    const row = await prov.create(
      s.user.id,
      { plan: 'vc2-1c-1gb', vcpus: 1, ramGb: 1, hourlyUsd: 0.007, bootSec: 1 },
      '测试',
    );
    const real = prov.fetchImpl;
    let rejected = 0;
    prov.retryDelaysMs = [0, 0];
    prov.fetchImpl = async (url, init) => {
      if ((init?.method ?? 'GET') === 'GET' && url.includes('/instances/') && rejected < 2) {
        rejected++;
        return new Response('{"error":"Unauthorized IP address: 2001:db8::1"}', { status: 401 });
      }
      return real(url, init);
    };
    try {
      await prov.destroy(row.id, '测试');
      expect(rejected).toBe(2);
      expect(vultr.instances.has(row.instanceId!)).toBe(false);
    } finally {
      prov.fetchImpl = real;
      prov.retryDelaysMs = VULTR_RETRY_DELAYS_MS;
    }
    expect(retryableVultr('POST', null)).toBe(false);
    expect(retryableVultr('POST', 503)).toBe(false);
    expect(retryableVultr('POST', 401, 'Unauthorized IP address: 1.2.3.4')).toBe(true);
    expect(retryableVultr('POST', 401, 'Invalid API token')).toBe(false);
    expect(retryableVultr('DELETE', null)).toBe(true);
    expect(retryableVultr('GET', 502)).toBe(true);
    expect(retryableVultr('GET', 404)).toBe(false);
  });

  it('空闲超时的实例被清理', async () => {
    const prov = computeFor(t.config)!.provisioner!;
    const s = await signup(t.app);
    const row = await prov.create(
      s.user.id,
      { plan: 'vc2-1c-1gb', vcpus: 1, ramGb: 1, hourlyUsd: 0.007, bootSec: 1 },
      '测试',
    );
    await prov.sweep(Date.now() + 25 * 60_000);
    expect((await prov.row(row.id))!.status).toBe('destroyed');
  });

  it('节点断线：科研片先挂起，重连后补发结果即成功；重连没接回、超过宽限期才判失败', async () => {
    const s = await signup(t.app);
    const created = await addNode(s);
    const hub = computeFor(t.config)!;
    const submit = async () => {
      const res = await s.req('POST', '/compute/science-jobs', {
        title: '断线',
        script: 'def run(p):\n    return {"y": p["x"]}\n',
        grid: { x: [1, 2] },
        placement: 'local',
      });
      expect(res.statusCode).toBe(201);
      const id = res.json<{ job: ScienceJob }>().job.id;
      let slice = '';
      await waitUntil(async () => {
        const d = (await s.req('GET', `/compute/science-jobs/${id}`)).json<ScienceJobDetail>();
        slice = d.job.slices[0]?.jobId ?? '';
        return Boolean(slice) && hub.jobs.get(slice)?.status === 'running';
      });
      return { id, slice };
    };

    // 1) 断线 → 挂起（不失败）→ 重连时声明还在跑 → 补发结果 → 成功
    const n1 = await connectSci(t, created.token, {}, { hold: true });
    const a = await submit();
    n1.ws.terminate();
    await waitUntil(() => !hub.live.has(created.node.id));
    expect(hub.jobs.get(a.slice)!.status).toBe('running');
    expect(hub.jobs.get(a.slice)!.detachedAt).toBeTypeOf('number');
    const n2 = await connectSci(t, created.token, { runningJobs: [a.slice] }, { hold: true });
    expect(hub.jobs.get(a.slice)!.detachedAt).toBeUndefined();
    n2.send({
      type: 'job.result',
      jobId: a.slice,
      metrics: { wallSec: 1, cpuSec: 1, cores: 1 },
      results: [
        { index: 0, ok: true, value: { y: 1 } },
        { index: 1, ok: true, value: { y: 2 } },
      ],
      files: [],
    });
    n2.send({ type: 'job.status', jobId: a.slice, status: 'succeeded', exitCode: 0 });
    expect((await jobDone(s, a.id)).job.status).toBe('succeeded');

    // 2) 断线后重连但没接回（节点重启过）：宽限期过后判失败
    const b = await submit();
    n2.ws.terminate();
    await waitUntil(() => !hub.live.has(created.node.id));
    await connectSci(t, created.token, { runningJobs: [] }, { hold: true });
    const j = hub.jobs.get(b.slice)!;
    expect(j.status).toBe('running');
    j.detachedAt = Date.now() - JOB_RECONNECT_GRACE_MS - 1;
    (hub as unknown as { sweep(): void }).sweep();
    const d = await jobDone(s, b.id);
    expect(d.job.status).toBe('failed');
    expect(d.log).toContain('等待重连超时');
  });

  it('网关配对令牌只签给自己的个人电脑节点，节点能用自己的令牌验签', async () => {
    const s = await signup(t.app);
    const pc = await addNode(s, 'pc');
    const res = await s.req('GET', `/compute/gateway/token?nodeId=${pc.node.id}`);
    expect(res.statusCode).toBe(200);
    const { token } = res.json<{ token: string }>();
    expect(verifyGatewayToken(token, gatewayKeyFromNodeToken(pc.token))).toMatchObject({
      nodeId: pc.node.id,
      userId: s.user.id,
    });
    expect(verifyGatewayToken(token, gatewayKeyFromNodeToken('cnt_other'))).toBeNull();
    const other = await signup(t.app);
    expect((await other.req('GET', `/compute/gateway/token?nodeId=${pc.node.id}`)).statusCode).toBe(
      404,
    );
  });
});

// ---------------------------------------------------------------- 节点：模板拒绝

describe('节点程序：科研模板', () => {
  const py = { version: '3.12', numpy: '2.2', scipy: null, blas: 'openblas', mkl: false };

  it('没开 allowScripts：hello 不声明 python-script，收到也拒绝（不启动 Python）', async () => {
    expect(scienceTemplates({ pythonInfo: py, allowScripts: false }).map((x) => x.name)).toEqual([
      'science-benchmark',
    ]);
    expect(scienceTemplates({ pythonInfo: py, allowScripts: true }).map((x) => x.name)).toEqual([
      'science-benchmark',
      'python-script',
    ]);
    expect(scienceTemplates({ pythonInfo: null, allowScripts: true })).toEqual([]);
    await expect(
      runScience(
        { pythonInfo: py, allowScripts: false, workRoot: '/nonexistent' },
        { template: 'python-script', payload: { script: 'x' } },
        { log: () => undefined },
      ),
    ).rejects.toThrow(/allowScripts/);
    await expect(
      runScience(
        { pythonInfo: null, allowScripts: true },
        { template: 'python-script', payload: { script: 'x' } },
        { log: () => undefined },
      ),
    ).rejects.toThrow(/numpy/);
  });

  it('主站收过 heartbeat.ack 后沉默（隧道半开）：节点主动重连，重连 hello 带 runningJobs', async () => {
    const { WebSocketServer } = await import('ws');
    const { spawn } = await import('node:child_process');
    const { mkdtempSync, writeFileSync } = await import('node:fs');
    const os = await import('node:os');
    const path = await import('node:path');
    const wss = new WebSocketServer({ port: 0, host: '127.0.0.1' });
    await new Promise((r) => wss.once('listening', r));
    const port = (wss.address() as { port: number }).port;
    const hellos: unknown[] = [];
    let conns = 0;
    wss.on('connection', (sock) => {
      const n = ++conns;
      let acked = false;
      sock.on('message', (raw) => {
        const m = JSON.parse(raw.toString()) as { type: string };
        if (m.type === 'hello') {
          hellos.push(m);
          sock.send(
            JSON.stringify({ type: 'welcome', nodeId: 'cnd_x', name: 'x', heartbeatMs: 5000 }),
          );
        }
        // 第一条连接只回一次 ack，之后沉默但不关连接（模拟隧道半开）
        if (m.type === 'heartbeat' && (n > 1 || !acked)) {
          acked = true;
          sock.send(JSON.stringify({ type: 'heartbeat.ack' }));
        }
      });
    });
    const dir = mkdtempSync(path.join(os.tmpdir(), 'srh-silent-'));
    const cfg = path.join(dir, 'c.json');
    writeFileSync(
      cfg,
      JSON.stringify({
        server: `http://127.0.0.1:${port}`,
        token: 'cnt_test',
        discover: false,
        python: path.join(dir, 'no-python'),
        stateFile: path.join(dir, 's.json'),
      }),
    );
    const child = spawn(process.execPath, [NODE_PROGRAM, '--config', cfg], {
      env: { ...process.env, SRH_SERVER_SILENT_MS: '2000', SRH_NODE_TOKEN: '' },
      stdio: 'ignore',
    });
    try {
      await waitUntil(() => conns >= 2 && hellos.length >= 2, 80_000);
      expect(hellos[1]).toMatchObject({ type: 'hello', runningJobs: [] });
    } finally {
      child.kill();
      wss.close();
    }
  }, 90_000);

  it('结果超过单条消息上限时先丢文件、再截断长结果', () => {
    const notes: string[] = [];
    const big = {
      metrics: {},
      files: [{ name: 'a', size: 3, base64: 'x'.repeat(3000) }],
      results: [{ index: 0, ok: true, value: 'y'.repeat(5000), seconds: 1 }],
    };
    expect(fitResult(big, (t) => notes.push(t), 100_000)).toBe(big);
    const r = fitResult(big, (t) => notes.push(t), 2000);
    expect(r.files).toEqual([]);
    expect(JSON.stringify(r).length).toBeLessThanOrEqual(2000);
    expect((r.results[0] as unknown as { value: { truncated: boolean } }).value.truncated).toBe(
      true,
    );
    expect(notes.length).toBeGreaterThanOrEqual(2);
  });

  it('子进程环境去掉令牌与密钥', () => {
    const env = scrubEnv({
      PATH: '/bin',
      SRH_NODE_TOKEN: 'cnt_x',
      VULTR_API_KEY: 'k',
      GITHUB_TOKEN: 'g',
      HOME: '/h',
    });
    expect(env).toEqual({ PATH: '/bin', HOME: '/h' });
  });
});

// ---------------------------------------------------------------- 本机网关

describe('本机网关', () => {
  const NODE_TOKEN = 'cnt_gateway_test';
  const ORIGIN = 'https://srh.example';
  let gw: Server;
  let upstream: Server;
  let base: string;
  let port: number;
  let upstreamBodies: unknown[];

  beforeAll(async () => {
    upstreamBodies = [];
    upstream = createServer((req, res) => {
      let b = '';
      req.on('data', (c) => (b += c));
      req.on('end', () => {
        upstreamBodies.push(JSON.parse(b));
        res.writeHead(200, { 'content-type': 'application/json' });
        res.end(
          JSON.stringify({ choices: [{ message: { role: 'assistant', content: '本机回答' } }] }),
        );
      });
    });
    await new Promise<void>((r) => upstream.listen(0, '127.0.0.1', r));
    const up = `http://127.0.0.1:${(upstream.address() as AddressInfo).port}/v3`;
    const cfg = {
      allowScripts: false,
      pythonInfo: null,
      gateway: {
        enabled: true,
        port: 0,
        origins: [ORIGIN],
        whisperUrl: null,
        whisperModel: null,
        whisperDevice: null,
      },
    };
    const local = localJobRunner(cfg);
    gw = createGateway({
      cfg,
      key: () => gatewayKeyFromNodeToken(NODE_TOKEN),
      services: () => [{ kind: 'llm', baseUrl: up, model: 'qwen3-4b', device: 'GPU' }],
      health: () => ({ ok: true, app: 'srh-compute-node' }),
      runJob: (b) => local.runJob(b as Record<string, unknown>),
      getJob: (id) => local.getJob(id),
    });
    await new Promise<void>((r) => gw.listen(0, '127.0.0.1', r));
    port = (gw.address() as AddressInfo).port;
    base = `http://127.0.0.1:${port}`;
  });
  afterAll(async () => {
    await new Promise((r) => gw.close(r));
    await new Promise((r) => upstream.close(r));
  });

  const tokenHash = createHash('sha256').update(NODE_TOKEN).digest('hex');
  const good = () => signGatewayToken(tokenHash, 'cnd_1', 'usr_1', Date.now() + 60_000);

  it('/health 不需要令牌；白名单外的 Origin 403 且不回 CORS 头', async () => {
    const ok = await fetch(`${base}/health`, { headers: { origin: ORIGIN } });
    expect(ok.status).toBe(200);
    expect(ok.headers.get('access-control-allow-origin')).toBe(ORIGIN);
    const bad = await fetch(`${base}/health`, { headers: { origin: 'https://evil.example' } });
    expect(bad.status).toBe(403);
    expect(bad.headers.get('access-control-allow-origin')).toBeNull();
  });

  it('预检回 Private-Network-Access 头', async () => {
    const res = await fetch(`${base}/v1/chat/completions`, {
      method: 'OPTIONS',
      headers: {
        origin: ORIGIN,
        'access-control-request-method': 'POST',
        'access-control-request-private-network': 'true',
      },
    });
    expect(res.status).toBe(204);
    expect(res.headers.get('access-control-allow-private-network')).toBe('true');
    expect(res.headers.get('access-control-allow-origin')).toBe(ORIGIN);
    expect(res.headers.get('access-control-allow-headers')).toContain('authorization');
  });

  it('没有 / 伪造 / 过期的配对令牌 401；有效令牌转发到本机模型并补上模型名', async () => {
    const post = (auth?: string) =>
      fetch(`${base}/v1/chat/completions`, {
        method: 'POST',
        headers: {
          origin: ORIGIN,
          'content-type': 'application/json',
          ...(auth ? { authorization: `Bearer ${auth}` } : {}),
        },
        body: JSON.stringify({ messages: [{ role: 'user', content: 'hi' }] }),
      });
    expect((await post()).status).toBe(401);
    expect(
      (await post(signGatewayToken('wrong', 'cnd_1', 'usr_1', Date.now() + 60_000))).status,
    ).toBe(401);
    expect((await post(signGatewayToken(tokenHash, 'cnd_1', 'usr_1', Date.now() - 1))).status).toBe(
      401,
    );
    const ok = await post(good());
    expect(ok.status).toBe(200);
    expect(
      ((await ok.json()) as { choices: { message: { content: string } }[] }).choices[0]!.message
        .content,
    ).toBe('本机回答');
    expect(upstreamBodies.at(-1)).toMatchObject({ model: 'qwen3-4b' });
  });

  it('Host 不是 127.0.0.1 / localhost 时拒绝（防 DNS rebinding）', async () => {
    const status = await new Promise<number>((resolve, reject) => {
      const r = httpRequest(
        { host: '127.0.0.1', port, path: '/health', headers: { host: 'evil.example' } },
        (res) => {
          res.resume();
          resolve(res.statusCode ?? 0);
        },
      );
      r.on('error', reject);
      r.end();
    });
    expect(status).toBe(421);
  });

  it('没配转写时 404；/jobs 本机任务在没开 allowScripts 时失败而不执行', async () => {
    const tr = await fetch(`${base}/v1/audio/transcriptions`, {
      method: 'POST',
      headers: { authorization: `Bearer ${good()}`, 'content-type': 'application/octet-stream' },
      body: 'x',
    });
    expect(tr.status).toBe(404);
    const sub = await fetch(`${base}/jobs`, {
      method: 'POST',
      headers: { authorization: `Bearer ${good()}`, 'content-type': 'application/json' },
      body: JSON.stringify({ script: 'print(1)' }),
    });
    expect(sub.status).toBe(202);
    const { job } = (await sub.json()) as { job: { id: string } };
    let got: { status: string; error: string | null } | null = null;
    await waitUntil(async () => {
      got = (
        (await (
          await fetch(`${base}/jobs/${job.id}`, { headers: { authorization: `Bearer ${good()}` } })
        ).json()) as { job: { status: string; error: string | null } }
      ).job;
      return got.status !== 'running';
    });
    expect(got!.status).toBe('failed');
    expect(got!.error).toMatch(/numpy|allowScripts/);
  });
});
