import { ShieldBan } from 'lucide-react';
import { Popover } from '@/components/ui';
import { canWrite, useCachedProject, useMyRole } from '@/lib/project';
import { cn } from '@/lib/cn';
import { tr } from '@/lib/i18n';
import { boundariesIn } from '../boundaries';
import { BoundariesEditor } from './BoundariesEditor';

/** 线程头部的「规则」开关：显示这个线程里 agent 遵守的规则条数，点开展开 ThreadRules */
export function ThreadRulesToggle({
  projectId,
  threadId,
  open,
  onToggle,
}: {
  projectId: string;
  threadId: string;
  open: boolean;
  onToggle: () => void;
}) {
  const project = useCachedProject(projectId);
  const count = boundariesIn(project.data, threadId).length;
  const label = count ? tr('常驻规则（{n} 条）', { n: count }) : tr('常驻规则');
  return (
    <button
      type="button"
      aria-expanded={open}
      aria-controls="panel-thread-rules"
      aria-label={label}
      title={label}
      onClick={onToggle}
      className={cn(
        'press inline-flex h-7 shrink-0 items-center gap-1 rounded-sm px-1.5 text-small text-fg-muted hover:bg-subtle hover:text-fg focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none max-md:min-h-11',
        open && 'bg-subtle text-fg',
      )}
    >
      <ShieldBan size={16} strokeWidth={1.75} aria-hidden />
      {count > 0 && <span className="tabular-nums">{count}</span>}
    </button>
  );
}

/** 线程头部展开的常驻规则：课题的（标注、只能在设置里删）+ 本线程的 */
export function ThreadRules({ projectId, threadId }: { projectId: string; threadId: string }) {
  const writable = canWrite(useMyRole(projectId));
  return (
    <div className="flex flex-col gap-2 px-2">
      <p className="text-caption text-pretty text-fg-subtle">
        {tr('agent 每一轮都会遵守，压缩后也不丢；含拦截词的工具调用会被直接拒绝。')}
      </p>
      <BoundariesEditor pid={projectId} threadId={threadId} writable={writable} />
    </div>
  );
}

/**
 * 完整线程页标题区的规则标记：有规则时显示条数，点开在弹层里看和改（没规则时显示「加规则」入口）。
 */
export function ThreadRulesChip({ projectId, threadId }: { projectId: string; threadId: string }) {
  const project = useCachedProject(projectId);
  const count = boundariesIn(project.data, threadId).length;
  return (
    <Popover
      label={tr('常驻规则')}
      className="w-[min(28rem,calc(100vw-2rem))] p-2"
      trigger={
        <button
          type="button"
          className={
            'press inline-flex shrink-0 cursor-pointer items-center gap-1 rounded-full bg-subtle px-2 py-0.5 text-caption font-medium text-fg-muted hover:bg-muted hover:text-fg focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none pointer-coarse:relative pointer-coarse:after:absolute pointer-coarse:after:-inset-2.5 pointer-coarse:after:content-[""]'
          }
        >
          <ShieldBan size={12} strokeWidth={1.75} aria-hidden />
          {count ? tr('{n} 条规则', { n: count }) : tr('规则')}
        </button>
      }
    >
      <div className="py-1">
        <ThreadRules projectId={projectId} threadId={threadId} />
      </div>
    </Popover>
  );
}
