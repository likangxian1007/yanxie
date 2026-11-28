import {
  parseChecklist,
  type AgentSession,
  type PresenceState,
  type StatusBucket,
  type Thread,
  type ThreadSummary,
  type ThreadWaiting,
} from '@srh/shared';
import { STATUS_LABEL, threadDisplay, type ThreadDisplay } from '@/lib/status';
import { tr } from '@/lib/i18n';
import { LABEL_SEP, labelRoot } from '@/lib/label-path';

/**
 * 协作台右侧线程面板的数据整理（纯函数，便于测试）：
 * 每个线程一行的状态、进度、产出、在等谁、谁在看；按标签筛选与分组；“等你处理”的计数。
 */

/** 面板里的状态：比线程桶更贴近“现在要不要我管” */
export type PanelStatusKind =
  'running' | 'waiting' | 'halted' | 'stopped' | 'review' | 'done' | 'idle';

export interface PanelStatus {
  kind: PanelStatusKind;
  label: string;
  /** StatusDot 用的桶 */
  dot: StatusBucket;
  /** 文字色（语义色类） */
  textClass: string;
}

const STATUS: Record<PanelStatusKind, Omit<PanelStatus, 'kind'>> = {
  running: { label: tr('在跑'), dot: 'working', textClass: 'text-accent-text' },
  waiting: { label: tr('等你'), dot: 'blocked', textClass: 'text-warning' },
  halted: { label: tr('已停下'), dot: 'failed', textClass: 'text-danger' },
  stopped: { label: tr('已停止'), dot: 'blocked', textClass: 'text-warning' },
  review: { label: STATUS_LABEL.review_ready, dot: 'review_ready', textClass: 'text-agent-text' },
  done: { label: tr('已完成'), dot: 'completed', textClass: 'text-success' },
  idle: { label: tr('空闲'), dot: 'idle', textClass: 'text-fg-muted' },
};

/** threadDisplay 的结果 → 面板状态。“等人”统一叫“等你”，在等别人时由调用方改写成“等 某某”。 */
export function panelStatus(display: ThreadDisplay): PanelStatus {
  const kind: PanelStatusKind = (() => {
    switch (display.kind) {
      case 'working':
        return 'running';
      case 'halted':
      case 'failed':
        return 'halted';
      case 'stopped':
        return 'stopped';
      case 'awaiting':
      case 'blocked':
        return 'waiting';
      case 'review_ready':
        return 'review';
      case 'completed':
        return 'done';
      default:
        return 'idle';
    }
  })();
  return { kind, ...STATUS[kind] };
}

export interface PanelViewer {
  userId: string;
  name: string;
  color: number;
  typing: boolean;
}

export interface PanelThread {
  thread: Thread;
  agent: AgentSession | null;
  display: ThreadDisplay;
  status: PanelStatus;
  /** 规整后的标签；没有标签为 '' */
  label: string;
  progress: { done: number; total: number };
  /** 现在在做什么：清单里 ✱ 那一行，或 agent 的一句话动态 */
  current: string | null;
  outputs: number;
  openDecisions: number;
  /** 在等哪些成员（去重，按先后） */
  waitingOn: string[];
  waitingOnMe: boolean;
  /** 正在看这个线程的其他成员 */
  viewers: PanelViewer[];
}

export interface BuildInput {
  threads: readonly Thread[];
  agents: readonly AgentSession[];
  /** GET P/thread-summaries；接口还没有时为 undefined */
  summaries?: readonly ThreadSummary[] | undefined;
  presence?: readonly PresenceState[] | undefined;
  meId: string | null;
}

/** 规整标签：去空白；嵌套标签逐段去空白、去掉空段（「 文献 / 综述 」→「文献/综述」） */
export function normalizeLabel(label: string | null | undefined): string {
  return (label ?? '')
    .split(LABEL_SEP)
    .map((p) => p.trim())
    .filter(Boolean)
    .join(LABEL_SEP);
}

