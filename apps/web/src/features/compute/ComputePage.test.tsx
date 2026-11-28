import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter } from 'react-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ComputePage } from './ComputePage';
import type {
  ComputeBenchmark,
  ComputeCloudStatus,
  ComputeDecision,
  ComputeNode,
  ScienceJob,
} from './types';

const now = new Date().toISOString();

const base: Omit<ComputeNode, 'id' | 'name' | 'tier' | 'hardware' | 'services'> = {
  status: 'online',
  builtin: false,
  projectId: null,
  createdAt: now,
  lastSeenAt: now,
  agentVersion: '0.1.0',
  os: 'win32',
  devices: ['CPU', 'GPU', 'NPU'],
  executors: ['shell'],
  labels: [],
  templates: [],
  load: { cpu: 21, memory: 50, gpu: [{ util: 64, memUsedGb: 4 }], npu: 12 },
  queue: 0,
  stats: { requests: 9, avgTokPerSec: 38.6 },
};

const NODES: ComputeNode[] = [
  {
    ...base,
    id: 'cn_pc',
    name: 'kk 的 AI PC',
    tier: 'pc',
    hardware: {
      cpu: 'Intel(R) Core(TM) Ultra 9 386H',
      cores: 16,
      memoryGb: 32,
      gpus: [{ vendor: 'Intel', name: 'Intel(R) Arc(TM) B390 GPU', memoryGb: null }],
      npu: { name: 'Intel(R) AI Boost' },
    },
    services: [
      { kind: 'llm', model: 'Qwen3-4B', device: 'GPU' },
      { kind: 'embedding', model: 'bge-m3', device: 'NPU' },
    ],
  },
  {
    ...base,
    id: 'env-local',
    name: '本机模型',
    tier: 'pc',
    builtin: true,
    hardware: null,
    services: [{ kind: 'llm', model: 'Qwen3-1.7B', device: 'CPU' }],
  },
  {
    ...base,
    id: 'cn_gpu',
    name: 'Vultr L40S',
    tier: 'private',
    status: 'offline',
    load: null,
    hardware: {
      cpu: 'AMD EPYC 9254 24-Core Processor',
      cores: 24,
      memoryGb: 180,
      gpus: [{ vendor: 'NVIDIA', name: 'NVIDIA L40S', memoryGb: 48 }],
      npu: null,
    },
    services: [{ kind: 'llm', model: 'Qwen3-32B', device: 'cuda:0' }],
  },
];

const DECISIONS: ComputeDecision[] = [
  {
    id: 'd1',
    at: now,
    task: 'doc-translate',
    privacy: 'local-only',
    chosen: { kind: 'node', nodeId: 'cn_pc', nodeName: 'kk 的 AI PC', device: 'GPU' },
    reason: '仅本机任务：只能在端侧节点运行',
    candidates: [
      { nodeId: 'cn_pc', name: 'kk 的 AI PC', score: 0.92 },
      { nodeId: 'cn_gpu', name: 'Vultr L40S', score: null, rejected: '离线' },
      { nodeId: 'env-local', name: '本机模型', score: 23.8, rejected: '调用失败' },
    ],
    latencyMs: 812,
    ok: true,
    fallback: false,
  },
  {
    id: 'd2',
    at: now,
    task: 'report',
    privacy: 'cloud-ok',
    chosen: { kind: 'cloud' },
    reason: '需要长上下文，交给云端',
    candidates: [],
    latencyMs: 15200,
    ok: true,
    fallback: true,
  },
];

const BENCH = (score: number): ComputeBenchmark => ({
  at: now,
  score,
  singleScore: score / 4,
  seconds: { matmul: 1.2, fft: 0.8, solve: 0.9, montecarlo: 2.5 },
  threads: 16,
  numpy: '2.1.0',
  blas: 'mkl',
});
NODES[0] = {
  ...NODES[0]!,
  benchmark: BENCH(2),
  python: { version: '3.12', numpy: '2.1.0', scipy: '1.14', blas: 'mkl', mkl: true },
};
NODES[2] = { ...NODES[2]!, benchmark: BENCH(6) };

const SCIENCE_JOBS: ScienceJob[] = [
  {
    id: 'sj1',
    kind: 'script',
    title: '热传导参数扫描',
    projectId: null,
    status: 'running',
    privacy: 'cloud-ok',
    caseCount: 64,
    slices: [
      {
        index: 0,
        nodeId: 'cn_pc',
        nodeName: 'kk 的 AI PC',
        jobId: 'j1',
        caseStart: 0,
        caseEnd: 32,
        status: 'running',
        metrics: null,
        error: null,
      },
    ],
    decisionId: null,
    estimate: { cpuHours: 1, memGb: 2, wallSec: 300, costUsd: 0.05 },
    metrics: { wallSec: null, cpuSec: null },
    results: [],
    files: [],
    summary: '',
    error: null,
    createdAt: now,
    startedAt: now,
    finishedAt: null,
  },
];

