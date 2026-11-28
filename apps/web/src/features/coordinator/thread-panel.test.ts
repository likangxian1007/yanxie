import { describe, expect, it } from 'vitest';
import type { AgentSession, PresenceState, Thread, ThreadSummary } from '@srh/shared';
import {
  buildPanelThreads,
  filterByLabel,
  flatList,
  groupByLabel,
  groupByLabelTree,
  groupByStatus,
  labelChips,
  labelWithin,
  normalizeLabel,
  scopeThreads,
  subLabelName,
  searchThreads,
  statusGroupOf,
  staleMinutes,
  statusText,
  waitBreakdown,
  waitingOnMeCount,
} from './thread-panel';
import { labelLeaf, labelRoot, labelTreeColorIndex } from '@/lib/label-path';

const ME = 'usr_me';
const ZHANG = 'usr_zhang';
let seq = 0;

const thread = (patch: Partial<Thread> = {}): Thread => {
  seq += 1;
  return {
    id: `thr_${seq}`,
    projectId: 'prj_1',
    kind: 'project',
    rootMessageId: `msg_${seq}`,
    title: `线程${seq}`,
    label: null,
    ownerUserId: ME,
    statusBucket: 'idle',
    statusText: '',
    resolved: false,
    replyCount: 0,
    forwardedAt: null,
    agentSessionId: `agt_${seq}`,
    lastActivityAt: `2026-10-26T10:${String(seq).padStart(2, '0')}:00.000Z`,
    createdAt: '2026-10-26T09:00:00.000Z',
    ...patch,
  };
};

const agentFor = (t: Thread, patch: Partial<AgentSession> = {}): AgentSession => ({
  id: t.agentSessionId ?? 'agt_x',
  projectId: 'prj_1',
  threadId: t.id,
  role: 'thread',
  status: 'idle',
  model: 'deepseek-chat',
  effort: null,
  profile: null,
  goal: null,
  activity: null,
  workingForUserId: t.ownerUserId,
  tokenUsage: { input: 0, output: 0, cached: 0 },
  lastActivityAt: t.lastActivityAt,
  createdAt: t.createdAt,
  ...patch,
});

