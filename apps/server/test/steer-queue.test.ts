import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { and, eq, sql } from 'drizzle-orm';
import type { BtwResult, Message, Project } from '@srh/shared';
import { agentSessions, agentSteps, agentWakeups } from '../src/db/schema';
import { startAgentRuntime } from '../src/agents/runtime';
import type { ChatModel, ChatRequest, ChatResult, ChatToolCall } from '../src/agents/llm/complete';
import { makeApp, setupProject, sleep, type Session, type TestApp } from './helpers';

/**
 * 忙时送达（对标 DSH steer / queue）与 /btw 旁支提问：
 * - 插话（默认）：agent 这一轮还在跑时发的消息，在它下一次调用模型前并进这一轮；
 * - 排队：等这一轮结束、下一轮再处理；排队中可以改成插话或撤回；
 * - /btw：拿当前上下文问一句，只读、不调工具、不写对话历史、不打断正在跑的一轮。
 */
let t: TestApp;

beforeAll(async () => {
  t = await makeApp();
}, 60_000);

afterAll(async () => {
  await t?.close();
});

let seq = 0;
const call = (name: string, args: unknown): ChatToolCall => ({
  id: `call_${++seq}`,
  name,
  arguments: JSON.stringify(args),
});
const result = (toolCalls: ChatToolCall[], content = ''): ChatResult => ({
  content,
  reasoning: '',
  toolCalls,
  usage: { input: 1, output: 1, cached: 0 },
  model: 'fake',
});
const text = (req: ChatRequest) => req.messages.map((m) => m.content ?? '').join('\n');

/**
 * 脚本化模型：hold() 之后的下一轮第一步会卡住（agent 正在工作），release() 放行；
 * 之后每一步都用 no_reply_needed 结束。没有工具的调用就是 /btw。
 */
function scriptedModel() {
  const turns: ChatRequest[] = [];
  const side: ChatRequest[] = [];
  let gate: { wait: Promise<void>; release: () => void; entered: () => void } | null = null;
  let entered: Promise<void> = Promise.resolve();
  const model: ChatModel = {
    name: 'fake',
    async chat(req) {
      if (!req.tools?.length) {
        side.push(req);
        return result([], '旁支回答：正在读第 3 篇论文');
      }
      // turn 会在同一个数组上继续追加：存一份快照
      turns.push({ ...req, messages: [...req.messages] });
      const g = gate;
      if (g) {
        gate = null;
        g.entered();
        await g.wait;
        return result([call('post_message', { body: '收到，开始做' })]);
      }
      return result([call('no_reply_needed', { reason: 'nothing_to_add' })]);
    },
  };
  return {
    model,
    turns,
    side,
    hold() {
      let release!: () => void;
      let onEnter!: () => void;
      const wait = new Promise<void>((r) => (release = r));
      entered = new Promise<void>((r) => (onEnter = r));
      gate = { wait, release, entered: onEnter };
      return { release, entered: () => entered };
    },
  };
}

async function freshProject() {
  const s = await setupProject(t.app, ['member', 'guest']);
  const [coord] = await t.db.db
    .select()
    .from(agentSessions)
    .where(and(eq(agentSessions.projectId, s.project.id), eq(agentSessions.role, 'coordinator')));
  return { ...s, coord: coord! };
}

/** 路由器把这条消息的唤醒写进去之后再继续（路由是异步的） */
async function wakeOf(messageId: string) {
  for (let i = 0; i < 200; i++) {
    const [row] = await t.db.db
      .select()
      .from(agentWakeups)
      .where(sql`${agentWakeups.item}->>'messageId' = ${messageId}`);
    if (row) return row;
    await sleep(10);
  }
  throw new Error(`没有等到 ${messageId} 的唤醒`);
}

async function settle(runtime: { idle: () => Promise<void> }) {
  for (let k = 0; k < 4; k++) await runtime.idle();
}

function post(owner: Session, project: Project, body: string, extra: object = {}) {
  return owner.req('POST', `/projects/${project.id}/timeline`, { body, ...extra });
}

