import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { and, eq, isNull } from 'drizzle-orm';
import type { AgentSession, CommandRunResult, Project, Thread } from '@srh/shared';
import { agentSessions, agentWakeups, projects, threads } from '../src/db/schema';
import { goalContinuation, prepareHarness } from '../src/agents/harness';
import { messagingTools, MUTED_THREAD_ERROR } from '../src/agents/tools/messaging';
import { projectTools } from '../src/agents/tools/project';
import type { ToolContext } from '../src/agents/tools/types';
import { createProjectThread } from '../src/modules/threads/service';
import { createMessage } from '../src/modules/timeline/service';
import { buildSystemPrompt } from '../src/agents/runtime/context';
import { makeApp, setupProject, sleep, type Session, type TestApp } from './helpers';

/**
 * 对齐 DSH Projects 的三件事：
 * 1. 持续目标的状态（推进中 / 暂停 / 受阻）、PATCH P/agents/:sid/goal、/goal pause|resume|clear
 * 2. 课题默认模型：协调者 / 新线程默认，modelPinned 的固定与回到默认
 * 3. 对线程禁言协调者：message_thread 拦截、信封与列表标记、解除时补通知
 */
let t: TestApp;
let project: Project;
let owner: Session;
let member: Session;
let advisor: Session;
let guest: Session;
let outsider: Session;
let coordinatorId: string;
let thread: Thread;
let threadSessionId: string;

beforeAll(async () => {
  t = await makeApp({
    LLM_API_KEY: 'sk-test',
    LLM_BASE_URL: 'https://api.deepseek.com',
    LLM_PROVIDERS: JSON.stringify([
      {
        id: 'lab',
        name: '实验室网关',
        baseUrl: 'http://127.0.0.1:9/v1',
        apiKey: 'x',
        models: ['qwen-test'],
      },
    ]),
  });
  const s = await setupProject(t.app, ['member', 'advisor', 'guest']);
  project = s.project;
  owner = s.owner;
  [member, advisor, guest] = s.others as [Session, Session, Session];
  const { signup } = await import('./helpers');
  outsider = await signup(t.app, '路人');
  const agents = (await owner.req('GET', `/projects/${project.id}/agents`)).json<AgentSession[]>();
  coordinatorId = agents.find((a) => a.role === 'coordinator')!.id;
  thread = await newThread('训练对比实验');
  threadSessionId = thread.agentSessionId!;
}, 60_000);

afterAll(async () => {
  await t?.close();
});

const ownerRef = () => ({ kind: 'user' as const, id: owner.user.id, name: owner.user.name });

async function newThread(title: string): Promise<Thread> {
  const root = await createMessage(t.app.ctx, {
    projectId: project.id,
    threadId: null,
    author: ownerRef(),
    body: `请帮我${title}`,
  });
  const res = await createProjectThread(t.app.ctx, {
    projectId: project.id,
    rootMessageId: root.id,
    title,
    workingForUserId: owner.user.id,
    actor: ownerRef(),
  });
  return res.thread;
}

async function sessionRow(id: string) {
  const [row] = await t.db.db.select().from(agentSessions).where(eq(agentSessions.id, id));
  return row!;
}

async function threadRow(id: string) {
  const [row] = await t.db.db.select().from(threads).where(eq(threads.id, id));
  return row!;
}

async function pendingNotes(sessionId: string, reason: string) {
  return t.db.db
    .select()
    .from(agentWakeups)
    .where(
      and(
        eq(agentWakeups.sessionId, sessionId),
        eq(agentWakeups.reason, reason),
        isNull(agentWakeups.consumedAt),
      ),
    );
}

const goalUrl = (sid: string) => `/projects/${project.id}/agents/${sid}/goal`;

