import { useId, useState, type FormEvent } from 'react';
import { Plus, ShieldBan, X } from 'lucide-react';
import { BOUNDARY_LIMITS, type Boundary } from '@srh/shared';
import { Button, IconButton, Input, RelativeTime, toast } from '@/components/ui';
import { useAddBoundary, useRemoveBoundary } from '@/lib/harness';
import { useCachedProject, useMemberMap } from '@/lib/project';
import { tr } from '@/lib/i18n';
import { cn } from '@/lib/cn';
import { boundariesIn, splitBlock } from '../boundaries';

function Source({ rule, name }: { rule: Boundary; name: string | undefined }) {
  const who = name ?? tr('成员');
  return (
    <span className="text-caption text-fg-subtle">
      {rule.via === 'agent' ? tr('研协按 {who} 的话记下', { who }) : tr('{who} 添加', { who })}
      {' · '}
      <RelativeTime iso={rule.at} />
    </span>
  );
}

/**
 * 常驻规则（对标 DSH 的 Boundaries）：threadId 为 null 编辑整个课题的规则；
 * 给了线程时显示 agent 在这个线程里遵守的全部规则（课题的标注出来、只能在设置里删），新加的只对这个线程。
 */
export function BoundariesEditor({
  pid,
  threadId = null,
  writable,
  className,
}: {
  pid: string;
  threadId?: string | null;
  writable: boolean;
  className?: string;
}) {
  const project = useCachedProject(pid);
  const members = useMemberMap(pid);
  const add = useAddBoundary(pid);
  const remove = useRemoveBoundary(pid);
  const [text, setText] = useState('');
  const [block, setBlock] = useState('');
  const id = useId();
  const rules = boundariesIn(project.data, threadId);
  const blocks = splitBlock(block);
  const tooMany = blocks.length > BOUNDARY_LIMITS.block;

  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (!text.trim() || add.isPending || tooMany) return;
    add.mutate(
      { text: text.trim(), block: blocks, threadId },
      {
        onSuccess: () => {
          setText('');
          setBlock('');
        },
        onError: (err) => toast.error(tr('没加上'), err.message),
      },
    );
  };

  return (
    <div className={cn('flex flex-col gap-3', className)}>
      {rules.length ? (
        <ol className="flex flex-col divide-y divide-line rounded-lg border border-line bg-surface">
          {rules.map((r, i) => {
            const removable = writable && (!threadId || r.threadId === threadId);
            return (
              <li key={r.id} className="flex items-start gap-2.5 px-3 py-2.5">
                <span className="mt-0.5 inline-flex size-5 shrink-0 items-center justify-center rounded-full bg-muted text-caption text-fg-muted tabular-nums">
                  {i + 1}
                </span>
                <div className="flex min-w-0 flex-1 flex-col gap-1">
                  <p className="text-small text-pretty break-words text-fg">{r.text}</p>
                  <div className="flex flex-wrap items-center gap-1.5">
                    {r.block.length ? (
                      <>
                        <span className="text-caption text-fg-muted">{tr('拦截')}</span>
                        {r.block.map((b) => (
                          <code
                            key={b}
                            className="max-w-full truncate rounded bg-danger-soft px-1.5 py-0.5 font-mono text-caption text-danger"
                          >
                            {b}
                          </code>
                        ))}
                      </>
                    ) : (
                      <span className="text-caption text-fg-muted">
                        {tr('只约束做法，不拦截具体文字')}
                      </span>
                    )}
                    {threadId && !r.threadId && (
                      <span className="rounded bg-accent-soft px-1.5 py-0.5 text-caption text-accent-text">
                        {tr('整个课题')}
                      </span>
                    )}
                  </div>
                  <Source rule={r} name={r.userId ? members.get(r.userId)?.user.name : undefined} />
                </div>
                {removable && (
                  <IconButton
                    size="sm"
                    label={tr('删除这条规则')}
                    disabled={remove.isPending}
                    onClick={() =>
                      remove.mutate(r.id, {
                        onError: (err) => toast.error(tr('没删掉'), err.message),
                      })
                    }
                    className="-my-1 -mr-1 max-md:size-11"
                  >
                    <X strokeWidth={1.75} aria-hidden />
                  </IconButton>
                )}
              </li>
            );
          })}
        </ol>
      ) : (
        <div className="flex items-start gap-2.5 rounded-lg border border-dashed border-line px-3 py-3 text-small text-fg-muted">
          <ShieldBan size={16} strokeWidth={1.75} aria-hidden className="mt-0.5 shrink-0" />
          <p className="text-pretty">
            {threadId
              ? tr(
                  '这个线程还没有规则。在对话里说「以后不要……」，agent 会自己记下来；也可以在这里加。',
                )
              : tr('还没有规则。在对话里说「以后都不要……」，协调者会自己记下来；也可以在这里加。')}
          </p>
        </div>
      )}

      {writable && (
        <form onSubmit={submit} className="flex flex-col gap-2 sm:flex-row sm:items-start">
          <label htmlFor={`${id}-text`} className="sr-only">
            {tr('规则')}
          </label>
          <Input
            id={`${id}-text`}
            value={text}
            maxLength={BOUNDARY_LIMITS.ruleChars}
            placeholder={
              threadId ? tr('例如：不要改 fig-final.png') : tr('例如：不要把原始数据发到外面')
            }
            onChange={(e) => setText(e.target.value)}
            className="min-w-0 flex-1 max-md:min-h-11"
          />
          <label htmlFor={`${id}-block`} className="sr-only">
            {tr('拦截词')}
          </label>
          <Input
            id={`${id}-block`}
            value={block}
            placeholder={tr('拦截词（可选，逗号分隔）')}
            aria-invalid={tooMany || undefined}
            onChange={(e) => setBlock(e.target.value)}
            className="min-w-0 sm:w-56 max-md:min-h-11"
          />
          <Button
            type="submit"
            variant="secondary"
            disabled={!text.trim() || add.isPending || tooMany}
            className="shrink-0 max-md:min-h-11"
          >
            <Plus size={14} strokeWidth={1.75} aria-hidden />
            {tr('添加')}
          </Button>
        </form>
      )}
      {tooMany && (
        <p className="text-caption text-danger">
          {tr('每条规则最多 {n} 个拦截词', { n: BOUNDARY_LIMITS.block })}
        </p>
      )}
    </div>
  );
}
