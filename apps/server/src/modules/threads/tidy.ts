import { and, eq } from 'drizzle-orm';
import {
  ApiError,
  normalizeThreadLabel,
  ThreadTidyProposal,
  type ActorRef,
  type ThreadTidyChange,
} from '@srh/shared';
import type { AppContext } from '../../context';
import { agentSessions, messages, threads } from '../../db/schema';
import { createMessage, republishMessage } from '../timeline/service';
import { updateThread } from './service';

/**
 * 整理线程（对标 DSH 的 tidy）：协调者提议「补标签、合并近似标签、把空闲多日且已完成的线程标为已解决」，
 * 以一张整理卡发在协作台上；成员勾选后点「应用」才真正改动。卡片存在消息 meta.tidy 里。
 */

/** 空闲多少天、且已完成（没有在跑、没在等人）的线程才能被提议标为已解决 */
export const TIDY_IDLE_DAYS = 3;
const DAY = 24 * 3600 * 1000;

export interface TidyProposalInput {
  summary: string;
  labels?: { thread_id: string; label: string | null; reason?: string }[];
  merges?: { from: string; to: string; reason?: string }[];
  resolve?: { thread_id: string; reason?: string }[];
}

export interface TidyProposalResult {
  messageId: string | null;
  changes: ThreadTidyChange[];
  rejected: { thread_id: string; why: string }[];
}

type ThreadRow = typeof threads.$inferSelect;

/** 能被提议标为已解决：未解决、不在跑也不在等成员、最后活动早于 TIDY_IDLE_DAYS 天 */
export function resolvableReason(t: ThreadRow, now = Date.now()): string | null {
  if (t.resolved) return '已经是已解决';
  if (t.statusBucket === 'working') return '还在进行中';
  if (t.statusBucket === 'blocked') return '还在等成员处理';
  if (t.statusBucket === 'failed') return '上次出错了，需要成员看一眼';
  const idle = now - t.lastActivityAt.getTime();
  if (idle < TIDY_IDLE_DAYS * DAY) return `最近 ${TIDY_IDLE_DAYS} 天内还有动静`;
  return null;
}

/** 合并：from 本身和它的子标签（from/…）都改到 to 下面 */
export function mergedLabel(label: string | null, from: string, to: string): string | null {
  if (!label) return null;
  if (label === from) return to;
  if (label.startsWith(`${from}/`))
    return normalizeThreadLabel(`${to}/${label.slice(from.length + 1)}`);
  return null;
}

export async function proposeTidy(
  ctx: AppContext,
  projectId: string,
  actor: ActorRef,
  input: TidyProposalInput,
): Promise<TidyProposalResult> {
  const rows = await ctx.db.db
    .select()
    .from(threads)
    .where(and(eq(threads.projectId, projectId), eq(threads.kind, 'project')));
  const byId = new Map(rows.map((r) => [r.id, r]));
  const rejected: TidyProposalResult['rejected'] = [];
  const changes = new Map<string, ThreadTidyChange>();
  const reasons = new Map<string, string[]>();
  const change = (t: ThreadRow) => {
    let c = changes.get(t.id);
    if (!c) {
      c = { threadId: t.id, title: t.title, fromLabel: t.label ?? null, reason: '' };
      changes.set(t.id, c);
      reasons.set(t.id, []);
    }
    return c;
  };
  const why = (id: string, text?: string) => {
    if (text?.trim()) reasons.get(id)!.push(text.trim());
  };

  for (const m of input.merges ?? []) {
    const from = normalizeThreadLabel(m.from);
    const to = normalizeThreadLabel(m.to);
    if (!from || !to || from === to) {
      rejected.push({ thread_id: '', why: `合并「${m.from}」→「${m.to}」无效` });
      continue;
    }
    let hit = 0;
    for (const t of rows) {
      const next = mergedLabel(t.label, from, to);
      if (next === null || next === t.label) continue;
      hit++;
      change(t).toLabel = next;
      why(t.id, m.reason || `「${from}」并入「${to}」`);
    }
    if (!hit) rejected.push({ thread_id: '', why: `没有线程用标签「${from}」` });
  }

  for (const l of input.labels ?? []) {
    const t = byId.get(l.thread_id);
    if (!t) {
      rejected.push({ thread_id: l.thread_id, why: '找不到这个项目线程' });
      continue;
    }
    const next = normalizeThreadLabel(l.label);
    if (next === (t.label ?? null)) continue;
    change(t).toLabel = next;
    why(t.id, l.reason);
  }

  const now = Date.now();
  for (const r of input.resolve ?? []) {
    const t = byId.get(r.thread_id);
    if (!t) {
      rejected.push({ thread_id: r.thread_id, why: '找不到这个项目线程' });
      continue;
    }
    const no = resolvableReason(t, now);
    if (no) {
      rejected.push({ thread_id: t.id, why: `「${t.title}」${no}，不能标为已解决` });
      continue;
    }
    change(t).resolve = true;
    why(t.id, r.reason || `已完成，空闲超过 ${TIDY_IDLE_DAYS} 天`);
  }

  const list = [...changes.values()]
    .map((c) => ({ ...c, reason: (reasons.get(c.threadId) ?? []).join('；').slice(0, 200) }))
    // 去掉合并后又被单独改回原样的
    .filter((c) => c.resolve || (c.toLabel !== undefined && c.toLabel !== c.fromLabel));
  if (!list.length) return { messageId: null, changes: [], rejected };

  const proposal = ThreadTidyProposal.parse({
    state: 'open',
    summary: input.summary.trim().slice(0, 300),
    changes: list,
  });
  const msg = await createMessage(ctx, {
    projectId,
    threadId: null,
    author: actor,
    kind: 'widget',
    body: tidyBody(proposal),
    meta: { tidy: proposal },
  });
  return { messageId: msg.id, changes: list, rejected };
}

