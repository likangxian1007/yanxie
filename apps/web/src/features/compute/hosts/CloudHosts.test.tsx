import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter, Route, Routes } from 'react-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { ComputeCatalog, ComputeHost } from '@srh/shared';
import { ComputeLayout } from './ComputeLayout';
import { OverviewPage } from './OverviewPage';
import { PlansPage } from './PlansPage';
import { HistoryPage } from './RentalsPage';
import { ServersPage } from './ServersPage';

const now = new Date().toISOString();

const CATALOG: ComputeCatalog = {
  providers: [
    { id: 'vultr', status: 'available', reason: null },
    { id: 'paratera', status: 'pending', reason: '还没有接入密钥' },
    { id: 'school', status: 'ssh', reason: '在「我的服务器」里用 SSH 添加登录节点' },
  ],
  plans: [
    {
      id: 'vc2-1c-1gb',
      provider: 'vultr',
      family: 'vc2',
      vcpus: 1,
      ramMb: 1024,
      diskGb: 25,
      bandwidthGb: 1024,
      monthlyUsd: 5,
      hourlyUsd: 0.0074,
      locations: ['nrt'],
    },
    {
      id: 'vhp-8c-16gb-intel',
      provider: 'vultr',
      family: 'vhp',
      vcpus: 8,
      ramMb: 16384,
      diskGb: 350,
      bandwidthGb: 6144,
      monthlyUsd: 96,
      hourlyUsd: 0.1429,
      locations: ['nrt'],
    },
  ],
  regions: [{ id: 'nrt', city: 'Tokyo', country: 'JP', continent: 'Asia' }],
  budgetPerDayUsd: 1,
  spentTodayUsd: 0,
  activeInstances: 0,
  maxInstances: 2,
  canRent: true,
  rentBlockedReason: null,
  error: null,
};

const SCHOOL: ComputeHost = {
  id: 'chs_1',
  kind: 'ssh',
  category: 'school',
  name: '学校超算',
  host: 'login.hpc.example.edu.cn',
  port: 22,
  username: 'stu',
  authType: 'srh-key',
  hasSecret: false,
  hostKeySha256: 'SHA256:abc',
  info: {
    os: 'Rocky Linux 9',
    hostname: 'login01',
    cpus: 64,
    memMb: 262144,
    slurm: [{ partition: 'cpu*', avail: 'up', nodes: 120, cpus: '64', memMb: '256000' }],
  },
  lastCheckAt: now,
  lastCheckOk: true,
  lastCheckMessage: '连接成功',
  cloud: null,
  createdAt: now,
};

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });

function mockApi(opts: { off?: boolean; hosts?: ComputeHost[] } = {}) {
  const calls: { url: string; method: string; body?: string }[] = [];
  vi.stubGlobal(
    'fetch',
    vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      const method = init?.method ?? 'GET';
      calls.push({ url, method, body: init?.body as string | undefined });
      if (opts.off) return json({ error: { code: 'not_found', message: 'Not found' } }, 404);
      if (url.endsWith('/compute/nodes')) return json({ nodes: [], enabled: true });
      if (url.endsWith('/compute/catalog')) return json(CATALOG);
      if (url.endsWith('/compute/hosts') && method === 'POST')
        return json({ host: { ...SCHOOL, id: 'chs_new' } }, 201);
      if (url.endsWith('/compute/hosts')) return json({ hosts: opts.hosts ?? [] });
      if (url.includes('/check'))
        return json({ ok: true, message: '连接成功', latencyMs: 12, host: SCHOOL });
      if (url.endsWith('/stats'))
        return json({
          uptimeSec: 3600,
          load: [0.1, 0.2, 0.3],
          memTotalMb: 1000,
          memUsedMb: 300,
          disks: [],
        });
      if (url.endsWith('/compute/ssh-key'))
        return json({
          publicKey: 'ssh-ed25519 AAAATEST srh',
          fingerprint: 'SHA256:key',
          createdAt: now,
        });
      if (url.endsWith('/compute/cloud/history')) return json({ instances: [] });
      return json({ error: { code: 'not_found', message: 'Not found' } }, 404);
    }),
  );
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

