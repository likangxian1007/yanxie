import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { Subagent } from '@srh/shared';
import { upsertSubagent } from '@/lib/apply-event';
import { qk } from '@/lib/query-keys';
import { SubagentsCardView } from './SubagentsCard';
import {
  SUBAGENT_RECENT_MS,
  cardSubagents,
  groupByTurn,
  mainAgentInfo,
  type MainAgentInfo,
} from '../subagents';

const T0 = new Date('2026-11-25T08:00:00Z').getTime();
const iso = (offsetMs: number) => new Date(T0 + offsetMs).toISOString();

let n = 0;
function sub(over: Partial<Subagent> = {}): Subagent {
  n += 1;
  return {
    id: `sub_${n}`,
    projectId: 'prj_1',
    sessionId: 'agt_1',
    threadId: 'thr_1',
    turnId: 't1',
    name: `lit-scan-${n}`,
    description: `检索第 ${n} 个方向的文献`,
    prompt: `完整任务说明 ${n}：查 2023 年以后的工作，交回 5 条要点`,
    status: 'running',
    result: null,
    error: null,
    toolCalls: 3,
    rounds: 2,
    current: null,
    log: [],
    tokenUsage: { input: 1200, output: 300, cached: 0 },
    model: 'deepseek-chat',
    createdAt: iso(n * 1000),
    updatedAt: iso(n * 1000 + 500),
    finishedAt: null,
    ...over,
  };
}

/** 关系图节点的可读名以子 agent 名字开头 */
const nameRe = (s: Subagent) => new RegExp(`^${s.name}(?!\\d)`, 'u');

const MAIN: MainAgentInfo = mainAgentInfo(null, '图神经网络综述', true);

function renderView(ui: React.ReactElement) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(<QueryClientProvider client={qc}>{ui}</QueryClientProvider>);
}

const originalMatchMedia = window.matchMedia;
afterEach(() => {
  window.matchMedia = originalMatchMedia;
});

