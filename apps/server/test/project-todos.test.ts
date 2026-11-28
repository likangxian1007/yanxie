import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { and, eq } from 'drizzle-orm';
import type { Message, Project, ProjectTodo } from '@srh/shared';
import { agentSessions, projects, threads } from '../src/db/schema';
import { buildSystemPrompt } from '../src/agents/runtime/context';
import { toolsFor } from '../src/agents/tools/index';
import { messagingTools } from '../src/agents/tools/messaging';
import { todoTools } from '../src/agents/tools/todos';
import { ToolError, type ToolContext } from '../src/agents/tools/types';
import { createProjectThread } from '../src/modules/threads/service';
import { todoContext } from '../src/modules/project-todos/service';
import { makeApp, setupProject, type Session, type TestApp } from './helpers';

/**
 * 项目待办账本（API.md §2.27）：成员 API、agent 工具、start_thread 自动记一条、会话上下文。
 */
let t: TestApp;
let project: Project;
let owner: Session;
let member: Session;
let guest: Session;

const P = () => `/projects/${project.id}`;
const events = () => t.app.ctx.bus.listSince(project.id, 0, 1000);

async function rows() {
  const [projectRow] = await t.db.db.select().from(projects).where(eq(projects.id, project.id));
  return projectRow!;
}

async function sessionRow(where: ReturnType<typeof eq>) {
  const [s] = await t.db.db.select().from(agentSessions).where(where);
  return s!;
}

async function threadCtx(threadId: string, sessionId: string): Promise<ToolContext> {
  const [threadRow] = await t.db.db.select().from(threads).where(eq(threads.id, threadId));
  return {
    ctx: t.app.ctx,
    session: await sessionRow(eq(agentSessions.id, sessionId)),
    project: await rows(),
    thread: threadRow!,
    turnId: 'turn_test',
    actor: { kind: 'agent', id: sessionId, name: '研协' },
    requesterUserId: owner.user.id,
    visible: new Set(),
    setActivity: async () => {},
  };
}

async function coordinatorCtx(): Promise<ToolContext> {
  const session = await sessionRow(
    and(eq(agentSessions.projectId, project.id), eq(agentSessions.role, 'coordinator'))!,
  );
  return {
    ctx: t.app.ctx,
    session,
    project: await rows(),
    thread: null,
    turnId: 'turn_test',
    actor: { kind: 'agent', id: session.id, name: '研协' },
    requesterUserId: owner.user.id,
    visible: new Set(),
    setActivity: async () => {},
  };
}

const ALL = [...todoTools, ...messagingTools];
async function call(tc: ToolContext, name: string, args: Record<string, unknown>) {
  const def = ALL.find((d) => d.name === name)!;
  return def.run(tc, def.schema.parse(args)) as Promise<Record<string, any>>; // eslint-disable-line @typescript-eslint/no-explicit-any
}
async function toolError(p: Promise<unknown>): Promise<ToolError> {
  try {
    await p;
  } catch (err) {
    expect(err).toBeInstanceOf(ToolError);
    return err as ToolError;
  }
  throw new Error('预期 ToolError');
}

async function newThread(body: string, title: string) {
  const root = (await owner.req('POST', `${P()}/timeline`, { body })).json<Message>();
  return createProjectThread(t.app.ctx, {
    projectId: project.id,
    rootMessageId: root.id,
    title,
    workingForUserId: owner.user.id,
    actor: { kind: 'agent', id: 'agt_coord', name: '研协' },
  });
}

beforeAll(async () => {
  t = await makeApp();
  const s = await setupProject(t.app, ['member', 'guest']);
  project = s.project;
  owner = s.owner;
  [member, guest] = s.others as [Session, Session];
}, 60_000);

afterAll(async () => {
  await t?.close();
});

