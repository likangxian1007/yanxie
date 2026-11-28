import { useState } from 'react';
import { motion } from 'motion/react';
import { useMutation } from '@tanstack/react-query';
import { Link } from 'react-router';
import { ArrowRight, CheckCircle2, CircleCheck, Sparkles } from 'lucide-react';
import type { ThreadTidyChange, ThreadTidyProposal } from '@srh/shared';
import { Button, RelativeTime, toast } from '@/components/ui';
import { projectPath } from '@/components/layout/nav-items';
import { api } from '@/lib/api';
import { cn } from '@/lib/cn';
import { LabelDot } from '@/lib/label-dot';
import { useMotionPreset } from '@/lib/motion';
import { tr, trServer } from '@/lib/i18n';

export interface TidyCardProps {
  projectId: string;
  messageId: string;
  proposal: ThreadTidyProposal;
  readOnly?: boolean;
}

/**
 * 整理卡（对标 DSH tidy）：协调者列出要补的标签、要合并的近似标签、要收起的已完成线程，
 * 成员逐条勾选后点「应用」才生效；处理后折叠成一行结果。
 */
export function TidyCard({ projectId, messageId, proposal, readOnly }: TidyCardProps) {
  const { spring, variants } = useMotionPreset();
  const [unchecked, setUnchecked] = useState<Set<number>>(new Set());
  const [settled, setSettled] = useState<ThreadTidyProposal | null>(null);
  const p = settled ?? proposal;
  const settle = useMutation({
    mutationFn: (accept: boolean) =>
      api.post<ThreadTidyProposal>(`/projects/${projectId}/tidy/${messageId}`, {
        accept,
        skip: [...unchecked],
      }),
    onSuccess: (next, accept) => {
      setSettled(next);
      toast.success(accept ? tr('整理已应用') : tr('这次整理不用了'));
    },
    onError: (err) =>
      toast.error(tr('没能处理整理卡'), err instanceof Error ? err.message : undefined),
  });

  if (p.state !== 'open') {
    const applied = p.changes.length - p.skipped.length - p.stale.length;
    return (
      <motion.div
        layout
        transition={spring.gentle}
        className="flex flex-wrap items-center gap-x-2 gap-y-1 rounded-lg border border-line bg-surface px-3 py-2 text-small text-fg-muted"
      >
        <CheckCircle2 size={14} strokeWidth={1.75} aria-hidden className="text-success" />
        <span className="min-w-0 truncate text-fg">{tr('整理线程')}</span>
        <span aria-hidden>·</span>
        <span>
          {p.state === 'applied'
            ? tr('已应用 {n} 项', { n: Math.max(applied, 0) })
            : tr('没有采用')}
        </span>
        {p.stale.length > 0 && <span>· {tr('{n} 项线程已变动，跳过', { n: p.stale.length })}</span>}
        {p.settledBy && <span>· {trServer(p.settledBy.name)}</span>}
        {p.settledAt && (
          <>
            <span aria-hidden>·</span>
            <RelativeTime iso={p.settledAt} />
          </>
        )}
      </motion.div>
    );
  }

  const chosen = p.changes.length - unchecked.size;
  return (
    <motion.div
      layout
      variants={variants.fadeUp}
      initial="hidden"
      animate="visible"
      transition={spring.gentle}
      className="overflow-hidden rounded-lg border border-accent/30 bg-surface shadow-sm"
    >
      <div className="flex items-start gap-2.5 border-b border-line bg-accent-soft/40 px-4 py-3">
        <Sparkles
          size={16}
          strokeWidth={1.75}
          aria-hidden
          className="mt-0.5 shrink-0 text-accent-text"
        />
        <div className="min-w-0">
          <p className="text-caption text-accent-text">{tr('整理线程 · 确认后才生效')}</p>
          <h3 className="text-h3 text-pretty text-fg">{p.summary}</h3>
        </div>
      </div>
      <ul className="flex flex-col divide-y divide-line">
        {p.changes.map((c, i) => (
          <ChangeRow
            key={c.threadId}
            projectId={projectId}
            change={c}
            checked={!unchecked.has(i)}
            disabled={readOnly || settle.isPending}
            onToggle={() =>
              setUnchecked((prev) => {
                const next = new Set(prev);
                if (next.has(i)) next.delete(i);
                else next.add(i);
                return next;
              })
            }
          />
        ))}
      </ul>
      {!readOnly && (
        <div className="flex flex-wrap items-center justify-end gap-2 border-t border-line px-4 py-2.5">
          <Button
            variant="ghost"
            size="sm"
            disabled={settle.isPending}
            onClick={() => settle.mutate(false)}
          >
            {tr('不用了')}
          </Button>
          <Button
            size="sm"
            disabled={settle.isPending || chosen === 0}
            onClick={() => settle.mutate(true)}
          >
            {tr('应用 {n} 项', { n: chosen })}
          </Button>
        </div>
      )}
    </motion.div>
  );
}

function ChangeRow({
  projectId,
  change,
  checked,
  disabled,
  onToggle,
}: {
  projectId: string;
  change: ThreadTidyChange;
  checked: boolean;
  disabled?: boolean;
  onToggle: () => void;
}) {
  const relabel = change.toLabel !== undefined;
  return (
    <li className="flex items-start gap-3 px-4 py-2.5">
      <input
        type="checkbox"
        checked={checked}
        disabled={disabled}
        onChange={onToggle}
        aria-label={tr('应用这一项：{title}', { title: change.title })}
        className="mt-1 size-4 shrink-0 cursor-pointer accent-(--color-accent) disabled:cursor-not-allowed"
      />
      <div className={cn('min-w-0 flex-1', !checked && 'opacity-55')}>
        <Link
          to={projectPath(projectId, `threads/${change.threadId}`)}
          className="block truncate text-body font-medium text-fg hover:underline"
        >
          {change.title}
        </Link>
        <div className="mt-0.5 flex flex-wrap items-center gap-x-1.5 gap-y-1 text-small text-fg-muted">
          {relabel && (
            <span className="inline-flex min-w-0 items-center gap-1.5">
              <LabelPill label={change.fromLabel} />
              <ArrowRight
                size={12}
                strokeWidth={1.75}
                aria-hidden
                className="shrink-0 text-fg-subtle"
              />
              <LabelPill label={change.toLabel ?? null} />
            </span>
          )}
          {change.resolve && (
            <span className="inline-flex items-center gap-1 text-success">
              <CircleCheck size={13} strokeWidth={1.75} aria-hidden />
              {tr('标为已解决')}
            </span>
          )}
        </div>
        {change.reason && (
          <p className="mt-0.5 text-caption font-normal text-pretty text-fg-subtle">
            {change.reason}
          </p>
        )}
      </div>
    </li>
  );
}

function LabelPill({ label }: { label: string | null }) {
  if (!label) return <span className="text-fg-subtle">{tr('无标签')}</span>;
  return (
    <span className="inline-flex max-w-40 min-w-0 items-center gap-1 rounded-full border border-line px-1.5 text-caption text-fg">
      <LabelDot label={label} size="sm" />
      <span className="truncate">{label}</span>
    </span>
  );
}
