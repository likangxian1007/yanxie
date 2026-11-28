import { and, eq, gte, inArray, isNotNull } from 'drizzle-orm';
import type {
  AgentRole,
  CreditWallet,
  ProjectUsage,
  ThreadKind,
  UsageAmounts,
  UsageDay,
  UsageMemberRow,
  UsageModelRow,
  UsageRange,
  UsageRowKind,
  UsageThreadRow,
} from '@srh/shared';
import type { AppContext } from '../../context';
import {
  agentSessions,
  agentSteps,
  agentWakeups,
  creditLedger,
  threads,
  users,
} from '../../db/schema';
import type { CreditScope } from '../../db/schema/billing';

/**
 * 课题用量（API.md §2.24.2）：把 credit_ledger 的用量流水按会话（协调者 / 线程 / 个人会话）、
 * 模型、成员、日期汇总。
 *
 * 归属：
 * - 新流水带 session_id；旧流水按 turn_ref → agent_steps / agent_wakeups 推断会话
 * - 推断不到会话、但明显是 agent 调用的（会话已删除，只有个人会话能删除）：scope 为 project
 *   归「其他」，否则当作付款人的个人会话
 * - 非会话调用（文献库、文档 AI、研究空间……）按 note 分到「其他」
 *
 * 隐私：个人会话只算进发起人自己的视图，合并为一行「我的个人会话」，不返回标题；
 * 别人的个人会话、别人的个人范围调用（scope = personal）完全不出现，也不计入总数。
 * 成员明细只给可管理者（与 /billing/projects/:id 的 members 一致），其他人只看到自己 + 「其他成员」合并行。
 *
 * range = all 时，会话的 token 取 agent_sessions.token_usage 与流水之和的较大者：token_usage 是会话
 * 自建立以来的完整累计（包括项目自配模型这类不记账的调用，以及没有缓存数据的旧流水）。
 * 7d / 30d 只能按带时间的流水算。模型、成员、按天走势始终只按流水。
 */

const DAY_MS = 86_400_000;
const RANGE_DAYS: Record<Exclude<UsageRange, 'all'>, number> = { '7d': 7, '30d': 30 };
/** all 范围按天走势最多显示的天数 */
export const MAX_TREND_DAYS = 90;

export interface UsageSessionInput {
  id: string;
  role: AgentRole;
  threadId: string | null;
  threadKind: ThreadKind | null;
  threadTitle: string | null;
  /** 个人会话的主人：threads.owner_user_id，缺失时 working_for_user_id */
  ownerUserId: string | null;
  model: string;
  tokenUsage: { input: number; output: number; cached: number };
  lastActivityAt: Date;
}

export interface UsageLedgerInput {
  userId: string;
  delta: number;
  model: string | null;
  inputTokens: number | null;
  outputTokens: number | null;
  cachedTokens: number | null;
  wallet: CreditWallet;
  turnRef: string | null;
  /** 已解析（含旧数据推断）的会话 id */
  sessionId: string | null;
  scope: CreditScope | null;
  note: string | null;
  createdAt: Date;
}

export interface UsageUserInput {
  id: string;
  name: string;
  avatarColor: number;
  avatarUrl: string | null;
}

export interface AggregateInput {
  projectId: string;
  range: UsageRange;
  now: Date;
  /** 本地时区相对 UTC 的分钟数 */
  tzOffsetMin: number;
  viewerId: string;
  canManage: boolean;
  billingEnabled: boolean;
  sessions: UsageSessionInput[];
  ledger: UsageLedgerInput[];
  users: UsageUserInput[];
}

class Acc {
  input = 0;
  output = 0;
  cached = 0;
  /** 已知缓存情况的 input（旧流水 cached_tokens 为空，不参与命中率） */
  inputKnown = 0;
  credits = 0;
  requests = 0;
  team = 0;
  personal = 0;

  add(r: UsageLedgerInput) {
    const input = Math.max(0, r.inputTokens ?? 0);
    this.input += input;
    this.output += Math.max(0, r.outputTokens ?? 0);
    if (r.cachedTokens !== null) {
      this.cached += Math.max(0, r.cachedTokens);
      this.inputKnown += input;
    }
    const spent = Math.max(0, -r.delta);
    this.credits += spent;
    if (r.wallet === 'team') this.team += spent;
    else this.personal += spent;
    this.requests += 1;
  }

