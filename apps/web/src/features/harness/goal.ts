import type { AgentSession, GoalState, GoalStatus } from '@srh/shared';
import type { BadgeTone } from '@/components/ui/Badge';
import { tr } from '@/lib/i18n';

/**
 * 持续目标的展示逻辑（纯函数，便于测试）。
 * 旧服务端只返回 goal 字符串、没有 goalState 时，按「推进中」显示。
 */

export function goalOf(agent: Pick<AgentSession, 'goal' | 'goalState'> | null | undefined) {
  if (!agent?.goal) return null;
  return (agent.goalState ?? {
    text: agent.goal,
    status: 'active' as const,
    note: null,
    setBy: null,
    setAt: null,
  }) satisfies GoalState;
}

export const GOAL_BADGE: Record<GoalStatus, { label: string; tone: BadgeTone }> = {
  active: { label: tr('推进中'), tone: 'accent' },
  paused: { label: tr('已暂停'), tone: 'neutral' },
  blocked: { label: tr('受阻'), tone: 'warning' },
};

/** 一行摘要：线程列表、标题区用。受阻时带原因。 */
export function goalSummary(goal: GoalState): string {
  const text = goal.text.replace(/\s+/gu, ' ').trim();
  if (goal.status === 'blocked' && goal.note) return tr('受阻：{note}', { note: goal.note });
  if (goal.status === 'paused') return tr('已暂停 · {text}', { text });
  return text;
}

/** 暂停 / 恢复按钮该做什么：受阻和暂停都可以「继续」 */
export function goalToggle(status: GoalStatus): { next: GoalStatus; label: string } {
  return status === 'active'
    ? { next: 'paused', label: tr('暂停目标') }
    : { next: 'active', label: tr('继续推进') };
}
