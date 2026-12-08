import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { QueryClient } from '@tanstack/react-query';
import { createMemoryRouter, RouterProvider } from 'react-router';
import type { HealthResponse } from '@srh/shared';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Providers } from '@/app/providers';
import { routes } from '@/app/router';
import { useLayoutStore } from './layout-store';
import { SECTIONS_STORAGE_KEY, useSidebarSections } from './sidebar-sections';

const PID = 'prj_01JBTEST000000000000000000';
const NOW = '2026-10-26T08:00:00.000Z';

const HEALTH: HealthResponse = {
  status: 'ok',
  version: '0.1.0',
  uptimeSec: 12,
  time: NOW,
  db: { ok: true, driver: 'pglite', latencyMs: 1 },
  llm: { configured: false, model: '' },
};

const USER = {
  id: 'usr_01JBTEST000000000000000001',
  email: 'kk@lab.edu.cn',
  name: 'kk',
  avatarColor: 0,
  avatarUrl: null,
  createdAt: NOW,
};

const PROJECT = {
  id: PID,
  name: '扩散模型医学分割',
  description: '',
  icon: '🧬',
  color: 0,
  instructions: '',
  visibility: 'team',
  createdBy: USER.id,
  createdAt: NOW,
  updatedAt: NOW,
  archivedAt: null,
};

const THREAD = {
  id: 'thr_01JBTEST000000000000000001',
  projectId: PID,
  kind: 'project',
  rootMessageId: 'msg_01JBTEST000000000000000001',
  title: '调研：扩散模型用于医学图像分割',
  label: '文献调研',
  ownerUserId: USER.id,
  statusBucket: 'working',
  statusText: '调研\n\n✓ 检索论文\n✱ 正在阅读 MedSegDiff-V2 的实验部分\n○ 整理对比表',
  resolved: false,
  replyCount: 3,
  forwardedAt: null,
  agentSessionId: null,
  lastActivityAt: NOW,
  createdAt: NOW,
};

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

function renderAt(path: string) {
  const router = createMemoryRouter(routes, { initialEntries: [path] });
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <Providers queryClient={queryClient}>
      <RouterProvider router={router} />
    </Providers>,
  );
}

