import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { and, eq } from 'drizzle-orm';
import type { ProjectUsage } from '@srh/shared';
import { agentSessions, agentSteps, creditLedger, threads } from '../../src/db/schema';
import { applyLedger, chargeUsage } from '../../src/modules/billing/service';
import {
  aggregateUsage,
  localDay,
  type AggregateInput,
  type UsageLedgerInput,
  type UsageSessionInput,
} from '../../src/modules/billing/usage';
import { makeApp, setupProject, signup, type TestApp } from '../helpers';

/** 课题用量：按会话 / 模型 / 成员 / 天汇总，个人会话只给本人看，旧流水按 turn 推断会话 */

const NOW = new Date('2026-11-24T10:00:00Z');
const ME = 'usr_me';
const OTHER = 'usr_other';

const session = (over: Partial<UsageSessionInput> & { id: string }): UsageSessionInput => ({
  role: 'thread',
  threadId: `thr_${over.id}`,
  threadKind: 'project',
  threadTitle: `线程 ${over.id}`,
  ownerUserId: ME,
  model: 'deepseek/deepseek-chat',
  tokenUsage: { input: 0, output: 0, cached: 0 },
  lastActivityAt: NOW,
  ...over,
});

const row = (over: Partial<UsageLedgerInput>): UsageLedgerInput => ({
  userId: ME,
  delta: -10,
  model: 'deepseek/deepseek-chat',
  inputTokens: 1000,
  outputTokens: 100,
  cachedTokens: 0,
  wallet: 'team',
  turnRef: null,
  sessionId: null,
  scope: 'project',
  note: 'agent',
  createdAt: new Date('2026-11-24T08:00:00Z'),
  ...over,
});

const SESSIONS: UsageSessionInput[] = [
  session({
    id: 'coord',
    role: 'coordinator',
    threadId: null,
    threadKind: null,
    threadTitle: null,
  }),
  session({ id: 't1' }),
  session({ id: 't2' }),
  session({ id: 'mine', role: 'personal', threadKind: 'personal', threadTitle: '我的私事' }),
  session({
    id: 'theirs',
    role: 'personal',
    threadKind: 'personal',
    threadTitle: '别人的私事',
    ownerUserId: OTHER,
  }),
];

const LEDGER: UsageLedgerInput[] = [
  row({
    sessionId: 'coord',
    inputTokens: 4000,
    outputTokens: 1000,
    cachedTokens: 3000,
    delta: -20,
  }),
  row({
    sessionId: 't1',
    userId: OTHER,
    inputTokens: 2000,
    outputTokens: 500,
    cachedTokens: 1000,
    delta: -8,
    model: 'openrouter/anthropic/claude-sonnet-5.5',
  }),
  // 旧流水：缓存未知
  row({ sessionId: 't2', inputTokens: 1000, outputTokens: 0, cachedTokens: null, delta: -2 }),
  row({ sessionId: 'mine', inputTokens: 500, outputTokens: 500, wallet: 'personal', delta: -5 }),
  row({ sessionId: 'theirs', userId: OTHER, inputTokens: 9000, wallet: 'personal', delta: -50 }),
  // 非会话调用：项目文献库（团队付）、别人的个人库（不可见）
  row({ note: 'library', inputTokens: 300, outputTokens: 0, delta: -1 }),
  row({ note: 'library', userId: OTHER, scope: 'personal', inputTokens: 7777, wallet: 'personal' }),
  // 会话已删除（只有个人会话能删）：本人的算进「我的个人会话」，别人的不出现
  row({ turnRef: 'trn_gone', inputTokens: 100, outputTokens: 0, scope: null, wallet: 'personal' }),
  row({ turnRef: 'trn_gone2', userId: OTHER, inputTokens: 6666, scope: null, wallet: 'personal' }),
  // 7 天前之外的一条（30d 才算）
  row({
    sessionId: 't1',
    inputTokens: 100,
    outputTokens: 0,
    delta: -1,
    createdAt: new Date('2026-11-10T08:00:00Z'),
  }),
];

const input = (over: Partial<AggregateInput> = {}): AggregateInput => ({
  projectId: 'prj_1',
  range: '30d',
  now: NOW,
  tzOffsetMin: 480,
  viewerId: ME,
  canManage: true,
  billingEnabled: true,
  sessions: SESSIONS,
  ledger: LEDGER,
  users: [
    { id: ME, name: '张三', avatarColor: 1, avatarUrl: null },
    { id: OTHER, name: '李四', avatarColor: 2, avatarUrl: null },
  ],
  ...over,
});