/** 标签是否落在筛选的标签下：本身或它的子标签；'' 只匹配未分类 */
export function labelWithin(label: string, filter: string): boolean {
  if (filter === '') return label === '';
  return label === filter || label.startsWith(filter + LABEL_SEP);
}

function agentFor(thread: Thread, agents: readonly AgentSession[]): AgentSession | null {
  return (
    agents.find((a) => a.id === thread.agentSessionId) ??
    agents.find((a) => a.threadId === thread.id) ??
    null
  );
}

/**
 * 线程在等谁：优先用服务端汇总（未处理的拍板、@、冲突，覆盖所有成员）；
 * 没有汇总时退回到“线程在等人回复 → 等 agent 为之工作的成员（或发起人）”。
 */
export function waitingOnFor(
  thread: Thread,
  agent: AgentSession | null,
  status: PanelStatus,
  waiting: readonly ThreadWaiting[] | undefined,
): string[] {
  if (thread.resolved) return [];
  if (waiting && waiting.length > 0) return [...new Set(waiting.map((w) => w.userId))];
  if (status.kind === 'waiting') {
    const who = agent?.workingForUserId ?? thread.ownerUserId;
    return who ? [who] : [];
  }
  return [];
}

export function buildPanelThreads(input: BuildInput): PanelThread[] {
  const summaryById = new Map(
    (Array.isArray(input.summaries) ? input.summaries : []).map((s) => [s.threadId, s]),
  );
  return input.threads
    .filter((t) => t.kind === 'project')
    .map((thread) => {
      const agent = agentFor(thread, input.agents);
      const display = threadDisplay(thread, agent);
      const base = panelStatus(display);
      const checklist = parseChecklist(thread.statusText);
      const active = checklist.lines.find((l) => l.mark === 'active')?.text ?? null;
      const summary = summaryById.get(thread.id);
      const waitingOn = waitingOnFor(thread, agent, base, summary?.waitingOn);
      // agent 没在跑、也没停下，但有成员还没处理（拍板、@）：如实写成在等人
      const status: PanelStatus =
        waitingOn.length > 0 && (base.kind === 'idle' || base.kind === 'review')
          ? { kind: 'waiting', ...STATUS.waiting }
          : base;
      const viewers = (input.presence ?? [])
        .filter((p) => p.view === 'thread' && p.objectId === thread.id && p.userId !== input.meId)
        .map((p) => ({
          userId: p.userId,
          name: p.name,
          color: p.avatarColor,
          typing: p.activity === 'typing',
        }));
      return {
        thread,
        agent,
        display,
        status,
        label: normalizeLabel(thread.label),
        progress: {
          done: checklist.lines.filter((l) => l.mark === 'done').length,
          total: checklist.lines.length,
        },
        current: thread.resolved
          ? null
          : status.kind === 'running'
            ? (agent?.activity ?? active)
            : active,
        outputs: summary?.outputs ?? 0,
        openDecisions: summary?.openDecisions ?? 0,
        waitingOn,
        waitingOnMe: input.meId !== null && waitingOn.includes(input.meId),
        viewers,
      } satisfies PanelThread;
    });
}

/** 排序：等你的 → 在跑 → 停下需要人管的 → 其余；同类按最近活动。 */
const RANK: Record<PanelStatusKind, number> = {
  waiting: 1,
  halted: 1,
  stopped: 1,
  running: 2,
  review: 3,
  idle: 4,
  done: 5,
};

export function compareRows(a: PanelThread, b: PanelThread): number {
  const ra = a.waitingOnMe ? 0 : RANK[a.status.kind];
  const rb = b.waitingOnMe ? 0 : RANK[b.status.kind];
  if (ra !== rb) return ra - rb;
  return b.thread.lastActivityAt.localeCompare(a.thread.lastActivityAt);
}

export interface LabelChip {
  /** '' = 未分类 */
  label: string;
  /** 未解决的线程数 */
  count: number;
  /** 其中在等你的 */
  waitingOnMe: number;
}

