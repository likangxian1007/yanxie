import type { ActorRef } from '@srh/shared';
import {
  KEY_KINDS,
  MERGEABLE_KINDS,
  type ActivityKind,
  type ActivitySubject,
} from '@/lib/activity';
import type { ActivityEntry } from '@/lib/realtime-store';
import { locale, tr } from '@/lib/i18n';

/**
 * 动态树（纯函数，便于测试）：
 *   天 → 分支（同一天里同一个对象：线程 / 协作台 / 文档…）→ 行（连续同人同类的动态合并成 ×N）→ 单条
 * 分支按最近动态倒序；分支内按时间正序，从关键节点（开了线程、认领、新建文档）往下读。
 */

export interface ActivityRun {
  /** 分支内稳定：分支 id + 首条 seq */
  id: string;
  kind: ActivityKind;
  /** 参与者键，按首次出现排序、去重；用来决定这一行要不要再写操作者 */
  actorKeys: string[];
  /** 参与者，与 actorKeys 一一对应 */
  actors: ActorRef[];
  /** 时间正序 */
  entries: ActivityEntry[];
}

export interface ActivityGroup {
  /** `${day}|${subject.key}`，新动态进来不变，展开状态靠它记住 */
  id: string;
  day: string;
  subject: ActivitySubject;
  /** 时间正序 */
  runs: ActivityRun[];
  count: number;
  first: ActivityEntry;
  latest: ActivityEntry;
  /** 分支起点：开了线程优先，其次第一个关键节点 */
  root: ActivityEntry | null;
  /** 参与者，按首次出现排序、去重 */
  actors: ActorRef[];
  /** 各类动态的数量，多的在前 */
  tally: { kind: ActivityKind; count: number }[];
}

export interface ActivityDay {
  key: string;
  groups: ActivityGroup[];
}

export function actorKeyOf(actor: ActorRef): string {
  return `${actor.kind}:${actor.id ?? actor.name}`;
}

const pad = (n: number) => String(n).padStart(2, '0');

