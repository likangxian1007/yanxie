import { isOpenTodoStatus, type ProjectTodo, type ProjectTodoStatus } from '@srh/shared';

/**
 * 项目待办（API.md §2.27）在界面上的整理：纯函数，不碰 DOM。
 * 显示顺序：进行中 → 卡住 → 未开始 → 已完成 → 已放弃，同一状态里新的在前。
 */
const ORDER: readonly ProjectTodoStatus[] = ['doing', 'blocked', 'open', 'done', 'dropped'];

export function sortTodos(list: readonly ProjectTodo[]): ProjectTodo[] {
  return [...list].sort(
    (a, b) =>
      ORDER.indexOf(a.status) - ORDER.indexOf(b.status) ||
      (b.doneAt ?? b.updatedAt).localeCompare(a.doneAt ?? a.updatedAt) ||
      b.id.localeCompare(a.id),
  );
}

export interface TodoStats {
  open: number;
  doing: number;
  blocked: number;
  done: number;
  dropped: number;
  /** open + doing + blocked */
  unfinished: number;
}

export function todoStats(list: readonly ProjectTodo[]): TodoStats {
  const n = { open: 0, doing: 0, blocked: 0, done: 0, dropped: 0 };
  for (const x of list) n[x.status]++;
  return { ...n, unfinished: n.open + n.doing + n.blocked };
}

/** 进度条的比例（0–1）：放弃的不算进分母；没有待办时为 null */
export function todoProgress(stats: TodoStats): number | null {
  const total = stats.unfinished + stats.done;
  return total ? stats.done / total : null;
}

/** 某线程（或全部）未完成的条数 */
export function openTodoCount(list: readonly ProjectTodo[], threadId?: string): number {
  return list.filter((x) => isOpenTodoStatus(x.status) && (!threadId || x.threadId === threadId))
    .length;
}

/** 筛选：all 全部；mine 我提的；thr_… 某个线程的 */
export type TodoFilter = 'all' | 'mine' | (string & {});

export function filterTodos(
  list: readonly ProjectTodo[],
  filter: TodoFilter,
  meId: string | null,
): ProjectTodo[] {
  if (filter === 'all') return [...list];
  if (filter === 'mine') return list.filter((x) => Boolean(meId) && x.requestedBy === meId);
  return list.filter((x) => x.threadId === filter);
}

/** 拆成未完成 / 已结束两组，各自排好序 */
export function splitTodos(list: readonly ProjectTodo[]): {
  open: ProjectTodo[];
  finished: ProjectTodo[];
} {
  const sorted = sortTodos(list);
  return {
    open: sorted.filter((x) => isOpenTodoStatus(x.status)),
    finished: sorted.filter((x) => !isOpenTodoStatus(x.status)),
  };
}

/** 收到事件后更新缓存里的列表 */
export function upsertTodo(list: readonly ProjectTodo[] | undefined, todo: ProjectTodo) {
  if (!list) return list;
  return list.some((x) => x.id === todo.id)
    ? list.map((x) => (x.id === todo.id ? todo : x))
    : [...list, todo];
}

export function removeTodo(list: readonly ProjectTodo[] | undefined, id: string) {
  return list?.filter((x) => x.id !== id);
}
