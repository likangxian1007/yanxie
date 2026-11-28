import { useId, useMemo, useState, type FormEvent, type ReactNode } from 'react';
import { Link } from 'react-router';
import { AnimatePresence, motion } from 'motion/react';
import {
  Check,
  CheckCircle2,
  ChevronRight,
  CircleAlert,
  CircleSlash,
  ListTodo,
  MessagesSquare,
  Plus,
  RotateCcw,
  Trash2,
} from 'lucide-react';
import {
  isOpenTodoStatus,
  PROJECT_TODO_TEXT_MAX,
  type ProjectTodo,
  type ProjectTodoStatus,
} from '@srh/shared';
import {
  Badge,
  Button,
  Dialog,
  EmptyState,
  IconButton,
  Input,
  RelativeTime,
  Select,
  Skeleton,
  toast,
  type BadgeTone,
} from '@/components/ui';
import { cn } from '@/lib/cn';
import { tr, trServer } from '@/lib/i18n';
import { useMotionPreset } from '@/lib/motion';
import { canWrite, useMyRole, useThreads } from '@/lib/project';
import { useMeUser } from '@/lib/session';
import { useProjectTodos, useTodoMutations } from '../api';
import { filterTodos, splitTodos, todoProgress, todoStats, type TodoFilter } from '../todo-logic';

/**
 * 项目待办（对标 DSH Projects 的 Todos）：成员被欠下的结果，不是进度清单。
 * TodosView 是辅助面板的「待办」标签，ThreadTodos 是线程详情头部展开的本线程待办。
 * 每条一张卡：状态药丸（图标区分未开始 / 进行中 / 卡住）、所属线程、时间、自动记录、备注；
 * 右侧打勾和删除常显。成员打勾一步完成（可撤销），agent 打勾必须附依据（服务端校验）。
 */

const STATUS_LABEL: Record<ProjectTodoStatus, () => string> = {
  open: () => tr('未开始'),
  doing: () => tr('进行中'),
  blocked: () => tr('卡住'),
  done: () => tr('已完成'),
  dropped: () => tr('已放弃'),
};
const STATUS_TONE: Record<ProjectTodoStatus, BadgeTone> = {
  open: 'neutral',
  doing: 'accent',
  blocked: 'danger',
  done: 'success',
  dropped: 'neutral',
};

export function errorText(e: unknown) {
  return trServer(e instanceof Error ? e.message : String(e));
}

/** 状态图标：未开始虚线圈、进行中半实心圈、卡住感叹号、完成对勾、放弃斜杠 */
export function TodoStatusIcon({
  status,
  size = 12,
}: {
  status: ProjectTodoStatus;
  size?: number;
}) {
  if (status === 'done') return <CheckCircle2 size={size} strokeWidth={2} aria-hidden />;
  if (status === 'blocked') return <CircleAlert size={size} strokeWidth={2} aria-hidden />;
  if (status === 'dropped') return <CircleSlash size={size} strokeWidth={2} aria-hidden />;
  return (
    <svg width={size} height={size} viewBox="0 0 16 16" fill="none" aria-hidden>
      <circle
        cx="8"
        cy="8"
        r="6.25"
        stroke="currentColor"
        strokeWidth="1.75"
        strokeDasharray={status === 'open' ? '2.6 2.3' : undefined}
      />
      {status === 'doing' && <path d="M8 4a4 4 0 0 1 0 8z" fill="currentColor" />}
    </svg>
  );
}

// ---------------------------------------------------------------- 删除

function DeleteDialog({
  todo,
  saving,
  onConfirm,
  onClose,
}: {
  todo: ProjectTodo;
  saving: boolean;
  onConfirm: () => void;
  onClose: () => void;
}) {
  return (
    <Dialog
      open
      size="sm"
      onOpenChange={(v) => !v && !saving && onClose()}
      title={tr('删除待办')}
      description={tr('删除后 agent 也看不到这一条。只是做完了的话，打勾更好。')}
      footer={
        <>
          <Button variant="ghost" onClick={onClose} disabled={saving}>
            {tr('取消')}
          </Button>
          <Button variant="danger" loading={saving} onClick={onConfirm}>
            {tr('删除')}
          </Button>
        </>
      }
    >
      <p className="text-small text-fg">{todo.text}</p>
    </Dialog>
  );
}

