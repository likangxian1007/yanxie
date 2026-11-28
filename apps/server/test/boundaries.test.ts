import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { and, eq } from 'drizzle-orm';
import type { Boundary, Message, Project } from '@srh/shared';
import { agentSessions, projects, threads } from '../src/db/schema';
import { startAgentRuntime } from '../src/agents/runtime';
import { buildSystemPrompt } from '../src/agents/runtime/context';
import type { ChatMessage, ChatModel, ChatResult, ChatToolCall } from '../src/agents/llm/complete';
import { toolsFor } from '../src/agents/tools/index';
import { boundaryTools } from '../src/agents/tools/boundaries';
import { ToolError, type ToolContext } from '../src/agents/tools/types';
import { boundaryContext, brokenBy, normalizeRule } from '../src/modules/projects/boundaries';
import { createProjectThread } from '../src/modules/threads/service';
import { makeApp, setupProject, type Session, type TestApp } from './helpers';

/**
 * 常驻规则（对标 DSH boundaries）：成员 API、record_boundary、写进系统提示、拦截工具调用。
 */
let t: TestApp;
let project: Project;
let owner: Session;
let member: Session;
let guest: Session;

const P = () => `/projects/${project.id}`;

const rule = (over: Partial<Boundary> = {}): Boundary => ({
  id: 'bnd_x',
  text: '禁止发送 123',
  block: ['123'],
  threadId: null,
  via: 'member',
  userId: 'u1',
  messageId: null,
  at: '2026-11-24T10:00:00.000Z',
  ...over,
});

