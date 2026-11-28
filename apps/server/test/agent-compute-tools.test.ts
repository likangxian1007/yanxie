import type { AddressInfo } from 'node:net';
import { eq } from 'drizzle-orm';
import ssh2 from 'ssh2';
import type { Connection } from 'ssh2';
import type { WebSocket } from 'ws';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import type { ComputeHost, ComputeNodeCreated, ComputeServerMsg, Project } from '@srh/shared';
import { agentSessions, decisions, projects, threads } from '../src/db/schema';
import { computeTools, resetComputeConfirmations } from '../src/agents/tools/compute';
import { toolsFor } from '../src/agents/tools/index';
import { ToolError, type ToolContext } from '../src/agents/tools/types';
import type { VultrPlan } from '../src/modules/compute/provisioner';
import { computeFor } from '../src/modules/compute/service';
import { createProjectThread } from '../src/modules/threads/service';
import { createMessage } from '../src/modules/timeline/service';
import { makeApp, setupProject, type Session, type TestApp } from './helpers';

/**
 * agent 看、用成员自己的算力：list_my_compute（只读、只看发起成员本人的）、
 * run_host_command（每条命令先发确认卡，主机主人亲手点「运行」才执行一次）、
 * submit_compute_job（要临时租云主机时先发确认卡，确认后才开机）。
 * SSH 服务器、Vultr、算力节点都是假的（进程内）。
 */

const { Server, utils } = ssh2;

// ---------------------------------------------------------------- 假 SSH（只接 exec）

const STATS_OUT = [
  '__SRH__uptime',
  '3600.00 100.00',
  '__SRH__load',
  '1.50 1.20 0.90 1/200 1234',
  '__SRH__mem',
  'MemTotal:        8000000 kB',
  'MemAvailable:    6000000 kB',
  '__SRH__df',
  '/dev/vda1      ext4  25000000  5000000  20000000  20% /',
  '__SRH__end',
  '',
].join('\n');

async function fakeSsh(password: string) {
  const hostKey = utils.generateKeyPairSync('ed25519');
  const execs: string[] = [];
  const server = new Server({ hostKeys: [hostKey.private] }, (client: Connection) => {
    client.on('authentication', (ctx) => {
      if (ctx.username === 'u' && ctx.method === 'password' && ctx.password === password)
        return ctx.accept();
      ctx.reject(['password']);
    });
    client.on('ready', () => {
      client.on('session', (accept) => {
        const session = accept();
        session.on('exec', (acc, _rej, info) => {
          execs.push(info.command);
          const ch = acc();
          if (info.command.includes('/proc/uptime')) ch.write(STATS_OUT);
          else ch.write(`ran:${info.command}\n`);
          ch.exit(0);
          ch.end();
        });
      });
    });
    client.on('error', () => undefined);
  });
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', () => r()));
  return { port: (server.address() as AddressInfo).port, execs, close: () => server.close() };
}

// ---------------------------------------------------------------- 假 Vultr

const PLANS: VultrPlan[] = [
  {
    id: 'vc2-4c-8gb',
    vcpu_count: 4,
    ram: 8192,
    monthly_cost: 40,
    hourly_cost: 0.06,
    locations: ['nrt'],
  },
];

function fakeVultr() {
  const calls: { method: string; path: string }[] = [];
  let seq = 0;
  const fetchImpl = async (url: string, init?: RequestInit) => {
    const u = new URL(url);
    expect(u.host).toBe('vultr.invalid'); // 绝不打到真实 API
    const method = init?.method ?? 'GET';
    const path = u.pathname.replace(/^\/v2/u, '');
    calls.push({ method, path });
    const json = (x: unknown, status = 200) =>
      new Response(JSON.stringify(x), { status, headers: { 'content-type': 'application/json' } });
    if (method === 'GET' && path.startsWith('/plans')) return json({ plans: PLANS });
    if (method === 'POST' && path === '/instances')
      return json({ instance: { id: `inst-${++seq}` } }, 202);
    if (method === 'GET' && path.startsWith('/instances/'))
      return json({ instance: { id: path.split('/')[2], tags: ['srh-compute'] } });
    if (method === 'DELETE') return new Response(null, { status: 204 });
    return json({ error: 'unexpected' }, 400);
  };
  return { calls, fetchImpl };
}