  merge(o: Acc) {
    this.input += o.input;
    this.output += o.output;
    this.cached += o.cached;
    this.inputKnown += o.inputKnown;
    this.credits += o.credits;
    this.requests += o.requests;
    this.team += o.team;
    this.personal += o.personal;
  }

  /** 会话累计（range = all）：每项取较大者，命中率按会话累计算 */
  raiseTo(t: { input: number; output: number; cached: number }) {
    if (t.input + t.output <= this.input + this.output) return;
    this.input = Math.max(this.input, t.input);
    this.output = Math.max(this.output, t.output);
    this.cached = Math.min(this.input, Math.max(this.cached, t.cached));
    this.inputKnown = this.input;
  }

  get tokens() {
    return this.input + this.output;
  }

  amounts(): UsageAmounts {
    return {
      input: this.input,
      output: this.output,
      cached: this.cached,
      tokens: this.tokens,
      hitRate: this.inputKnown > 0 ? this.cached / this.inputKnown : null,
      credits: this.credits,
      requests: this.requests,
    };
  }
}

interface RowDraft {
  key: string;
  kind: UsageRowKind;
  threadId: string | null;
  title: string | null;
  note: string | null;
  fallbackModel: string | null;
  acc: Acc;
  models: Map<string, number>;
  lastAt: number | null;
  sessions: Set<string>;
}

const isPersonal = (s: UsageSessionInput) => s.role === 'personal' || s.threadKind === 'personal';

/** 本地日期 YYYY-MM-DD */
export function localDay(t: number, tzOffsetMin: number): string {
  return new Date(t + tzOffsetMin * 60_000).toISOString().slice(0, 10);
}

export function rangeStart(range: UsageRange, now: Date): Date | null {
  return range === 'all' ? null : new Date(now.getTime() - RANGE_DAYS[range] * DAY_MS);
}