describe('aggregateUsage', () => {
  it('按会话分行：协调者、线程、合并的个人会话、其他用途；别人的个人用量不出现', () => {
    const u = aggregateUsage(input());
    const byKey = new Map(u.threads.map((r) => [r.key, r]));
    expect([...byKey.keys()].sort()).toEqual(
      ['coordinator', 'other:library', 'personal', 'thread:t1', 'thread:t2'].sort(),
    );
    const personal = byKey.get('personal')!;
    expect(personal.title).toBeNull();
    expect(personal.tokens).toBe(1100); // 1000 + 已删除会话 100
    expect(personal.sessions).toBe(1);
    expect(byKey.get('thread:t1')!.title).toBe('线程 t1');
    expect(byKey.get('thread:t1')!.model).toBe('openrouter/anthropic/claude-sonnet-5.5');
    // 不可见内容没有泄露到任何地方
    expect(JSON.stringify(u)).not.toContain('别人的私事');
    expect(JSON.stringify(u)).not.toContain('我的私事');
    const sum = u.threads.reduce((n, r) => n + r.tokens, 0);
    expect(u.totals.tokens).toBe(sum);
    expect(u.totals.tokens).toBe(5000 + 2600 + 1000 + 1100 + 300);
  });

  it('总计：缓存命中率只按已知缓存的输入算；协调者占比；钱包拆分', () => {
    const u = aggregateUsage(input());
    // 已知缓存的输入：协调者 4000 + t1 2100 + 个人 500 + 文献库 300 + 已删会话 100；t2 的 1000 未知
    expect(u.totals.cached).toBe(4000);
    expect(u.totals.hitRate).toBeCloseTo(4000 / (4000 + 2100 + 500 + 300 + 100));
    expect(u.totals.coordinatorShare).toBeCloseTo(5000 / u.totals.tokens);
    expect(u.totals.threads).toBe(2);
    expect(u.totals.credits).toBe(20 + 8 + 1 + 2 + 5 + 1 + 10);
    expect(u.totals.creditsPersonal).toBe(5 + 10);
    expect(u.totals.creditsTeam).toBe(u.totals.credits - 15);
    expect(u.threads.find((r) => r.key === 'thread:t2')!.hitRate).toBeNull();
  });

  it('按模型与按成员：可管理者看到每个人', () => {
    const u = aggregateUsage(input());
    expect(u.models.map((m) => m.model)).toEqual([
      'deepseek/deepseek-chat',
      'openrouter/anthropic/claude-sonnet-5.5',
    ]);
    expect(u.models.reduce((n, m) => n + m.share, 0)).toBeCloseTo(1);
    expect(u.membersDetailed).toBe(true);
    const other = u.members.find((m) => m.userId === OTHER)!;
    expect(other.credits).toBe(8); // 只有项目线程那条；别人的个人用量不算
    expect(other.name).toBe('李四');
    expect(u.members[0]!.isMe).toBe(true);
  });

  it('不可管理者：只看到自己 + 其他成员合并行', () => {
    const u = aggregateUsage(input({ canManage: false }));
    expect(u.membersDetailed).toBe(false);
    expect(u.members).toHaveLength(2);
    expect(u.members[0]).toMatchObject({ userId: ME, isMe: true });
    expect(u.members[1]).toMatchObject({ userId: null, name: null, members: 1, credits: 8 });
  });

  it('另一位成员的视图：看不到我的个人会话，看到自己的', () => {
    const u = aggregateUsage(input({ viewerId: OTHER }));
    const personal = u.threads.find((r) => r.kind === 'personal')!;
    // OTHER 自己的：theirs 9100 + 已删会话 6766；OTHER 的个人库算到「其他」
    expect(personal.tokens).toBe(9100 + 6766);
    expect(u.threads.find((r) => r.key === 'other:library')!.tokens).toBe(300 + 7877);
  });

  it('7d 排除更早的流水；按天走势按本地时区分桶', () => {
    const week = aggregateUsage(input({ range: '7d' }));
    const month = aggregateUsage(input());
    expect(month.threads.find((r) => r.key === 'thread:t1')!.tokens).toBe(
      week.threads.find((r) => r.key === 'thread:t1')!.tokens + 100,
    );
    expect(week.days).toHaveLength(7);
    expect(month.days).toHaveLength(30);
    expect(week.days.at(-1)!.date).toBe('2026-11-24');
    // 本地 16:00 那天
    expect(week.days.at(-1)!.tokens).toBeGreaterThan(0);
    expect(localDay(Date.parse('2026-11-24T17:00:00Z'), 480)).toBe('2026-11-25');
    expect(week.since).toBe('2026-11-17T10:00:00.000Z');
  });

  it('all：会话累计比流水多时用会话累计（不记账的调用也算进来）', () => {
    const sessions = SESSIONS.map((s) =>
      s.id === 't2' ? { ...s, tokenUsage: { input: 50_000, output: 5_000, cached: 40_000 } } : s,
    );
    const u = aggregateUsage(input({ range: 'all', sessions }));
    const t2 = u.threads.find((r) => r.key === 'thread:t2')!;
    expect(t2.tokens).toBe(55_000);
    expect(t2.hitRate).toBeCloseTo(0.8);
    expect(t2.credits).toBe(2); // 积分仍按流水
    expect(u.days.length).toBeGreaterThanOrEqual(7);
  });

  it('没有任何用量：协调者一行，比例为 null', () => {
    const u = aggregateUsage(input({ ledger: [] }));
    expect(u.threads.map((r) => r.kind)).toEqual(['coordinator']);
    expect(u.totals.coordinatorShare).toBeNull();
    expect(u.totals.hitRate).toBeNull();
    expect(u.members).toEqual([expect.objectContaining({ userId: ME, credits: 0 })]);
  });
});

