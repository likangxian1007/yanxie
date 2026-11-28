import { createHash } from 'node:crypto';
import { eq } from 'drizzle-orm';
import OpenAI from 'openai';
import type { WebSocket } from 'ws';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import type {
  ComputeDecision,
  ComputeJob,
  ComputeNode,
  ComputeNodeCreated,
  ComputePolicyView,
  ComputeServerMsg,
} from '@srh/shared';
import { embedLocal, resetHybridForTest } from '../src/agents/llm/hybrid';
import { computeNodes } from '../src/db/schema';
import { completeText, setLlmClientForTest, streamText } from '../src/modules/collab-common/llm';
import { schedule, type SchedCandidate } from '../src/modules/compute/scheduler';
import { computeFor } from '../src/modules/compute/service';
import {
  buildJobCommand,
  parseWindowsSample,
  templateList,
} from '../../../tools/compute-node/index.mjs';
import { makeApp, signup, type Session, type TestApp } from './helpers';

/**
 * 算力网络（docs/compute.md）：令牌鉴权、hello / 心跳注册表、调度（隐私、负载、回退）、
 * 经假节点的流式推理中继、任务模板白名单。
 */

const HELLO = {
  type: 'hello',
  protocol: 1,
  agentVersion: '0.1.0',
  os: 'Microsoft Windows 11 x64',
  hardware: {
    cpu: 'Intel(R) Core(TM) Ultra 7 258V',
    cores: 8,
    memoryGb: 32,
    gpus: [{ vendor: 'Intel', name: 'Intel(R) Arc(TM) 140V GPU', memoryGb: null }],
    npu: { name: 'Intel(R) AI Boost' },
  },
  devices: ['CPU', 'GPU', 'NPU'],
  services: [{ kind: 'llm', model: 'qwen3-4b', device: 'GPU' }],
  executors: ['shell'],
  labels: ['intel'],
  templates: [{ name: 'ov-benchmark', params: ['model', { name: 'device', required: true }] }],
};

/** 一个假的算力节点：收到 infer 按 behave 回包，记录收到的所有消息 */
interface FakeNode {
  ws: WebSocket;
  got: ComputeServerMsg[];
  waitFor: (pred: (m: ComputeServerMsg) => boolean) => Promise<ComputeServerMsg>;
  send: (m: unknown) => void;
}

type Behave = (m: Extract<ComputeServerMsg, { type: 'infer' }>, send: (x: unknown) => void) => void;

const streamReply =
  (text: string): Behave =>
  (m, send) => {
    for (const piece of [...text]) {
      send({
        type: 'infer.chunk',
        id: m.id,
        data: {
          id: 'c',
          object: 'chat.completion.chunk',
          created: 0,
          model: 'qwen3-4b',
          choices: [{ index: 0, delta: { content: piece }, finish_reason: null }],
        },
      });
    }
    send({
      type: 'infer.chunk',
      id: m.id,
      data: {
        id: 'c',
        object: 'chat.completion.chunk',
        created: 0,
        model: 'qwen3-4b',
        choices: [],
        usage: { prompt_tokens: 5, completion_tokens: text.length, total_tokens: 5 + text.length },
      },
    });
    send({ type: 'infer.done', id: m.id });
  };

const jsonReply =
  (text: string): Behave =>
  (m, send) =>
    send({
      type: 'infer.done',
      id: m.id,
      response: {
        id: 'x',
        object: 'chat.completion',
        created: 0,
        model: 'qwen3-4b',
        choices: [
          { index: 0, finish_reason: 'stop', message: { role: 'assistant', content: text } },
        ],
        usage: { prompt_tokens: 5, completion_tokens: 4, total_tokens: 9 },
      },
    });

const failReply: Behave = (m, send) =>
  send({ type: 'infer.error', id: m.id, message: 'model crashed', status: 500 });

async function connectNode(
  t: TestApp,
  token: string,
  opts: { hello?: Record<string, unknown>; behave?: Behave } = {},
): Promise<FakeNode> {
  const got: ComputeServerMsg[] = [];
  const box: { ws?: WebSocket } = {};
  const send = (x: unknown) => box.ws!.send(JSON.stringify(x));
  const ws = await t.app.injectWS(
    '/api/v1/compute/ws',
    { headers: { authorization: `Bearer ${token}` } },
    {
      onInit: (socket) =>
        socket.on('message', (raw) => {
          const m = JSON.parse(raw.toString()) as ComputeServerMsg;
          got.push(m);
          if (m.type === 'infer') (opts.behave ?? jsonReply('节点回答'))(m, send);
        }),
    },
  );
  const waitFor = (pred: (m: ComputeServerMsg) => boolean) =>
    new Promise<ComputeServerMsg>((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error('等待节点消息超时')), 5000);
      const check = () => {
        const hit = got.find(pred);
        if (hit) {
          clearTimeout(timer);
          resolve(hit);
        } else setTimeout(check, 5);
      };
      check();
    });
  box.ws = ws;
  send({ ...HELLO, ...opts.hello });
  await waitFor((m) => m.type === 'welcome');
  return { ws, got, waitFor, send };
}