describe('buildPanelThreads', () => {
  it('状态、进度、当前一步；个人会话不进面板', () => {
    const running = thread({
      statusBucket: 'working',
      statusText: ['目标', '✓ 一', '✓ 二', '✱ 写综述', '○ 送审'].join('\n'),
    });
    const halted = thread({ statusBucket: 'failed' });
    const personal = thread({ kind: 'personal' });
    const rows = buildPanelThreads({
      threads: [running, halted, personal],
      agents: [
        agentFor(running, { status: 'running', activity: '正在检索 arXiv' }),
        agentFor(halted, { status: 'failed' }),
      ],
      meId: ME,
    });
    expect(rows).toHaveLength(2);
    const [r0, r1] = rows;
    expect(r0).toMatchObject({
      status: { kind: 'running', label: '在跑' },
      progress: { done: 2, total: 4 },
      // 在跑时优先写 agent 的一句话动态
      current: '正在检索 arXiv',
    });
    expect(r1?.status).toMatchObject({ kind: 'halted', label: '已停下' });
  });

  it('正式确认与清单内容独立，只有明确请求才显示待处理人', () => {
    const t = thread({
      statusBucket: 'review_ready',
      statusText: ['目标', '✓ 检索', '✱ 等 kk 提供 PDF', '○ 写总结'].join('\n'),
    });
    const [row] = buildPanelThreads({ threads: [t], agents: [agentFor(t)], meId: ME });
    expect(row?.status.kind).toBe('review');
    expect(row?.current).toBe('等 kk 提供 PDF');
    expect(row?.waitingOn).toEqual([]);
    expect(row?.waitingOnMe).toBe(false);
  });

  it('服务端汇总优先：在等别人、产出和未答决策；谁在看', () => {
    const t = thread({ statusBucket: 'blocked' });
    const summaries: ThreadSummary[] = [
      {
        threadId: t.id,
        outputs: 3,
        openDecisions: 1,
        waitingOn: [
          { userId: ZHANG, kind: 'decision', since: '2026-10-26T10:00:00.000Z' },
          { userId: ZHANG, kind: 'mention', since: '2026-10-26T10:01:00.000Z' },
        ],
      },
    ];
    const presence: PresenceState[] = [
      {
        userId: ZHANG,
        name: '张三',
        avatarColor: 2,
        view: 'thread',
        objectId: t.id,
        activity: 'typing',
        lastSeenAt: '2026-10-26T10:00:00.000Z',
      },
      // 自己不算“谁在看”
      {
        userId: ME,
        name: 'kk',
        avatarColor: 1,
        view: 'thread',
        objectId: t.id,
        activity: 'viewing',
        lastSeenAt: '2026-10-26T10:00:00.000Z',
      },
    ];
    const [row] = buildPanelThreads({
      threads: [t],
      agents: [agentFor(t)],
      summaries,
      presence,
      meId: ME,
    });
    expect(row).toMatchObject({
      outputs: 3,
      openDecisions: 1,
      waitingOn: [ZHANG],
      waitingOnMe: false,
    });
    expect(row?.viewers).toEqual([{ userId: ZHANG, name: '张三', color: 2, typing: true }]);
    expect(statusText(row!, (id) => (id === ZHANG ? '张三' : undefined))).toBe('等 张三');
  });

  it('agent 空闲但有成员没处理 @：状态写成等那个人', () => {
    const t = thread({ statusBucket: 'idle' });
    const [row] = buildPanelThreads({
      threads: [t],
      agents: [agentFor(t)],
      summaries: [
        {
          threadId: t.id,
          outputs: 0,
          openDecisions: 0,
          waitingOn: [{ userId: ZHANG, kind: 'mention', since: '2026-10-26T10:00:00.000Z' }],
        },
      ],
      meId: ME,
    });
    expect(row?.status.kind).toBe('waiting');
    expect(statusText(row!, () => '张三')).toBe('等 张三');
  });

  it('等你时写明等什么：拍板 / 审阅 / 回复；顶部细分只在有多类时出现', () => {
    const mk = (statusBucket: Thread['statusBucket'], openDecisions: number) => {
      const t = thread({ id: `thr_${statusBucket}_${openDecisions}`, statusBucket });
      return buildPanelThreads({
        threads: [t],
        agents: [agentFor(t)],
        summaries: [
          {
            threadId: t.id,
            outputs: 0,
            openDecisions,
            waitingOn: [{ userId: ME, kind: 'mention', since: '2026-10-26T10:00:00.000Z' }],
          },
        ],
        meId: ME,
      })[0]!;
    };
    const decision = mk('idle', 1);
    const review = mk('review_ready', 0);
    const reply = mk('idle', 0);
    expect(statusText(decision, () => undefined)).toBe('等你拍板');
    expect(statusText(review, () => undefined)).toBe('等你审阅');
    expect(statusText(reply, () => undefined)).toBe('等你回复');
    expect(waitBreakdown([decision, review, reply])).toBe('1 个拍板 · 1 个审阅 · 1 个回复');
    expect(waitBreakdown([decision, mk('idle', 2)])).toBe('');
  });

  it('只剩已解决线程的组排在后面', () => {
    const done = thread({ label: '甲', resolved: true, statusBucket: 'completed' });
    const live = thread({ label: '乙' });
    const groups = groupByLabel(buildPanelThreads({ threads: [done, live], agents: [], meId: ME }));
    expect(groups.map((g) => g.label)).toEqual(['乙', '甲']);
  });

  it('已解决的线程不在等任何人', () => {
    const t = thread({ resolved: true, statusBucket: 'completed' });
    const [row] = buildPanelThreads({
      threads: [t],
      agents: [],
      summaries: [
        {
          threadId: t.id,
          outputs: 0,
          openDecisions: 0,
          waitingOn: [{ userId: ME, kind: 'mention', since: '2026-10-26T10:00:00.000Z' }],
        },
      ],
      meId: ME,
    });
    expect(row?.waitingOn).toEqual([]);
    expect(row?.current).toBeNull();
  });
});