/** 纯函数：把会话与流水汇总成用量视图（导出给测试） */
export function aggregateUsage(input: AggregateInput): ProjectUsage {
  const { viewerId, range } = input;
  const byId = new Map(input.sessions.map((s) => [s.id, s]));
  const rows = new Map<string, RowDraft>();

  const rowFor = (
    key: string,
    init: () => Omit<RowDraft, 'key' | 'acc' | 'models' | 'lastAt' | 'sessions'>,
  ) => {
    let row = rows.get(key);
    if (!row) {
      row = {
        key,
        ...init(),
        acc: new Acc(),
        models: new Map(),
        lastAt: null,
        sessions: new Set(),
      };
      rows.set(key, row);
    }
    return row;
  };
  const sessionRow = (s: UsageSessionInput): RowDraft | null => {
    if (isPersonal(s)) {
      if (s.ownerUserId !== viewerId) return null;
      const row = personalRow();
      row.sessions.add(s.id);
      return row;
    }
    if (s.role === 'coordinator')
      return rowFor('coordinator', () => ({
        kind: 'coordinator',
        threadId: null,
        title: null,
        note: null,
        fallbackModel: s.model,
      }));
    return rowFor(`thread:${s.id}`, () => ({
      kind: 'thread',
      threadId: s.threadId,
      title: s.threadTitle,
      note: null,
      fallbackModel: s.model,
    }));
  };
  const personalRow = () =>
    rowFor('personal', () => ({
      kind: 'personal',
      threadId: null,
      title: null,
      note: null,
      fallbackModel: null,
    }));
  const otherRow = (note: string) =>
    rowFor(`other:${note}`, () => ({
      kind: 'other',
      threadId: null,
      title: null,
      note,
      fallbackModel: null,
    }));

  /** 一条流水归到哪一行；null = 对这位查看者不可见 */
  const bucket = (r: UsageLedgerInput): RowDraft | null => {
    const s = r.sessionId ? byId.get(r.sessionId) : undefined;
    if (s) return sessionRow(s);
    const fromAgent = !!(r.sessionId || r.turnRef || r.note?.startsWith('agent'));
    if (fromAgent) {
      // 会话已不在（只有个人会话能删除）
      if (r.scope === 'project') return otherRow('agent');
      return r.userId === viewerId ? personalRow() : null;
    }
    if (r.scope === 'personal' && r.userId !== viewerId) return null;
    return otherRow(r.note || 'other');
  };

  // 协调者一行始终显示
  for (const s of input.sessions) if (s.role === 'coordinator') sessionRow(s);

  const since = rangeStart(range, input.now);
  const visible: UsageLedgerInput[] = [];
  for (const r of input.ledger) {
    if (since && r.createdAt < since) continue;
    const row = bucket(r);
    if (!row) continue;
    visible.push(r);
    row.acc.add(r);
    const t = r.createdAt.getTime();
    row.lastAt = row.lastAt === null ? t : Math.max(row.lastAt, t);
    if (r.model) {
      const n = Math.max(0, r.inputTokens ?? 0) + Math.max(0, r.outputTokens ?? 0);
      row.models.set(r.model, (row.models.get(r.model) ?? 0) + n);
    }
  }

  if (range === 'all') {
    // 会话累计更完整：不记账的调用、旧流水都在里面
    const personalTotal = { input: 0, output: 0, cached: 0 };
    for (const s of input.sessions) {
      const tu = s.tokenUsage;
      if (tu.input + tu.output <= 0) continue;
      const row = sessionRow(s);
      if (!row) continue;
      const at = s.lastActivityAt.getTime();
      row.lastAt = row.lastAt === null ? at : Math.max(row.lastAt, at);
      if (row.kind === 'personal') {
        personalTotal.input += tu.input;
        personalTotal.output += tu.output;
        personalTotal.cached += tu.cached;
      } else row.acc.raiseTo(tu);
    }
    if (rows.has('personal')) personalRow().acc.raiseTo(personalTotal);
  }

  // ---- 线程表与总计 ----
  const total = new Acc();
  for (const row of rows.values()) total.merge(row.acc);
  // raiseTo 之后各行 inputKnown 可能来自会话累计，合并后命中率仍按各行加权
  const totalTokens = total.tokens;
  const threadRows: UsageThreadRow[] = [...rows.values()]
    .filter((r) => r.kind === 'coordinator' || r.acc.tokens > 0 || r.acc.requests > 0)
    .map((r) => {
      const top = [...r.models.entries()].sort((a, b) => b[1] - a[1])[0]?.[0];
      return {
        key: r.key,
        kind: r.kind,
        threadId: r.threadId,
        title: r.title,
        note: r.note,
        model: top ?? r.fallbackModel,
        lastActiveAt: r.lastAt === null ? null : new Date(r.lastAt).toISOString(),
        sessions: r.sessions.size,
        share: totalTokens > 0 ? r.acc.tokens / totalTokens : 0,
        ...r.acc.amounts(),
      };
    })
    .sort((a, b) => b.tokens - a.tokens || b.credits - a.credits);
  const coordTokens = rows.get('coordinator')?.acc.tokens ?? 0;

  // ---- 按模型（只按流水）----
  const modelAcc = new Map<string, Acc>();
  for (const r of visible) {
    const key = r.model ?? 'unknown';
    let acc = modelAcc.get(key);
    if (!acc) modelAcc.set(key, (acc = new Acc()));
    acc.add(r);
  }
  const ledgerTokens = [...modelAcc.values()].reduce((n, a) => n + a.tokens, 0);
  const models: UsageModelRow[] = [...modelAcc.entries()]
    .map(([model, acc]) => ({
      model,
      share: ledgerTokens > 0 ? acc.tokens / ledgerTokens : 0,
      ...acc.amounts(),
    }))
    .sort((a, b) => b.tokens - a.tokens || b.credits - a.credits);

  // ---- 按成员 ----
  const memberAcc = new Map<string, Acc>();
  for (const r of visible) {
    let acc = memberAcc.get(r.userId);
    if (!acc) memberAcc.set(r.userId, (acc = new Acc()));
    acc.add(r);
  }
  const userById = new Map(input.users.map((u) => [u.id, u]));
  const ledgerCredits = [...memberAcc.values()].reduce((n, a) => n + a.credits, 0);
  const memberShare = (a: Acc) =>
    ledgerCredits > 0 ? a.credits / ledgerCredits : ledgerTokens > 0 ? a.tokens / ledgerTokens : 0;
  const memberRow = (userId: string, acc: Acc): UsageMemberRow => {
    const u = userById.get(userId);
    return {
      userId,
      name: u?.name ?? null,
      avatarColor: u?.avatarColor ?? 0,
      avatarUrl: u?.avatarUrl ?? null,
      isMe: userId === viewerId,
      members: 1,
      creditsTeam: acc.team,
      creditsPersonal: acc.personal,
      share: memberShare(acc),
      ...acc.amounts(),
    };
  };
  let members: UsageMemberRow[];
  if (input.canManage) {
    if (!memberAcc.has(viewerId)) memberAcc.set(viewerId, new Acc());
    members = [...memberAcc.entries()].map(([id, acc]) => memberRow(id, acc));
  } else {
    members = [memberRow(viewerId, memberAcc.get(viewerId) ?? new Acc())];
    const others = new Acc();
    let count = 0;
    for (const [id, acc] of memberAcc) {
      if (id === viewerId) continue;
      others.merge(acc);
      count += 1;
    }
    if (count > 0)
      members.push({
        userId: null,
        name: null,
        avatarColor: 7,
        avatarUrl: null,
        isMe: false,
        members: count,
        creditsTeam: others.team,
        creditsPersonal: others.personal,
        share: memberShare(others),
        ...others.amounts(),
      });
  }
  members.sort((a, b) =>
    a.userId === null ? 1 : b.userId === null ? -1 : b.credits - a.credits || b.tokens - a.tokens,
  );

  // ---- 按天 ----
  const tz = input.tzOffsetMin;
  const today = localDay(input.now.getTime(), tz);
  let span = range === 'all' ? 30 : RANGE_DAYS[range];
  if (range === 'all' && visible.length) {
    const first = Math.min(...visible.map((r) => r.createdAt.getTime()));
    const diff = Math.round(
      (Date.parse(`${today}T00:00:00Z`) - Date.parse(`${localDay(first, tz)}T00:00:00Z`)) / DAY_MS,
    );
    span = Math.min(MAX_TREND_DAYS, Math.max(7, diff + 1));
  }
  const dayMap = new Map<string, UsageDay>();
  const base = Date.parse(`${today}T00:00:00Z`);
  for (let i = span - 1; i >= 0; i--) {
    const date = new Date(base - i * DAY_MS).toISOString().slice(0, 10);
    dayMap.set(date, { date, tokens: 0, credits: 0 });
  }
  for (const r of visible) {
    const d = dayMap.get(localDay(r.createdAt.getTime(), tz));
    if (!d) continue;
    d.tokens += Math.max(0, r.inputTokens ?? 0) + Math.max(0, r.outputTokens ?? 0);
    d.credits += Math.max(0, -r.delta);
  }

  return {
    projectId: input.projectId,
    range,
    since: since ? since.toISOString() : null,
    generatedAt: input.now.toISOString(),
    billingEnabled: input.billingEnabled,
    membersDetailed: input.canManage,
    totals: {
      ...total.amounts(),
      threads: threadRows.filter((r) => r.kind === 'thread' && r.tokens > 0).length,
      coordinatorShare: totalTokens > 0 ? coordTokens / totalTokens : null,
      creditsTeam: total.team,
      creditsPersonal: total.personal,
    },
    models,
    threads: threadRows,
    members,
    days: [...dayMap.values()],
  };
}