async function addNode(s: Session, body: Record<string, unknown> = {}) {
  const res = await s.req('POST', '/compute/nodes', { name: '我的 Ultra 笔记本', ...body });
  expect(res.statusCode).toBe(201);
  return res.json<ComputeNodeCreated>();
}

async function decisions(s: Session) {
  return (await s.req('GET', '/compute/decisions?limit=10')).json<{
    decisions: ComputeDecision[];
  }>().decisions;
}

async function collect(it: AsyncIterable<string>) {
  let out = '';
  for await (const p of it) out += p;
  return out;
}

function fakeCloud(text: string): OpenAI {
  return new OpenAI({
    apiKey: 'x',
    baseURL: 'http://cloud.invalid/v1',
    maxRetries: 0,
    fetch: async () =>
      new Response(
        JSON.stringify({
          id: 'y',
          object: 'chat.completion',
          created: 0,
          model: 'deepseek-chat',
          choices: [
            { index: 0, finish_reason: 'stop', message: { role: 'assistant', content: text } },
          ],
          usage: { prompt_tokens: 10, completion_tokens: 3, total_tokens: 13 },
        }),
        { status: 200, headers: { 'content-type': 'application/json' } },
      ),
  });
}

describe('算力网络开关', () => {
  it('COMPUTE_NODES_ENABLED 关闭时 /compute 全部 404', async () => {
    const t = await makeApp();
    try {
      const s = await signup(t.app);
      expect((await s.req('GET', '/compute/nodes')).statusCode).toBe(404);
      expect((await s.req('POST', '/compute/nodes', { name: 'x' })).statusCode).toBe(404);
      expect(computeFor(t.config)).toBeNull();
    } finally {
      await t.close();
    }
  }, 60_000);

  it('开启时所有 /compute 路由都已归类为仅网页会话（API 令牌不可用）', async () => {
    const { operationCatalog } = await import('../src/app');
    const t = await makeApp({ COMPUTE_NODES_ENABLED: 'true' });
    try {
      const coverage = operationCatalog(t.app.ctx).coverage();
      expect(coverage.unclassified.filter((r) => r.includes('/compute'))).toEqual([]);
      expect(operationCatalog(t.app.ctx).get('POST /compute/nodes')?.access).not.toBe('open');
    } finally {
      await t.close();
    }
  }, 60_000);
});