async function projectRow() {
  const [row] = await t.db.db.select().from(projects).where(eq(projects.id, project.id));
  return row!;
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

async function threadCtx(threadId: string, sessionId: string): Promise<ToolContext> {
  const [threadRow] = await t.db.db.select().from(threads).where(eq(threads.id, threadId));
  const [session] = await t.db.db
    .select()
    .from(agentSessions)
    .where(eq(agentSessions.id, sessionId));
  return {
    ctx: t.app.ctx,
    session: session!,
    project: await projectRow(),
    thread: threadRow!,
    turnId: 'turn_test',
    actor: { kind: 'agent', id: sessionId, name: '研协' },
    requesterUserId: owner.user.id,
    visible: new Set(),
    setActivity: async () => {},
  };
}

async function record(tc: ToolContext, args: Record<string, unknown>) {
  const def = boundaryTools[0]!;
  return def.run(tc, def.schema.parse(args)) as Promise<Record<string, any>>; // eslint-disable-line @typescript-eslint/no-explicit-any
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

describe('规则本身', () => {
  it('校验：去空白、去重，空规则和超长拦截词报错', () => {
    expect(normalizeRule({ text: '  别碰正式方案 ', block: [' A ', 'A', ''] })).toEqual({
      text: '别碰正式方案',
      block: ['A'],
    });
    expect(() => normalizeRule({ text: '  ' })).toThrow('规则内容不能为空');
    expect(() => normalizeRule({ text: 'x', block: ['y'.repeat(201)] })).toThrow('拦截词');
  });

  it('拦截：不区分大小写，看值也看键，拆在两个字段里也能发现；记规则的工具本身不拦', () => {
    const rules = [rule({ block: ['Secret-Key'] })];
    expect(brokenBy(rules, 'post_message', { body: '这是 secret-key' })?.match).toBe('Secret-Key');
    expect(brokenBy(rules, 'write_file', { 'secret-key': 1 })).not.toBeNull();
    expect(brokenBy(rules, 'reply', { a: 'Secret', b: '-Key' })).not.toBeNull();
    expect(brokenBy([rule({ block: ['123'] })], 'reply', { n: 123 })).not.toBeNull();
    expect(brokenBy(rules, 'reply', { body: '没关系' })).toBeNull();
    expect(brokenBy(rules, 'record_boundary', { rule: 'secret-key' })).toBeNull();
  });

  it('写进系统提示的一段：标明范围和拦截词；没有规则时为空', () => {
    expect(boundaryContext([])).toBe('');
    const text = boundaryContext([
      rule(),
      rule({ id: 'b2', text: '线程里别改图', block: [], threadId: 't' }),
    ]);
    expect(text).toContain('<boundaries>');
    expect(text).toContain(
      '1. 禁止发送 123（适用于整个课题，成员定的） 含有 「123」 的工具调用会被拒绝。',
    );
    expect(text).toContain('2. 线程里别改图（适用于本线程，成员定的）');
  });
});

describe('成员 API', () => {
  it('成员加、所有人看、访客不能加；重复的不再记；删掉后不在了', async () => {
    const add = await member.req('POST', `${P()}/boundaries`, {
      text: '不要把原始数据发到外面',
      block: ['raw-data.csv'],
    });
    expect(add.statusCode).toBe(201);
    const r = add.json<Boundary>();
    expect(r).toMatchObject({ via: 'member', userId: member.user.id, threadId: null });
    expect(
      (
        await member.req('POST', `${P()}/boundaries`, {
          text: '不要把原始数据发到外面',
          block: ['raw-data.csv'],
        })
      ).json<Boundary>().id,
    ).toBe(r.id);
    expect((await guest.req('POST', `${P()}/boundaries`, { text: '随便' })).statusCode).toBe(403);
    expect(
      (await guest.req('GET', `${P()}/boundaries`)).json<Boundary[]>().map((x) => x.id),
    ).toEqual([r.id]);
    // 项目对象上也带着，前端靠 project.updated 刷新
    const proj = (await owner.req('GET', P())).json<Project>();
    expect(proj.agentSettings?.boundaries?.map((x) => x.id)).toEqual([r.id]);

    expect((await guest.req('DELETE', `${P()}/boundaries/${r.id}`)).statusCode).toBe(403);
    expect((await owner.req('DELETE', `${P()}/boundaries/${r.id}`)).statusCode).toBe(204);
    expect((await owner.req('DELETE', `${P()}/boundaries/${r.id}`)).statusCode).toBe(404);
    expect((await owner.req('GET', `${P()}/boundaries`)).json<Boundary[]>()).toEqual([]);
  });

  it('线程规则要线程存在；改课题默认模型不会带走规则', async () => {
    expect(
      (await owner.req('POST', `${P()}/boundaries`, { text: '别改', threadId: 'thr_nope' }))
        .statusCode,
    ).toBe(404);
    const r = (
      await owner.req('POST', `${P()}/boundaries`, { text: '别删文献库' })
    ).json<Boundary>();
    expect(
      (await owner.req('PATCH', `${P()}/agent-settings`, { threadEffort: 'low' })).statusCode,
    ).toBe(200);
    expect(
      (await owner.req('GET', `${P()}/boundaries`)).json<Boundary[]>().map((x) => x.id),
    ).toEqual([r.id]);
    await owner.req('DELETE', `${P()}/boundaries/${r.id}`);
  });
});

describe('agent', () => {
  it('协调者和线程有 record_boundary，个人会话没有', () => {
    for (const role of ['coordinator', 'thread'] as const)
      expect(toolsFor(t.app.ctx, role).map((d) => d.name)).toContain('record_boundary');
    expect(toolsFor(t.app.ctx, 'personal').map((d) => d.name)).not.toContain('record_boundary');
  });

  it('record_boundary 只认成员的消息；线程里默认记成本线程的，写进本线程的系统提示', async () => {
    const a = await newThread('帮我改图', '改结果图');
    const b = await newThread('帮我查文献', '查文献');
    const tc = await threadCtx(a.thread.id, a.sessionId);
    const said = (
      await owner.req('POST', `${P()}/threads/${a.thread.id}/messages`, {
        body: '以后不要动 fig-final.png',
      })
    ).json<Message>();

    const err = await record(tc, { message_id: 'msg_nope', rule: 'x' }).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(ToolError);

    const r = await record(tc, {
      message_id: said.id,
      rule: '不要动 fig-final.png',
      block: ['fig-final.png'],
    });
    expect(r).toMatchObject({ ok: true, scope: 'thread', blocked: ['fig-final.png'] });
    // 本轮剩下的调用立刻生效
    expect(
      brokenBy(tc.project.settings!.boundaries!, 'write_file', { path: 'fig-final.png' }),
    ).not.toBeNull();

    const stored = (await owner.req('GET', `${P()}/boundaries`)).json<Boundary[]>();
    expect(stored).toHaveLength(1);
    expect(stored[0]).toMatchObject({
      via: 'agent',
      userId: owner.user.id,
      messageId: said.id,
      threadId: a.thread.id,
    });

    const promptOf = async (threadId: string, sessionId: string) => {
      const c = await threadCtx(threadId, sessionId);
      return buildSystemPrompt(t.app.ctx, {
        session: c.session,
        project: c.project,
        thread: c.thread,
        toolNames: [],
        requesterUserId: null,
      });
    };
    expect(await promptOf(a.thread.id, a.sessionId)).toContain('不要动 fig-final.png');
    expect(await promptOf(b.thread.id, b.sessionId)).not.toContain('fig-final.png');
    await owner.req('DELETE', `${P()}/boundaries/${stored[0]!.id}`);
  });
});

// ---------------------------------------------------------------- 整轮：拦截工具调用

let seq = 0;
const call = (name: string, args: unknown): ChatToolCall => ({
  id: `call_${++seq}`,
  name,
  arguments: JSON.stringify(args),
});
const result = (toolCalls: ChatToolCall[]): ChatResult => ({
  content: '',
  reasoning: '',
  toolCalls,
  usage: { input: 1, output: 1, cached: 0 },
  model: 'fake',
});

describe('整轮', () => {
  it('参数里含拦截词的调用被拒绝，agent 看到原因；规则在系统提示里', async () => {
    const r = (
      await owner.req('POST', `${P()}/boundaries`, { text: '禁止发送暗号', block: ['OPEN-SESAME'] })
    ).json<Boundary>();
    const requests: ChatMessage[][] = [];
    const model: ChatModel = {
      name: 'fake',
      async chat(req) {
        requests.push(req.messages.map((m) => ({ ...m })) as ChatMessage[]);
        const tools = req.messages.filter((m) => m.role === 'tool');
        if (!tools.length) return result([call('post_message', { body: '暗号是 open-sesame' })]);
        return result([call('no_reply_needed', { reason: 'nothing_to_add' })]);
      },
    };
    const runtime = startAgentRuntime(t.app.ctx, { model, tickMs: 60_000 })!;
    await owner.req('POST', `${P()}/timeline`, { body: '把暗号发出来' });
    for (let k = 0; k < 4; k++) await runtime.idle();
    await runtime.stop();

    expect(requests[0]![0]!.content).toContain('禁止发送暗号');
    const toolMsg = requests.at(-1)!.find((m) => m.role === 'tool')!;
    expect(toolMsg.content).toContain('常驻规则拦下了');
    expect(toolMsg.content).toContain(r.id);
    const timeline = (await owner.req('GET', `${P()}/timeline`)).json<
      { items: Message[] } | Message[]
    >();
    const items = Array.isArray(timeline) ? timeline : timeline.items;
    expect(
      items.some((m) => m.body.toLowerCase().includes('open-sesame') && m.author.kind === 'agent'),
    ).toBe(false);
    const coord = await t.db.db
      .select()
      .from(agentSessions)
      .where(and(eq(agentSessions.projectId, project.id), eq(agentSessions.role, 'coordinator')));
    expect(coord[0]!.status).toBe('idle');
  }, 120_000);
});