function show(path: string) {
  render(
    <QueryClientProvider client={client}>
      <MemoryRouter initialEntries={[path]}>
        <Routes>
          <Route path="/compute" element={<ComputeLayout />}>
            <Route path="plans" element={<PlansPage />} />
            <Route path="servers" element={<ServersPage />} />
            <Route path="history" element={<HistoryPage />} />
            <Route path="host" element={<OverviewPage />} />
          </Route>
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

describe('云主机与算力', () => {
  it('二级导航分云主机 / 算力两组；可租规格列出套餐，并行科技显示待接入', async () => {
    mockApi();
    show('/compute/plans');
    const nav = screen.getAllByRole('navigation', { name: '算力导航' })[0]!;
    for (const name of [
      '概览',
      '存储',
      '终端',
      '设置',
      '可租规格',
      '租用中',
      '租用历史',
      '我的服务器',
      '我的电脑',
    ])
      expect(within(nav).getByRole('link', { name })).toBeInTheDocument();
    expect(await screen.findByRole('article', { name: 'vc2-1c-1gb' })).toBeInTheDocument();
    expect(screen.getByText('待接入')).toBeInTheDocument();
    expect(screen.getByText('最省钱')).toBeInTheDocument();

    // 筛选 ≥ 8 核：只剩高性能型
    fireEvent.click(screen.getAllByRole('button', { name: '≥ 8 核' })[0]!);
    await waitFor(() => expect(screen.queryByRole('article', { name: 'vc2-1c-1gb' })).toBeNull());
    expect(screen.getByRole('article', { name: 'vhp-8c-16gb-intel' })).toBeInTheDocument();
  });

  it('租用前确认费用', async () => {
    mockApi();
    show('/compute/plans');
    const card = await screen.findByRole('article', { name: 'vc2-1c-1gb' });
    fireEvent.click(within(card).getByRole('button', { name: /租用/u }));
    const dialog = await screen.findByRole('dialog');
    expect(within(dialog).getByText('小时单价')).toBeInTheDocument();
    expect(
      within(dialog).getByRole('button', { name: /确认租用 · \$0\.0074\/小时/u }),
    ).toBeEnabled();
  });

  it('我的服务器：空状态显示研协公钥；添加时默认研协密钥登录', async () => {
    const calls = mockApi();
    show('/compute/servers');
    expect(await screen.findByText('还没有添加服务器')).toBeInTheDocument();
    // 公钥默认遮住：只露算法名，指纹也遮住；点眼睛才显示完整公钥和指纹
    const pub = await screen.findByLabelText('研协公钥');
    expect(pub).toHaveTextContent('ssh-ed25519 •');
    expect(pub).not.toHaveTextContent('AAAATEST');
    // 遮住时复制的仍是完整公钥
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true });
    fireEvent.click(screen.getByRole('button', { name: '复制研协公钥' }));
    await waitFor(() => expect(writeText).toHaveBeenCalledWith('ssh-ed25519 AAAATEST srh'));
    const eye = screen.getByRole('button', { name: '显示研协公钥' });
    expect(eye).toHaveAttribute('aria-pressed', 'false');
    fireEvent.click(eye);
    await waitFor(() => expect(pub).toHaveTextContent('ssh-ed25519 AAAATEST srh'));
    expect(screen.getByRole('button', { name: '隐藏研协公钥' })).toHaveAttribute(
      'aria-pressed',
      'true',
    );
    fireEvent.click(screen.getByRole('button', { name: '隐藏研协公钥' }));
    await waitFor(() => expect(pub).not.toHaveTextContent('AAAATEST'));
    fireEvent.click(screen.getAllByRole('button', { name: '添加服务器' })[0]!);
    const dialog = await screen.findByRole('dialog');
    fireEvent.change(within(dialog).getByLabelText('主机地址'), {
      target: { value: 'login.hpc.example.edu.cn' },
    });
    fireEvent.change(within(dialog).getByLabelText('用户名'), { target: { value: 'stu' } });
    fireEvent.click(within(dialog).getByRole('button', { name: '添加并测试连接' }));
    await waitFor(() =>
      expect(calls.some((c) => c.method === 'POST' && c.url.endsWith('/compute/hosts'))).toBe(true),
    );
    const body = JSON.parse(
      calls.find((c) => c.method === 'POST' && c.url.endsWith('/compute/hosts'))!.body!,
    );
    expect(body).toMatchObject({
      category: 'school',
      authType: 'srh-key',
      host: 'login.hpc.example.edu.cn',
      port: 22,
    });
    expect(body.secret).toBeUndefined();
    await waitFor(() => expect(calls.some((c) => c.url.endsWith('/chs_new/check'))).toBe(true));
  });

  it('概览：学校算力显示 Slurm 分区；没有主机时引导租用或添加', async () => {
    mockApi({ hosts: [SCHOOL] });
    show('/compute/host');
    expect(await screen.findByText('Slurm 分区')).toBeInTheDocument();
    expect(screen.getByText('cpu*')).toBeInTheDocument();
    client.clear();
  });

  it('没有主机时引导租用或添加；功能关闭时子页显示未开启', async () => {
    mockApi();
    const { unmount } = render(
      <QueryClientProvider client={client}>
        <MemoryRouter initialEntries={['/compute/host']}>
          <Routes>
            <Route path="/compute" element={<ComputeLayout />}>
              <Route path="host" element={<OverviewPage />} />
            </Route>
          </Routes>
        </MemoryRouter>
      </QueryClientProvider>,
    );
    expect(await screen.findByText('还没有云主机或服务器')).toBeInTheDocument();
    unmount();
    client.clear();
    vi.unstubAllGlobals();
    mockApi({ off: true });
    show('/compute/history');
    await waitFor(() => expect(screen.queryByRole('navigation', { name: '算力导航' })).toBeNull());
  });
});