describe('算力节点', () => {
  let t: TestApp;
  let s: Session;
  beforeAll(async () => {
    t = await makeApp({ COMPUTE_NODES_ENABLED: 'true', COMPUTE_SERVER_URL: 'http://srh.test' });
  }, 60_000);
  afterAll(async () => {
    await t.close();
  });
  beforeEach(async () => {
    resetHybridForTest();
    s = await signup(t.app);
    setLlmClientForTest(t.app.ctx, null);
  });
  afterEach(() => {
    for (const n of computeFor(t.config)!.live.values()) n.socket.terminate();
  });

  it('创建节点只返回一次令牌，库里只存 sha256；安装命令带令牌', async () => {
    const created = await addNode(s);
    expect(created.token).toMatch(/^cnt_/);
    expect(created.installCommands.windows).toContain(created.token);
    expect(created.installCommands.linux).toContain('http://srh.test/api/v1/compute/node.mjs');
    expect(created.node).toMatchObject({ status: 'offline', tier: 'pc', hardware: null });
    const [row] = await t.db.db
      .select()
      .from(computeNodes)
      .where(eq(computeNodes.id, created.node.id));
    expect(row!.tokenHash).toBe(createHash('sha256').update(created.token).digest('hex'));
    expect(JSON.stringify(row)).not.toContain(created.token);
    // 别人看不到、删不掉
    const other = await signup(t.app);
    const theirs = (await other.req('GET', '/compute/nodes')).json<{ nodes: ComputeNode[] }>();
    expect(theirs.nodes.find((n) => n.id === created.node.id)).toBeUndefined();
    expect((await other.req('DELETE', `/compute/nodes/${created.node.id}`)).statusCode).toBe(404);
  });

  it('无效令牌握手 401；hello 后上线并上报硬件，心跳更新负载；删除即吊销并断开', async () => {
    await expect(
      t.app.injectWS('/api/v1/compute/ws', { headers: { authorization: 'Bearer cnt_nope' } }),
    ).rejects.toThrow();
    const created = await addNode(s);
    const node = await connectNode(t, created.token);
    node.send({
      type: 'heartbeat',
      load: { cpu: 12.5, memory: 40, gpu: [{ util: 33, memUsed: 1.5 }], npu: 7 },
      queue: 0,
      running: 0,
    });
    await new Promise((r) => setTimeout(r, 30));
    const list = (await s.req('GET', '/compute/nodes')).json<{ nodes: ComputeNode[] }>();
    const n = list.nodes.find((x) => x.id === created.node.id)!;
    expect(n).toMatchObject({
      status: 'online',
      agentVersion: '0.1.0',
      devices: ['CPU', 'GPU', 'NPU'],
      hardware: { cpu: 'Intel(R) Core(TM) Ultra 7 258V', npu: { name: 'Intel(R) AI Boost' } },
      services: [{ kind: 'llm', model: 'qwen3-4b', device: 'GPU' }],
      load: { cpu: 12.5, memory: 40, gpu: [{ util: 33, memUsedGb: 1.5 }], npu: 7 },
    });
    expect(n.templates[0]!.params).toEqual([{ name: 'model' }, { name: 'device', required: true }]);
    const closed = new Promise<number>((r) => node.ws.on('close', (code) => r(code)));
    expect((await s.req('DELETE', `/compute/nodes/${created.node.id}`)).statusCode).toBe(200);
    expect(await closed).toBe(4401);
    const after = (await s.req('GET', '/compute/nodes')).json<{ nodes: ComputeNode[] }>();
    expect(after.nodes.find((x) => x.id === created.node.id)).toBeUndefined();
    await expect(
      t.app.injectWS('/api/v1/compute/ws', {
        headers: { authorization: `Bearer ${created.token}` },
      }),
    ).rejects.toThrow();
  });

  it('流式推理经节点中继，输出与 OpenAI 流一致，并记一条决策', async () => {
    const created = await addNode(s);
    const node = await connectNode(t, created.token, { behave: streamReply('润色后的句子。') });
    let route = '';
    const out = await collect(
      streamText(t.app.ctx, {
        task: 'doc-rewrite',
        billing: { payerUserId: s.user.id, projectId: null },
        system: '你是润色助手',
        user: '帮我润色这句话',
        onRoute: (r) => (route = r.target),
      }),
    );
    expect(out).toBe('润色后的句子。');
    expect(route).toBe('local');
    const infer = (await node.waitFor((m) => m.type === 'infer')) as Extract<
      ComputeServerMsg,
      { type: 'infer' }
    >;
    expect(infer).toMatchObject({ service: 'llm', stream: true, body: { model: 'qwen3-4b' } });
    const [d] = await decisions(s);
    expect(d).toMatchObject({
      task: 'doc-rewrite',
      privacy: 'cloud-ok',
      chosen: { kind: 'node', nodeId: created.node.id, device: 'GPU' },
      ok: true,
      fallback: false,
    });
    expect(d!.reason).toContain('我的 Ultra 笔记本');
    expect(d!.candidates[0]!.score).toBeGreaterThan(0);
    const listed = (await s.req('GET', '/compute/nodes')).json<{ nodes: ComputeNode[] }>();
    expect(listed.nodes.find((x) => x.id === created.node.id)!.stats.requests).toBe(1);
    // 别人的调用不会用到我的节点
    const other = await signup(t.app);
    await expect(
      completeText(t.app.ctx, {
        task: 'doc-rewrite',
        privacy: 'local_only',
        billing: { payerUserId: other.user.id, projectId: null },
        system: 's',
        user: 'u',
      }),
    ).rejects.toMatchObject({ code: 'llm_unavailable' });
  });

  it('首选节点失败改用下一个节点；全部失败回退云端；策略不允许回退时报错', async () => {
    const a = await addNode(s, { name: '坏节点' });
    const b = await addNode(s, { name: '好节点' });
    // 坏节点实测更快，排在前面
    await connectNode(t, a.token, { behave: failReply });
    computeFor(t.config)!.recordSpeed(a.node.id, 80);
    const good = await connectNode(t, b.token, { behave: jsonReply('好节点的回答') });
    const text = await completeText(t.app.ctx, {
      task: 'doc-summary',
      billing: { payerUserId: s.user.id, projectId: null },
      system: 's',
      user: 'u',
    });
    expect(text).toBe('好节点的回答');
    let [d] = await decisions(s);
    expect(d).toMatchObject({
      chosen: { kind: 'node', nodeId: b.node.id },
      ok: true,
      fallback: true,
    });
    expect(d!.reason).toContain('坏节点');
    expect(d!.candidates.find((c) => c.nodeId === a.node.id)!.rejected).toBe('调用失败');

    // 好节点也掉线：坏节点在冷却中 → 没有可用的本地算力，回退云端
    good.ws.terminate();
    await new Promise((r) => setTimeout(r, 30));
    setLlmClientForTest(t.app.ctx, {
      client: fakeCloud('云端回答'),
      model: 'deepseek-chat',
      reasoningModel: 'deepseek-reasoner',
    });
    expect(
      await completeText(t.app.ctx, {
        task: 'doc-summary',
        billing: { payerUserId: s.user.id, projectId: null },
        system: 's',
        user: 'u',
      }),
    ).toBe('云端回答');
    [d] = await decisions(s);
    expect(d).toMatchObject({ chosen: { kind: 'cloud' }, fallback: true, ok: true });
    expect(d!.candidates.find((c) => c.nodeId === a.node.id)!.rejected).toBe('刚调用失败，冷却中');

    // 策略：不允许回退云端
    const put = await s.req('PUT', '/compute/policy', {
      preferLocal: true,
      allowCloudFallback: false,
      maxCloudSpendPerDay: 1.5,
    });
    expect(put.json<{ policy: ComputePolicyView }>().policy).toMatchObject({
      allowCloudFallback: false,
      maxCloudSpendPerDay: 1.5,
    });
    await expect(
      completeText(t.app.ctx, {
        task: 'doc-summary',
        billing: { payerUserId: s.user.id, projectId: null },
        system: 's',
        user: 'u',
      }),
    ).rejects.toMatchObject({ code: 'llm_unavailable' });
    [d] = await decisions(s);
    expect(d).toMatchObject({ ok: false, reason: '没有可用的本地算力，策略不允许回退云端' });
    expect(
      (await s.req('GET', '/compute/policy')).json<{ policy: ComputePolicyView }>().policy,
    ).toMatchObject({
      preferLocal: true,
      allowCloudFallback: false,
      cloudSpentToday: expect.any(Number),
    });
  });

  it('隐私：仅本地时私域 / 云节点不是候选', async () => {
    const created = await addNode(s, { name: '学校 GPU', tier: 'private' });
    await connectNode(t, created.token);
    await expect(
      completeText(t.app.ctx, {
        task: 'doc-rewrite',
        privacy: 'local_only',
        billing: { payerUserId: s.user.id, projectId: null },
        system: 's',
        user: 'u',
      }),
    ).rejects.toMatchObject({ code: 'llm_unavailable' });
    const [d] = await decisions(s);
    expect(d).toMatchObject({ privacy: 'local-only', ok: false });
    expect(d!.candidates[0]).toMatchObject({
      nodeId: created.node.id,
      score: null,
      rejected: '私域算力不满足「仅本机」',
    });
    // 可上云的任务可以用私域节点
    expect(
      await completeText(t.app.ctx, {
        task: 'doc-rewrite',
        billing: { payerUserId: s.user.id, projectId: null },
        system: 's',
        user: 'u',
      }),
    ).toBe('节点回答');
  });

  it('嵌入请求只发给有嵌入服务的节点（如 NPU），并记决策', async () => {
    const llmOnly = await addNode(s, { name: '只有大模型' });
    await connectNode(t, llmOnly.token);
    expect(
      await embedLocal(t.config, ['a'], { owner: { userId: s.user.id, projectId: null } }),
    ).toBeNull();
    const npu = await addNode(s, { name: 'NPU 节点' });
    const node = await connectNode(t, npu.token, {
      hello: { services: [{ kind: 'embedding', model: 'qwen3-embedding-0.6b', device: 'NPU' }] },
      behave: (m, send) =>
        send({
          type: 'infer.done',
          id: m.id,
          response: {
            object: 'list',
            model: 'qwen3-embedding-0.6b',
            data: [{ object: 'embedding', index: 0, embedding: [0.1, 0.2, 0.3] }],
            usage: { prompt_tokens: 1, total_tokens: 1 },
          },
        }),
    });
    const r = await embedLocal(t.config, ['研协'], {
      owner: { userId: s.user.id, projectId: null },
    });
    expect(r).toEqual({
      vectors: [[0.1, 0.2, 0.3]],
      model: 'qwen3-embedding-0.6b',
      nodeId: npu.node.id,
    });
    expect(await node.waitFor((m) => m.type === 'infer')).toMatchObject({
      service: 'embedding',
      stream: false,
      body: { model: 'qwen3-embedding-0.6b', input: ['研协'] },
    });
    const [d] = await decisions(s);
    expect(d).toMatchObject({
      task: 'embedding',
      chosen: { kind: 'node', nodeId: npu.node.id, device: 'NPU' },
      ok: true,
    });
    expect(d!.candidates.find((c) => c.nodeId === llmOnly.node.id)!.rejected).toBe(
      '没有嵌入模型服务',
    );
  });

  it('任务：只接受节点声明的模板与参数；日志与状态回传', async () => {
    const created = await addNode(s);
    const node = await connectNode(t, created.token);
    const bad = await s.req('POST', '/compute/jobs', { template: 'rm-rf', params: {} });
    expect(bad.statusCode).toBe(409);
    const badTpl = await s.req('POST', '/compute/jobs', {
      nodeId: created.node.id,
      template: 'rm-rf',
      params: {},
    });
    expect(badTpl.statusCode).toBe(422);
    const badParam = await s.req('POST', '/compute/jobs', {
      nodeId: created.node.id,
      template: 'ov-benchmark',
      params: { device: 'GPU', cmd: 'calc.exe' },
    });
    expect(badParam.statusCode).toBe(422);
    expect(
      (
        await s.req('POST', '/compute/jobs', {
          template: 'ov-benchmark',
          params: { model: 'm.xml' },
        })
      ).statusCode,
    ).toBe(422); // 缺少必填参数 device

    const res = await s.req('POST', '/compute/jobs', {
      template: 'ov-benchmark',
      params: { model: 'models/m.xml', device: 'NPU' },
    });
    expect(res.statusCode).toBe(201);
    const { job } = res.json<{ job: ComputeJob }>();
    const start = await node.waitFor((m) => m.type === 'job.start');
    expect(start).toMatchObject({
      jobId: job.id,
      template: 'ov-benchmark',
      params: { model: 'models/m.xml', device: 'NPU' },
    });
    node.send({ type: 'job.status', jobId: job.id, status: 'running' });
    node.send({ type: 'job.log', jobId: job.id, stream: 'stdout', text: 'Latency: 3.1 ms\n' });
    node.send({ type: 'job.status', jobId: job.id, status: 'succeeded', exitCode: 0 });
    await new Promise((r) => setTimeout(r, 30));
    const detail = (await s.req('GET', `/compute/jobs/${job.id}`)).json<{
      job: ComputeJob;
      log: string;
    }>();
    expect(detail.job).toMatchObject({ status: 'succeeded', exitCode: 0 });
    expect(detail.log).toContain('Latency: 3.1 ms');
    const list = (await s.req('GET', '/compute/jobs')).json<{ jobs: ComputeJob[] }>();
    expect(list.jobs[0]!.id).toBe(job.id);
    // 别人看不到我的任务
    const other = await signup(t.app);
    expect((await other.req('GET', `/compute/jobs/${job.id}`)).statusCode).toBe(404);
  });
});

