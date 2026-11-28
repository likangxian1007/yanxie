import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { and, eq } from 'drizzle-orm';
import type { Subagent } from '@srh/shared';
import { agentSessions, agentSubagents, agentWakeups } from '../src/db/schema';
import { startAgentRuntime } from '../src/agents/runtime';
import { summarizeArgs, uniqueName } from '../src/agents/runtime/subagents';
import type { ChatModel, ChatRequest, ChatResult, ChatToolCall } from '../src/agents/llm/complete';
import { makeApp, setupProject, sleep, type TestApp } from './helpers';

/**
 * 子 agent（对标 DSH subagent）：
 * - 主 agent 用 spawn_subagent 派出，立即返回；子 agent 在后台用自己的上下文跑工具循环；
 * - 子 agent 只有查找 / 阅读类工具，结论随 reason=subagent 的唤醒交回主 agent；
 * - 成员可以单独停下子 agent；停下主 agent 时子 agent 一起停，且不再把主 agent 叫醒。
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
  usage: { input: 3, output: 2, cached: 0 },
  model: 'fake',
});
const text = (req: ChatRequest) => req.messages.map((m) => m.content ?? '').join('\n');
const isSub = (req: ChatRequest) => String(req.messages[0]?.content ?? '').includes('的子 agent「');

async function freshProject() {
  const s = await setupProject(t.app, ['member']);
  const [coord] = await t.db.db
    .select()
    .from(agentSessions)
    .where(and(eq(agentSessions.projectId, s.project.id), eq(agentSessions.role, 'coordinator')));
  return { ...s, coord: coord! };
}

async function until<T>(fn: () => Promise<T | null | undefined | false>, what: string): Promise<T> {
  for (let i = 0; i < 400; i++) {
    const v = await fn();
    if (v) return v;
    await sleep(15);
  }
  throw new Error(`没有等到：${what}`);
}

async function subsOf(sessionId: string) {
  return t.db.db.select().from(agentSubagents).where(eq(agentSubagents.sessionId, sessionId));
}

describe('子 agent', () => {
  it('派出两个子 agent 并行工作，结论分别交回主 agent', async () => {
    const { project, owner, coord } = await freshProject();
    const mainTurns: ChatRequest[] = [];
    const subTools: string[][] = [];
    let spawned = false;
    const model: ChatModel = {
      name: 'fake',
      async chat(req) {
        if (isSub(req)) {
          subTools.push((req.tools ?? []).map((x) => x.name));
          const task = text(req);
          // 第一步查一下项目文件，第二步给结论
          if (!req.messages.some((m) => m.role === 'tool'))
            return result([call('list_files', {})], '先看看项目里有什么');
          return result([], task.includes('方向 A') ? '结论 A：找到 3 篇' : '结论 B：找到 2 篇');
        }
        mainTurns.push({ ...req, messages: [...req.messages] });
        const all = text(req);
        if (!spawned && all.includes('分两路查')) {
          spawned = true;
          return result([
            call('spawn_subagent', {
              name: 'lit-a',
              description: '检索方向 A 的文献',
              prompt: '检索方向 A 近三年的论文，交回标题和年份',
            }),
            call('spawn_subagent', {
              description: '检索方向 B 的文献',
              prompt: '检索方向 B 近三年的论文，交回标题和年份',
            }),
          ]);
        }
        return result([call('no_reply_needed', { reason: 'nothing_to_add' })]);
      },
    };
    const runtime = startAgentRuntime(t.app.ctx, { model, tickMs: 60_000 })!;
    try {
      await owner.req('POST', `/projects/${project.id}/timeline`, { body: '分两路查一下相关工作' });
      const done = await until(async () => {
        const rows = await subsOf(coord.id);
        return rows.length === 2 && rows.every((r) => r.status === 'done') && rows;
      }, '两个子 agent 完成');
      const byName = new Map(done.map((r) => [r.name, r]));
      expect(byName.get('lit-a')?.result).toBe('结论 A：找到 3 篇');
      const b = done.find((r) => r.name !== 'lit-a')!;
      expect(b.result).toBe('结论 B：找到 2 篇');
      expect(b.toolCalls).toBe(1);
      expect(b.log.some((e) => e.kind === 'tool' && e.name === 'list_files' && e.ok === true)).toBe(
        true,
      );
      expect(b.finishedAt).not.toBeNull();

      // 子 agent 只拿到白名单里的工具：没有对外发言、认领、再派子 agent
      for (const names of subTools) {
        expect(names).toContain('list_files');
        expect(names).not.toContain('post_message');
        expect(names).not.toContain('reply');
        expect(names).not.toContain('claim');
        expect(names).not.toContain('spawn_subagent');
        expect(names).not.toContain('memory_write');
      }

      // 结论随 reason=subagent 的唤醒交回主 agent
      await until(
        async () => mainTurns.some((r) => text(r).includes('结论 B：找到 2 篇')),
        '主 agent 收到结论',
      );
      const wakes = await t.db.db
        .select()
        .from(agentWakeups)
        .where(and(eq(agentWakeups.sessionId, coord.id), eq(agentWakeups.reason, 'subagent')));
      expect(wakes).toHaveLength(2);
      expect(wakes.every((w) => w.wakes)).toBe(true);
      const seen = mainTurns.map(text).join('\n');
      expect(seen).toContain('<subagent-finished');
      expect(seen).toContain('结论 A：找到 3 篇');

      // 接口：成员能看到这个会话派出的子 agent
      const list = await owner.req('GET', `/projects/${project.id}/agents/${coord.id}/subagents`);
      expect(list.statusCode).toBe(200);
      const items = list.json<Subagent[]>();
      expect(items.map((s) => s.status)).toEqual(['done', 'done']);
      expect(items[0]!.sessionId).toBe(coord.id);
    } finally {
      for (let k = 0; k < 4; k++) await runtime.idle();
      await runtime.stop();
    }
  }, 60_000);

  it('成员单独停下子 agent：标为已停下，主 agent 收到说明', async () => {
    const { project, owner, others, coord } = await freshProject();
    let releaseSub!: () => void;
    const subGate = new Promise<void>((r) => (releaseSub = r));
    let spawned = false;
    const mainTurns: ChatRequest[] = [];
    const model: ChatModel = {
      name: 'fake',
      async chat(req) {
        if (isSub(req)) {
          // 卡住，直到被停下（abort）
          await new Promise<void>((resolve, reject) => {
            req.signal?.addEventListener('abort', () =>
              reject(new DOMException('x', 'AbortError')),
            );
            void subGate.then(resolve);
          });
          return result([], '不该走到这里');
        }
        mainTurns.push({ ...req, messages: [...req.messages] });
        if (!spawned) {
          spawned = true;
          return result([
            call('spawn_subagent', {
              description: '读一篇很长的论文',
              prompt: '读完这篇论文写摘要',
            }),
          ]);
        }
        return result([call('no_reply_needed', { reason: 'nothing_to_add' })]);
      },
    };
    const runtime = startAgentRuntime(t.app.ctx, { model, tickMs: 60_000 })!;
    try {
      await owner.req('POST', `/projects/${project.id}/timeline`, { body: '帮我读一下这篇' });
      const [sub] = await until(async () => {
        const rows = await subsOf(coord.id);
        return rows.length === 1 && rows;
      }, '子 agent 派出');
      // 访客以外的成员有写权限；没写权限的人不能停（这里用另一个成员验证能停即可）
      const res = await others[0]!.req(
        'POST',
        `/projects/${project.id}/agents/${coord.id}/subagents/${sub!.id}/stop`,
      );
      expect(res.statusCode).toBe(200);
      const stopped = await until(async () => {
        const [row] = await subsOf(coord.id);
        return row?.status === 'stopped' && row;
      }, '子 agent 停下');
      expect(stopped.error).toContain('停下');
      await until(
        async () => mainTurns.some((r) => text(r).includes('status="stopped"')),
        '主 agent 收到停下说明',
      );
      releaseSub();
    } finally {
      for (let k = 0; k < 4; k++) await runtime.idle();
      await runtime.stop();
    }
  }, 60_000);

  it('停下主 agent：子 agent 一起停，不再把主 agent 叫醒', async () => {
    const { project, owner, coord } = await freshProject();
    let spawned = false;
    const model: ChatModel = {
      name: 'fake',
      async chat(req) {
        if (isSub(req)) {
          await new Promise<void>((_, reject) => {
            req.signal?.addEventListener('abort', () =>
              reject(new DOMException('x', 'AbortError')),
            );
          });
          return result([]);
        }
        if (!spawned) {
          spawned = true;
          return result([
            call('spawn_subagent', { description: '跑一个长任务', prompt: '慢慢查，查很久' }),
          ]);
        }
        return result([call('no_reply_needed', { reason: 'nothing_to_add' })]);
      },
    };
    const runtime = startAgentRuntime(t.app.ctx, { model, tickMs: 60_000 })!;
    try {
      await owner.req('POST', `/projects/${project.id}/timeline`, { body: '开始' });
      await until(async () => (await subsOf(coord.id)).length === 1, '子 agent 派出');
      for (let k = 0; k < 4; k++) await runtime.idle();
      const res = await owner.req('POST', `/projects/${project.id}/agents/${coord.id}/stop`);
      expect(res.statusCode).toBe(200);
      const [row] = await until(async () => {
        const rows = await subsOf(coord.id);
        return rows[0]?.status === 'stopped' && rows;
      }, '子 agent 跟着停下');
      expect(row!.error).toContain('主 agent 被成员停下');
      const [wake] = await t.db.db
        .select()
        .from(agentWakeups)
        .where(and(eq(agentWakeups.sessionId, coord.id), eq(agentWakeups.reason, 'subagent')));
      expect(wake?.wakes).toBe(false);
    } finally {
      for (let k = 0; k < 4; k++) await runtime.idle();
      await runtime.stop();
    }
  }, 60_000);

  it('同一会话同时最多 4 个', async () => {
    const { project, owner, coord } = await freshProject();
    let spawned = false;
    const spawnResults: string[] = [];
    const model: ChatModel = {
      name: 'fake',
      async chat(req) {
        if (isSub(req)) {
          await new Promise<void>((_, reject) => {
            req.signal?.addEventListener('abort', () =>
              reject(new DOMException('x', 'AbortError')),
            );
          });
          return result([]);
        }
        const tools = req.messages.filter((m) => m.role === 'tool');
        if (tools.length && spawnResults.length === 0)
          spawnResults.push(...tools.map((m) => String(m.content)));
        if (!spawned) {
          spawned = true;
          return result(
            Array.from({ length: 5 }, (_, i) =>
              call('spawn_subagent', {
                description: `任务 ${i + 1}`,
                prompt: `做第 ${i + 1} 件事`,
              }),
            ),
          );
        }
        return result([call('no_reply_needed', { reason: 'nothing_to_add' })]);
      },
    };
    const runtime = startAgentRuntime(t.app.ctx, { model, tickMs: 60_000 })!;
    try {
      await owner.req('POST', `/projects/${project.id}/timeline`, { body: '并行做五件事' });
      await until(async () => spawnResults.length >= 5, '五次派发的结果');
      expect(spawnResults.filter((r) => r.includes('"ok":true'))).toHaveLength(4);
      expect(spawnResults.some((r) => r.includes('上限 4'))).toBe(true);
      expect(await subsOf(coord.id)).toHaveLength(4);
      await owner.req('POST', `/projects/${project.id}/agents/${coord.id}/stop`);
      await until(
        async () => (await subsOf(coord.id)).every((r) => r.status !== 'running'),
        '全部停下',
      );
    } finally {
      for (let k = 0; k < 4; k++) await runtime.idle();
      await runtime.stop();
    }
  }, 60_000);
});

describe('子 agent 小工具', () => {
  it('参数摘要优先取 query / path / url', () => {
    expect(summarizeArgs(JSON.stringify({ query: 'graph contrastive learning', limit: 5 }))).toBe(
      'graph contrastive learning',
    );
    expect(summarizeArgs(JSON.stringify({ path: 'uploads/a.pdf' }))).toBe('uploads/a.pdf');
    expect(summarizeArgs('{}')).toBe('');
    expect(summarizeArgs('not json')).toBe('not json');
  });

  it('同名时加序号；没给名字时按描述生成', () => {
    expect(uniqueName('lit-a', 'x', [])).toBe('lit-a');
    expect(uniqueName('lit-a', 'x', [{ name: 'lit-a' }])).toBe('lit-a-2');
    expect(uniqueName(undefined, '检索 方向 B', [])).toBe('检索-方向-B');
    expect(uniqueName('  ', '', [])).toBe('subagent');
  });
});