describe('筛选与分组', () => {
  const a1 = thread({ label: '文献', statusBucket: 'working' });
  const a2 = thread({ label: ' 文献 ', resolved: true, statusBucket: 'completed' });
  const b1 = thread({ label: '实验', statusBucket: 'idle' });
  const b2 = thread({
    label: '实验',
    statusBucket: 'review_ready',
    statusText: ['目标', '✱ 等你确认'].join('\n'),
  });
  const n1 = thread({ label: null });
  const rows = buildPanelThreads({
    threads: [a1, a2, b1, b2, n1],
    summaries: [
      {
        threadId: b2.id,
        outputs: 1,
        openDecisions: 1,
        waitingOn: [{ userId: ME, kind: 'decision', since: b2.createdAt }],
      },
    ],
    agents: [agentFor(a1, { status: 'running' }), agentFor(b1), agentFor(b2)],
    meId: ME,
  });

  it('标签筛选条：标签去空白后合并；计数只算未解决；未分类在最后', () => {
    expect(labelChips(rows)).toEqual([
      { label: '实验', count: 2, waitingOnMe: 1 },
      { label: '文献', count: 1, waitingOnMe: 0 },
      { label: '', count: 1, waitingOnMe: 0 },
    ]);
  });

  it('按标签筛选：null 是全部，空串是未分类', () => {
    expect(filterByLabel(rows, null)).toHaveLength(5);
    expect(filterByLabel(rows, '文献').map((r) => r.thread.id)).toEqual([a1.id, a2.id]);
    expect(filterByLabel(rows, '').map((r) => r.thread.id)).toEqual([n1.id]);
  });

  it('分组：已解决的单独收起；等你的排在最前；组头小结', () => {
    const groups = groupByLabel(rows);
    expect(groups.map((g) => g.label)).toEqual(['实验', '文献', '']);
    const exp = groups[0]!;
    expect(exp.active.map((r) => r.thread.id)).toEqual([b2.id, b1.id]);
    expect(exp.tally).toEqual([
      { kind: 'waiting', label: '等你', count: 1 },
      { kind: 'idle', label: '空闲', count: 1 },
    ]);
    const lit = groups[1]!;
    expect(lit.active.map((r) => r.thread.id)).toEqual([a1.id]);
    expect(lit.resolved.map((r) => r.thread.id)).toEqual([a2.id]);
  });

  it('平铺：未解决按“等你 → 在跑 → 其余”，已解决另列；等你计数', () => {
    const flat = flatList(rows);
    expect(flat.active.map((r) => r.thread.id)).toEqual([b2.id, a1.id, n1.id, b1.id]);
    expect(flat.resolved.map((r) => r.thread.id)).toEqual([a2.id]);
    expect(waitingOnMeCount(rows)).toBe(1);
  });
});