// ---------------------------------------------------------------- 一张卡

function TodoRow({
  projectId,
  todo,
  threadTitle,
  showThread,
  writable,
}: {
  projectId: string;
  todo: ProjectTodo;
  threadTitle: string | undefined;
  showThread: boolean;
  writable: boolean;
}) {
  const { update, remove } = useTodoMutations(projectId);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const open = isOpenTodoStatus(todo.status);
  const when = todo.status === 'done' ? (todo.doneAt ?? todo.updatedAt) : todo.updatedAt;
  const busy = update.isPending || remove.isPending;
  const blocked = todo.status === 'blocked';

  const fail = (e: unknown) =>
    toast({ tone: 'danger', title: tr('待办没保存'), description: errorText(e) });

  const setStatus = (status: ProjectTodoStatus, then?: () => void) =>
    update.mutate({ id: todo.id, status }, { onSuccess: then, onError: fail });

  const tick = () => {
    const before = todo.status;
    setStatus('done', () =>
      toast({
        tone: 'success',
        title: tr('已完成：{text}', { text: todo.text }),
        action: { label: tr('撤销'), onClick: () => setStatus(before) },
      }),
    );
  };

  return (
    <div
      className={cn(
        'group flex items-start gap-2 rounded-lg border bg-surface px-3 py-2.5 shadow-xs transition-colors duration-(--dur-fast)',
        blocked ? 'border-danger/30' : 'border-line hover:border-line-strong',
        !open && 'bg-transparent shadow-none',
      )}
    >
      <div className="min-w-0 flex-1">
        <p
          className={cn(
            'text-small font-medium break-words text-fg',
            todo.status === 'done' && 'font-normal text-fg-muted',
            todo.status === 'dropped' && 'font-normal text-fg-subtle line-through',
          )}
        >
          {todo.text}
        </p>
        <div className="mt-1.5 flex flex-wrap items-center gap-x-2 gap-y-1 text-caption text-fg-subtle">
          <Badge tone={STATUS_TONE[todo.status]}>
            <TodoStatusIcon status={todo.status} />
            {STATUS_LABEL[todo.status]()}
          </Badge>
          {showThread &&
            (todo.threadId ? (
              <Link
                to={`?thread=${encodeURIComponent(todo.threadId)}`}
                className="inline-flex max-w-48 min-w-0 items-center gap-1 text-fg-muted hover:text-fg hover:underline"
              >
                <MessagesSquare size={12} strokeWidth={1.75} aria-hidden className="shrink-0" />
                <span className="truncate">{threadTitle ?? tr('线程')}</span>
              </Link>
            ) : (
              <span>{tr('整个项目')}</span>
            ))}
          {when && <RelativeTime iso={when} />}
          {todo.auto && (
            <span
              title={tr('线程开工时根据你的消息自动记下')}
              className="rounded-xs bg-muted px-1 text-fg-muted"
            >
              {tr('自动记录')}
            </span>
          )}
        </div>
        {todo.note && (
          <p
            className={cn(
              'mt-1.5 text-caption break-words',
              blocked ? 'text-danger' : 'text-fg-muted',
            )}
          >
            {todo.note}
          </p>
        )}
        {todo.evidence && (
          <p className="mt-1.5 flex items-start gap-1 text-caption text-success">
            <CheckCircle2 size={12} strokeWidth={1.75} aria-hidden className="mt-0.5 shrink-0" />
            <span className="min-w-0 break-words">{todo.evidence}</span>
          </p>
        )}
      </div>
      {writable && (
        <div className="-mr-1 flex shrink-0 items-center text-fg-subtle">
          {open ? (
            <IconButton label={tr('标记完成')} size="sm" disabled={busy} onClick={tick}>
              <Check strokeWidth={1.75} />
            </IconButton>
          ) : (
            <IconButton
              label={tr('重新打开')}
              size="sm"
              disabled={busy}
              onClick={() => setStatus('open')}
            >
              <RotateCcw strokeWidth={1.75} />
            </IconButton>
          )}
          <IconButton
            label={tr('删除')}
            size="sm"
            disabled={busy}
            onClick={() => setConfirmDelete(true)}
          >
            <Trash2 strokeWidth={1.75} />
          </IconButton>
        </div>
      )}
      {confirmDelete && (
        <DeleteDialog
          todo={todo}
          saving={remove.isPending}
          onClose={() => setConfirmDelete(false)}
          onConfirm={() =>
            remove.mutate(todo.id, {
              onSuccess: () => setConfirmDelete(false),
              onError: (e) =>
                toast({ tone: 'danger', title: tr('待办没删掉'), description: errorText(e) }),
            })
          }
        />
      )}
    </div>
  );
}

