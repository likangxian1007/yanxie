import { ApiError, type ActorRef, type GoalStatus, type GoalUpdateInput } from '@srh/shared';
import type { AppContext } from '../../context';
import { enqueueWake } from '../../agents/runtime/wake';
import { updateSession, type SessionRow } from './service';

/**
 * 持续目标的状态机（对齐 DSH Projects 的 goal）：
 * - 设定 / 改写：status 回到 active，记下谁、何时设的
 * - active ⇄ paused：暂停后不自动续跑；恢复后照常推进
 * - blocked：agent 用 update_goal(blocked) 或成员手动标记，note 记原因；不自动续跑
 * - 完成 / 清除：goal 置空
 * 成员（或系统）改了目标，agent 下次醒来时会在信封里读到一条说明（不单独唤醒它）。
 */

export type GoalChange =
  | { kind: 'set'; text: string }
  | { kind: 'status'; status: GoalStatus; note?: string | null }
  | { kind: 'clear' };

export function goalChangeFromInput(input: GoalUpdateInput): GoalChange {
  if (input.clear) return { kind: 'clear' };
  if (input.text !== undefined) return { kind: 'set', text: input.text };
  return { kind: 'status', status: input.status!, note: input.note ?? null };
}

/** 给 agent 的说明（成员改了目标时） */
function noteFor(change: GoalChange, actor: ActorRef): string {
  const who = actor.kind === 'user' ? `成员 ${actor.name}` : '系统';
  switch (change.kind) {
    case 'set':
      return `${who} 把持续目标改成了：${change.text}。按新目标继续推进。`;
    case 'clear':
      return `${who} 清除了持续目标。不用再按它推进。`;
    case 'status':
      if (change.status === 'paused')
        return `${who} 暂停了持续目标：在成员恢复之前不要自动接着推进它，只回应新的消息。`;
      if (change.status === 'active') return `${who} 恢复了持续目标，可以接着推进。`;
      return `${who} 把持续目标标为受阻${change.note ? `：${change.note}` : ''}。等成员给出决定再继续。`;
  }
}

/**
 * 改一个会话的持续目标。agent 自己（update_goal）改时不给它发说明。
 * 返回更新后的会话行；状态改动但没有目标时报 409。
 */
export async function changeGoal(
  ctx: AppContext,
  session: SessionRow,
  change: GoalChange,
  actor: ActorRef,
  opts: { notifyAgent?: boolean } = {},
): Promise<SessionRow> {
  let set: Partial<SessionRow>;
  switch (change.kind) {
    case 'set':
      set = {
        goal: change.text.slice(0, 4000),
        goalStatus: 'active',
        goalNote: null,
        goalSetAt: new Date(),
        goalSetBy: actor,
      };
      break;
    case 'clear':
      set = { goal: null, goalStatus: 'active', goalNote: null, goalSetAt: null, goalSetBy: null };
      break;
    case 'status':
      if (!session.goal) throw new ApiError('conflict', '这个会话还没有持续目标');
      set = {
        goalStatus: change.status,
        goalNote: change.status === 'active' ? null : (change.note ?? null),
      };
      break;
  }
  const row = await updateSession(ctx, session.id, set, actor);
  if (!row) throw new ApiError('not_found', '会话不存在');
  if (opts.notifyAgent ?? actor.kind === 'user') {
    await enqueueWake(
      ctx,
      row,
      'goal-changed',
      { type: 'system-note', text: noteFor(change, actor) },
      false,
    );
  }
  return row;
}
