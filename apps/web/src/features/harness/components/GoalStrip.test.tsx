import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { AgentSession } from '@srh/shared';
import { GoalStrip } from './GoalStrip';

const agent = (patch: Partial<AgentSession> = {}): AgentSession => ({
  id: 'agt_1',
  projectId: 'p1',
  threadId: null,
  role: 'coordinator',
  status: 'idle',
  model: 'ds/flash',
  activity: null,
  workingForUserId: null,
  tokenUsage: { input: 0, output: 0, cached: 0 },
  effort: null,
  profile: null,
  goal: '完成三组消融实验',
  goalState: {
    text: '完成三组消融实验',
    status: 'blocked',
    note: '缺数据集授权',
    setBy: { kind: 'user', id: 'u1', name: '张三' },
    setAt: '2026-11-24T00:00:00.000Z',
  },
  lastActivityAt: '2026-11-24T00:00:00.000Z',
  createdAt: '2026-11-24T00:00:00.000Z',
  ...patch,
});

function renderStrip(a: AgentSession | null, writable = true) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={client}>
      <GoalStrip projectId="p1" agent={a} writable={writable} />
    </QueryClientProvider>,
  );
}

afterEach(() => vi.unstubAllGlobals());

describe('GoalStrip', () => {
  it('没有目标不占位置', () => {
    const { container } = renderStrip(agent({ goal: null, goalState: null }));
    expect(container).toBeEmptyDOMElement();
  });

  it('显示目标、受阻状态与原因；访客看不到操作按钮', () => {
    renderStrip(agent(), false);
    expect(screen.getByRole('region', { name: '持续目标' })).toBeInTheDocument();
    expect(screen.getByText('完成三组消融实验')).toBeInTheDocument();
    expect(screen.getByText('受阻')).toBeInTheDocument();
    expect(screen.getByText('受阻原因：缺数据集授权')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: '清除目标' })).not.toBeInTheDocument();
    const toggle = screen.getByRole('button', { expanded: false });
    fireEvent.click(toggle);
    expect(toggle).toHaveAttribute('aria-expanded', 'true');
  });

  it('受阻时按钮是「继续推进」，点击发 PATCH status=active', async () => {
    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      status: 200,
      headers: new Headers({ 'content-type': 'application/json' }),
      json: async () =>
        agent({ goalState: { ...agent().goalState!, status: 'active', note: null } }),
      text: async () => '',
    } as unknown as Response);
    vi.stubGlobal('fetch', fetchMock);
    renderStrip(agent());
    fireEvent.click(screen.getByRole('button', { name: '继续推进' }));
    await waitFor(() => expect(fetchMock).toHaveBeenCalled());
    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(url).toContain('/projects/p1/agents/agt_1/goal');
    expect(init.method).toBe('PATCH');
    expect(JSON.parse(init.body as string)).toEqual({ status: 'active' });
  });

  it('改写：Esc 取消，不发请求', () => {
    const fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);
    renderStrip(agent({ goalState: { ...agent().goalState!, status: 'active', note: null } }));
    fireEvent.click(screen.getByRole('button', { name: '改写目标' }));
    const box = screen.getByRole('textbox', { name: '目标内容' });
    fireEvent.change(box, { target: { value: '只跑两组' } });
    fireEvent.keyDown(box, { key: 'Escape' });
    expect(screen.queryByRole('textbox', { name: '目标内容' })).not.toBeInTheDocument();
    expect(fetchMock).not.toHaveBeenCalled();
  });
});