// ---------------------------------------------------------------- 假算力节点

async function connectPc(t: TestApp, token: string) {
  const got: ComputeServerMsg[] = [];
  const box: { ws?: WebSocket } = {};
  const send = (x: unknown) => box.ws!.send(JSON.stringify(x));
  box.ws = await t.app.injectWS(
    '/api/v1/compute/ws',
    { headers: { authorization: `Bearer ${token}` } },
    {
      onInit: (socket) =>
        socket.on('message', (raw) => {
          const m = JSON.parse(raw.toString()) as ComputeServerMsg;
          got.push(m);
          if (m.type !== 'job.start') return;
          send({ type: 'job.status', jobId: m.jobId, status: 'running' });
          send({
            type: 'job.result',
            jobId: m.jobId,
            metrics: { wallSec: 0.5, cpuSec: 1, cores: 1 },
            results: m.payload!.cases.map((c) => ({
              index: c.index,
              ok: true,
              value: { y: Number(c.params.x) * 2 },
            })),
            files: [],
          });
          send({ type: 'job.status', jobId: m.jobId, status: 'succeeded', exitCode: 0 });
        }),
    },
  );
  send({
    type: 'hello',
    protocol: 1,
    agentVersion: '0.2.0',
    os: 'Windows 11',
    hardware: {
      cpu: 'Intel(R) Core(TM) Ultra 9 386H',
      cores: 16,
      memoryGb: 64,
      gpus: [],
      npu: { name: 'Intel AI Boost' },
    },
    devices: ['CPU', 'NPU'],
    services: [],
    executors: ['python'],
    labels: [],
    templates: [{ name: 'python-script', params: [] }],
    python: { version: '3.12.10', numpy: '2.2.0', scipy: '1.15.0', blas: 'mkl-sdl', mkl: true },
    science: { allowScripts: true },
  });
  const end = Date.now() + 5000;
  while (!got.some((m) => m.type === 'welcome')) {
    if (Date.now() > end) throw new Error('节点没上线');
    await new Promise((r) => setTimeout(r, 10));
  }
  return box.ws;
}

// ---------------------------------------------------------------- 夹具

let t: TestApp;
let project: Project;
let owner: Session;
let member: Session;
let tc: ToolContext;
let ssh: Awaited<ReturnType<typeof fakeSsh>>;
const vultr = fakeVultr();
const sockets: WebSocket[] = [];

async function call(name: string, args: Record<string, unknown>, ctx: ToolContext = tc) {
  const def = computeTools.find((d) => d.name === name);
  if (!def) throw new Error(`no tool ${name}`);
  return def.run(ctx, def.schema.parse(args)) as Promise<Record<string, unknown>>;
}

async function toolError(p: Promise<unknown>): Promise<string> {
  try {
    await p;
  } catch (err) {
    expect(err).toBeInstanceOf(ToolError);
    return (err as ToolError).message;
  }
  throw new Error('预期 ToolError');
}

async function addServer(s: Session, name: string) {
  const res = await s.req('POST', '/compute/hosts', {
    name,
    category: 'school',
    host: '127.0.0.1',
    port: ssh.port,
    username: 'u',
    authType: 'password',
    secret: 'pw-123456',
  });
  expect(res.statusCode).toBe(201);
  return res.json<{ host: ComputeHost }>().host ?? res.json<ComputeHost>();
}

async function answer(s: Session, decisionId: string, chosen: number) {
  const res = await s.req('POST', `/projects/${project.id}/decisions/${decisionId}/answer`, {
    chosen,
  });
  expect(res.statusCode).toBe(200);
}