describe('按状态分组、搜索与筛选', () => {
  const build = () => {
    const mine = thread({ title: '图对比学习文献调研', label: '文献' });
    const running = thread({
      title: '跑基线',
      label: '实验',
      statusBucket: 'working',
      ownerUserId: ZHANG,
    });
    const halted = thread({ title: '改引言', statusBucket: 'failed', ownerUserId: ZHANG });
    const idle = thread({ title: '整理数据', label: '实验', ownerUserId: ZHANG });
    const resolvedOld = thread({ title: '旧事 A', resolved: true });
    const resolvedNew = thread({ title: '旧事 B', resolved: true });
    const rows = buildPanelThreads({
      threads: [mine, running, halted, idle, resolvedOld, resolvedNew],
      agents: [agentFor(running, { status: 'running', activity: '正在检索 arXiv' })],
      summaries: [
        {
          threadId: mine.id,
          outputs: 0,
          openDecisions: 1,
          waitingOn: [{ userId: ME, kind: 'decision', since: mine.createdAt }],
        },
      ] as ThreadSummary[],
      meId: ME,
    });
    return { rows, mine, running, halted, idle, resolvedOld, resolvedNew };
  };

  it('四组固定顺序：等你处理 / 进行中 / 空闲 / 已解决，已解决按最近活动', () => {
    const { rows, mine, running, halted, idle, resolvedOld, resolvedNew } = build();
    const byId = new Map(rows.map((r) => [r.thread.id, r]));
    expect(statusGroupOf(byId.get(mine.id)!)).toBe('attention');
    expect(statusGroupOf(byId.get(halted.id)!)).toBe('attention');
    expect(statusGroupOf(byId.get(running.id)!)).toBe('active');
    expect(statusGroupOf(byId.get(idle.id)!)).toBe('idle');
    const groups = groupByStatus(rows);
    expect(groups.map((g) => g.id)).toEqual(['attention', 'active', 'idle', 'resolved']);
    expect(groups[0]!.rows[0]!.thread.id).toBe(mine.id);
    expect(groups[3]!.rows.map((r) => r.thread.id)).toEqual([resolvedNew.id, resolvedOld.id]);
    // 空组也给出来，由界面写一句说明
    expect(groupByStatus([]).every((g) => g.rows.length === 0)).toBe(true);
  });

  it('搜索标题、当前一步；#标签 只看标签，# 单独 = 未分类；多词都要命中', () => {
    const { rows, running, idle, halted } = build();
    expect(searchThreads(rows, '').length).toBe(rows.length);
    expect(searchThreads(rows, '基线').map((r) => r.thread.id)).toEqual([running.id]);
    expect(searchThreads(rows, 'ARXIV').map((r) => r.thread.id)).toEqual([running.id]);
    expect(
      searchThreads(rows, '#实验')
        .map((r) => r.thread.id)
        .sort(),
    ).toEqual([running.id, idle.id].sort());
    expect(searchThreads(rows, '#实验 整理').map((r) => r.thread.id)).toEqual([idle.id]);
    expect(searchThreads(rows, '#').map((r) => r.thread.id)).toContain(halted.id);
    expect(searchThreads(rows, '#文献 基线')).toEqual([]);
  });

  it('全部 / 进行中 / 我的', () => {
    const { rows, mine, running, halted, resolvedOld, resolvedNew } = build();
    expect(scopeThreads(rows, 'all', ME)).toHaveLength(rows.length);
    expect(
      scopeThreads(rows, 'active', ME)
        .map((r) => r.thread.id)
        .sort(),
    ).toEqual([mine.id, running.id, halted.id].sort());
    expect(
      scopeThreads(rows, 'mine', ME)
        .map((r) => r.thread.id)
        .sort(),
    ).toEqual([mine.id, resolvedOld.id, resolvedNew.id].sort());
    expect(scopeThreads(rows, 'mine', null)).toEqual([]);
  });
});