describe('成员 API', () => {
  it('记、列、完成（必须有依据）、重开、删除，并发事件', async () => {
    const { thread } = await newThread('帮我整理实验记录', '整理实验记录');
    const created = await member.req('POST', `${P()}/project-todos`, {
      text: '  补一张对比图  ',
      threadId: thread.id,
    });
    expect(created.statusCode).toBe(201);
    const todo = created.json<ProjectTodo>();
    expect(todo).toMatchObject({
      text: '补一张对比图',
      status: 'open',
      threadId: thread.id,
      requestedBy: member.user.id,
      auto: false,
      createdBy: { kind: 'user', id: member.user.id },
    });

    // 同样文字的未完成待办不重复记
    const again = await member.req('POST', `${P()}/project-todos`, {
      text: '补一张对比图',
      threadId: thread.id,
    });
    expect(again.statusCode).toBe(200);
    expect(again.json<ProjectTodo>().id).toBe(todo.id);

    const list = (await guest.req('GET', `${P()}/project-todos`)).json<ProjectTodo[]>();
    expect(list.map((x) => x.id)).toContain(todo.id);
    const byThread = (await owner.req('GET', `${P()}/project-todos?threadId=${thread.id}`)).json<
      ProjectTodo[]
    >();
    expect(byThread.every((x) => x.threadId === thread.id)).toBe(true);

    // 成员在面板上一键打勾，不用写依据
    const ticked = await owner.req('PATCH', `${P()}/project-todos/${todo.id}`, {
      status: 'done',
    });
    expect(ticked.statusCode).toBe(200);
    expect(ticked.json<ProjectTodo>()).toMatchObject({ status: 'done', evidence: null });
    await owner.req('PATCH', `${P()}/project-todos/${todo.id}`, { status: 'open' });

    const done = await owner.req('PATCH', `${P()}/project-todos/${todo.id}`, {
      status: 'done',
      evidence: '对比图在 outputs/fig.png',
    });
    expect(done.statusCode).toBe(200);
    expect(done.json<ProjectTodo>()).toMatchObject({
      status: 'done',
      evidence: '对比图在 outputs/fig.png',
    });
    expect(done.json<ProjectTodo>().doneAt).not.toBeNull();
    expect(
      (await owner.req('GET', `${P()}/project-todos?status=open`))
        .json<ProjectTodo[]>()
        .some((x) => x.id === todo.id),
    ).toBe(false);

    const reopened = await owner.req('PATCH', `${P()}/project-todos/${todo.id}`, {
      status: 'open',
    });
    expect(reopened.json<ProjectTodo>()).toMatchObject({ status: 'open', doneAt: null });

    expect((await guest.req('DELETE', `${P()}/project-todos/${todo.id}`)).statusCode).toBe(403);
    expect((await owner.req('DELETE', `${P()}/project-todos/${todo.id}`)).statusCode).toBe(204);
    expect((await owner.req('DELETE', `${P()}/project-todos/${todo.id}`)).statusCode).toBe(404);

    const types = (await events())
      .filter((e) => e.type.startsWith('project_todo.'))
      .map((e) => e.type);
    expect(types).toEqual(
      expect.arrayContaining([
        'project_todo.created',
        'project_todo.updated',
        'project_todo.deleted',
      ]),
    );
    const deleted = (await events()).find((e) => e.type === 'project_todo.deleted');
    expect(deleted?.threadId).toBe(thread.id);
  });

  it('访客不能记；超长和空文字 422；别的项目的线程 404', async () => {
    expect((await guest.req('POST', `${P()}/project-todos`, { text: '看看' })).statusCode).toBe(
      403,
    );
    expect(
      (await owner.req('POST', `${P()}/project-todos`, { text: 'x'.repeat(301) })).statusCode,
    ).toBe(422);
    expect((await owner.req('POST', `${P()}/project-todos`, { text: '   ' })).statusCode).toBe(422);
    expect(
      (await owner.req('POST', `${P()}/project-todos`, { text: '看看', threadId: 'thr_nope' }))
        .statusCode,
    ).toBe(404);
  });
});