/** 按 key 汇总成小圆片：计数只算未解决；按名字排序，只剩已解决的排后，“未分类”放最后 */
function chipsBy(rows: readonly PanelThread[], keyOf: (r: PanelThread) => string): LabelChip[] {
  const map = new Map<string, LabelChip>();
  for (const r of rows) {
    const key = keyOf(r);
    const chip = map.get(key) ?? { label: key, count: 0, waitingOnMe: 0 };
    if (!r.thread.resolved) chip.count += 1;
    if (r.waitingOnMe) chip.waitingOnMe += 1;
    map.set(key, chip);
  }
  return [...map.values()].sort((a, b) => {
    if (!a.label !== !b.label) return a.label ? -1 : 1;
    // 只剩已解决线程的标签排到后面
    if (!a.count !== !b.count) return a.count ? -1 : 1;
    return a.label.localeCompare(b.label, 'zh-CN');
  });
}

/**
 * 标签筛选条：只列顶级标签（「文献/综述」算在「文献」下），计数含子标签；
 * 有线程的标签（含已解决），按名字排序；“未分类”放最后。
 */
export function labelChips(rows: readonly PanelThread[]): LabelChip[] {
  return chipsBy(rows, (r) => labelRoot(r.label));
}

/** 按标签筛选；`null` = 全部，'' = 未分类；选顶级标签时包含它所有的子标签。 */
export function filterByLabel(rows: readonly PanelThread[], label: string | null): PanelThread[] {
  if (label === null) return [...rows];
  return rows.filter((r) => labelWithin(r.label, label));
}

export interface PanelGroup {
  label: string;
  active: PanelThread[];
  resolved: PanelThread[];
  /** 组头右侧的小结：各状态的数量（只算未解决），按 在跑/等你/已停下/空闲… 的顺序 */
  tally: { kind: PanelStatusKind; label: string; count: number }[];
}

const TALLY_ORDER: PanelStatusKind[] = [
  'running',
  'waiting',
  'halted',
  'stopped',
  'review',
  'idle',
  'done',
];

function tallyOf(rows: readonly PanelThread[]): PanelGroup['tally'] {
  const out: PanelGroup['tally'] = [];
  for (const kind of TALLY_ORDER) {
    const inKind = rows.filter((r) => r.status.kind === kind);
    if (kind === 'waiting') {
      // 「等你」只算真在等我的；在等别人的单独记成「等人」
      const mine = inKind.filter((r) => r.waitingOnMe).length;
      const others = inKind.length - mine;
      if (mine > 0) out.push({ kind, label: tr('等你'), count: mine });
      if (others > 0) out.push({ kind, label: tr('等人'), count: others });
      continue;
    }
    if (inKind.length > 0) out.push({ kind, label: STATUS[kind].label, count: inKind.length });
  }
  return out;
}

function groupOf(label: string, inGroup: readonly PanelThread[]): PanelGroup {
  const active = inGroup.filter((r) => !r.thread.resolved).sort(compareRows);
  const resolved = inGroup
    .filter((r) => r.thread.resolved)
    .sort((a, b) => b.thread.lastActivityAt.localeCompare(a.thread.lastActivityAt));
  return { label, active, resolved, tally: tallyOf(active) };
}

/** 稳定排序：只剩已解决线程的组放到后面 */
function liveFirst<T extends { active: readonly unknown[] }>(groups: T[]): T[] {
  return groups.sort((a, b) => Number(a.active.length === 0) - Number(b.active.length === 0));
}

/**
 * 按完整标签分组（「文献」和「文献/综述」各一组）：组内未解决的按 compareRows 排序，
 * 已解决的单独收起；组按名字排序，“未分类”最后。
 */
export function groupByLabel(rows: readonly PanelThread[]): PanelGroup[] {
  const groups = chipsBy(rows, (r) => r.label).map(({ label }) =>
    groupOf(
      label,
      rows.filter((r) => r.label === label),
    ),
  );
  return liveFirst(groups);
}