describe('持续目标', () => {
  it('设定 → 暂停 → 恢复 → 受阻 → 清除，状态一路正确', async () => {
    const set = await member.req('PATCH', goalUrl(coordinatorId), { text: '完成三组消融实验' });
    expect(set.statusCode).toBe(200);
    const s1 = set.json<AgentSession>();
    expect(s1.goal).toBe('完成三组消融实验');
    expect(s1.goalState).toMatchObject({
      text: '完成三组消融实验',
      status: 'active',
      note: null,
      setBy: { kind: 'user', id: member.user.id },
    });
    expect(s1.goalState?.setAt).toBeTruthy();

    const paused = await member.req('PATCH', goalUrl(coordinatorId), { status: 'paused' });
    expect(paused.json<AgentSession>().goalState?.status).toBe('paused');
    const resumed = await member.req('PATCH', goalUrl(coordinatorId), { status: 'active' });
    expect(resumed.json<AgentSession>().goalState?.status).toBe('active');
    const blocked = await member.req('PATCH', goalUrl(coordinatorId), {
      status: 'blocked',
      note: '缺数据集授权',
    });
    expect(blocked.json<AgentSession>().goalState).toMatchObject({
      status: 'blocked',
      note: '缺数据集授权',
    });
    // 改写目标：回到推进中，说明清掉
    const rewritten = await member.req('PATCH', goalUrl(coordinatorId), { text: '先跑两组' });
    expect(rewritten.json<AgentSession>().goalState).toMatchObject({
      text: '先跑两组',
      status: 'active',
      note: null,
    });
    const cleared = await member.req('PATCH', goalUrl(coordinatorId), { clear: true });
    expect(cleared.json<AgentSession>().goal).toBeNull();
    expect(cleared.json<AgentSession>().goalState).toBeNull();
  });

  it('成员改目标后，agent 下次醒来会读到说明（不单独唤醒）', async () => {
    await t.db.db.delete(agentWakeups).where(eq(agentWakeups.sessionId, coordinatorId));
    await member.req('PATCH', goalUrl(coordinatorId), { text: '写完方法部分' });
    await member.req('PATCH', goalUrl(coordinatorId), { status: 'paused' });
    const notes = await pendingNotes(coordinatorId, 'goal-changed');
    expect(notes).toHaveLength(2);
    expect(notes.every((n) => n.wakes === false)).toBe(true);
    const texts = notes.map((n) => (n.item as { text: string }).text);
    expect(texts[0]).toContain('写完方法部分');
    expect(texts[1]).toContain('暂停');
  });

  it('暂停 / 受阻的目标不自动续跑；推进中最多续 3 轮', async () => {
    await member.req('PATCH', goalUrl(coordinatorId), { text: '整理实验表格' });
    await member.req('PATCH', goalUrl(coordinatorId), { status: 'paused' });
    expect(await goalContinuation(t.app.ctx, coordinatorId, 'turn_a')).toBeNull();
    await member.req('PATCH', goalUrl(coordinatorId), { status: 'blocked', note: '等导师' });
    expect(await goalContinuation(t.app.ctx, coordinatorId, 'turn_b')).toBeNull();
    await member.req('PATCH', goalUrl(coordinatorId), { status: 'active' });
    const runs = [];
    for (let i = 0; i < 4; i++)
      runs.push(await goalContinuation(t.app.ctx, coordinatorId, `t${i}`));
    expect(runs.slice(0, 3).every((r) => r?.includes('整理实验表格'))).toBe(true);
    expect(runs[3]).toBeNull();
  });

  it('system prompt 的 <goal> 带状态与受阻原因', async () => {
    await member.req('PATCH', goalUrl(coordinatorId), { status: 'blocked', note: '等导师确认' });
    const h = await prepareHarness(t.app.ctx, await sessionRow(coordinatorId), null);
    const goal = h.sections.find((x) => x.startsWith('<goal>'))!;
    expect(goal).toContain('状态：受阻');
    expect(goal).toContain('等导师确认');
  });

  it('update_goal(blocked) 记下原因并标为受阻；complete 清除目标', async () => {
    await member.req('PATCH', goalUrl(coordinatorId), { text: '复现基线' });
    const h = await prepareHarness(t.app.ctx, await sessionRow(coordinatorId), null);
    const tool = h.tools.find((x) => x.name === 'update_goal')!;
    const tc = await toolCtx(coordinatorId, null);
    await tool.run(tc, tool.schema.parse({ status: 'blocked', summary: '缺 GPU 配额' }));
    let row = await sessionRow(coordinatorId);
    expect([row.goal, row.goalStatus, row.goalNote]).toEqual([
      '复现基线',
      'blocked',
      '缺 GPU 配额',
    ]);
    await tool.run(tc, tool.schema.parse({ status: 'complete', summary: '已复现' }));
    row = await sessionRow(coordinatorId);
    expect(row.goal).toBeNull();
  });

  it('/goal pause|resume|clear 走 commands/run', async () => {
    const run = (args: string) =>
      member.req('POST', `/projects/${project.id}/commands/run`, {
        threadId: null,
        name: 'goal',
        args,
      });
    expect((await run('pause')).json<CommandRunResult>()).toMatchObject({ ok: false });
    await member.req('PATCH', goalUrl(coordinatorId), { text: '投稿前自查' });
    expect((await run('pause')).json<CommandRunResult>().ok).toBe(true);
    expect((await sessionRow(coordinatorId)).goalStatus).toBe('paused');
    expect((await run('pause')).json<CommandRunResult>().ok).toBe(false);
    expect((await run('resume')).json<CommandRunResult>().ok).toBe(true);
    expect((await sessionRow(coordinatorId)).goalStatus).toBe('active');
    expect((await run('clear')).json<CommandRunResult>().ok).toBe(true);
    expect((await sessionRow(coordinatorId)).goal).toBeNull();
  });

  it('权限与校验：401 / 403 / 404 / 409 / 422', async () => {
    const anon = await t.app.inject({
      method: 'PATCH',
      url: `/api/v1${goalUrl(coordinatorId)}`,
      payload: { text: 'x' },
    });
    expect(anon.statusCode).toBe(401);
    expect((await guest.req('PATCH', goalUrl(coordinatorId), { text: 'x' })).statusCode).toBe(403);
    expect((await outsider.req('PATCH', goalUrl(coordinatorId), { text: 'x' })).statusCode).toBe(
      404,
    );
    expect(
      (await member.req('PATCH', `/projects/${project.id}/agents/agt_nope/goal`, { text: 'x' }))
        .statusCode,
    ).toBe(404);
    expect((await member.req('PATCH', goalUrl(coordinatorId), {})).statusCode).toBe(422);
    expect(
      (await member.req('PATCH', goalUrl(coordinatorId), { status: 'paused' })).statusCode,
    ).toBe(409);
  });
});