beforeAll(async () => {
  t = await makeApp({
    COMPUTE_NODES_ENABLED: 'true',
    COMPUTE_SERVER_URL: 'http://srh.test',
    VULTR_API_KEY: 'test-key-not-real',
    VULTR_API_URL: 'http://vultr.invalid/v2',
    COMPUTE_CLOUD_BUDGET_USD_PER_DAY: '1',
    COMPUTE_CLOUD_REGION: 'nrt',
    COMPUTE_SSH_ALLOW_PRIVATE: 'true',
  });
  computeFor(t.config)!.provisioner!.fetchImpl = vultr.fetchImpl;
  ssh = await fakeSsh('pw-123456');
  const s = await setupProject(t.app, ['member']);
  project = s.project;
  owner = s.owner;
  member = s.others[0]!;
  const ctx = t.app.ctx;
  const ownerRef = { kind: 'user' as const, id: owner.user.id, name: owner.user.name };
  const root = await createMessage(ctx, {
    projectId: project.id,
    threadId: null,
    author: ownerRef,
    body: '你能看到我租用的云主机吗',
  });
  const { thread, sessionId } = await createProjectThread(ctx, {
    projectId: project.id,
    rootMessageId: root.id,
    title: '我的算力',
    workingForUserId: owner.user.id,
    actor: ownerRef,
  });
  const [threadRow] = await t.db.db.select().from(threads).where(eq(threads.id, thread.id));
  const [sessionRow] = await t.db.db
    .select()
    .from(agentSessions)
    .where(eq(agentSessions.id, sessionId));
  const [projectRow] = await t.db.db.select().from(projects).where(eq(projects.id, project.id));
  tc = {
    ctx,
    session: sessionRow!,
    project: projectRow!,
    thread: threadRow!,
    turnId: 'turn_test',
    actor: { kind: 'agent', id: sessionId, name: '研协' },
    requesterUserId: owner.user.id,
    visible: new Set(),
    setActivity: async () => {},
  };
}, 60_000);

afterEach(() => resetComputeConfirmations());

afterAll(async () => {
  for (const ws of sockets) ws.terminate();
  ssh?.close();
  await t?.close();
});

// ---------------------------------------------------------------- 用例

describe('agent 算力工具：注册', () => {
  it('协调者能看能交任务、不能跑命令；线程四个都有；关掉 COMPUTE_NODES_ENABLED 一个都不注册', () => {
    const coord = toolsFor(t.app.ctx, 'coordinator').map((d) => d.name);
    expect(coord).toEqual(
      expect.arrayContaining(['list_my_compute', 'submit_compute_job', 'get_compute_job']),
    );
    expect(coord).not.toContain('run_host_command');
    const thread = toolsFor(t.app.ctx, 'thread').map((d) => d.name);
    expect(thread).toEqual(
      expect.arrayContaining([
        'list_my_compute',
        'submit_compute_job',
        'get_compute_job',
        'run_host_command',
      ]),
    );
    const off = { ...t.app.ctx, config: { ...t.app.ctx.config, COMPUTE_NODES_ENABLED: false } };
    for (const role of ['coordinator', 'thread', 'personal'] as const) {
      const names = toolsFor(off, role).map((d) => d.name);
      for (const n of computeTools.map((d) => d.name)) expect(names).not.toContain(n);
    }
  });

  it('没有租用 / 销毁 / 开关机工具', () => {
    const all = computeTools.map((d) => d.name).join(' ');
    expect(all).not.toMatch(/rent|destroy|provision|halt|reboot/u);
  });
});