describe('嵌套标签', () => {
  const lit = thread({ label: '文献', statusBucket: 'working' });
  const review = thread({ label: ' 文献 / 综述 ' });
  const reviewDone = thread({ label: '文献/综述', resolved: true, statusBucket: 'completed' });
  const recent = thread({ label: '文献/综述/近两年' });
  const base = thread({ label: '实验/基线' });
  const literal = thread({ label: '文献学' });
  const none = thread({ label: null });
  const rows = buildPanelThreads({
    threads: [lit, review, reviewDone, recent, base, literal, none],
    agents: [agentFor(lit, { status: 'running' })],
    meId: ME,
  });
  const ids = (rs: readonly { thread: Thread }[]) => rs.map((r) => r.thread.id).sort();

  it('规整：逐段去空白、去掉空段；labelWithin 按路径前缀', () => {
    expect(normalizeLabel(' 文献 / 综述 ')).toBe('文献/综述');
    expect(normalizeLabel('/文献//综述/')).toBe('文献/综述');
    expect(normalizeLabel(null)).toBe('');
    expect(labelWithin('文献/综述', '文献')).toBe(true);
    expect(labelWithin('文献', '文献')).toBe(true);
    expect(labelWithin('文献学', '文献')).toBe(false);
    expect(labelWithin('', '')).toBe(true);
    expect(labelWithin('文献', '')).toBe(false);
    expect(subLabelName('文献/综述/近两年', '文献')).toBe('综述/近两年');
  });

  it('标签条只列顶级，计数含子标签（只算未解决）', () => {
    expect(labelChips(rows)).toEqual([
      { label: '实验', count: 1, waitingOnMe: 0 },
      { label: '文献', count: 3, waitingOnMe: 0 },
      { label: '文献学', count: 1, waitingOnMe: 0 },
      { label: '', count: 1, waitingOnMe: 0 },
    ]);
  });

  it('点顶级筛选包含所有子标签，不误伤同前缀的别的标签', () => {
    expect(ids(filterByLabel(rows, '文献'))).toEqual(
      [lit.id, review.id, reviewDone.id, recent.id].sort(),
    );
    expect(ids(filterByLabel(rows, '文献/综述'))).toEqual(
      [review.id, reviewDone.id, recent.id].sort(),
    );
    expect(ids(filterByLabel(rows, ''))).toEqual([none.id]);
  });

  it('#标签 搜索按前缀，也能搜子标签名', () => {
    expect(ids(searchThreads(rows, '#文献/综述'))).toEqual(
      [review.id, reviewDone.id, recent.id].sort(),
    );
    expect(ids(searchThreads(rows, '#综述'))).toEqual([review.id, reviewDone.id, recent.id].sort());
    expect(ids(searchThreads(rows, '#实验'))).toEqual([base.id]);
  });

  it('树：顶级一组，直接线程 + 子标签二级小组；未分类最后；颜色按顶级段', () => {
    const tree = groupByLabelTree(rows);
    expect(tree.map((g) => g.label)).toEqual(['实验', '文献', '文献学', '']);
    const litGroup = tree[1]!;
    expect(litGroup.direct.active.map((r) => r.thread.id)).toEqual([lit.id]);
    expect(litGroup.children.map((g) => g.label)).toEqual(['文献/综述', '文献/综述/近两年']);
    expect(litGroup.children[0]!.active.map((r) => r.thread.id)).toEqual([review.id]);
    expect(litGroup.children[0]!.resolved.map((r) => r.thread.id)).toEqual([reviewDone.id]);
    expect(litGroup.active).toHaveLength(3);
    expect(litGroup.resolvedCount).toBe(1);
    expect(litGroup.tally).toEqual([
      { kind: 'running', label: '在跑', count: 1 },
      { kind: 'idle', label: '空闲', count: 2 },
    ]);
    const expGroup = tree[0]!;
    expect(expGroup.direct.active).toEqual([]);
    expect(expGroup.children.map((g) => g.label)).toEqual(['实验/基线']);
    expect(labelRoot('文献/综述')).toBe('文献');
    expect(labelLeaf('文献/综述/近两年')).toBe('近两年');
    expect(labelTreeColorIndex('文献/综述')).toBe(labelTreeColorIndex('文献'));
    expect(labelTreeColorIndex('')).toBeUndefined();
  });

  it('只剩已解决的顶级组排在后面', () => {
    const old = thread({ label: '归档/旧', resolved: true, statusBucket: 'completed' });
    const live = thread({ label: '新' });
    const tree = groupByLabelTree(
      buildPanelThreads({ threads: [old, live], agents: [], meId: ME }),
    );
    expect(tree.map((g) => g.label)).toEqual(['新', '归档']);
  });
});

describe('staleMinutes', () => {
  it('在跑超过 10 分钟没活动才提醒', () => {
    const now = Date.parse('2026-11-24T10:30:00.000Z');
    expect(staleMinutes('2026-11-24T10:25:00.000Z', now)).toBeNull();
    expect(staleMinutes('2026-11-24T10:18:00.000Z', now)).toBe(12);
    expect(staleMinutes('bad', now)).toBeNull();
  });
});