describe('agent 工具', () => {
  it('线程与协调者有 todo_*，个人会话没有；描述说明不是进度清单', () => {
    for (const role of ['coordinator', 'thread'] as const) {
      const names = toolsFor(t.app.ctx, role).map((d) => d.name);
      expect(names).toEqual(expect.arrayContaining(['todo_add', 'todo_update', 'todo_list']));
    }
    expect(toolsFor(t.app.ctx, 'personal').map((d) => d.name)).not.toContain('todo_add');
    for (const def of todoTools)
      expect(def.description).toContain('待办是成员被欠下的结果，不是进度清单');
  });

  it('done 要依据，dropped 要原因；线程只能改自己的', async () => {
    const a = await newThread('帮我跑基线', '跑基线');
    const b = await newThread('帮我写引言', '写引言');
    const tcA = await threadCtx(a.thread.id, a.sessionId);
    const tcB = await threadCtx(b.thread.id, b.sessionId);

    const added = await call(tcA, 'todo_add', { text: '给出基线的 F1', status: 'doing' });
    expect(added.todo).toMatchObject({ status: 'doing', thread_id: a.thread.id });
    const id = added.todo.id as string;

    expect((await toolError(call(tcA, 'todo_update', { id, status: 'done' }))).message).toMatch(
      /完成依据/u,
    );
    expect((await toolError(call(tcA, 'todo_update', { id, status: 'dropped' }))).message).toMatch(
      /原因/u,
    );
    expect((await toolError(call(tcB, 'todo_update', { id, status: 'doing' }))).message).toMatch(
      /另一个线程/u,
    );

    const done = await call(tcA, 'todo_update', {
      id,
      status: 'done',
      evidence: '回复里给了 F1=0.81',
    });
    expect(done.todo).toMatchObject({ status: 'done', evidence: '回复里给了 F1=0.81' });

    const listed = await call(tcA, 'todo_list', { status: 'all' });
    expect(listed.todos.map((x: { id: string }) => x.id)).toContain(id);
    const listedB = await call(tcB, 'todo_list', { status: 'all' });
    expect(listedB.todos.map((x: { id: string }) => x.id)).not.toContain(id);
  });

  it('协调者 start_thread 为成员的请求自动记一条；能看到并移动所有待办', async () => {
    const root = (
      await owner.req('POST', `${P()}/timeline`, { body: '帮我调研 GNN 解释性' })
    ).json<Message>();
    const coord = await coordinatorCtx();
    const res = await call(coord, 'start_thread', {
      anchor_message_id: root.id,
      title: 'GNN 解释性调研',
      brief: '调研近三年的 GNN 解释性方法',
    });
    expect(res.ok).toBe(true);
    expect(res.todo_id).toMatch(/^tdo_/u);
    const auto = (await owner.req('GET', `${P()}/project-todos?threadId=${res.thread_id}`)).json<
      ProjectTodo[]
    >();
    expect(auto).toHaveLength(1);
    expect(auto[0]).toMatchObject({
      text: 'GNN 解释性调研',
      auto: true,
      messageId: root.id,
      requestedBy: owner.user.id,
      status: 'open',
    });

    // 同一锚点再调：already_running，不再记
    await call(coord, 'start_thread', {
      anchor_message_id: root.id,
      title: 'GNN 解释性调研',
      brief: '再来一次',
    });
    expect(
      (await owner.req('GET', `${P()}/project-todos?threadId=${res.thread_id}`)).json<
        ProjectTodo[]
      >(),
    ).toHaveLength(1);

    // 线程开工（第一次更新进度清单）：自动记的那条转为进行中；成员手记的不动
    const manual = await owner.req('POST', `${P()}/project-todos`, {
      text: '顺便列一下数据集',
      threadId: res.thread_id,
    });
    const worker = await sessionRow(eq(agentSessions.threadId, res.thread_id));
    const tcT = await threadCtx(res.thread_id, worker.id);
    await call(tcT, 'update_status', { text: 'GNN 解释性调研\n\n✱ 检索文献' });
    const after = (await owner.req('GET', `${P()}/project-todos?threadId=${res.thread_id}`)).json<
      ProjectTodo[]
    >();
    expect(after.find((x) => x.id === res.todo_id)?.status).toBe('doing');
    expect(after.find((x) => x.id === manual.json<ProjectTodo>().id)?.status).toBe('open');

    const listed = await call(coord, 'todo_list', {});
    expect(listed.todos.find((x: { id: string }) => x.id === res.todo_id)).toMatchObject({
      thread: 'GNN 解释性调研',
    });
    const moved = await call(coord, 'todo_update', { id: res.todo_id, thread_id: 'none' });
    expect(moved.todo.thread_id).toBeUndefined();
  });
});