describe('忙时插话 / 排队', () => {
  it('默认插话：这一轮还在跑时发的消息，下一步就并进来，不另起一轮', async () => {
    const { project, owner } = await freshProject();
    const m = scriptedModel();
    const runtime = startAgentRuntime(t.app.ctx, { model: m.model, tickMs: 60_000 })!;
    try {
      const g = m.hold();
      await post(owner, project, '先读一下 STEER-FIRST');
      await g.entered();
      const second = (await post(owner, project, '顺便看 STEER-SECOND')).json<Message>();
      expect(second.meta.queued).toBeUndefined();
      await wakeOf(second.id);
      g.release();
      await settle(runtime);

      expect(m.turns).toHaveLength(2);
      expect(text(m.turns[0]!)).toContain('STEER-FIRST');
      expect(text(m.turns[0]!)).not.toContain('STEER-SECOND');
      // 第二步（同一轮）就看到了插话
      expect(text(m.turns[1]!)).toContain('STEER-SECOND');
      const wakes = await t.db.db
        .select({ turnId: agentSteps.turnId })
        .from(agentSteps)
        .where(and(eq(agentSteps.name, 'wake'), sql`${agentSteps.content} like '%STEER-%'`));
      expect(new Set(wakes.map((w) => w.turnId)).size).toBe(1);
    } finally {
      await runtime.stop();
    }
  }, 60_000);

  it('排队：这一轮里不插进来，结束后下一轮处理，排队标记随之摘掉', async () => {
    const { project, owner } = await freshProject();
    const m = scriptedModel();
    const runtime = startAgentRuntime(t.app.ctx, { model: m.model, tickMs: 60_000 })!;
    try {
      const g = m.hold();
      await post(owner, project, '先读一下 QUEUE-FIRST');
      await g.entered();
      const queued = (
        await post(owner, project, '做完再看 QUEUE-SECOND', { delivery: 'queue' })
      ).json<Message>();
      expect(queued.meta.queued).toBe(true);
      const wake = await wakeOf(queued.id);
      expect((wake.item as { deferred?: boolean }).deferred).toBe(true);
      g.release();
      await settle(runtime);

      expect(m.turns).toHaveLength(3);
      expect(text(m.turns[1]!)).not.toContain('QUEUE-SECOND');
      // 下一轮的唤醒就是它
      expect(text(m.turns[2]!)).toContain('QUEUE-SECOND');
      const after = (
        await owner.req('GET', `/projects/${project.id}/messages/${queued.id}`)
      ).json<Message>();
      expect(after.meta.queued).toBeUndefined();
      // 已经处理了：不能再改 / 撤回
      const late = await owner.req(
        'POST',
        `/projects/${project.id}/messages/${queued.id}/withdraw`,
      );
      expect(late.statusCode).toBe(409);
    } finally {
      await runtime.stop();
    }
  }, 60_000);

  it('排队中改成插话：这一轮的下一步就看到；别人不能改', async () => {
    const { project, owner, others } = await freshProject();
    const m = scriptedModel();
    const runtime = startAgentRuntime(t.app.ctx, { model: m.model, tickMs: 60_000 })!;
    try {
      const g = m.hold();
      await post(owner, project, '先读一下 CONVERT-FIRST');
      await g.entered();
      const queued = (
        await post(owner, project, '其实现在就看 CONVERT-SECOND', { delivery: 'queue' })
      ).json<Message>();
      await wakeOf(queued.id);
      const byOther = await others[0]!.req(
        'POST',
        `/projects/${project.id}/messages/${queued.id}/steer`,
      );
      expect(byOther.statusCode).toBe(403);
      const res = await owner.req('POST', `/projects/${project.id}/messages/${queued.id}/steer`);
      expect(res.statusCode).toBe(200);
      expect(res.json<Message>().meta.queued).toBeUndefined();
      g.release();
      await settle(runtime);

      expect(m.turns).toHaveLength(2);
      expect(text(m.turns[1]!)).toContain('CONVERT-SECOND');
    } finally {
      await runtime.stop();
    }
  }, 60_000);

  it('撤回排队中的消息：agent 永远看不到，消息删掉', async () => {
    const { project, owner } = await freshProject();
    const m = scriptedModel();
    const runtime = startAgentRuntime(t.app.ctx, { model: m.model, tickMs: 60_000 })!;
    try {
      const g = m.hold();
      await post(owner, project, '先读一下 WITHDRAW-FIRST');
      await g.entered();
      const queued = (
        await post(owner, project, '算了 WITHDRAW-SECOND', { delivery: 'queue' })
      ).json<Message>();
      await wakeOf(queued.id);
      const res = await owner.req('POST', `/projects/${project.id}/messages/${queued.id}/withdraw`);
      expect(res.statusCode).toBe(204);
      g.release();
      await settle(runtime);

      expect(m.turns).toHaveLength(2);
      expect(m.turns.some((r) => text(r).includes('WITHDRAW-SECOND'))).toBe(false);
      const gone = await owner.req('GET', `/projects/${project.id}/messages/${queued.id}`);
      expect(gone.statusCode).toBe(404);
    } finally {
      await runtime.stop();
    }
  }, 60_000);

  it('普通（插话）消息不能撤回或改；团队讨论选了排队也不排', async () => {
    const { project, owner } = await freshProject();
    const plain = (await post(owner, project, '普通消息')).json<Message>();
    const r1 = await owner.req('POST', `/projects/${project.id}/messages/${plain.id}/withdraw`);
    expect(r1.statusCode).toBe(409);
    const r2 = await owner.req('POST', `/projects/${project.id}/messages/${plain.id}/steer`);
    expect(r2.statusCode).toBe(409);
    const side = (
      await post(owner, project, '组内闲聊', { agentVisible: false, delivery: 'queue' })
    ).json<Message>();
    expect(side.meta.queued).toBeUndefined();
  });

  it('停止时排队的消息一起作废，排队标记摘掉', async () => {
    const { project, owner, coord } = await freshProject();
    const m = scriptedModel();
    const runtime = startAgentRuntime(t.app.ctx, { model: m.model, tickMs: 60_000 })!;
    try {
      const g = m.hold();
      await post(owner, project, '先读一下 STOP-FIRST');
      await g.entered();
      const queued = (
        await post(owner, project, '然后 STOP-SECOND', { delivery: 'queue' })
      ).json<Message>();
      await wakeOf(queued.id);
      const stop = await owner.req('POST', `/projects/${project.id}/agents/${coord.id}/stop`);
      expect(stop.statusCode).toBe(200);
      g.release();
      await settle(runtime);
      expect(m.turns.some((r) => text(r).includes('STOP-SECOND'))).toBe(false);
      const after = (
        await owner.req('GET', `/projects/${project.id}/messages/${queued.id}`)
      ).json<Message>();
      expect(after.meta.queued).toBeUndefined();
    } finally {
      await runtime.stop();
    }
  }, 60_000);
});