describe('调度器', () => {
  const base = (over: Partial<SchedCandidate>): SchedCandidate => ({
    id: 'n',
    name: 'n',
    tier: 'pc',
    online: true,
    services: [{ kind: 'llm', model: 'm', device: 'GPU' }],
    load: null,
    queue: 0,
    tps: null,
    ...over,
  });

  it('按实测速度、排队与占用打分，排除离线、无服务、排队已满', () => {
    const r = schedule({
      service: 'llm',
      privacy: 'cloud-ok',
      preferLocal: false,
      candidates: [
        base({ id: 'slow', tps: 10 }),
        base({
          id: 'fast-busy',
          tps: 40,
          load: { cpu: 0, memory: 0, gpu: [{ util: 100, memUsedGb: 1 }], npu: null },
        }),
        base({ id: 'fast', tps: 40, queue: 1 }),
        base({ id: 'off', online: false }),
        base({ id: 'embed', services: [{ kind: 'embedding', model: 'e', device: 'NPU' }] }),
        base({ id: 'full', queue: 4 }),
      ],
    });
    expect(r.ordered.map((p) => p.candidate.id)).toEqual(['fast-busy', 'fast', 'slow']);
    expect(r.report.find((c) => c.nodeId === 'off')!.rejected).toBe('离线');
    expect(r.report.find((c) => c.nodeId === 'embed')!.rejected).toBe('没有大模型服务');
    expect(r.report.find((c) => c.nodeId === 'full')!.rejected).toBe('排队已满');
  });

  it('隐私层级：仅本机只用个人电脑，私域可不用公有云', () => {
    const cands = [
      base({ id: 'pc' }),
      base({ id: 'school', tier: 'private' }),
      base({ id: 'cloud', tier: 'cloud' }),
    ];
    const ids = (privacy: 'local-only' | 'private' | 'cloud-ok') =>
      schedule({ service: 'llm', privacy, preferLocal: true, candidates: cands })
        .ordered.map((p) => p.candidate.id)
        .sort();
    expect(ids('local-only')).toEqual(['pc']);
    expect(ids('private')).toEqual(['pc', 'school']);
    expect(ids('cloud-ok')).toEqual(['cloud', 'pc', 'school']);
  });
});