// ---------------------------------------------------------------- 添加

export function AddTodo({ projectId, threadId }: { projectId: string; threadId?: string }) {
  const { add } = useTodoMutations(projectId);
  const [text, setText] = useState('');
  const submit = (e: FormEvent) => {
    e.preventDefault();
    const value = text.trim();
    if (!value || add.isPending) return;
    add.mutate(
      { text: value, ...(threadId ? { threadId } : {}) },
      {
        onSuccess: () => setText(''),
        onError: (err) =>
          toast({ tone: 'danger', title: tr('待办没记上'), description: errorText(err) }),
      },
    );
  };
  return (
    <form onSubmit={submit} className="flex items-center gap-2">
      <Input
        size="sm"
        wrapperClassName="min-w-0 flex-1"
        value={text}
        maxLength={PROJECT_TODO_TEXT_MAX}
        aria-label={tr('添加待办')}
        placeholder={threadId ? tr('给这个线程记一条要做的事…') : tr('记一条要做的事…')}
        onChange={(e) => setText(e.target.value)}
      />
      <Button
        type="submit"
        size="sm"
        variant="secondary"
        loading={add.isPending}
        disabled={!text.trim()}
        className="max-md:min-h-11"
      >
        <Plus size={14} strokeWidth={1.75} aria-hidden />
        {tr('添加')}
      </Button>
    </form>
  );
}

export function TodoList({
  projectId,
  list,
  showThread,
  writable,
  titles,
}: {
  projectId: string;
  list: ProjectTodo[];
  showThread: boolean;
  writable: boolean;
  titles: Map<string, string>;
}) {
  const { variants, spring } = useMotionPreset();
  return (
    <ul className="flex flex-col gap-2">
      <AnimatePresence initial={false} mode="popLayout">
        {list.map((x) => (
          <motion.li
            key={x.id}
            layout="position"
            variants={variants.fadeUp}
            initial="hidden"
            animate="visible"
            exit="exit"
            transition={{ layout: spring.gentle }}
          >
            <TodoRow
              projectId={projectId}
              todo={x}
              threadTitle={x.threadId ? titles.get(x.threadId) : undefined}
              showThread={showThread}
              writable={writable}
            />
          </motion.li>
        ))}
      </AnimatePresence>
    </ul>
  );
}

