import { and, asc, eq, inArray, isNull, type SQL } from 'drizzle-orm';
import {
  ApiError,
  isOpenTodoStatus,
  newId,
  PROJECT_TODO_NOTE_MAX,
  PROJECT_TODO_OPEN_LIMIT,
  PROJECT_TODO_OPEN_STATUSES,
  PROJECT_TODO_STATUSES,
  PROJECT_TODO_TEXT_MAX,
  type ActorRef,
  type ProjectTodo,
  type ProjectTodoStatus,
} from '@srh/shared';
import type { AppContext } from '../../context';
import { projectTodos, threads } from '../../db/schema';

/**
 * 项目待办账本（API.md §2.27）：成员被欠下的结果，不是进度清单。
 *
 * - 一条待办属于一个项目线程（threadId）或整个项目（null，协调者的）。
 * - 协调者 start_thread 时为成员的请求自动记一条（auto）。
 * - 线程 agent 的上下文里始终带着本线程未完成的待办，协调者带着全部未完成的，压缩后也不会丢。
 * - agent 标记完成必须写完成依据（成员拿到了什么），成员可以一键打勾；agent 放弃一条必须写原因。只有成员能删除。
 * - 线程 agent 第一次更新进度清单时，本线程还没开始的自动待办转为「进行中」。
 */
export type ProjectTodoRow = typeof projectTodos.$inferSelect;

export function toProjectTodo(row: ProjectTodoRow): ProjectTodo {
  return {
    id: row.id,
    projectId: row.projectId,
    threadId: row.threadId ?? null,
    text: row.text,
    status: row.status,
    note: row.note ?? null,
    evidence: row.evidence ?? null,
    requestedBy: row.requestedBy ?? null,
    createdBy: row.createdBy,
    auto: row.auto,
    messageId: row.messageId ?? null,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
    doneAt: row.doneAt?.toISOString() ?? null,
  };
}

function invalid(message: string, path: string): never {
  throw new ApiError('validation_failed', message, { issues: [{ path, message }] });
}

function clean(value: string | null | undefined, max: number, path: string, what: string) {
  const t = String(value ?? '').trim();
  if (t.length > max) invalid(`${what}最多 ${max} 个字`, path);
  return t;
}

/** 线程必须是本项目的项目线程（个人会话不记待办） */
export async function assertTodoThread(ctx: AppContext, projectId: string, threadId: string) {
  const [t] = await ctx.db.db
    .select({ id: threads.id, kind: threads.kind })
    .from(threads)
    .where(and(eq(threads.id, threadId), eq(threads.projectId, projectId)));
  if (!t || t.kind !== 'project') throw new ApiError('not_found', '线程不存在');
}

export interface TodoListFilter {
  /** 线程 id；null = 不属于任何线程的；undefined = 全部 */
  threadId?: string | null | undefined;
  status?: 'all' | 'open' | 'done' | undefined;
}

export async function listProjectTodoRows(
  ctx: AppContext,
  projectId: string,
  filter: TodoListFilter = {},
): Promise<ProjectTodoRow[]> {
  const where: SQL[] = [eq(projectTodos.projectId, projectId)];
  if (filter.threadId === null) where.push(isNull(projectTodos.threadId));
  else if (filter.threadId) where.push(eq(projectTodos.threadId, filter.threadId));
  if (filter.status === 'open')
    where.push(inArray(projectTodos.status, [...PROJECT_TODO_OPEN_STATUSES]));
  else if (filter.status === 'done')
    where.push(inArray(projectTodos.status, ['done', 'dropped'] as ProjectTodoStatus[]));
  return ctx.db.db
    .select()
    .from(projectTodos)
    .where(and(...where))
    .orderBy(asc(projectTodos.createdAt), asc(projectTodos.id));
}

export async function listProjectTodos(
  ctx: AppContext,
  projectId: string,
  filter: TodoListFilter = {},
): Promise<ProjectTodo[]> {
  return (await listProjectTodoRows(ctx, projectId, filter)).map(toProjectTodo);
}

export async function getProjectTodoRow(
  ctx: AppContext,
  projectId: string,
  id: string,
): Promise<ProjectTodoRow | null> {
  const [row] = await ctx.db.db
    .select()
    .from(projectTodos)
    .where(and(eq(projectTodos.id, id), eq(projectTodos.projectId, projectId)));
  return row ?? null;
}

export interface TodoCreate {
  text: string;
  threadId?: string | null | undefined;
  status?: ProjectTodoStatus | undefined;
  note?: string | null | undefined;
  requestedBy?: string | null | undefined;
  messageId?: string | null | undefined;
  auto?: boolean | undefined;
}

/**
 * 记一条待办。同一线程（或项目）里已有同样文字、还没完成的，直接返回那一条（created=false）。
 */
