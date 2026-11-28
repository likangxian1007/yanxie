import { useMemo } from 'react';
import { ListTodo } from 'lucide-react';
import { Skeleton } from '@/components/ui';
import { cn } from '@/lib/cn';
import { tr } from '@/lib/i18n';
import { canWrite, useMyRole } from '@/lib/project';
import { useProjectTodos } from '../api';
import { openTodoCount, splitTodos } from '../todo-logic';
import { AddTodo, errorText, FinishedSection, TodoList } from './Todos';

/** 线程详情头部的待办开关：显示本线程未完成的条数，点开展开 ThreadTodos */
export function ThreadTodosToggle({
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
  const query = useProjectTodos(projectId);
  const count = openTodoCount(query.data ?? [], threadId);
  const label = count ? tr('本线程的待办（{n} 个未完成）', { n: count }) : tr('本线程的待办');
  return (
    <button
      type="button"
      aria-expanded={open}
      aria-controls="panel-thread-todos"
      aria-label={label}
      title={label}
      onClick={onToggle}
      className={cn(
        'press inline-flex h-7 shrink-0 items-center gap-1 rounded-sm px-1.5 text-small text-fg-muted hover:bg-subtle hover:text-fg focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none max-md:min-h-11',
        open && 'bg-subtle text-fg',
      )}
    >
      <ListTodo size={16} strokeWidth={1.75} aria-hidden />
      {count > 0 && <span className="tabular-nums">{count}</span>}
    </button>
  );
}

export function ThreadTodos({ projectId, threadId }: { projectId: string; threadId: string }) {
  const query = useProjectTodos(projectId);
  const writable = canWrite(useMyRole(projectId));
  const list = useMemo(
    () => (query.data ?? []).filter((x) => x.threadId === threadId),
    [query.data, threadId],
  );
  const { open, finished } = splitTodos(list);
  const titles = useMemo(() => new Map<string, string>(), []);
  return (
    <div className="flex flex-col gap-2">
      <p className="px-2 text-caption text-fg-subtle">
        {tr('交付前一直留着，上下文压缩后 agent 仍然看得到。')}
      </p>
      {query.isPending ? (
        <Skeleton className="mx-2 h-8" />
      ) : query.isError ? (
        <p role="alert" className="px-2 text-small text-danger">
          {tr('待办没加载出来：{message}', { message: errorText(query.error) })}
        </p>
      ) : list.length === 0 ? (
        <p className="px-2 text-small text-fg-subtle">{tr('这个线程还没有待办。')}</p>
      ) : (
        <>
          <TodoList
            projectId={projectId}
            list={open}
            showThread={false}
            writable={writable}
            titles={titles}
          />
          <FinishedSection count={finished.length}>
            <TodoList
              projectId={projectId}
              list={finished}
              showThread={false}
              writable={writable}
              titles={titles}
            />
          </FinishedSection>
        </>
      )}
      {writable && (
        <div className="px-2">
          <AddTodo projectId={projectId} threadId={threadId} />
        </div>
      )}
    </div>
  );
}
