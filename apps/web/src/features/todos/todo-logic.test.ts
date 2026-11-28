import { describe, expect, it } from 'vitest';
import type { ProjectTodo } from '@srh/shared';
import {
  filterTodos,
  openTodoCount,
  removeTodo,
  sortTodos,
  splitTodos,
  todoProgress,
  todoStats,
  upsertTodo,
} from './todo-logic';

let seq = 0;
const todo = (patch: Partial<ProjectTodo> = {}): ProjectTodo => {
  seq += 1;
  return {
    id: `tdo_${String(seq).padStart(2, '0')}`,
    projectId: 'prj_1',
    threadId: null,
    text: `事 ${seq}`,
    status: 'open',
    note: null,
    evidence: null,
    requestedBy: 'usr_me',
    createdBy: { kind: 'user', id: 'usr_me', name: '我' },
    auto: false,
    messageId: null,
    createdAt: '2026-11-24T10:00:00.000Z',
    updatedAt: `2026-11-24T10:${String(seq).padStart(2, '0')}:00.000Z`,
    doneAt: null,
    ...patch,
  };
};

describe('待办整理', () => {
  it('排序：进行中 → 受阻 → 未开始 → 已完成 → 已放弃，同状态新的在前', () => {
    const a = todo({ status: 'open' });
    const b = todo({ status: 'done', doneAt: '2026-11-24T12:00:00.000Z' });
    const c = todo({ status: 'doing' });
    const d = todo({ status: 'blocked' });
    const e = todo({ status: 'open' });
    const f = todo({ status: 'dropped' });
    expect(sortTodos([a, b, c, d, e, f]).map((x) => x.id)).toEqual(
      [c, d, e, a, b, f].map((x) => x.id),
    );
  });

  it('统计、进度（放弃的不算）、某线程未完成数', () => {
    const list = [
      todo({ status: 'open', threadId: 'thr_a' }),
      todo({ status: 'blocked', threadId: 'thr_a' }),
      todo({ status: 'done', threadId: 'thr_a' }),
      todo({ status: 'dropped' }),
      todo({ status: 'doing' }),
    ];
    const s = todoStats(list);
    expect(s).toMatchObject({ open: 1, doing: 1, blocked: 1, done: 1, dropped: 1, unfinished: 3 });
    expect(todoProgress(s)).toBe(0.25);
    expect(todoProgress(todoStats([]))).toBeNull();
    expect(openTodoCount(list, 'thr_a')).toBe(2);
    expect(openTodoCount(list)).toBe(3);
  });

  it('筛选：全部 / 我提的 / 某线程；拆成未完成和已结束', () => {
    const mine = todo();
    const other = todo({ requestedBy: 'usr_zhang', threadId: 'thr_b' });
    const done = todo({ status: 'done', threadId: 'thr_b' });
    expect(filterTodos([mine, other, done], 'all', 'usr_me')).toHaveLength(3);
    expect(filterTodos([mine, other, done], 'mine', 'usr_me').map((x) => x.id)).toEqual([
      mine.id,
      done.id,
    ]);
    expect(filterTodos([mine, other], 'mine', null)).toEqual([]);
    expect(filterTodos([mine, other, done], 'thr_b', 'usr_me').map((x) => x.id)).toEqual([
      other.id,
      done.id,
    ]);
    const split = splitTodos([mine, other, done]);
    expect(split.open.map((x) => x.id)).toEqual([other.id, mine.id]);
    expect(split.finished.map((x) => x.id)).toEqual([done.id]);
  });

  it('事件写缓存：新增、替换、删除；没有缓存时不动', () => {
    const a = todo();
    const b = todo();
    expect(upsertTodo([a], b)).toEqual([a, b]);
    expect(upsertTodo([a, b], { ...a, status: 'doing' })?.[0]?.status).toBe('doing');
    expect(upsertTodo(undefined, a)).toBeUndefined();
    expect(removeTodo([a, b], a.id)).toEqual([b]);
  });
});
