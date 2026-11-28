import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { asc, eq } from 'drizzle-orm';
import { newId, type Message, type Project, type Thread } from '@srh/shared';
import { agentSessions, agentSteps } from '../src/db/schema';
import { createProjectThread } from '../src/modules/threads/service';
import { makeApp, setupProject, type Session, type TestApp } from './helpers';

/** 分支出新线程：带着已完成的轮次、摘要和模型，原线程不动；没交代任务时新线程先停着 */
let t: TestApp;
let project: Project;
let owner: Session;
let guest: Session;
const P = () => `/projects/${project.id}`;

beforeAll(async () => {
  t = await makeApp();
  const s = await setupProject(t.app, ['guest']);
  project = s.project;
  owner = s.owner;
  [guest] = s.others as [Session];
}, 60_000);

afterAll(async () => {
  await t?.close();
});

async function seededThread() {
  const root = (await owner.req('POST', `${P()}/timeline`, { body: '帮我做基线' })).json<Message>();
  const res = await createProjectThread(t.app.ctx, {
    projectId: project.id,
    rootMessageId: root.id,
    title: '跑基线',
    workingForUserId: owner.user.id,
    actor: { kind: 'agent', id: 'agt_coord', name: '研协' },
  });
  const step = (turnId: string, index: number, content: string) => ({
    id: newId('agentStep'),
    sessionId: res.sessionId,
    turnId,
    index,
    kind: 'note' as const,
    name: 'wake',
    content,
    data: {},
  });
  await t.db.db.insert(agentSteps).values([step('t1', 0, '第一轮'), step('t2', 0, '第二轮')]);
  await t.db.db
    .update(agentSessions)
    .set({
      model: 'deepseek/x',
      effort: 'low',
      modelPinned: true,
      contextSummary: '旧摘要',
      status: 'running',
    })
    .where(eq(agentSessions.id, res.sessionId));
  return res;
}

describe('分支出新线程', () => {
  it('运行中只带已完成的轮次；摘要和模型跟过去；原线程不变；有交代时唤醒', async () => {
    const src = await seededThread();
    expect((await guest.req('POST', `${P()}/threads/${src.thread.id}/fork`, {})).statusCode).toBe(
      403,
    );
    const r = await owner.req('POST', `${P()}/threads/${src.thread.id}/fork`, {
      note: '换成 Transformer 再跑一次',
    });
    expect(r.statusCode).toBe(201);
    const fork = r.json<Thread>();
    expect(fork.title).toBe('跑基线（分支）');
    expect(fork.id).not.toBe(src.thread.id);

    const [s] = await t.db.db
      .select()
      .from(agentSessions)
      .where(eq(agentSessions.threadId, fork.id));
    expect(s).toMatchObject({
      model: 'deepseek/x',
      effort: 'low',
      modelPinned: true,
      contextSummary: '旧摘要',
    });
    const steps = await t.db.db
      .select()
      .from(agentSteps)
      .where(eq(agentSteps.sessionId, s!.id))
      .orderBy(asc(agentSteps.turnId));
    expect(steps.map((x) => x.content)).toEqual(['第一轮']);
    const orig = await t.db.db
      .select()
      .from(agentSteps)
      .where(eq(agentSteps.sessionId, src.sessionId));
    expect(orig).toHaveLength(2);

    const msgs = (await owner.req('GET', `${P()}/threads/${fork.id}/messages`)).json<
      { items: Message[] } | Message[]
    >();
    const items = Array.isArray(msgs) ? msgs : msgs.items;
    expect(items.some((m) => m.body === '换成 Transformer 再跑一次')).toBe(true);
  });

  it('没交代任务时新线程先停着；可以自己起名', async () => {
    const src = await seededThread();
    await t.db.db
      .update(agentSessions)
      .set({ status: 'idle' })
      .where(eq(agentSessions.id, src.sessionId));
    const fork = (
      await owner.req('POST', `${P()}/threads/${src.thread.id}/fork`, { title: '换模型试试' })
    ).json<Thread>();
    expect(fork.title).toBe('换模型试试');
    const [s] = await t.db.db
      .select()
      .from(agentSessions)
      .where(eq(agentSessions.threadId, fork.id));
    expect(s!.status).toBe('idle');
    const steps = await t.db.db.select().from(agentSteps).where(eq(agentSteps.sessionId, s!.id));
    expect(steps).toHaveLength(2);
  });
});