export async function createProjectTodo(
  ctx: AppContext,
  actor: ActorRef,
  projectId: string,
  input: TodoCreate,
): Promise<{ todo: ProjectTodo; created: boolean }> {
  const text = clean(input.text, PROJECT_TODO_TEXT_MAX, 'text', '待办');
  if (!text) invalid('待办内容不能为空', 'text');
  const status = input.status ?? 'open';
  if (!isOpenTodoStatus(status)) invalid('新待办只能是 open、doing 或 blocked', 'status');
  const note = clean(input.note, PROJECT_TODO_NOTE_MAX, 'note', '备注');
  const threadId = input.threadId ?? null;
  if (threadId) await assertTodoThread(ctx, projectId, threadId);

  const open = await listProjectTodoRows(ctx, projectId, { status: 'open' });
  const same = open.find((x) => (x.threadId ?? null) === threadId && x.text === text);
  if (same) return { todo: toProjectTodo(same), created: false };
  if (open.length >= PROJECT_TODO_OPEN_LIMIT)
    throw new ApiError(
      'validation_failed',
      `一个项目最多 ${PROJECT_TODO_OPEN_LIMIT} 条未完成的待办`,
    );

  const { todo, ev } = await ctx.db.db.transaction(async (tx) => {
    const [row] = await tx
      .insert(projectTodos)
      .values({
        id: newId('todo'),
        projectId,
        threadId,
        text,
        status,
        note: note || null,
        requestedBy: input.requestedBy ?? null,
        createdBy: actor,
        auto: input.auto ?? false,
        messageId: input.messageId ?? null,
      })
      .returning();
    const todo = toProjectTodo(row!);
    const ev = await ctx.bus.record(tx, {
      projectId,
      threadId,
      type: 'project_todo.created',
      payload: todo,
      actor,
    });
    return { todo, ev };
  });
  ctx.bus.emit(ev);
  return { todo, created: true };
}

export interface TodoPatch {
  status?: ProjectTodoStatus | undefined;
  text?: string | undefined;
  note?: string | undefined;
  evidence?: string | undefined;
  /** 仅协调者：移到另一个线程（null = 整个项目） */
  threadId?: string | null | undefined;
}

/**
 * 改一条待办。标记完成必须有完成依据（本次传入或原有）；agent 放弃一条必须写原因（note）。
 * 没有实际变化时原样返回，不发事件。
 */
export async function updateProjectTodo(
  ctx: AppContext,
  actor: ActorRef,
  projectId: string,
  id: string,
  patch: TodoPatch,
): Promise<ProjectTodo> {
  const old = await getProjectTodoRow(ctx, projectId, id);
  if (!old) throw new ApiError('not_found', '待办不存在');
  const set: Partial<typeof projectTodos.$inferInsert> = {};
  if (patch.status !== undefined) {
    if (!PROJECT_TODO_STATUSES.includes(patch.status)) invalid('状态无效', 'status');
    if (patch.status !== old.status) set.status = patch.status;
  }
  if (patch.text !== undefined) {
    const text = clean(patch.text, PROJECT_TODO_TEXT_MAX, 'text', '待办');
    if (!text) invalid('待办内容不能为空', 'text');
    if (text !== old.text) set.text = text;
  }
  const note =
    patch.note !== undefined ? clean(patch.note, PROJECT_TODO_NOTE_MAX, 'note', '备注') : undefined;
  if (note !== undefined && (note || null) !== old.note) set.note = note || null;
  const evidence =
    patch.evidence !== undefined
      ? clean(patch.evidence, PROJECT_TODO_NOTE_MAX, 'evidence', '完成依据')
      : undefined;
  if (evidence !== undefined && (evidence || null) !== old.evidence)
    set.evidence = evidence || null;
  if (patch.threadId !== undefined && (patch.threadId ?? null) !== (old.threadId ?? null)) {
    if (patch.threadId) await assertTodoThread(ctx, projectId, patch.threadId);
    set.threadId = patch.threadId ?? null;
  }

  const nextStatus = set.status ?? old.status;
  const nextEvidence = set.evidence !== undefined ? set.evidence : old.evidence;
  // 成员在面板上一键打勾不用写依据（对标 DSH）；agent 打勾必须写成员拿到了什么
  if (actor.kind === 'agent' && nextStatus === 'done' && old.status !== 'done' && !nextEvidence) {
    invalid(
      '标记完成需要写完成依据：成员拿到了什么（PR 链接、文件、交付的回复、做过的核对）',
      'evidence',
    );
  }
  if (actor.kind === 'agent' && nextStatus === 'dropped' && old.status !== 'dropped' && !note) {
    invalid('放弃一条待办需要在 note 里写原因：为什么不再欠成员这件事', 'note');
  }
  if (Object.keys(set).length === 0) return toProjectTodo(old);

  const now = new Date();
  set.updatedAt = now;
  if (nextStatus === 'done' && old.status !== 'done') set.doneAt = now;
  if (nextStatus !== 'done') set.doneAt = null;

  const { todo, ev } = await ctx.db.db.transaction(async (tx) => {
    const [row] = await tx.update(projectTodos).set(set).where(eq(projectTodos.id, id)).returning();
    const todo = toProjectTodo(row!);
    const ev = await ctx.bus.record(tx, {
      projectId,
      threadId: todo.threadId,
      type: 'project_todo.updated',
      payload: todo,
      actor,
    });
    return { todo, ev };
  });
  ctx.bus.emit(ev);
  return todo;
}