/** 按标签树分组的一组顶级标签 */
export interface LabelTreeGroup {
  /** 顶级标签；'' = 未分类 */
  label: string;
  /** 直接打在顶级标签上的线程（没有则 active / resolved 为空） */
  direct: PanelGroup;
  /** 子标签各一组，label 是完整路径（「文献/综述」），按名字排序，只剩已解决的排后 */
  children: PanelGroup[];
  /** 整组（含子标签）未解决的线程，用于计数和动画 */
  active: PanelThread[];
  /** 整组（含子标签）已解决的线程数 */
  resolvedCount: number;
  /** 整组（含子标签）的状态小结 */
  tally: PanelGroup['tally'];
}

/**
 * 「按标签」的树：顶级标签一组（顺序同标签筛选条），组内先放直接打在顶级上的线程，
 * 再按子标签分二级小组；“未分类”放最后，只剩已解决线程的顶级组排在后面。
 */
export function groupByLabelTree(rows: readonly PanelThread[]): LabelTreeGroup[] {
  const groups = labelChips(rows).map(({ label }): LabelTreeGroup => {
    const inTop = rows.filter((r) => labelWithin(r.label, label));
    const byLabel = groupByLabel(inTop);
    const direct = byLabel.find((g) => g.label === label) ?? groupOf(label, []);
    const children = byLabel.filter((g) => g.label !== label);
    const active = inTop.filter((r) => !r.thread.resolved).sort(compareRows);
    return {
      label,
      direct,
      children,
      active,
      resolvedCount: inTop.length - active.length,
      tally: tallyOf(active),
    };
  });
  return liveFirst(groups);
}

/** 子标签在组内显示的名字：去掉顶级段（「文献/综述/近两年」→「综述/近两年」） */
export function subLabelName(label: string, root: string): string {
  return root && label.startsWith(root + LABEL_SEP) ? label.slice(root.length + 1) : label;
}

/** 平铺列表：未解决的排前面，已解决的另给。 */
export function flatList(rows: readonly PanelThread[]): {
  active: PanelThread[];
  resolved: PanelThread[];
} {
  return {
    active: rows.filter((r) => !r.thread.resolved).sort(compareRows),
    resolved: rows
      .filter((r) => r.thread.resolved)
      .sort((a, b) => b.thread.lastActivityAt.localeCompare(a.thread.lastActivityAt)),
  };
}

/** 在等你处理的线程数（面板头部与窄屏按钮上的数字）。 */
export function waitingOnMeCount(rows: readonly PanelThread[]): number {
  return rows.filter((r) => r.waitingOnMe).length;
}

/** 在等人时等的是什么（对标 DSH 的 decision / review / 回复）：有未拍板的决策卡 → 拍板；交付待审 → 审阅；其余 → 回复 */
export type WaitKind = 'decision' | 'review' | 'reply';
export function waitKindOf(row: Pick<PanelThread, 'openDecisions' | 'display'>): WaitKind {
  if (row.openDecisions > 0) return 'decision';
  if (row.display.kind === 'review_ready') return 'review';
  return 'reply';
}

const WAIT_ME: Record<WaitKind, () => string> = {
  decision: () => tr('等你拍板'),
  review: () => tr('等你审阅'),
  reply: () => tr('等你回复'),
};

/** 状态文字：等你时写明等什么（拍板 / 审阅 / 回复）；在等别人时写成“等 张三”，等多人时“等 张三 等 2 人”。 */
export function statusText(
  row: PanelThread,
  nameOf: (userId: string) => string | undefined,
): string {
  if (row.status.kind !== 'waiting' || row.waitingOn.length === 0) return row.status.label;
  if (row.waitingOnMe) return WAIT_ME[waitKindOf(row)]();
  const first = nameOf(row.waitingOn[0] ?? '') ?? tr('成员');
  return row.waitingOn.length > 1
    ? tr('等 {first} 等 {count} 人', { first, count: row.waitingOn.length })
    : tr('等 {first}', { first });
}