describe('SubagentsCard', () => {
  it('在跑：标题写在跑的数目，默认展开，每行是名字 + 当前在做什么，可停下', () => {
    const list = [
      sub({ current: '检索 OpenAlex：graph rl survey' }),
      sub({
        log: [
          { at: iso(2000), kind: 'tool', name: 'library_search', summary: 'GNN 鲁棒性', ok: null },
        ],
      }),
      sub({
        status: 'done',
        result: '找到 5 篇',
        finishedAt: iso(20_000),
        updatedAt: iso(20_000),
      }),
    ];
    const onStop = vi.fn();
    renderView(
      <SubagentsCardView
        subagents={[...list].reverse()}
        main={MAIN}
        now={T0 + 30_000}
        onStop={onStop}
      />,
    );
    const region = screen.getByRole('region', { name: '子 agent' });
    expect(region.dataset.state).toBe('live');
    const toggle = screen.getByRole('button', { expanded: true, name: /在后台工作/u });
    expect(toggle.textContent).toContain('2 个子 agent 在后台工作');
    expect(toggle.textContent).toContain('1/3 已结束');

    const rows = within(screen.getByRole('list', { name: '子 agent 列表' })).getAllByRole(
      'listitem',
    );
    expect(rows).toHaveLength(3);
    expect(rows[0]!.textContent).toContain(list[0]!.name);
    expect(rows[0]!.textContent).toContain('检索 OpenAlex：graph rl survey');
    // 没有 current 时用最后一步：工具的中文动作名 + 参数要点
    expect(rows[1]!.textContent).toContain('GNN 鲁棒性');
    expect(rows[1]!.textContent).not.toContain('library_search');

    const stops = screen.getAllByRole('button', { name: /^停下 /u });
    expect(stops).toHaveLength(2);
    fireEvent.click(stops[0]!);
    expect(onStop).toHaveBeenCalledWith(list[0]);

    // 点一行看任务、最近步骤和结论
    fireEvent.click(within(rows[2]!).getByRole('button', { expanded: false }));
    expect(screen.getByText('找到 5 篇')).toBeTruthy();
    expect(screen.getByText(list[2]!.prompt)).toBeTruthy();
  });

  it('没有写权限时不给「停下」', () => {
    renderView(<SubagentsCardView subagents={[sub()]} main={MAIN} now={T0 + 5000} />);
    expect(screen.queryByRole('button', { name: /^停下 /u })).toBeNull();
  });

  it('全部结束：收成一行「N 个子 agent 已完成」，可再展开', () => {
    const done = [1, 2, 3].map(() =>
      sub({ status: 'done', result: '结论', finishedAt: iso(60_000), updatedAt: iso(60_000) }),
    );
    renderView(<SubagentsCardView subagents={done} main={MAIN} now={T0 + 120_000} />);
    const toggle = screen.getByRole('button', { expanded: false, name: /已完成/u });
    expect(toggle.textContent).toContain('3 个子 agent 已完成');
    expect(screen.queryByRole('list', { name: '子 agent 列表' })).toBeNull();
    fireEvent.click(toggle);
    expect(
      within(screen.getByRole('list', { name: '子 agent 列表' })).getAllByRole('listitem'),
    ).toHaveLength(3);
  });

  it('有出错 / 停下：写出数目并用 danger 色', () => {
    const list = [
      sub({ status: 'done', finishedAt: iso(10_000) }),
      sub({ status: 'failed', error: '模型接口超时', finishedAt: iso(11_000) }),
      sub({ status: 'stopped', error: '主 agent 停下了它', finishedAt: iso(12_000) }),
    ];
    renderView(<SubagentsCardView subagents={list} main={MAIN} now={T0 + 60_000} />);
    const toggle = screen.getByRole('button', { expanded: false, name: /已结束/u });
    expect(toggle.textContent).toContain('3 个子 agent 已结束');
    expect(toggle.textContent).toContain('1 个出错');
    expect(toggle.textContent).toContain('1 个被停下');
    expect(toggle.querySelector('.text-danger')).toBeTruthy();
  });

  it('最近一批结束超过 30 分钟就不再显示；只显示最近一轮', () => {
    const old = sub({ status: 'done', finishedAt: iso(5000), updatedAt: iso(5000) });
    const { container } = renderView(
      <SubagentsCardView subagents={[old]} main={MAIN} now={T0 + 5000 + SUBAGENT_RECENT_MS + 1} />,
    );
    expect(container.textContent).toBe('');

    const a = sub({ turnId: 't1', status: 'done', finishedAt: iso(9000) });
    const b = sub({ turnId: 't2', status: 'done', finishedAt: iso(15_000) });
    const c = sub({ turnId: 't2', status: 'done', finishedAt: iso(16_000) });
    expect(cardSubagents([c, b, a], T0 + 60_000).map((s) => s.id)).toEqual([b.id, c.id]);
    // 旧一轮里还在跑的也留着
    const d = sub({ turnId: 't0', createdAt: iso(-1000) });
    expect(cardSubagents([c, b, a, d], T0 + 60_000).map((s) => s.id)).toEqual([d.id, b.id, c.id]);
  });

  it('关系图：主 agent + 每轮一个批次节点 + 每个子 agent 一个节点，点节点看完整详情', () => {
    const list = [
      sub({ turnId: 't1', status: 'done', result: '第一轮结论', finishedAt: iso(30_000) }),
      sub({ turnId: 't1', status: 'failed', error: '超时', finishedAt: iso(31_000) }),
      sub({ turnId: 't2', current: '读论文《GraphSAGE》' }),
      sub({
        turnId: 't2',
        log: [{ at: iso(40_000), kind: 'text', name: null, summary: '先列出候选', ok: null }],
      }),
      sub({ turnId: 't2', status: 'done', result: '第二轮结论', finishedAt: iso(45_000) }),
    ];
    expect(groupByTurn(list).map((b) => b.items.length)).toEqual([2, 3]);
    renderView(<SubagentsCardView subagents={[...list].reverse()} main={MAIN} now={T0 + 50_000} />);
    fireEvent.click(screen.getByRole('button', { name: '打开子 agent 关系图' }));

    const dialog = screen.getByRole('dialog');
    expect(within(dialog).getByText('图神经网络综述')).toBeTruthy();
    expect(dialog.querySelectorAll('[data-node="main"]')).toHaveLength(1);
    expect(dialog.querySelectorAll('[data-node="batch"]')).toHaveLength(2);
    expect(dialog.querySelectorAll('[data-node="subagent"]')).toHaveLength(5);
    expect(within(dialog).getByText('进行中 · 1/3')).toBeTruthy();
    expect(within(dialog).getByText('有出错 · 1/2')).toBeTruthy();
    // 主 agent → 2 个批次 + 批次 → 5 个子 agent；在跑的：第二轮的批次线 + 2 个子 agent
    expect(dialog.querySelectorAll('[data-edge]')).toHaveLength(7);
    expect(dialog.querySelectorAll('[data-edge="live"]')).toHaveLength(3);

    fireEvent.click(within(dialog).getByRole('button', { name: nameRe(list[0]!) }));
    const aside = within(dialog).getByRole('complementary', { name: '子 agent 详情' });
    expect(within(aside).getByText('第一轮结论')).toBeTruthy();
    expect(within(aside).getByText(list[0]!.prompt)).toBeTruthy();
  });

  it('手机：关系图是竖向树，点节点后详情替换整张图并可返回', () => {
    window.matchMedia = ((query: string) => ({
      matches: query.includes('max-width: 767.98px'),
      media: query,
      onchange: null,
      addEventListener: () => {},
      removeEventListener: () => {},
      addListener: () => {},
      removeListener: () => {},
      dispatchEvent: () => false,
    })) as unknown as typeof window.matchMedia;
    const list = [sub({ turnId: 't1' }), sub({ turnId: 't1', status: 'done', result: '好了' })];
    renderView(<SubagentsCardView subagents={list} main={MAIN} now={T0 + 20_000} />);
    fireEvent.click(screen.getByRole('button', { name: '打开子 agent 关系图' }));
    const dialog = screen.getByRole('dialog');
    expect(dialog.querySelectorAll('[data-node="subagent"]')).toHaveLength(2);
    expect(within(dialog).queryByRole('complementary')).toBeNull();
    fireEvent.click(within(dialog).getByRole('button', { name: nameRe(list[1]!) }));
    expect(within(dialog).getByText('好了')).toBeTruthy();
    expect(dialog.querySelectorAll('[data-node="subagent"]')).toHaveLength(0);
    fireEvent.click(within(dialog).getByRole('button', { name: '返回关系图' }));
    expect(dialog.querySelectorAll('[data-node="subagent"]')).toHaveLength(2);
  });
});

describe('agent.subagent 事件写缓存', () => {
  it('upsert 到会话列表、保持新→旧，旧快照不覆盖新的', () => {
    const qc = new QueryClient();
    const key = qk.subagents('prj_1', 'agt_1');
    const a = sub({ createdAt: iso(1000), updatedAt: iso(1000) });
    qc.setQueryData<Subagent[]>(key, [a]);
    const b = sub({ createdAt: iso(2000), updatedAt: iso(2000) });
    upsertSubagent(qc, b);
    expect(qc.getQueryData<Subagent[]>(key)!.map((s) => s.id)).toEqual([b.id, a.id]);

    const aDone = { ...a, status: 'done' as const, updatedAt: iso(5000) };
    upsertSubagent(qc, aDone);
    upsertSubagent(qc, { ...a, current: '晚到的旧进度', updatedAt: iso(3000) });
    const after = qc.getQueryData<Subagent[]>(key)!;
    expect(after.find((s) => s.id === a.id)!.status).toBe('done');

    // 没加载过的会话不建缓存
    upsertSubagent(qc, sub({ sessionId: 'agt_other' }));
    expect(qc.getQueryData(qk.subagents('prj_1', 'agt_other'))).toBeUndefined();
  });
});
