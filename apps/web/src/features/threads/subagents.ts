import type { AgentSession, Subagent, SubagentLogEntry, SubagentStatus } from '@srh/shared';
import { tr } from '@/lib/i18n';
import { fmtSeconds, ms } from './live-activity';
import { clip, toolActionLabel } from './step-summary';

/*
 * 子 agent 的纯逻辑：卡片里展示哪一批、每行写什么、关系图怎么分层。
 * 组件在 components/SubagentsCard.tsx、components/SubagentGraph.tsx。
 */

/** 全部结束的一批在卡片上最多挂多久（之后收起不显示，关系图里仍能看到） */
export const SUBAGENT_RECENT_MS = 30 * 60_000;

export type SubagentTone = 'agent' | 'success' | 'warning' | 'danger';

export function subagentTone(status: SubagentStatus): SubagentTone {
  switch (status) {
    case 'running':
      return 'agent';
    case 'done':
      return 'success';
    case 'stopped':
      return 'warning';
    case 'failed':
      return 'danger';
  }
}

/** 各状态的文字色（semantic token） */
export const TONE_TEXT: Record<SubagentTone, string> = {
  agent: 'text-agent-text',
  success: 'text-success',
  warning: 'text-warning',
  danger: 'text-danger',
};

export function subagentStatusLabel(status: SubagentStatus): string {
  switch (status) {
    case 'running':
      return tr('进行中');
    case 'done':
      return tr('已完成');
    case 'stopped':
      return tr('已停下');
    case 'failed':
      return tr('出错');
  }
}

/** 列表按创建时间新→旧（与接口一致），upsert 后也保持这个顺序 */
export function sortNewestFirst(list: Subagent[]): Subagent[] {
  return [...list].sort(
    (a, b) => b.createdAt.localeCompare(a.createdAt) || b.id.localeCompare(a.id),
  );
}

/** 一步日志 → 一行字：工具写「动作名 参数要点」，文字和说明直接用摘要 */
export function logLine(entry: SubagentLogEntry): { label: string | null; text: string } {
  if (entry.kind === 'tool') {
    const label = toolActionLabel(entry.name) ?? entry.name ?? tr('调用工具');
    return { label, text: clip(entry.summary, 90) };
  }
  if (entry.kind === 'text') return { label: tr('写下'), text: clip(entry.summary, 90) };
  return { label: null, text: clip(entry.summary, 120) };
}

/** 这个子 agent 现在（或最后）在做什么，一行 */
export function currentLine(s: Subagent): string | null {
  if (s.status === 'running' && s.current?.trim()) return clip(s.current, 90);
  const last = s.log.at(-1);
  if (!last) return null;
  const { label, text } = logLine(last);
  return label ? `${label} ${text}`.trim() : text;
}

export function subagentElapsedMs(s: Subagent, now: number): number {
  const end = s.finishedAt ? ms(s.finishedAt) : s.status === 'running' ? now : ms(s.updatedAt);
  return Math.max(0, end - ms(s.createdAt));
}

/** 「工具 12 次 · 用时 1m03s」 */
export function subagentMeta(s: Subagent, now: number): string {
  return [
    tr('工具 {count} 次', { count: s.toolCalls }),
    tr('用时 {time}', { time: fmtSeconds(subagentElapsedMs(s, now)) }),
  ].join(' · ');
}

function endedAt(s: Subagent): number {
  return ms(s.finishedAt ?? s.updatedAt);
}

/**
 * 卡片里展示的子 agent（按派出顺序旧→新）：
 * 在跑的全部显示；另外加上最近一轮派出的那一批。全部结束且最后一个结束超过 30 分钟，就不再显示。
 */
export function cardSubagents(list: Subagent[], now: number): Subagent[] {
  if (list.length === 0) return [];
  const newest = sortNewestFirst(list)[0]!;
  const picked = list.filter((s) => s.status === 'running' || s.turnId === newest.turnId);
  const running = picked.some((s) => s.status === 'running');
  if (!running) {
    const last = Math.max(...picked.map(endedAt));
    if (now - last > SUBAGENT_RECENT_MS) return [];
  }
  return [...picked].sort((a, b) => a.createdAt.localeCompare(b.createdAt));
}

export interface SubagentCounts {
  total: number;
  running: number;
  done: number;
  failed: number;
  stopped: number;
}

