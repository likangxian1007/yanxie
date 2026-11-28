import { useId, useState, type FormEvent } from 'react';
import { motion } from 'motion/react';
import { ChevronDown, Pause, Pencil, Play, Target, X } from 'lucide-react';
import type { AgentSession, GoalUpdateInput } from '@srh/shared';
import { Badge, Button, IconButton, Textarea, toast } from '@/components/ui';
import { useUpdateGoal } from '@/lib/harness';
import { cn } from '@/lib/cn';
import { useMotionPreset } from '@/lib/motion';
import { tr } from '@/lib/i18n';
import { GOAL_BADGE, goalOf, goalToggle } from '../goal';

export interface GoalStripProps {
  projectId: string;
  agent: AgentSession | null;
  writable: boolean;
  className?: string;
}

/**
 * 输入框上方常驻的「持续目标」条（对齐 DSH Projects：不用点进去就能看到目标）。
 * 一行显示目标与状态（推进中 / 已暂停 / 受阻 + 原因），可展开看全文；
 * 有写权限时可以就地改写、暂停 / 继续、清除。没有目标时不占位置。
 */
export function GoalStrip({ projectId, agent, writable, className }: GoalStripProps) {
  const goal = goalOf(agent);
  const update = useUpdateGoal(projectId);
  const { variants } = useMotionPreset();
  const [expanded, setExpanded] = useState(false);
  const [editing, setEditing] = useState<string | null>(null);
  const bodyId = useId();

  if (!goal || !agent) return null;
  const badge = GOAL_BADGE[goal.status];
  const toggle = goalToggle(goal.status);

  const save = (input: GoalUpdateInput, done: string, after?: () => void) =>
    update.mutate(
      { sessionId: agent.id, input },
      {
        onSuccess: () => {
          after?.();
          toast({ title: done, tone: 'success' });
        },
        onError: (e) => toast.error(tr('目标没改成'), e.message),
      },
    );

  const submitEdit = (e?: FormEvent) => {
    e?.preventDefault();
    const text = editing?.trim() ?? '';
    if (!text || text === goal.text) {
      setEditing(null);
      return;
    }
    save({ text }, tr('已更新目标'), () => setEditing(null));
  };

  return (
    <motion.section
      variants={variants.fadeIn}
      initial="hidden"
      animate="visible"
      aria-label={tr('持续目标')}
      className={cn(
        'flex min-w-0 items-start gap-2 rounded-lg border bg-surface px-3 py-2 shadow-xs',
        goal.status === 'blocked' ? 'border-warning/40' : 'border-line',
        className,
      )}
    >
      <Target
        size={16}
        strokeWidth={1.75}
        aria-hidden
        className={cn(
          'mt-0.5 shrink-0',
          goal.status === 'active' ? 'text-accent-text' : 'text-fg-subtle',
        )}
      />

      {editing !== null ? (
        <form onSubmit={submitEdit} className="flex min-w-0 flex-1 flex-col gap-2">
          <Textarea
            autoFocus
            autoGrow
            rows={2}
            maxLength={4000}
            value={editing}
            aria-label={tr('目标内容')}
            disabled={update.isPending}
            onChange={(e) => setEditing(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Escape') {
                e.preventDefault();
                setEditing(null);
              }
              if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) submitEdit();
            }}
          />
          <div className="flex justify-end gap-2">
            <Button size="sm" variant="ghost" onClick={() => setEditing(null)}>
              {tr('取消')}
            </Button>
            <Button size="sm" variant="primary" type="submit" loading={update.isPending}>
              {tr('保存')}
            </Button>
          </div>
        </form>
      ) : (
        <>
          <button
            type="button"
            aria-expanded={expanded}
            aria-controls={bodyId}
            onClick={() => setExpanded((v) => !v)}
            className="flex min-w-0 flex-1 cursor-pointer flex-col items-start gap-0.5 rounded-xs text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring max-md:min-h-11 max-md:justify-center"
          >
            <span className="flex w-full min-w-0 items-center gap-2">
              <span className="shrink-0 text-caption font-medium text-fg-subtle">{tr('目标')}</span>
              <Badge tone={badge.tone} className="shrink-0">
                {badge.label}
              </Badge>
              <ChevronDown
                size={14}
                strokeWidth={1.75}
                aria-hidden
                className={cn(
                  'ml-auto shrink-0 text-fg-subtle transition-transform duration-(--dur-fast)',
                  expanded && 'rotate-180',
                )}
              />
            </span>
            <span
              id={bodyId}
              className={cn(
                'w-full text-small break-words whitespace-pre-wrap text-fg',
                !expanded && 'line-clamp-1',
              )}
            >
              {goal.text}
            </span>
            {goal.status === 'blocked' && goal.note && (
              <span className={cn('w-full text-caption text-warning', !expanded && 'line-clamp-1')}>
                {tr('受阻原因：{note}', { note: goal.note })}
              </span>
            )}
          </button>
          {writable && (
            <div className="flex shrink-0 items-center gap-0.5">
              <IconButton size="sm" label={tr('改写目标')} onClick={() => setEditing(goal.text)}>
                <Pencil strokeWidth={1.75} aria-hidden />
              </IconButton>
              <IconButton
                size="sm"
                label={toggle.label}
                disabled={update.isPending}
                onClick={() =>
                  save(
                    { status: toggle.next },
                    toggle.next === 'paused' ? tr('已暂停目标') : tr('已继续推进目标'),
                  )
                }
              >
                {toggle.next === 'paused' ? (
                  <Pause strokeWidth={1.75} aria-hidden />
                ) : (
                  <Play strokeWidth={1.75} aria-hidden />
                )}
              </IconButton>
              <IconButton
                size="sm"
                label={tr('清除目标')}
                disabled={update.isPending}
                onClick={() => save({ clear: true }, tr('已清除目标'))}
              >
                <X strokeWidth={1.75} aria-hidden />
              </IconButton>
            </div>
          )}
        </>
      )}
    </motion.section>
  );
}