describe('AppShell', () => {
  let loggedIn = true;
  let healthUnavailable = false;

  beforeEach(() => {
    loggedIn = true;
    healthUnavailable = false;
    useLayoutStore.setState({ paletteOpen: false, rightPanelOpen: false, sidebarCollapsed: false });
    localStorage.removeItem(SECTIONS_STORAGE_KEY);
    useSidebarSections.setState({ collapsed: [] });
    const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
      const url = new URL(String(input), 'http://localhost');
      const p = url.pathname;
      if (p === '/api/health')
        return json(
          healthUnavailable
            ? { ...HEALTH, status: 'degraded', db: { ...HEALTH.db, ok: false } }
            : HEALTH,
          healthUnavailable ? 503 : 200,
        );
      if (p === '/api/v1/auth/me') {
        return loggedIn
          ? json({ user: USER, projects: [{ ...PROJECT, role: 'owner' }] })
          : json({ error: { code: 'unauthorized', message: '请先登录' } }, 401);
      }
      if (p === `/api/v1/projects/${PID}`) return json(PROJECT);
      if (p.endsWith('/notebooks/nb_a'))
        return json({
          id: 'nb_a',
          projectId: PID,
          title: '研究 Notebook',
          language: 'python',
          cellCount: 1,
          createdBy: { kind: 'user', id: USER.id, name: USER.name },
          updatedBy: null,
          createdAt: NOW,
          updatedAt: NOW,
          experimentId: null,
          kernel: { status: 'unavailable' },
        });
      if (p.endsWith('/members'))
        return json([{ projectId: PID, user: USER, role: 'owner', joinedAt: NOW }]);
      if (p === `/api/v1/projects/${PID}/threads/${THREAD.id}`) return json(THREAD);
      if (p.endsWith('/threads')) return json({ items: [THREAD], nextCursor: null });
      if (p.endsWith('/docs')) return json([]);
      if (p.endsWith('/agents') || p.endsWith('/claims') || p === '/api/v1/inbox') return json([]);
      return json({ items: [], nextCursor: null });
    });
    vi.stubGlobal('fetch', fetchMock);
    // jsdom 里没有服务端：给一个永远连不上的 WebSocket
    vi.stubGlobal(
      'WebSocket',
      class {
        static OPEN = 1;
        readyState = 0;
        onopen = null;
        onmessage = null;
        onclose = null;
        onerror = null;
        addEventListener() {}
        removeEventListener() {}
        send() {}
        close() {}
      },
    );
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('侧栏按「工作 / 研究 / 资料 / 工具」两级分组渲染中文主导航', async () => {
    renderAt(`/p/${PID}`);

    const nav = await screen.findByRole('navigation', { name: '主导航' });
    expect(
      within(nav)
        .getAllByRole('heading')
        .map((heading) => heading.textContent),
    ).toEqual(['工作', '协作', '我的', '研究', '资料', '工具', '特色功能', '课题工具']);
    // 默认全部展开
    for (const name of ['工作', '协作', '我的', '研究', '资料', '工具', '特色功能', '课题工具'])
      expect(within(nav).getByRole('button', { name })).toHaveAttribute('aria-expanded', 'true');
    const links = within(nav).getAllByRole('link');
    expect(links.map((a) => a.textContent?.replace(/\d+$/u, '').trim())).toEqual([
      '协作台',
      '线程',
      '我的工作区',
      '待我处理',
      '研究空间',
      '组会汇报',
      '产出',
      '文档',
      '文献库',
      '云主机与算力',
      '期刊与会议',
      '技能库',
      '项目记忆',
      '定时任务',
    ]);
    expect(within(nav).queryByRole('link', { name: '个人文献库' })).toBeNull();
    expect(within(nav).queryByRole('heading', { name: '资源' })).toBeNull();
    expect(within(nav).getByRole('link', { name: '云主机与算力' })).toHaveAttribute(
      'href',
      '/compute/plans',
    );
    expect(within(nav).getByRole('link', { name: '文献库' })).toHaveAttribute(
      'href',
      `/p/${PID}/library`,
    );
    expect(within(nav).getByRole('link', { name: '期刊与会议' })).toHaveAttribute(
      'href',
      `/p/${PID}/press`,
    );
    expect(
      within(within(nav).getByRole('list', { name: '特色功能' })).getAllByRole('link'),
    ).toHaveLength(2);
    const home = within(nav).getByRole('link', { name: '协作台' });
    expect(home).toHaveAttribute('aria-current', 'page');
    // 选中项在分组竖线上有强调色短条
    expect(home.querySelector('[data-rail-marker]')).not.toBeNull();
    expect(nav.querySelectorAll('[data-rail-marker]')).toHaveLength(1);
    expect(within(nav).getByRole('link', { name: /^线程/u })).toHaveAttribute(
      'href',
      `/p/${PID}/threads`,
    );
    expect(screen.getByRole('link', { name: '设置' })).toHaveAttribute(
      'href',
      `/p/${PID}/settings`,
    );
  });

  it('分区和小组可以折叠，折叠状态记在 localStorage；收起后下方换成可点的图标条', async () => {
    // 收起后只剩图标条里的那一个入口（带 data-nav-icon），竖线列表里的消失
    const onlyIcon = async (nav: HTMLElement, name: string) => {
      await waitFor(() => expect(within(nav).getAllByRole('link', { name })).toHaveLength(1));
      const link = within(nav).getByRole('link', { name });
      expect(link).toHaveAttribute('data-nav-icon');
      return link;
    };
    const first = renderAt(`/p/${PID}/threads`);
    let nav = await screen.findByRole('navigation', { name: '主导航' });
    fireEvent.click(within(nav).getByRole('button', { name: '资料' }));
    expect(within(nav).getByRole('button', { name: '资料' })).toHaveAttribute(
      'aria-expanded',
      'false',
    );
    const strip = within(nav).getByRole('list', { name: '资料（已收起）' });
    expect(within(strip).getByRole('link', { name: '文档' })).toHaveAttribute(
      'href',
      `/p/${PID}/docs`,
    );
    expect(within(strip).getByRole('link', { name: '文献库' })).toBeInTheDocument();
    await onlyIcon(nav, '文档');
    fireEvent.click(within(nav).getByRole('button', { name: '课题工具' }));
    await onlyIcon(nav, '技能库');
    // 同一分区里的另一个小组不受影响
    expect(within(nav).getByRole('link', { name: '云主机与算力' })).not.toHaveAttribute(
      'data-nav-icon',
    );
    expect(JSON.parse(localStorage.getItem(SECTIONS_STORAGE_KEY) ?? '[]')).toEqual([
      'materials',
      'tools.project',
    ]);
    // 当前页所在分区也能手动收起，当前页在图标条里高亮
    fireEvent.click(within(nav).getByRole('button', { name: '协作' }));
    expect(await onlyIcon(nav, '线程')).toHaveAttribute('aria-current', 'page');
    fireEvent.click(within(nav).getByRole('button', { name: '协作' }));
    first.unmount();

    // 重新打开（读 localStorage）：仍是收起的
    useSidebarSections.setState({
      collapsed: JSON.parse(localStorage.getItem(SECTIONS_STORAGE_KEY) ?? '[]') as string[],
    });
    const second = renderAt(`/p/${PID}/threads`);
    nav = await screen.findByRole('navigation', { name: '主导航' });
    expect(within(nav).getByRole('button', { name: '资料' })).toHaveAttribute(
      'aria-expanded',
      'false',
    );
    expect(within(nav).getByRole('button', { name: '课题工具' })).toHaveAttribute(
      'aria-expanded',
      'false',
    );
    second.unmount();

    // 打开收起分区里的页面：保持收起，当前页在图标条里高亮
    renderAt(`/p/${PID}/docs`);
    nav = await screen.findByRole('navigation', { name: '主导航' });
    expect(within(nav).getByRole('button', { name: '资料' })).toHaveAttribute(
      'aria-expanded',
      'false',
    );
    expect(await onlyIcon(nav, '文档')).toHaveAttribute('aria-current', 'page');
    expect(JSON.parse(localStorage.getItem(SECTIONS_STORAGE_KEY) ?? '[]')).toEqual([
      'materials',
      'tools.project',
    ]);
  });

  it('四个分区全部收起时，每个入口仍以图标出现、可以直接点', async () => {
    renderAt(`/p/${PID}/threads`);
    const nav = await screen.findByRole('navigation', { name: '主导航' });
    for (const name of ['工作', '研究', '资料', '工具'])
      fireEvent.click(within(nav).getByRole('button', { name }));
    await waitFor(() => expect(nav.querySelectorAll('[data-collapsed-strip]')).toHaveLength(4));
    // 收起动画结束前，展开的列表还在 DOM 里，同名链接会出现两次（CI 上偶发）：等它退场
    await waitFor(() =>
      expect(within(nav).getAllByRole('link', { name: '云主机与算力' })).toHaveLength(1),
    );
    await waitFor(() => expect(within(nav).getAllByRole('link', { name: '线程' })).toHaveLength(1));
    const icons = nav.querySelectorAll('a[data-nav-icon]');
    expect(icons).toHaveLength(14);
    expect(within(nav).getByRole('link', { name: '云主机与算力' })).toHaveAttribute(
      'href',
      '/compute/plans',
    );
    expect(within(nav).getByRole('link', { name: '线程' })).toHaveAttribute('aria-current', 'page');
    expect(within(nav).queryByRole('button', { name: '协作' })).toBeNull();
  });

  it('云主机与算力在 /compute 下的任何子页都高亮', async () => {
    renderAt('/compute/rentals');
    const nav = await screen.findByRole('navigation', { name: '主导航' });
    expect(within(nav).getByRole('link', { name: '云主机与算力' })).toHaveAttribute(
      'aria-current',
      'page',
    );
    expect(within(nav).getByRole('link', { name: '协作台' })).not.toHaveAttribute('aria-current');
  });

  it('收起的侧栏只显示图标，不显示分区标题', async () => {
    useLayoutStore.setState({ sidebarCollapsed: true });
    renderAt(`/p/${PID}`);
    const nav = await screen.findByRole('navigation', { name: '主导航' });
    expect(within(nav).queryAllByRole('heading')).toHaveLength(0);
    expect(within(nav).getAllByRole('link')).toHaveLength(14);
    expect(within(nav).getByRole('link', { name: '云主机与算力' })).toHaveAttribute(
      'href',
      '/compute/plans',
    );
  });

  it('期刊与会议在课题外壳里打开，侧栏保留，刊会链接也留在课题里', async () => {
    renderAt(`/p/${PID}/press?lang=zh`);
    const nav = await screen.findByRole('navigation', { name: '主导航' });
    expect(within(nav).getByRole('link', { name: '期刊与会议' })).toHaveAttribute(
      'aria-current',
      'page',
    );
    expect(
      await screen.findByRole('heading', { level: 1, name: '期刊与会议' }),
    ).toBeInTheDocument();
    expect(screen.getByRole('link', { name: '我的稿件' })).toHaveAttribute(
      'href',
      `/p/${PID}/publishing/all`,
    );
    const venue = screen
      .getAllByRole('link')
      .find((a) => a.getAttribute('href')?.startsWith(`/p/${PID}/press/`));
    expect(venue).toBeDefined();
    fireEvent.click(venue!);
    expect(await screen.findByRole('link', { name: '全部刊会' })).toHaveAttribute(
      'href',
      `/p/${PID}/press?lang=zh`,
    );
    expect(screen.getByRole('navigation', { name: '主导航' })).toBeInTheDocument();
  });

  it('设置使用专用目录，并保留返回课题入口', async () => {
    renderAt(`/p/${PID}/settings?tab=profile`);
    const nav = await screen.findByRole('navigation', { name: '设置分区' });
    expect(within(nav).getAllByRole('link')).toHaveLength(19);
    expect(within(nav).getByRole('link', { name: '用量' })).toHaveAttribute(
      'href',
      `/p/${PID}/usage`,
    );
    expect(within(nav).getByRole('link', { name: '混合 AI 运行诊断' })).toHaveAttribute(
      'href',
      '/hybrid',
    );
    expect(within(nav).getByRole('link', { name: '算力节点与调度' })).toHaveAttribute(
      'href',
      '/compute',
    );
    expect(screen.queryByRole('navigation', { name: '主导航' })).toBeNull();
    expect(screen.getByRole('link', { name: '返回课题' })).toHaveAttribute('href', `/p/${PID}`);
    expect(screen.getByRole('heading', { level: 1, name: '个人与外观' })).toBeInTheDocument();
  });

  it('协作台页面与服务状态', async () => {
    renderAt(`/p/${PID}`);

    expect(await screen.findByRole('heading', { level: 1, name: '协作台' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: '发送' })).toBeDisabled();
    expect(
      await screen.findByRole('heading', { level: 2, name: '从一份材料或一个问题开始' }),
    ).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: '分析一份材料' }));
    expect(screen.getByPlaceholderText('向协调者描述需求…')).toHaveValue('请帮我分析这份材料：');
    expect(screen.queryByText(/服务正常/u)).toBeNull();
    fireEvent.click(screen.getByRole('link', { name: '帮助' }));
    expect(await screen.findByRole('heading', { level: 1, name: '帮助中心' })).toBeInTheDocument();
    fireEvent.click(screen.getByText('服务状态'));
    expect(await screen.findByText('服务正常')).toBeInTheDocument();
    expect(screen.getByText('版本 0.1.0 · 数据库 PGlite · 数据库延迟 1ms')).toBeInTheDocument();
  });

  it('服务异常时提供通向诊断的提示', async () => {
    healthUnavailable = true;
    renderAt(`/p/${PID}`);
    const link = await screen.findByRole('link', { name: '服务异常，查看状态' });
    expect(link).toHaveAttribute('href', `/p/${PID}/help#service-status`);
    fireEvent.click(link);
    expect(await screen.findByRole('heading', { level: 1, name: '帮助中心' })).toBeInTheDocument();
    expect(await screen.findByText(/数据库（PGlite）暂时不可用/u)).toBeInTheDocument();
  });

  it('讨论深链接取代其他辅助面板并保留草稿', async () => {
    renderAt(`/p/${PID}?discussion=project&thread=${THREAD.id}&preview=doc:doc_test`);
    const input = await screen.findByRole('textbox', { name: '发送到团队讨论' });
    fireEvent.change(screen.getByPlaceholderText('向协调者描述需求…'), {
      target: { value: '智能体中的独立草稿' },
    });
    expect(screen.queryByRole('heading', { name: '文档预览' })).toBeNull();
    fireEvent.change(input, { target: { value: '讨论中的独立草稿' } });
    fireEvent.click(screen.getByRole('button', { name: '关闭辅助面板' }));
    await waitFor(() =>
      expect(screen.queryByRole('textbox', { name: '发送到团队讨论' })).toBeNull(),
    );
    fireEvent.click(screen.getByRole('button', { name: '团队讨论' }));
    expect(await screen.findByRole('textbox', { name: '发送到团队讨论' })).toHaveValue(
      '讨论中的独立草稿',
    );
    expect(screen.getByPlaceholderText('向协调者描述需求…')).toHaveValue('智能体中的独立草稿');
  });

  it('根路径跳到我的第一个课题', async () => {
    renderAt('/');
    expect(await screen.findByRole('heading', { level: 1, name: '协作台' })).toBeInTheDocument();
  });

  it('未登录时跳到登录页', async () => {
    loggedIn = false;
    renderAt(`/p/${PID}/threads`);
    expect(await screen.findByRole('heading', { name: '登录研协' })).toBeInTheDocument();
  });

  it('线程页展示接口返回的线程', async () => {
    renderAt(`/p/${PID}/threads`);
    expect(await screen.findByRole('heading', { level: 1, name: '线程' })).toBeInTheDocument();
    expect((await screen.findAllByText(THREAD.title)).length).toBeGreaterThan(0);
  });

  it('命令面板按需打开，关闭后恢复搜索触发器焦点', async () => {
    renderAt(`/p/${PID}`);
    const trigger = await screen.findByRole('button', { name: '搜索与命令' });
    expect(screen.queryByRole('dialog', { name: '命令面板' })).not.toBeInTheDocument();
    trigger.focus();
    fireEvent.keyDown(trigger, { key: 'k', ctrlKey: true });
    expect(await screen.findByRole('combobox', { name: '搜索命令' })).toBeInTheDocument();
    fireEvent.keyDown(screen.getByRole('combobox', { name: '搜索命令' }), { key: 'Escape' });
    await waitFor(() =>
      expect(screen.queryByRole('dialog', { name: '命令面板' })).not.toBeInTheDocument(),
    );
    await waitFor(() => expect(trigger).toHaveFocus());
    fireEvent.click(trigger);
    expect(await screen.findByRole('combobox', { name: '搜索命令' })).toBeInTheDocument();
  });

  it('专业工作区不渲染背景水印，列表保留水印', async () => {
    const list = renderAt(`/p/${PID}/docs`);
    await screen.findByRole('navigation', { name: '主导航' });
    expect(document.querySelector('.workspace-watermark')).toBeInTheDocument();
    list.unmount();
    renderAt(`/p/${PID}/notebooks/nb_a`);
    await screen.findByRole('navigation', { name: '主导航' });
    expect(document.querySelector('.workspace-watermark')).not.toBeInTheDocument();
  });

  it('未知页面显示 404', async () => {
    renderAt(`/p/${PID}/nope`);
    expect(await screen.findByRole('heading', { name: '页面不存在' })).toBeInTheDocument();
  });
});