describe('agent 算力工具：list_my_compute', () => {
  it('只列发起成员自己的服务器和电脑，带实时负载；别的成员的看不到', async () => {
    const mine = await addServer(owner, '复旦登录节点');
    await addServer(member, '李四的服务器');
    const node = await owner.req('POST', '/compute/nodes', { name: '华硕 Duo', tier: 'pc' });
    expect(node.statusCode).toBe(201);
    sockets.push(await connectPc(t, node.json<ComputeNodeCreated>().token));

    const r = await call('list_my_compute', { with_stats: true });
    expect(r.member_user_id).toBe(owner.user.id);
    const servers = r.servers as {
      host_id: string;
      name: string;
      live?: { load_1_5_15: number[] };
    }[];
    expect(servers.map((s) => s.name)).toEqual(['复旦登录节点']);
    expect(servers[0]!.host_id).toBe(mine.id);
    expect(servers[0]!.live?.load_1_5_15).toEqual([1.5, 1.2, 0.9]);
    const pcs = r.pcs as { name: string; status: string; npu: string | null }[];
    expect(pcs).toEqual([
      expect.objectContaining({ name: '华硕 Duo', status: 'online', npu: 'Intel AI Boost' }),
    ]);
    expect(r.cloud_hosts).toEqual([]);
    // 结果里没有密码 / 私钥
    expect(JSON.stringify(r)).not.toContain('pw-123456');

    // 李四发起时只看到李四的
    const asMember = await call('list_my_compute', {}, { ...tc, requesterUserId: member.user.id });
    expect((asMember.servers as { name: string }[]).map((s) => s.name)).toEqual(['李四的服务器']);
    expect(asMember.pcs).toEqual([]);
  });

  it('协调者没有成员发起时不替任何人看；发起人不在课题里时拒绝', async () => {
    const coordTc: ToolContext = {
      ...tc,
      thread: null,
      session: { ...tc.session, role: 'coordinator' },
      requesterUserId: null,
    };
    expect(await toolError(call('list_my_compute', {}, coordTc))).toContain('没有发起成员');
    // 协调者有成员发起时可以看
    const ok = await call('list_my_compute', {}, { ...coordTc, requesterUserId: owner.user.id });
    expect((ok.servers as unknown[]).length).toBeGreaterThan(0);
    expect(
      await toolError(call('list_my_compute', {}, { ...tc, requesterUserId: 'usr_stranger' })),
    ).toContain('不在这个课题');
  });
});

describe('agent 算力工具：run_host_command', () => {
  async function hostId() {
    const r = await call('list_my_compute', {});
    return (r.servers as { host_id: string }[])[0]!.host_id;
  }

  it('第一次只发确认卡、不执行；主人点「运行」后同样的命令执行一次，卡片不能复用', async () => {
    const id = await hostId();
    const before = ssh.execs.length;
    const first = await call('run_host_command', { host_id: id, command: 'squeue -u u' });
    expect(first).toMatchObject({ needs_confirmation: true });
    expect(ssh.execs.length).toBe(before);
    const decisionId = first.decision_id as string;
    const [row] = await t.db.db.select().from(decisions).where(eq(decisions.id, decisionId));
    expect(row!.question).toContain('复旦登录节点');
    expect(row!.context).toContain('squeue -u u');

    // 成员还没点：不执行
    expect(
      await toolError(
        call('run_host_command', {
          host_id: id,
          command: 'squeue -u u',
          confirm_decision_id: decisionId,
        }),
      ),
    ).toContain('还没在确认卡上点选');

    await answer(owner, decisionId, 0);
    // 改了命令：不放行
    expect(
      await toolError(
        call('run_host_command', {
          host_id: id,
          command: 'rm -rf ~',
          confirm_decision_id: decisionId,
        }),
      ),
    ).toContain('不一样');
    const ran = await call('run_host_command', {
      host_id: id,
      command: 'squeue -u u',
      confirm_decision_id: decisionId,
    });
    expect(ran).toMatchObject({ exit_code: 0, stdout: 'ran:squeue -u u\n' });
    expect(ssh.execs.at(-1)).toBe('squeue -u u');
    // 一张卡只放行一次
    expect(
      await toolError(
        call('run_host_command', {
          host_id: id,
          command: 'squeue -u u',
          confirm_decision_id: decisionId,
        }),
      ),
    ).toContain('找不到这张确认卡');
  });

  it('别的成员替主人点确认不算；主人选「不要」不执行', async () => {
    const id = await hostId();
    const before = ssh.execs.length;
    const a = await call('run_host_command', { host_id: id, command: 'hostname' });
    await answer(member, a.decision_id as string, 0);
    expect(
      await toolError(
        call('run_host_command', {
          host_id: id,
          command: 'hostname',
          confirm_decision_id: a.decision_id,
        }),
      ),
    ).toContain('主人亲手点确认');

    const b = await call('run_host_command', { host_id: id, command: 'hostname' });
    await answer(owner, b.decision_id as string, 1);
    expect(
      await toolError(
        call('run_host_command', {
          host_id: id,
          command: 'hostname',
          confirm_decision_id: b.decision_id,
        }),
      ),
    ).toContain('没有同意');
    expect(ssh.execs.length).toBe(before);
  });

  it('不能对别的成员的主机发卡', async () => {
    const others = await call('list_my_compute', {}, { ...tc, requesterUserId: member.user.id });
    const theirs = (others.servers as { host_id: string }[])[0]!.host_id;
    expect(await toolError(call('run_host_command', { host_id: theirs, command: 'id' }))).toContain(
      '不是这位成员的',
    );
  });
});