describe('节点程序：任务模板白名单', () => {
  const jobs = {
    'ov-benchmark': {
      command: ['benchmark_app', '-m', '{model}', '-d', '{device}', '-t', '{seconds}'],
      params: {
        model: 'path',
        device: ['CPU', 'GPU', 'NPU'],
        seconds: { type: 'int', default: 10 },
      },
    },
  };

  it('合法参数生成参数数组（不经过 shell）', () => {
    expect(
      buildJobCommand(jobs, 'ov-benchmark', { model: 'models/a.xml', device: 'NPU' }),
    ).toMatchObject({
      cmd: 'benchmark_app',
      args: ['-m', 'models/a.xml', '-d', 'NPU', '-t', '10'],
    });
    expect(templateList(jobs)[0]!.params.map((p) => [p.name, p.required])).toEqual([
      ['model', true],
      ['device', true],
      ['seconds', false],
    ]);
  });

  it('拒绝未声明的模板、未声明的参数和危险的值', () => {
    expect(() => buildJobCommand(jobs, 'powershell', {})).toThrow(/没有声明/);
    expect(() => buildJobCommand(jobs, 'toString', {})).toThrow(/没有声明/);
    expect(() =>
      buildJobCommand(jobs, 'ov-benchmark', { model: 'a.xml', device: 'GPU', extra: '1' }),
    ).toThrow(/白名单/);
    expect(() => buildJobCommand(jobs, 'ov-benchmark', { model: 'a.xml', device: 'TPU' })).toThrow(
      /只能是/,
    );
    expect(() =>
      buildJobCommand(jobs, 'ov-benchmark', { model: '../../etc/passwd', device: 'GPU' }),
    ).toThrow(/路径/);
    expect(() =>
      buildJobCommand(jobs, 'ov-benchmark', { model: 'a.xml & calc', device: 'GPU' }),
    ).toThrow(/路径/);
    expect(() =>
      buildJobCommand(jobs, 'ov-benchmark', { model: 'a.xml', device: 'GPU', seconds: '1;rm' }),
    ).toThrow(/整数/);
  });

  it('Windows GPU 引擎计数器：按适配器汇总，NPU 单独计', () => {
    const st: { winGpus?: unknown; npu?: number | null } = {};
    parseWindowsSample(
      st,
      JSON.stringify({
        e: [
          { Name: 'pid_1_luid_0x0_0x1_phys_0_eng_0_engtype_3D', UtilizationPercentage: 30 },
          { Name: 'pid_2_luid_0x0_0x1_phys_0_eng_0_engtype_3D', UtilizationPercentage: 25 },
          { Name: 'pid_2_luid_0x0_0x1_phys_0_eng_5_engtype_GSC', UtilizationPercentage: 0 },
          { Name: 'pid_3_luid_0x0_0x2_phys_0_eng_0_engtype_Neural', UtilizationPercentage: 64 },
        ],
        m: [{ Name: 'luid_0x0_0x1_phys_0', DedicatedUsage: 0, SharedUsage: 2 * 1024 ** 3 }],
      }),
    );
    expect(st.winGpus).toEqual([{ luid: '0x0_0x1', vendor: 'Intel', util: 55, memUsed: 2 }]);
    expect(st.npu).toBe(64);
  });
});