/** 右栏顶部“N 个线程在等你”后面的细分：「2 个拍板 · 1 个审阅」；只有一类时为空（状态行已经写了） */
export function waitBreakdown(rows: readonly PanelThread[]): string {
  const counts: Record<WaitKind, number> = { decision: 0, review: 0, reply: 0 };
  for (const r of rows) if (r.waitingOnMe) counts[waitKindOf(r)] += 1;
  const parts: string[] = [];
  if (counts.decision) parts.push(tr('{n} 个拍板', { n: counts.decision }));
  if (counts.review) parts.push(tr('{n} 个审阅', { n: counts.review }));
  if (counts.reply) parts.push(tr('{n} 个回复', { n: counts.reply }));
  return parts.length > 1 ? parts.join(' · ') : '';
}

// ---------------------------------------------------------------- 按状态分组、搜索、筛选

/** 「按状态」的四组：等你处理 → 进行中 → 空闲 → 已解决 */
export type StatusGroupId = 'attention' | 'active' | 'idle' | 'resolved';
export const STATUS_GROUP_IDS: readonly StatusGroupId[] = [
  'attention',
  'active',
  'idle',
  'resolved',
];

export interface StatusGroup {
  id: StatusGroupId;
  rows: PanelThread[];
}

/**
 * 一行归哪组：已解决 → resolved；在等我、或停下了需要人管 → attention；在跑、在等别人、
 * 待审阅 → active；其余（空闲、已完成但没解决）→ idle。
 */
export function statusGroupOf(row: PanelThread): StatusGroupId {
  if (row.thread.resolved) return 'resolved';
  if (row.waitingOnMe || row.status.kind === 'halted' || row.status.kind === 'stopped')
    return 'attention';
  if (
    row.status.kind === 'running' ||
    row.status.kind === 'waiting' ||
    row.status.kind === 'review'
  )
    return 'active';
  return 'idle';
}

/** 按状态分组，四组都给（空组由界面显示一句说明）；组内按 compareRows，已解决按最近活动 */
export function groupByStatus(rows: readonly PanelThread[]): StatusGroup[] {
  return STATUS_GROUP_IDS.map((id) => {
    const inGroup = rows.filter((r) => statusGroupOf(r) === id);
    return {
      id,
      rows:
        id === 'resolved'
          ? inGroup.sort((a, b) => b.thread.lastActivityAt.localeCompare(a.thread.lastActivityAt))
          : inGroup.sort(compareRows),
    };
  });
}

/**
 * 搜索：按空格拆词，每个词都要命中；`#词` 只匹配标签（`#` 单独 = 未分类）：
 * `#文献` 命中「文献」及其子标签「文献/综述」，输入一半（`#文`、`#综述`）也能命中；
 * 其余词匹配标题、标签和当前在做的事。不区分大小写。
 */
export function searchThreads(rows: readonly PanelThread[], query: string): PanelThread[] {
  const terms = query.trim().toLowerCase().split(/\s+/u).filter(Boolean);
  if (!terms.length) return [...rows];
  return rows.filter((r) => {
    const label = r.label.toLowerCase();
    const hay = `${r.thread.title}\n${r.label}\n${r.current ?? ''}`.toLowerCase();
    return terms.every((t) => {
      if (!t.startsWith('#')) return hay.includes(t);
      if (t === '#') return label === '';
      const want = normalizeLabel(t.slice(1));
      return labelWithin(label, want) || label.includes(want);
    });
  });
}

/** 列表上方的筛选：全部 / 进行中（未解决且不空闲）/ 我的（线程负责人是我） */
export type ThreadScope = 'all' | 'active' | 'mine';

export function scopeThreads(
  rows: readonly PanelThread[],
  scope: ThreadScope,
  meId: string | null,
): PanelThread[] {
  if (scope === 'all') return [...rows];
  if (scope === 'active')
    return rows.filter((r) => !r.thread.resolved && statusGroupOf(r) !== 'idle');
  return rows.filter((r) => meId !== null && r.thread.ownerUserId === meId);
}

/** 在跑却这么久（分钟）没有新活动就提醒；没到阈值返回 null */
export const STALE_AFTER_MIN = 10;
export function staleMinutes(since: string, now: number): number | null {
  const t = new Date(since).getTime();
  if (!Number.isFinite(t)) return null;
  const min = Math.floor((now - t) / 60_000);
  return min >= STALE_AFTER_MIN ? min : null;
}