describe('/btw 旁支提问', () => {
  it('忙时：只读回答，不调工具、不写对话历史、不打断这一轮', async () => {
    const { project, owner, coord } = await freshProject();
    const m = scriptedModel();
    const runtime = startAgentRuntime(t.app.ctx, { model: m.model, tickMs: 60_000 })!;
    try {
      const g = m.hold();
      await post(owner, project, '帮我读 BTW-TASK 这批论文');
      await g.entered();
      const steps = async () =>
        (await t.db.db.select().from(agentSteps).where(eq(agentSteps.sessionId, coord.id))).length;
      const before = await steps();
      const res = await owner.req('POST', `/projects/${project.id}/btw`, {
        threadId: null,
        question: '你现在读到哪了？',
      });
      expect(res.statusCode).toBe(200);
      const body = res.json<BtwResult>();
      expect(body).toMatchObject({ question: '你现在读到哪了？', model: 'fake' });
      expect(body.answer).toContain('第 3 篇');
      expect(await steps()).toBe(before);
      const [s] = await t.db.db.select().from(agentSessions).where(eq(agentSessions.id, coord.id));
      expect(s!.status).toBe('running');

      const req = m.side[0]!;
      expect(req.tools ?? []).toHaveLength(0);
      expect(req.messages[0]!.content).toContain('side-question-mode');
      // 带着当前上下文：正在做的任务就在里面
      expect(text(req)).toContain('BTW-TASK');
      expect(text(req)).toContain('你现在读到哪了？');
      expect(req.billing).toMatchObject({ note: 'agent-btw', sessionId: coord.id });

      g.release();
      await settle(runtime);
      // 主对话里没有这次提问
      expect(m.turns.some((r) => text(r).includes('你现在读到哪了'))).toBe(false);
      expect(m.turns).toHaveLength(2);
    } finally {
      await runtime.stop();
    }
  }, 60_000);

  it('空闲时也能问；访客不能问；模型服务没启动时如实报错', async () => {
    const { project, owner, others } = await freshProject();
    const guest = others[1]!;
    const noRuntime = await owner.req('POST', `/projects/${project.id}/btw`, {
      threadId: null,
      question: '现在是什么进度？',
    });
    expect(noRuntime.statusCode).toBe(503);
    const m = scriptedModel();
    const runtime = startAgentRuntime(t.app.ctx, { model: m.model, tickMs: 60_000 })!;
    try {
      const ok = await owner.req('POST', `/projects/${project.id}/btw`, {
        threadId: null,
        question: '现在是什么进度？',
      });
      expect(ok.statusCode).toBe(200);
      expect(m.turns).toHaveLength(0);
      const denied = await guest.req('POST', `/projects/${project.id}/btw`, {
        threadId: null,
        question: '我能问吗',
      });
      expect(denied.statusCode).toBe(403);
      const empty = await owner.req('POST', `/projects/${project.id}/btw`, {
        threadId: null,
        question: '   ',
      });
      expect(empty.statusCode).toBe(422);
    } finally {
      await runtime.stop();
    }
  }, 60_000);
});