describe('会话上下文', () => {
  it('线程 agent 的 system prompt 里有本线程未完成的待办，协调者有全部', async () => {
    const a = await newThread('帮我画图', '画结果图');
    const tcA = await threadCtx(a.thread.id, a.sessionId);
    await call(tcA, 'todo_add', { text: '把图 3 改成对数坐标' });
    const other = await newThread('帮我查文献', '查文献');
    await call(await threadCtx(other.thread.id, other.sessionId), 'todo_add', {
      text: '列出 2024 年的综述',
    });

    const promptOf = async (tc: ToolContext) =>
      buildSystemPrompt(t.app.ctx, {
        session: tc.session,
        project: tc.project,
        thread: tc.thread,
        toolNames: [],
        requesterUserId: null,
      });
    const threadPrompt = await promptOf(tcA);
    expect(threadPrompt).toContain('本线程的待办');
    expect(threadPrompt).toContain('把图 3 改成对数坐标');
    expect(threadPrompt).not.toContain('列出 2024 年的综述');

    const coordPrompt = await promptOf(await coordinatorCtx());
    expect(coordPrompt).toContain('项目待办');
    expect(coordPrompt).toContain('把图 3 改成对数坐标');
    expect(coordPrompt).toContain('列出 2024 年的综述');
    expect(coordPrompt).toContain('线程「查文献」');
  });

  it('todoContext：没有待办为空；完成的只列最近几条并带依据', () => {
    expect(todoContext([], { role: 'thread' })).toBe('');
    const at = (n: number) => new Date(2026, 0, 1, 0, n);
    const row = (id: string, status: 'open' | 'done', n: number, evidence?: string) => ({
      id,
      projectId: 'prj_x',
      threadId: null,
      text: `事 ${id}`,
      status,
      note: null,
      evidence: evidence ?? null,
      requestedBy: null,
      createdBy: { kind: 'system' as const, id: null, name: '系统' },
      auto: false,
      messageId: null,
      createdAt: at(n),
      updatedAt: at(n),
      doneAt: null,
    });
    const text = todoContext(
      [
        row('tdo_a', 'open', 1),
        ...[2, 3, 4, 5, 6, 7].map((n) => row(`tdo_d${n}`, 'done', n, `依据${n}`)),
      ],
      { role: 'coordinator' },
    );
    expect(text).toContain('tdo_a [open 未开始] 事 tdo_a（整个项目）');
    expect(text).toContain('依据：依据7');
    expect(text).not.toContain('tdo_d2');
  });
});

describe('界面偏好', () => {
  it('辅助面板标签跟账号走：去重、丢掉不认识的、线程总是显示', async () => {
    expect((await owner.req('GET', '/auth/me/ui-prefs')).json()).toEqual({ panelViews: null });
    const put = await owner.req('PUT', '/auth/me/ui-prefs', {
      panelViews: [
        { id: 'usage', shown: true },
        { id: 'threads', shown: false },
        { id: 'usage', shown: false },
        { id: 'activity', shown: false },
      ],
    });
    expect(put.statusCode).toBe(200);
    const want = [
      { id: 'usage', shown: true },
      { id: 'threads', shown: true },
      { id: 'activity', shown: false },
    ];
    expect(put.json()).toEqual({ panelViews: want });
    expect((await owner.req('GET', '/auth/me/ui-prefs')).json()).toEqual({ panelViews: want });
    // 别人的不受影响
    expect((await member.req('GET', '/auth/me/ui-prefs')).json()).toEqual({ panelViews: null });
    expect(
      (await owner.req('PUT', '/auth/me/ui-prefs', { panelViews: [{ id: 'nope', shown: true }] }))
        .statusCode,
    ).toBe(422);
  });
});