export function FinishedSection({ count, children }: { count: number; children: ReactNode }) {
  const [open, setOpen] = useState(false);
  const id = useId();
  const { variants } = useMotionPreset();
  if (!count) return null;
  return (
    <div className="mt-3">
      <button
        type="button"
        aria-expanded={open}
        aria-controls={id}
        onClick={() => setOpen((v) => !v)}
        className="flex h-8 items-center gap-1 rounded-sm px-1 text-small text-fg-muted hover:text-fg max-md:min-h-11"
      >
        <ChevronRight
          size={14}
          strokeWidth={1.75}
          aria-hidden
          className={cn(
            'transition-transform duration-(--dur-fast) ease-(--ease-standard)',
            open && 'rotate-90',
          )}
        />
        {tr('已完成 {n} 项', { n: count })}
      </button>
      <AnimatePresence initial={false}>
        {open && (
          <motion.div
            id={id}
            className="mt-1"
            variants={variants.fadeUp}
            initial="hidden"
            animate="visible"
            exit="exit"
          >
            {children}
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}

function useThreadTitles(projectId: string) {
  const threads = useThreads(projectId, { kind: 'project' });
  return useMemo(
    () => ({
      list: threads.data ?? [],
      titles: new Map((threads.data ?? []).map((t) => [t.id, t.title] as const)),
    }),
    [threads.data],
  );
}

// ---------------------------------------------------------------- 待办标签

export function TodosView({ projectId }: { projectId: string }) {
  const query = useProjectTodos(projectId);
  const me = useMeUser();
  const writable = canWrite(useMyRole(projectId));
  const { list: threads, titles } = useThreadTitles(projectId);
  const [filter, setFilter] = useState<TodoFilter>('all');

  const all = useMemo(() => query.data ?? [], [query.data]);
  const stats = todoStats(all);
  const progress = todoProgress(stats);
  const scoped = filterTodos(all, filter, me?.id ?? null);
  const { open, finished } = splitTodos(scoped);
  const threadOptions = threads
    .filter((t) => all.some((x) => x.threadId === t.id))
    .map((t) => ({ value: t.id, label: t.title }));

  if (query.isPending)
    return (
      <div className="flex flex-col gap-3 p-4" aria-busy>
        <Skeleton className="h-4 w-40" />
        <Skeleton className="h-1.5 w-full" />
        <Skeleton className="h-8 w-full" />
        <Skeleton className="h-10 w-full" />
        <Skeleton className="h-10 w-full" />
      </div>
    );
  if (query.isError)
    return (
      <div role="alert" className="flex flex-col items-start gap-3 p-5 text-small text-fg-muted">
        <p className="flex items-center gap-2">
          <CircleAlert size={16} strokeWidth={1.75} aria-hidden className="text-danger" />
          {tr('待办没加载出来：{message}', { message: errorText(query.error) })}
        </p>
        <Button variant="secondary" size="sm" onClick={() => void query.refetch()}>
          {tr('重试')}
        </Button>
      </div>
    );

  return (
    <div className="min-h-0 flex-1 overflow-y-auto">
      <div className="flex flex-col gap-3 px-4 pt-4 pb-2">
        <div>
          <p className="text-small text-fg tabular-nums">
            {tr('{open} 项未完成 · {done} 项已完成', {
              open: stats.unfinished,
              done: stats.done,
            })}
            {stats.blocked > 0 && (
              <span className="font-medium text-danger">
                {' · '}
                {tr('{n} 项卡住', { n: stats.blocked })}
              </span>
            )}
          </p>
          {progress !== null && (
            <div
              role="progressbar"
              aria-label={tr('完成进度')}
              aria-valuemin={0}
              aria-valuemax={stats.unfinished + stats.done}
              aria-valuenow={stats.done}
              className="mt-2 h-1.5 overflow-hidden rounded-full bg-muted"
            >
              <div
                className="h-full rounded-full bg-success transition-[width] duration-(--dur-base)"
                style={{ width: `${Math.round(progress * 100)}%` }}
              />
            </div>
          )}
          <p className="mt-2 text-caption text-fg-subtle">
            {tr(
              '每条要做的事都会记在这里，直到交付为止：线程开工时自动记一条，agent 交付时附上依据再打勾。上下文压缩后也不会丢。',
            )}
          </p>
        </div>
        {writable && <AddTodo projectId={projectId} />}
        {all.length > 0 && (
          <Select
            size="sm"
            aria-label={tr('筛选待办')}
            value={filter}
            onChange={(e) => setFilter(e.target.value)}
            options={[
              { value: 'all', label: tr('全部') },
              { value: 'mine', label: tr('我提的') },
              ...threadOptions,
            ]}
          />
        )}
      </div>
      <div className="px-3 pt-1 pb-4">
        {open.length ? (
          <TodoList
            projectId={projectId}
            list={open}
            showThread
            writable={writable}
            titles={titles}
          />
        ) : (
          <EmptyState
            icon={all.length ? CheckCircle2 : ListTodo}
            className="py-8"
            title={all.length ? tr('没有未完成的待办') : tr('还没有待办')}
            description={all.length ? undefined : tr('给研协布置任务后，这里会自动出现一条。')}
          />
        )}
        <FinishedSection count={finished.length}>
          <TodoList
            projectId={projectId}
            list={finished}
            showThread
            writable={writable}
            titles={titles}
          />
        </FinishedSection>
      </div>
    </div>
  );
}