/** 本地日期键 2026-11-26 */
export function dayKeyOf(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '0000-00-00';
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

/** 日期分隔条：今天 / 昨天 / 11月24日 周一（跨年带年份） */
export function activityDayLabel(key: string, now: Date = new Date()): string {
  const [y, m, d] = key.split('-').map(Number) as [number, number, number];
  const date = new Date(y, m - 1, d);
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const diff = Math.round((today.getTime() - date.getTime()) / 86_400_000);
  if (diff === 0) return tr('今天');
  if (diff === 1) return tr('昨天');
  return date.toLocaleDateString(locale(), {
    ...(y === now.getFullYear() ? {} : { year: 'numeric' }),
    month: 'long',
    day: 'numeric',
    weekday: 'short',
  });
}

/** 时钟时间 16:40 */
export function clockOf(iso: string): string {
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? '' : `${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

/** 一段时间：同一分钟只写一个，否则 16:02–16:40 */
export function clockSpan(fromIso: string, toIso: string): string {
  const a = clockOf(fromIso);
  const b = clockOf(toIso);
  return a === b ? a : `${a}–${b}`;
}

function bySeqDesc(a: ActivityEntry, b: ActivityEntry) {
  return b.seq - a.seq;
}

/** 合并实时与历史两路动态：按 seq 去重，新的在前 */
export function mergeActivity(...lists: readonly (readonly ActivityEntry[])[]): ActivityEntry[] {
  const seen = new Map<number, ActivityEntry>();
  for (const list of lists) for (const e of list) if (!seen.has(e.seq)) seen.set(e.seq, e);
  return [...seen.values()].sort(bySeqDesc);
}

/** 选分支标题来源：带标题的最新一条，否则最新一条 */
function pickSubject(entries: ActivityEntry[]): ActivitySubject {
  for (let i = entries.length - 1; i >= 0; i--) {
    const s = entries[i]!.subject;
    if (s.title) return s;
  }
  return entries[entries.length - 1]!.subject;
}

function buildGroup(id: string, day: string, asc: ActivityEntry[]): ActivityGroup {
  const runs: ActivityRun[] = [];
  const actors = new Map<string, ActorRef>();
  const tally = new Map<ActivityKind, number>();
  for (const e of asc) {
    const actorKey = actorKeyOf(e.actor);
    if (!actors.has(actorKey)) actors.set(actorKey, e.actor);
    tally.set(e.kind, (tally.get(e.kind) ?? 0) + 1);
    const last = runs[runs.length - 1];
    // 连续的同类动态（回复、发言…）不论谁发的都合并成一行；关键节点各占一行
    if (last && MERGEABLE_KINDS.has(e.kind) && last.kind === e.kind) {
      last.entries.push(e);
      if (!last.actorKeys.includes(actorKey)) {
        last.actorKeys.push(actorKey);
        last.actors.push(e.actor);
      }
    } else {
      runs.push({
        id: `${id}|${e.seq}`,
        kind: e.kind,
        actorKeys: [actorKey],
        actors: [e.actor],
        entries: [e],
      });
    }
  }
  const root =
    asc.find((e) => e.kind === 'thread_open') ?? asc.find((e) => KEY_KINDS.has(e.kind)) ?? null;
  return {
    id,
    day,
    subject: pickSubject(asc),
    runs,
    count: asc.length,
    first: asc[0]!,
    latest: asc[asc.length - 1]!,
    root,
    actors: [...actors.values()],
    tally: [...tally].map(([kind, count]) => ({ kind, count })).sort((a, b) => b.count - a.count),
  };
}

/**
 * 动态 → 天 / 分支 / 行。输入顺序不限（按 seq 去重、排序）。
 */
export function buildActivityTree(entries: readonly ActivityEntry[]): ActivityDay[] {
  const sorted = mergeActivity(entries);
  const days: ActivityDay[] = [];
  const dayIndex = new Map<string, ActivityDay>();
  // 分支 id → 时间倒序的动态
  const buckets = new Map<string, ActivityEntry[]>();
  const groupOrder: { id: string; day: string }[] = [];
  for (const e of sorted) {
    const day = dayKeyOf(e.createdAt);
    if (!dayIndex.has(day)) {
      const d = { key: day, groups: [] };
      dayIndex.set(day, d);
      days.push(d);
    }
    const id = `${day}|${e.subject.key}`;
    let bucket = buckets.get(id);
    if (!bucket) {
      buckets.set(id, (bucket = []));
      // 第一次见到的就是这个分支最新的动态，按它排序
      groupOrder.push({ id, day });
    }
    bucket.push(e);
  }
  for (const { id, day } of groupOrder) {
    const desc = buckets.get(id)!;
    dayIndex.get(day)!.groups.push(buildGroup(id, day, desc.slice().reverse()));
  }
  return days;
}

/** 只保留前 n 个分支（分页“显示更早的动态”）；返回截断后的天列表与分支总数 */
export function takeGroups(
  days: readonly ActivityDay[],
  n: number,
): { days: ActivityDay[]; shown: number; total: number } {
  const out: ActivityDay[] = [];
  let shown = 0;
  let total = 0;
  for (const d of days) {
    total += d.groups.length;
    const room = n - shown;
    if (room <= 0) continue;
    const groups = d.groups.slice(0, room);
    shown += groups.length;
    out.push({ key: d.key, groups });
  }
  return { days: out, shown, total };
}

/** 收起时的一行摘要里每类动态的叫法 */
export function tallyLabel(kind: ActivityKind, count: number): string {
  switch (kind) {
    case 'reply':
      return tr('{count} 条回复', { count });
    case 'chat':
    case 'discussion':
      return tr('{count} 次发言', { count });
    case 'doc':
      return tr('{count} 份文档', { count });
    case 'claim':
      return tr('{count} 次认领', { count });
    case 'conflict':
      return tr('{count} 次冲突', { count });
    case 'decision_ask':
      return tr('{count} 个待拍板', { count });
    case 'decision_answer':
      return tr('{count} 个决策', { count });
    case 'memory':
      return tr('{count} 次记忆更新', { count });
    case 'experiment':
      return tr('{count} 个实验', { count });
    case 'experiment_log':
      return tr('{count} 条实验日志', { count });
    case 'report':
      return tr('{count} 份汇报', { count });
    case 'file':
      return tr('{count} 个文件', { count });
    case 'member_join':
      return tr('{count} 位新成员', { count });
    case 'thread_open':
      return tr('开启');
    case 'thread_done':
      return tr('已完成');
    case 'forward':
      return tr('{count} 次转发', { count });
  }
}