const CLOUD: ComputeCloudStatus = {
  enabled: true,
  provider: 'vultr',
  budgetPerDayUsd: 5,
  spentTodayUsd: 0.25,
  region: 'nrt',
  idleMinutes: 10,
  instances: [
    {
      id: 'ci1',
      provider: 'vultr',
      instanceId: 'v-1',
      plan: 'voc-c-8c-16gb',
      region: 'nrt',
      status: 'ready',
      nodeId: 'cn_gpu',
      hourlyUsd: 0.25,
      costUsd: 0.25,
      reason: '本机算不动',
      error: null,
      createdAt: now,
      readyAt: now,
      destroyedAt: null,
      manual: false,
      label: null,
      mainIp: null,
      vcpus: null,
      ramMb: null,
      diskGb: null,
      power: null,
      autoDestroyAt: null,
      hostId: null,
    },
  ],
};

const POLICY = {
  preferLocal: true,
  allowCloudFallback: true,
  maxCloudSpendPerDay: 2,
  cloudSpentToday: 0.4,
};

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json' },
  });

function mockApi(opts: { off?: boolean } = {}) {
  const calls: { url: string; method: string; body?: string }[] = [];
  const fetch = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input);
    const method = init?.method ?? 'GET';
    calls.push({ url, method, body: init?.body as string | undefined });
    if (url.includes('/hybrid/status'))
      return json({ cloud: { model: 'deepseek-chat', configured: true } });
    if (opts.off) return json({ error: { code: 'not_found', message: 'Not found' } }, 404);
    if (url.endsWith('/compute/nodes') && method === 'POST')
      return json({
        node: { ...NODES[0], id: 'cn_new', name: '新节点' },
        token: 'srhn_secret',
        installCommand: 'node index.mjs',
        installCommands: { windows: 'WIN-CMD srhn_secret', linux: 'LINUX-CMD srhn_secret' },
      });
    if (url.endsWith('/compute/nodes')) return json({ nodes: NODES, enabled: true });
    if (url.includes('/compute/decisions')) return json({ decisions: DECISIONS });
    if (url.endsWith('/compute/policy')) return json({ policy: POLICY });
    if (url.endsWith('/compute/jobs')) return json({ jobs: [] });
    if (url.endsWith('/compute/science-jobs')) return json({ jobs: SCIENCE_JOBS });
    if (url.endsWith('/compute/cloud')) return json(CLOUD);
    if (url.endsWith('/benchmark') && method === 'POST')
      return json({ job: { ...SCIENCE_JOBS[0], kind: 'benchmark' } }, 201);
    return json({ error: { code: 'not_found', message: 'Not found' } }, 404);
  });
  vi.stubGlobal('fetch', fetch);
  return calls;
}

let client: QueryClient;
beforeEach(() => {
  client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
});
afterEach(() => {
  client.clear();
  vi.unstubAllGlobals();
});