/**
 * 线程开工：把本线程还没开始的自动待办转为「进行中」（线程 agent 更新进度清单时调用）。
 * 只动 auto 的 open 条目：卡住的、成员手记的、已完成的都不碰。返回改了几条。
 */
export async function startThreadTodos(
  ctx: AppContext,
  actor: ActorRef,
  projectId: string,
  threadId: string,
): Promise<number> {
  const rows = await ctx.db.db
    .select({ id: projectTodos.id })
    .from(projectTodos)
    .where(
      and(
        eq(projectTodos.projectId, projectId),
        eq(projectTodos.threadId, threadId),
        eq(projectTodos.status, 'open'),
        eq(projectTodos.auto, true),
      ),
    );
  for (const r of rows) await updateProjectTodo(ctx, actor, projectId, r.id, { status: 'doing' });
  return rows.length;
}

/** 删除一条待办（只有成员能删） */
export async function deleteProjectTodo(
  ctx: AppContext,
  actor: ActorRef,
  projectId: string,
  id: string,
): Promise<void> {
  const ev = await ctx.db.db.transaction(async (tx) => {
    const [row] = await tx
      .delete(projectTodos)
      .where(and(eq(projectTodos.id, id), eq(projectTodos.projectId, projectId)))
      .returning({ id: projectTodos.id, threadId: projectTodos.threadId });
    if (!row) throw new ApiError('not_found', '待办不存在');
    return ctx.bus.record(tx, {
      projectId,
      threadId: row.threadId,
      type: 'project_todo.deleted',
      payload: { id: row.id, threadId: row.threadId ?? null },
      actor,
    });
  });
  ctx.bus.emit(ev);
}

// ---------------------------------------------------------------- 会话上下文

/** 写进会话上下文的未完成待办上限；更早的用 todo_list 查 */
const MAX_CONTEXT_OPEN = 60;
/** 未完成之后附上的最近完成项 */
const RECENT_DONE = 5;

const STATUS_ZH: Record<ProjectTodoStatus, string> = {
  open: '未开始',
  doing: '进行中',
  blocked: '卡住',
  done: '已完成',
  dropped: '已放弃',
};

function oneLine(s: string): string {
  return s.replace(/\s+/gu, ' ').trim();
}

/**
 * 会话上下文里的待办段落（没有待办时为 ''）。线程 agent 只看本线程的；协调者看全部，
 * 并标出每条属于哪个线程。esc 用于转义成员写的文字。
 */
export function todoContext(
  list: readonly ProjectTodoRow[],
  opts: {
    role: 'coordinator' | 'thread';
    threadTitle?: (id: string) => string | undefined;
    esc?: (s: string) => string;
  },
): string {
  if (!list.length) return '';
  const esc = opts.esc ?? ((s: string) => s);
  const open = list.filter((x) => isOpenTodoStatus(x.status));
  const done = list
    .filter((x) => !isOpenTodoStatus(x.status))
    .sort((a, b) => b.updatedAt.getTime() - a.updatedAt.getTime())
    .slice(0, RECENT_DONE);
  const owner = (x: ProjectTodoRow) =>
    opts.role !== 'coordinator'
      ? ''
      : x.threadId
        ? `（线程「${esc(opts.threadTitle?.(x.threadId) ?? x.threadId)}」${x.threadId}）`
        : '（整个项目）';
  const line = (x: ProjectTodoRow) =>
    `- ${x.id} [${x.status} ${STATUS_ZH[x.status]}] ${esc(oneLine(x.text))}${owner(x)}${
      x.messageId ? `（提出于 ${x.messageId}）` : ''
    }${x.note ? ` 备注：${esc(oneLine(x.note))}` : ''}`;
  const head =
    opts.role === 'coordinator'
      ? '项目待办（成员被欠下的结果，不是进度清单；存在对话之外，压缩后也在；成员在「待办」标签里能看到）：'
      : '本线程的待办（成员在这里被欠下的结果，不是进度清单；存在对话之外，压缩后也在；成员能在线程上看到）。进度清单是你手头工作的计划，待办要留到成员拿到结果为止：';
  const shown = open.slice(-MAX_CONTEXT_OPEN);
  const more = open.length - shown.length;
  const parts = [head];
  parts.push(
    open.length
      ? `未完成：\n${more ? `（还有 ${more} 条更早的未完成待办没列出，用 todo_list 查看）\n` : ''}${shown.map(line).join('\n')}`
      : '未完成：无。',
  );
  if (done.length)
    parts.push(
      `最近完成：\n${done
        .map(
          (x) =>
            `- ${x.id} [${x.status} ${STATUS_ZH[x.status]}] ${esc(oneLine(x.text))}${
              x.evidence
                ? ` 依据：${esc(oneLine(x.evidence))}`
                : x.note
                  ? ` 备注：${esc(oneLine(x.note))}`
                  : ''
            }`,
        )
        .join('\n')}`,
    );
  return parts.join('\n');
}