/** 卡片的纯文字版：给 agent 读，也是不认识这种卡片的客户端的兜底 */
export function tidyBody(p: ThreadTidyProposal): string {
  const lines = p.changes.map((c) => {
    const parts: string[] = [];
    if (c.toLabel !== undefined)
      parts.push(`标签 ${c.fromLabel ?? '（无）'} → ${c.toLabel ?? '（清除）'}`);
    if (c.resolve) parts.push('标为已解决');
    return `- [${c.title}](#${c.threadId})：${parts.join('，')}`;
  });
  return [`整理线程：${p.summary}`, '', ...lines].join('\n');
}

export async function settleTidy(
  ctx: AppContext,
  projectId: string,
  messageId: string,
  input: { accept: boolean; skip: number[] },
  actor: ActorRef,
): Promise<ThreadTidyProposal> {
  const [row] = await ctx.db.db
    .select()
    .from(messages)
    .where(and(eq(messages.id, messageId), eq(messages.projectId, projectId)));
  const raw = row?.meta?.tidy;
  if (!row || row.deletedAt || !raw) throw new ApiError('not_found', '整理卡不存在');
  const current = ThreadTidyProposal.parse(raw);
  if (current.state !== 'open')
    throw new ApiError('conflict', '这张整理卡已经处理过了', { current });

  const skip = new Set(input.skip);
  const stale: number[] = [];
  let applied = 0;
  if (input.accept) {
    for (const [i, c] of current.changes.entries()) {
      if (skip.has(i)) continue;
      const [t] = await ctx.db.db.select().from(threads).where(eq(threads.id, c.threadId));
      // 提议之后线程被别人改过：标签变了、已经解决、或者又活跃起来了，就跳过不覆盖
      const labelMoved = c.toLabel !== undefined && (t?.label ?? null) !== c.fromLabel;
      const resolveGone = c.resolve && (!t || resolvableReason(t) !== null);
      if (!t || t.projectId !== projectId || labelMoved || resolveGone) {
        stale.push(i);
        continue;
      }
      await updateThread(
        ctx,
        t,
        {
          ...(c.toLabel !== undefined ? { label: c.toLabel } : {}),
          ...(c.resolve ? { resolved: true } : {}),
        },
        actor,
      );
      applied++;
    }
  }

  const next = ThreadTidyProposal.parse({
    ...current,
    state: input.accept ? 'applied' : 'dismissed',
    skipped: input.accept ? [...skip].filter((i) => i < current.changes.length) : [],
    stale,
    settledBy: { id: actor.id ?? '', name: actor.name },
    settledAt: new Date().toISOString(),
  });
  const [updated] = await ctx.db.db
    .update(messages)
    .set({ meta: { ...row.meta, tidy: next } })
    .where(eq(messages.id, row.id))
    .returning();
  if (updated) await republishMessage(ctx, updated, actor);

  // 告诉协调者结果（只作说明，不单独唤醒）
  const [coord] = await ctx.db.db
    .select()
    .from(agentSessions)
    .where(and(eq(agentSessions.projectId, projectId), eq(agentSessions.role, 'coordinator')));
  if (coord) {
    const { enqueueWake } = await import('../../agents/runtime/wake');
    await enqueueWake(
      ctx,
      coord,
      'tidy-request',
      {
        type: 'system-note',
        text: input.accept
          ? `${actor.name} 应用了整理卡（${row.id}）：${applied} 项已改${skip.size ? `，${skip.size} 项没勾选` : ''}${stale.length ? `，${stale.length} 项因线程已变动跳过` : ''}。没勾选的不要再提。`
          : `${actor.name} 没有采用整理卡（${row.id}），什么都没改。近期不要再提同样的整理。`,
      },
      false,
    );
  }
  return next;
}

/** 成员点「整理」：唤醒协调者，让它看一遍线程，发一张整理卡 */
export async function requestTidy(ctx: AppContext, projectId: string, actor: ActorRef) {
  const [coord] = await ctx.db.db
    .select()
    .from(agentSessions)
    .where(and(eq(agentSessions.projectId, projectId), eq(agentSessions.role, 'coordinator')));
  if (!coord) throw new ApiError('conflict', '这个课题还没有协调者');
  const { enqueueWake } = await import('../../agents/runtime/wake');
  await enqueueWake(ctx, coord, 'tidy-request', {
    type: 'system-note',
    // 这句会出现在协调者的「工作过程」里给成员看，所以只写人话；做法在 coordinator.md 6.1
    text: `${actor.name} 点了「整理」，请整理一遍项目线程：补标签、合并近似标签、收起已完成的线程。`,
  });
  return { ok: true };
}