function show() {
  render(
    <QueryClientProvider client={client}>
      <MemoryRouter>
        <ComputePage />
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

describe('算力页', () => {
  it('按三层展示节点、硬件芯片、负载与服务', async () => {
    mockApi();
    show();
    const pc = await screen.findByRole('article', { name: 'kk 的 AI PC' });
    expect(within(pc).getByText('Intel Arc 核显')).toBeInTheDocument();
    expect(within(pc).getByText('AI Boost NPU')).toBeInTheDocument();
    expect(within(pc).getByText('Qwen3-4B')).toBeInTheDocument();
    expect(within(pc).getByText('嵌入 · bge-m3')).toBeInTheDocument();
    expect(within(pc).getByRole('meter', { name: '核显' })).toHaveAttribute('aria-valuenow', '64');
    expect(within(pc).getByRole('button', { name: '吊销节点' })).toBeInTheDocument();

    // 内置节点不能吊销；离线节点负载显示「—」
    const builtin = screen.getByRole('article', { name: '本机模型' });
    expect(within(builtin).getByText('内置')).toBeInTheDocument();
    expect(within(builtin).queryByRole('button', { name: '吊销节点' })).toBeNull();
    const gpu = screen.getByRole('article', { name: 'Vultr L40S' });
    expect(gpu.closest('[data-tier]')).toHaveAttribute('data-tier', 'private');
    expect(within(gpu).getByRole('meter', { name: 'L40S' })).toHaveAttribute('aria-valuetext', '—');

    // 最新决策指向的节点被高亮；概览统计
    expect(await within(pc).findByText('刚刚调度')).toBeInTheDocument();
    expect(
      within(screen.getByRole('region', { name: '概览' })).getByText('50%'),
    ).toBeInTheDocument();
  });

  it('功能未开启（接口 404）时说明怎么开启', async () => {
    mockApi({ off: true });
    show();
    expect(await screen.findByText('算力节点功能未开启')).toBeInTheDocument();
    expect(screen.getByText('COMPUTE_NODES_ENABLED=1')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: '查看接入文档' })).toHaveAttribute(
      'href',
      expect.stringContaining('docs/compute.md'),
    );
    expect(screen.queryByRole('button', { name: '添加节点' })).toBeNull();
  });

  it('决策日志可展开候选节点与排除原因', async () => {
    mockApi();
    show();
    const log = await screen.findByRole('region', { name: '调度决策' });
    const row = await within(log).findByRole('button', { name: /文档翻译/ });
    expect(row).toHaveAttribute('aria-expanded', 'false');
    expect(within(log).getByText('仅本机')).toBeInTheDocument();
    expect(within(log).getByText('已回退')).toBeInTheDocument();
    fireEvent.click(row);
    expect(row).toHaveAttribute('aria-expanded', 'true');
    const list = within(log).getByRole('list', { name: '候选节点' });
    expect(within(list).getByText('排除：离线')).toBeInTheDocument();
    expect(within(list).getByText('选中')).toBeInTheDocument();
    expect(within(list).getByText('0.92')).toBeInTheDocument();
    // 有评分又有原因：试过但失败，和硬约束排除区分开
    expect(within(list).getByText('尝试失败：调用失败')).toBeInTheDocument();
    expect(within(list).getByText('23.8')).toBeInTheDocument();
  });

  it('切换策略开关会保存完整策略', async () => {
    const calls = mockApi();
    show();
    const toggle = await screen.findByRole('switch', { name: '允许回退云端' });
    expect(toggle).toHaveAttribute('aria-checked', 'true');
    fireEvent.click(toggle);
    await waitFor(() => expect(calls.some((c) => c.method === 'PUT')).toBe(true));
    const put = calls.find((c) => c.method === 'PUT')!;
    expect(put.url).toMatch(/\/compute\/policy$/);
    expect(JSON.parse(put.body!)).toEqual({
      preferLocal: true,
      allowCloudFallback: false,
      maxCloudSpendPerDay: 2,
    });
  });

  it('科研计算任务、本机 vs 云端基准与云端开机状态', async () => {
    const calls = mockApi();
    show();
    const list = await screen.findByRole('list', { name: '科研计算任务' });
    expect(within(list).getByText('热传导参数扫描')).toBeInTheDocument();
    expect(within(list).getByText('运行中')).toBeInTheDocument();
    expect(within(list).getByText(/64 组参数 · 1 片/)).toBeInTheDocument();

    const bench = screen.getByRole('region', { name: '本机 vs 云端' });
    expect(within(bench).getByText('云端多线程快 3.0 倍')).toBeInTheDocument();
    expect(within(bench).getByText('2.00×')).toBeInTheDocument();
    expect(within(bench).getByText('6.00×')).toBeInTheDocument();

    const cloud = await screen.findByRole('region', { name: '云端按需开机' });
    expect(within(cloud).getByText('$0.250 / $5.00')).toBeInTheDocument();
    expect(within(cloud).getByText('voc-c-8c-16gb')).toBeInTheDocument();
    expect(within(cloud).getByText('就绪')).toBeInTheDocument();

    // 节点卡片：基准分数与重测按钮
    const pc = screen.getByRole('article', { name: 'kk 的 AI PC' });
    expect(within(pc).getByText('基准 2.00×')).toBeInTheDocument();
    fireEvent.click(within(pc).getByRole('button', { name: '重测基准' }));
    await waitFor(() =>
      expect(
        calls.some((c) => c.method === 'POST' && c.url.endsWith('/compute/nodes/cn_pc/benchmark')),
      ).toBe(true),
    );
  });

  it('添加节点后只显示一次令牌，并按系统切换启动命令', async () => {
    const calls = mockApi();
    show();
    fireEvent.click(await screen.findByRole('button', { name: '添加节点' }));
    fireEvent.change(await screen.findByLabelText('节点名称'), { target: { value: '新节点' } });
    fireEvent.click(screen.getByRole('button', { name: '生成令牌' }));
    expect(await screen.findByLabelText('节点令牌')).toHaveTextContent('srhn_secret');
    expect(screen.getByLabelText('启动命令')).toHaveTextContent('WIN-CMD');
    fireEvent.click(screen.getByRole('tab', { name: 'Linux / macOS' }));
    await waitFor(() => expect(screen.getByLabelText('启动命令')).toHaveTextContent('LINUX-CMD'));
    const post = calls.find((c) => c.method === 'POST' && c.url.endsWith('/compute/nodes'));
    expect(JSON.parse(post!.body!)).toEqual({ name: '新节点', tier: 'pc' });
  });
});