describe('GET /projects/:projectId/usage', () => {
  let t: TestApp;
  beforeAll(async () => {
    t = await makeApp({ BILLING_ENABLED: 'false' });
  }, 60_000);
  afterAll(() => t.close());

  it('记账带会话、缓存与范围；旧流水按 turn 推断；个人会话只算本人；非成员 404', async () => {
    const { project, owner, others } = await setupProject(t.app, ['member']);
    const member = others[0]!;
    const ctx = t.app.ctx;
    const db = t.db.db;
    const [coord] = await db
      .select()
      .from(agentSessions)
      .where(and(eq(agentSessions.projectId, project.id), eq(agentSessions.role, 'coordinator')));
    expect(coord).toBeDefined();
    await db.insert(threads).values([
      {
        id: 'thr_u1',
        projectId: project.id,
        kind: 'project',
        rootMessageId: 'msg_u1',
        title: '跑基线',
      },
      {
        id: 'thr_p1',
        projectId: project.id,
        kind: 'personal',
        rootMessageId: 'msg_p1',
        title: '李四的私人问题',
        ownerUserId: member.user.id,
      },
    ]);
    await db.insert(agentSessions).values([
      {
        id: 'ses_u1',
        projectId: project.id,
        threadId: 'thr_u1',
        role: 'thread',
        model: 'deepseek-chat',
      },
      {
        id: 'ses_p1',
        projectId: project.id,
        threadId: 'thr_p1',
        role: 'personal',
        model: 'deepseek-chat',
        workingForUserId: member.user.id,
      },
    ]);
    const ENV = { id: 'deepseek', source: 'env' as const };
    const usage = { provider: ENV, model: 'deepseek-chat', inputTokens: 2000, outputTokens: 500 };
    await chargeUsage(
      ctx,
      { payerUserId: owner.user.id, projectId: project.id, sessionId: coord!.id, turnRef: 'trn_a' },
      { ...usage, cachedInputTokens: 1500 },
    );
    await chargeUsage(
      ctx,
      {
        payerUserId: member.user.id,
        projectId: project.id,
        sessionId: 'ses_p1',
        scope: 'personal',
      },
      usage,
    );
    // 旧流水：只有 turn_ref，没有 session_id / cached / scope
    await applyLedger(ctx, {
      userId: member.user.id,
      delta: 0,
      kind: 'usage',
      model: 'deepseek/deepseek-chat',
      inputTokens: 1000,
      outputTokens: 100,
      projectId: project.id,
      note: 'agent',
      turnRef: 'trn_old',
    });
    await db.insert(agentSteps).values({
      id: 'stp_old',
      sessionId: 'ses_u1',
      turnId: 'trn_old',
      index: 0,
      kind: 'note',
    });

    const [rec] = await db.select().from(creditLedger).where(eq(creditLedger.turnRef, 'trn_a'));
    expect(rec).toMatchObject({ sessionId: coord!.id, cachedTokens: 1500, scope: 'project' });

    const res = await owner.req('GET', `/projects/${project.id}/usage?range=all&tz=480`);
    expect(res.statusCode).toBe(200);
    const u = res.json<ProjectUsage>();
    expect(u.range).toBe('all');
    const keys = u.threads.map((r) => r.key).sort();
    expect(keys).toEqual(['coordinator', 'thread:ses_u1']);
    expect(u.threads.find((r) => r.kind === 'thread')).toMatchObject({
      threadId: 'thr_u1',
      title: '跑基线',
      tokens: 1100,
      hitRate: null,
    });
    expect(u.totals.hitRate).toBeCloseTo(0.75);
    expect(res.body).not.toContain('李四的私人问题');

    const mine = await member.req('GET', `/projects/${project.id}/usage?range=7d`);
    expect(mine.statusCode).toBe(200);
    const mu = mine.json<ProjectUsage>();
    expect(mu.membersDetailed).toBe(false);
    expect(mu.threads.find((r) => r.kind === 'personal')).toMatchObject({
      tokens: 2500,
      title: null,
    });
    expect(mine.body).not.toContain('李四的私人问题');

    expect((await owner.req('GET', `/projects/${project.id}/usage?range=1y`)).statusCode).toBe(422);
    const outsider = await signup(t.app);
    expect((await outsider.req('GET', `/projects/${project.id}/usage`)).statusCode).toBe(404);
  });
});