async function toolCtx(sessionId: string, threadId: string | null): Promise<ToolContext> {
  const [p] = await t.db.db.select().from(projects).where(eq(projects.id, project.id));
  return {
    ctx: t.app.ctx,
    session: await sessionRow(sessionId),
    project: p!,
    thread: threadId ? await threadRow(threadId) : null,
    turnId: `turn_${Math.random()}`,
    actor: { kind: 'agent', id: sessionId, name: '研协' },
    requesterUserId: owner.user.id,
    visible: new Set(),
    setActivity: async () => {},
  };
}

const settingsUrl = () => `/projects/${project.id}/agent-settings`;

describe('课题默认模型', () => {
  it('只有负责人 / 导师能改；成员只读；未知模型 422', async () => {
    expect((await member.req('GET', settingsUrl())).statusCode).toBe(200);
    expect(
      (await member.req('PATCH', settingsUrl(), { threadModel: 'lab/qwen-test' })).statusCode,
    ).toBe(403);
    expect((await owner.req('PATCH', settingsUrl(), { threadModel: 'nope/x' })).statusCode).toBe(
      422,
    );
    expect((await owner.req('PATCH', settingsUrl(), { threadEffort: 'extreme' })).statusCode).toBe(
      422,
    );
    expect((await outsider.req('GET', settingsUrl())).statusCode).toBe(404);
  });

  it('新线程用线程默认；协调者用协调者默认；改默认后未固定的会话跟着变', async () => {
    const res = await advisor.req('PATCH', settingsUrl(), {
      threadModel: 'lab/qwen-test',
      coordinatorModel: 'deepseek/deepseek-v4-pro',
      coordinatorEffort: 'max',
    });
    expect(res.statusCode).toBe(200);
    expect(res.json()).toEqual({
      threadModel: 'lab/qwen-test',
      coordinatorModel: 'deepseek/deepseek-v4-pro',
      coordinatorEffort: 'max',
    });
    const p = (await member.req('GET', `/projects/${project.id}`)).json<Project>();
    expect(p.agentSettings?.coordinatorModel).toBe('deepseek/deepseek-v4-pro');

    const fresh = await newThread('读三篇论文');
    const s = await sessionRow(fresh.agentSessionId!);
    expect([s.model, s.modelPinned]).toEqual(['lab/qwen-test', false]);
    // 已有的未固定线程与协调者跟着变
    expect((await sessionRow(threadSessionId)).model).toBe('lab/qwen-test');
    const coord = await sessionRow(coordinatorId);
    expect([coord.model, coord.effort]).toEqual(['deepseek/deepseek-v4-pro', 'max']);
    const h = await prepareHarness(t.app.ctx, coord, null);
    expect(h.route).toMatchObject({ modelId: 'deepseek/deepseek-v4-pro', effort: 'max' });
  });

  it('在输入框选了模型就固定；默认再改不影响它；model:null 回到默认', async () => {
    const url = `/projects/${project.id}/agents/${threadSessionId}/settings`;
    const pinned = await member.req('PATCH', url, { model: 'deepseek/deepseek-flash' });
    expect(pinned.json<AgentSession>()).toMatchObject({
      model: 'deepseek/deepseek-flash',
      modelPinned: true,
    });
    await owner.req('PATCH', settingsUrl(), { threadModel: 'deepseek/deepseek-v4-pro' });
    expect((await sessionRow(threadSessionId)).model).toBe('deepseek/deepseek-flash');
    const h1 = await prepareHarness(t.app.ctx, await sessionRow(threadSessionId), null);
    expect(h1.route.modelId).toBe('deepseek/deepseek-flash');

    const back = await member.req('PATCH', url, { model: null });
    expect(back.json<AgentSession>()).toMatchObject({
      model: 'deepseek/deepseek-v4-pro',
      modelPinned: false,
    });
    await owner.req('PATCH', settingsUrl(), { threadModel: 'lab/qwen-test' });
    expect((await sessionRow(threadSessionId)).model).toBe('lab/qwen-test');
    // 清掉课题默认：回到部署默认
    await owner.req('PATCH', settingsUrl(), { threadModel: null });
    expect((await sessionRow(threadSessionId)).model).toBe('deepseek/deepseek-flash');
    const settings = (await owner.req('GET', settingsUrl())).json();
    expect(settings).not.toHaveProperty('threadModel');
  });

  it('个人会话不受课题默认影响', async () => {
    const created = await member.req('POST', `/projects/${project.id}/threads`, { body: '你好' });
    const personal = created.json<Thread>();
    const agents = (await member.req('GET', `/projects/${project.id}/agents`)).json<
      AgentSession[]
    >();
    const sid = agents.find((a) => a.threadId === personal.id)!.id;
    await owner.req('PATCH', settingsUrl(), { threadModel: 'lab/qwen-test' });
    const row = await sessionRow(sid);
    expect(row.model).not.toBe('lab/qwen-test');
    const h = await prepareHarness(t.app.ctx, row, await threadRow(personal.id));
    expect(h.route.modelId).not.toBe('lab/qwen-test');
  });
});