describe('agent 算力工具：submit_compute_job', () => {
  const SCRIPT = 'def run(params):\n    return {"y": params["x"] * 2}\n';

  it('小任务直接在成员自己的电脑上算完，不发卡', async () => {
    const r = await call('submit_compute_job', {
      title: '小网格',
      script: SCRIPT,
      grid: { x: [1, 2] },
      placement: 'local',
      wait_seconds: 5,
    });
    expect(r.status).toBe('succeeded');
    expect(r.needs_confirmation).toBeUndefined();
    const got = await call('get_compute_job', { job_id: r.job_id });
    expect(got.status).toBe('succeeded');
    // 别的成员看不到这个任务
    expect(
      await toolError(
        call('get_compute_job', { job_id: r.job_id }, { ...tc, requesterUserId: member.user.id }),
      ),
    ).toContain('不存在');
  });

  it('要临时租云主机时先发卡、不开机；主人确认后同样参数才提交并开机', async () => {
    const args = {
      title: '大规模扫描',
      script: SCRIPT,
      grid: { x: [1, 2, 3] },
      cpu_hours: 3,
      mem_gb: 2,
      placement: 'cloud',
      wait_seconds: 0,
    };
    const first = await call('submit_compute_job', args);
    expect(first).toMatchObject({ needs_confirmation: true });
    expect((first.provision as { plan: string }).plan).toBe('vc2-4c-8gb');
    expect(vultr.calls.some((c) => c.method === 'POST')).toBe(false);
    const [row] = await t.db.db
      .select()
      .from(decisions)
      .where(eq(decisions.id, first.decision_id as string));
    expect(row!.context).toContain('vc2-4c-8gb');

    await answer(owner, first.decision_id as string, 0);
    // 改了网格：不放行
    expect(
      await toolError(
        call('submit_compute_job', {
          ...args,
          grid: { x: [1, 2, 3, 4] },
          confirm_decision_id: first.decision_id,
        }),
      ),
    ).toContain('不一样');
    const ok = await call('submit_compute_job', {
      ...args,
      confirm_decision_id: first.decision_id,
    });
    expect(ok.job_id).toBeTruthy();
    expect(ok.needs_confirmation).toBeUndefined();
    const end = Date.now() + 5000;
    while (!vultr.calls.some((c) => c.method === 'POST')) {
      if (Date.now() > end) throw new Error('没有开机');
      await new Promise((r) => setTimeout(r, 10));
    }
  });
});