export function countSubagents(list: Subagent[]): SubagentCounts {
  const c: SubagentCounts = { total: list.length, running: 0, done: 0, failed: 0, stopped: 0 };
  for (const s of list) {
    if (s.status === 'running') c.running += 1;
    else if (s.status === 'done') c.done += 1;
    else if (s.status === 'failed') c.failed += 1;
    else c.stopped += 1;
  }
  return c;
}

/** 卡片标题：在跑时「N 个子 agent 在后台工作」，结束后「N 个子 agent 已完成」或带出错 / 停下的数目 */
export function cardHeadline(c: SubagentCounts): {
  text: string;
  detail: string | null;
  tone: SubagentTone;
} {
  if (c.running > 0) {
    const finished = c.total - c.running;
    return {
      text: tr('{count} 个子 agent 在后台工作', { count: c.running }),
      detail: finished > 0 ? tr('{done}/{total} 已结束', { done: finished, total: c.total }) : null,
      tone: 'agent',
    };
  }
  if (c.failed === 0 && c.stopped === 0)
    return {
      text: tr('{count} 个子 agent 已完成', { count: c.total }),
      detail: null,
      tone: 'success',
    };
  const parts: string[] = [];
  if (c.failed > 0) parts.push(tr('{count} 个出错', { count: c.failed }));
  if (c.stopped > 0) parts.push(tr('{count} 个被停下', { count: c.stopped }));
  return {
    text: tr('{count} 个子 agent 已结束', { count: c.total }),
    detail: parts.join(tr('，')),
    tone: c.failed > 0 ? 'danger' : 'warning',
  };
}

export interface SubagentBatch {
  turnId: string;
  /** 第几轮（按时间从 1 数） */
  index: number;
  startedAt: string;
  items: Subagent[];
  counts: SubagentCounts;
}

/** 关系图的分层：同一轮派出的为一批，批次与批内都按时间旧→新 */
export function groupByTurn(list: Subagent[]): SubagentBatch[] {
  const asc = [...list].sort((a, b) => a.createdAt.localeCompare(b.createdAt));
  const byTurn = new Map<string, Subagent[]>();
  for (const s of asc) {
    const arr = byTurn.get(s.turnId);
    if (arr) arr.push(s);
    else byTurn.set(s.turnId, [s]);
  }
  return [...byTurn.entries()].map(([turnId, items], i) => ({
    turnId,
    index: i + 1,
    startedAt: items[0]!.createdAt,
    items,
    counts: countSubagents(items),
  }));
}

export function batchStatus(b: SubagentBatch): { label: string; tone: SubagentTone } {
  const c = b.counts;
  const ended = c.total - c.running;
  if (c.running > 0)
    return { label: tr('进行中 · {done}/{total}', { done: ended, total: c.total }), tone: 'agent' };
  if (c.failed > 0)
    return {
      label: tr('有出错 · {done}/{total}', { done: c.done, total: c.total }),
      tone: 'danger',
    };
  if (c.stopped > 0)
    return {
      label: tr('有停下 · {done}/{total}', { done: c.done, total: c.total }),
      tone: 'warning',
    };
  return {
    label: tr('已完成 · {done}/{total}', { done: c.done, total: c.total }),
    tone: 'success',
  };
}

// ---------------------------------------------------------------- 主 agent

export interface MainAgentInfo {
  title: string;
  /** 主 agent 当前状态的一句话 */
  status: string;
  live: boolean;
  tone: 'agent' | 'neutral' | 'warning' | 'danger';
}

export function mainAgentInfo(
  agent: AgentSession | null | undefined,
  threadTitle: string | null | undefined,
  subagentsRunning = false,
): MainAgentInfo {
  const title =
    threadTitle?.trim() ||
    (agent?.role === 'coordinator'
      ? tr('协调者')
      : agent?.role === 'personal'
        ? tr('个人助手')
        : tr('主 agent'));
  switch (agent?.status) {
    case 'running':
      return { title, status: agent.activity?.trim() || tr('工作中'), live: true, tone: 'agent' };
    case 'queued':
      return { title, status: tr('排队中'), live: true, tone: 'agent' };
    case 'waiting':
      return { title, status: tr('等人回复'), live: false, tone: 'warning' };
    case 'failed':
      return { title, status: tr('出错了'), live: false, tone: 'danger' };
    case 'stopped':
      return { title, status: tr('已停止'), live: false, tone: 'warning' };
    default:
      return {
        title,
        status: subagentsRunning ? tr('空闲，等子 agent 交回结论') : tr('空闲'),
        live: false,
        tone: 'neutral',
      };
  }
}