const CHUNK = 500;

/** 旧流水只有 turn_ref：按 agent_steps（每轮都会记唤醒步骤）和 agent_wakeups 找回会话 */
async function sessionsForTurns(ctx: AppContext, turnIds: string[]): Promise<Map<string, string>> {
  const out = new Map<string, string>();
  for (let i = 0; i < turnIds.length; i += CHUNK) {
    const part = turnIds.slice(i, i + CHUNK);
    const steps = await ctx.db.db
      .selectDistinct({ turnId: agentSteps.turnId, sessionId: agentSteps.sessionId })
      .from(agentSteps)
      .where(inArray(agentSteps.turnId, part));
    for (const s of steps) out.set(s.turnId, s.sessionId);
    const missing = part.filter((t) => !out.has(t));
    if (!missing.length) continue;
    const wakes = await ctx.db.db
      .selectDistinct({ turnId: agentWakeups.consumedTurnId, sessionId: agentWakeups.sessionId })
      .from(agentWakeups)
      .where(
        and(isNotNull(agentWakeups.consumedTurnId), inArray(agentWakeups.consumedTurnId, missing)),
      );
    for (const w of wakes) if (w.turnId) out.set(w.turnId, w.sessionId);
  }
  return out;
}

export async function projectUsage(
  ctx: AppContext,
  input: {
    projectId: string;
    viewerId: string;
    canManage: boolean;
    range: UsageRange;
    tzOffsetMin: number;
    now?: Date;
  },
): Promise<ProjectUsage> {
  const now = input.now ?? new Date();
  const since = rangeStart(input.range, now);
  const [sessionRows, ledgerRows] = await Promise.all([
    ctx.db.db
      .select({
        id: agentSessions.id,
        role: agentSessions.role,
        threadId: agentSessions.threadId,
        model: agentSessions.model,
        tokenUsage: agentSessions.tokenUsage,
        lastActivityAt: agentSessions.lastActivityAt,
        workingForUserId: agentSessions.workingForUserId,
        threadKind: threads.kind,
        threadTitle: threads.title,
        ownerUserId: threads.ownerUserId,
      })
      .from(agentSessions)
      .leftJoin(threads, eq(threads.id, agentSessions.threadId))
      .where(eq(agentSessions.projectId, input.projectId)),
    ctx.db.db
      .select({
        userId: creditLedger.userId,
        delta: creditLedger.delta,
        model: creditLedger.model,
        inputTokens: creditLedger.inputTokens,
        outputTokens: creditLedger.outputTokens,
        cachedTokens: creditLedger.cachedTokens,
        wallet: creditLedger.wallet,
        turnRef: creditLedger.turnRef,
        sessionId: creditLedger.sessionId,
        scope: creditLedger.scope,
        note: creditLedger.note,
        createdAt: creditLedger.createdAt,
      })
      .from(creditLedger)
      .where(
        and(
          eq(creditLedger.projectId, input.projectId),
          eq(creditLedger.kind, 'usage'),
          ...(since ? [gte(creditLedger.createdAt, since)] : []),
        ),
      ),
  ]);

  const legacyTurns = [
    ...new Set(ledgerRows.filter((r) => !r.sessionId && r.turnRef).map((r) => r.turnRef!)),
  ];
  const turnSessions = legacyTurns.length ? await sessionsForTurns(ctx, legacyTurns) : new Map();
  const ledger: UsageLedgerInput[] = ledgerRows.map((r) => ({
    ...r,
    delta: Number(r.delta),
    sessionId: r.sessionId ?? (r.turnRef ? (turnSessions.get(r.turnRef) ?? null) : null),
  }));

  const userIds = [...new Set([input.viewerId, ...ledger.map((r) => r.userId)])];
  const userRows = await ctx.db.db
    .select({
      id: users.id,
      name: users.name,
      avatarColor: users.avatarColor,
      avatarUrl: users.avatarUrl,
    })
    .from(users)
    .where(inArray(users.id, userIds));

  return aggregateUsage({
    projectId: input.projectId,
    range: input.range,
    now,
    tzOffsetMin: input.tzOffsetMin,
    viewerId: input.viewerId,
    canManage: input.canManage,
    billingEnabled: ctx.config.BILLING_ENABLED,
    sessions: sessionRows.map((s) => ({
      id: s.id,
      role: s.role,
      threadId: s.threadId,
      threadKind: s.threadKind,
      threadTitle: s.threadTitle,
      ownerUserId: s.ownerUserId ?? s.workingForUserId,
      model: s.model,
      tokenUsage: s.tokenUsage,
      lastActivityAt: s.lastActivityAt,
    })),
    ledger,
    users: userRows,
  });
}
