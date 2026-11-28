import { BellOff } from 'lucide-react';
import type { Thread } from '@srh/shared';
import { toast, Tooltip } from '@/components/ui';
import { cn } from '@/lib/cn';
import { tr } from '@/lib/i18n';
import { useCoordinatorMute } from '../thread-api';

/**
 * 标题区的「已禁言协调者」标记：只在这个项目线程禁言了协调者时出现。
 * 有写权限时点一下解除禁言；没有写权限只显示状态。
 */
export function CoordinatorMutedChip({
  thread,
  projectId,
  writable,
  className,
}: {
  thread: Thread;
  projectId: string;
  writable: boolean;
  className?: string;
}) {
  const mute = useCoordinatorMute(projectId);
  if (!thread.coordinatorMutedAt || thread.kind !== 'project') return null;
  const base = cn(
    'inline-flex shrink-0 items-center gap-1 rounded-full bg-subtle px-2 py-0.5 text-caption font-medium text-fg-muted',
    className,
  );
  const content = (
    <>
      <BellOff size={12} strokeWidth={1.75} aria-hidden />
      {tr('已禁言协调者')}
    </>
  );
  const hint = tr('协调者不会给这个线程发消息、催促或打断它（仍能看到对话）。');
  if (!writable)
    return (
      <Tooltip content={hint}>
        <span tabIndex={0} className={base}>
          {content}
        </span>
      </Tooltip>
    );
  return (
    <Tooltip content={tr('{hint}点击解除。', { hint })}>
      <button
        type="button"
        disabled={mute.isPending}
        aria-label={tr('已禁言协调者，点击解除禁言')}
        onClick={() =>
          mute.mutate(
            { id: thread.id, muted: false },
            {
              onSuccess: () =>
                toast({ tone: 'success', title: tr('已解除禁言，协调者可以重新跟进这个线程') }),
              onError: (e) => toast.error(tr('没能解除禁言'), e.message),
            },
          )
        }
        className={cn(
          base,
          'press cursor-pointer hover:bg-muted hover:text-fg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-60',
          'pointer-coarse:relative pointer-coarse:after:absolute pointer-coarse:after:-inset-2.5 pointer-coarse:after:content-[""]',
        )}
      >
        {content}
      </button>
    </Tooltip>
  );
}