describe('对线程禁言协调者', () => {
  const muteUrl = (id: string) => `/projects/${project.id}/threads/${id}/coordinator-mute`;

  it('禁言后 message_thread 被拦下；引用成员禁言后的新消息才放行', async () => {
    const before = await member.req(
      'POST',
      `/projects/${project.id}/threads/${thread.id}/messages`,
      {
        body: '禁言前说的话',
      },
    );
    const beforeId = before.json<{ id: string }>().id;
    await sleep(5);
    const res = await member.req('PATCH', muteUrl(thread.id), { muted: true });
    expect(res.statusCode).toBe(200);
    expect(res.json<Thread>().coordinatorMutedAt).toBeTruthy();
    expect(res.json<Thread>().coordinatorMutedBy?.id).toBe(member.user.id);

    const tool = messagingTools.find((x) => x.name === 'message_thread')!;
    const tc = await toolCtx(coordinatorId, null);
    const blocked = (await tool.run(
      tc,
      tool.schema.parse({ thread_id: thread.id, note: '进度如何？' }),
    )) as Record<string, unknown>;
    expect(blocked).toEqual({
      ok: false,
      delivered: false,
      coordinator_muted: true,
      error: MUTED_THREAD_ERROR,
    });
    const old = (await tool.run(
      tc,
      tool.schema.parse({ thread_id: thread.id, note: '转话', context_message_ids: [beforeId] }),
    )) as Record<string, unknown>;
    expect(old.delivered).toBe(false);

    await sleep(5);
    const ask = await createMessage(t.app.ctx, {
      projectId: project.id,
      threadId: null,
      author: { kind: 'user', id: member.user.id, name: member.user.name },
      body: '帮我告诉训练线程换学习率',
    });
    const ok = (await tool.run(
      tc,
      tool.schema.parse({
        thread_id: thread.id,
        note: '成员要换学习率',
        context_message_ids: [ask.id],
      }),
    )) as Record<string, unknown>;
    expect(ok.delivered).toBe(true);
  });

  it('list_threads 与线程 agent 的 system prompt 标出禁言', async () => {
    const list = projectTools.find((x) => x.name === 'list_threads')!;
    const tc = await toolCtx(coordinatorId, null);
    const out = (await list.run(tc, list.schema.parse({}))) as {
      threads: { id: string; coordinator_muted?: boolean }[];
    };
    expect(out.threads.find((x) => x.id === thread.id)?.coordinator_muted).toBe(true);
    const [p] = await t.db.db.select().from(projects).where(eq(projects.id, project.id));
    const prompt = await buildSystemPrompt(t.app.ctx, {
      session: await sessionRow(threadSessionId),
      project: p!,
      thread: await threadRow(thread.id),
      toolNames: [],
      requesterUserId: null,
    });
    expect(prompt).toContain('成员禁言了协调者，不用等它');
  });

  it('/mute 重复执行提示已禁言；/unmute 给协调者补一次通知', async () => {
    const run = (name: string, threadId: string | null = thread.id) =>
      member.req('POST', `/projects/${project.id}/commands/run`, { threadId, name, args: '' });
    expect((await run('mute')).json<CommandRunResult>()).toMatchObject({ ok: false });
    expect((await run('mute', null)).json<CommandRunResult>()).toMatchObject({ ok: false });
    await t.db.db.delete(agentWakeups).where(eq(agentWakeups.sessionId, coordinatorId));
    const un = (await run('unmute')).json<CommandRunResult>();
    expect(un.ok).toBe(true);
    expect((await threadRow(thread.id)).coordinatorMutedAt).toBeNull();
    const notes = await pendingNotes(coordinatorId, 'coordinator-mute');
    expect(notes).toHaveLength(1);
    expect(notes[0]!.wakes).toBe(true);
    expect((notes[0]!.item as { text: string }).text).toContain('解除');
    expect((await run('unmute')).json<CommandRunResult>()).toMatchObject({ ok: false });
  });

  it('权限：访客 403、外人 404、个人会话 400', async () => {
    expect((await guest.req('PATCH', muteUrl(thread.id), { muted: true })).statusCode).toBe(403);
    expect((await outsider.req('PATCH', muteUrl(thread.id), { muted: true })).statusCode).toBe(404);
    expect((await member.req('PATCH', muteUrl(thread.id), { muted: 'yes' })).statusCode).toBe(422);
    const created = await member.req('POST', `/projects/${project.id}/threads`, { body: '私事' });
    const personal = created.json<Thread>();
    expect((await member.req('PATCH', muteUrl(personal.id), { muted: true })).statusCode).toBe(400);
  });
});
