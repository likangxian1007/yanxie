#!/usr/bin/env node
/**
 * 科研计算本机端到端（docs/compute.md §5）：对一台已启动、COMPUTE_NODES_ENABLED=true 的研协，
 * 注册一个测试账号，添加 3 个节点（1 个个人电脑 + 2 个 private，都跑在本机），起 3 个节点进程，
 * 然后：基准测试 → 本机参数扫描 → 大任务切片到两个节点 → 本机网关 /health 与 /jobs。
 *
 *   node tools/compute-node/e2e-science.mjs http://127.0.0.1:18788
 *
 * 不会联系 Vultr（服务端没配 VULTR_API_KEY 就不会开机）。需要本机 Python + numpy。
 */
import { spawn } from 'node:child_process';
import { mkdtempSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const SERVER = (process.argv[2] ?? 'http://127.0.0.1:18788').replace(/\/+$/u, '');
const GW_PORT = Number(process.argv[3] ?? 47831);
const here = dirname(fileURLToPath(import.meta.url));
const work = mkdtempSync(join(os.tmpdir(), 'srh-e2e-nodes-'));
const children = [];
let cookie = '';

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function api(method, path, body) {
  const res = await fetch(`${SERVER}/api/v1${path}`, {
    method,
    headers: {
      ...(body ? { 'content-type': 'application/json' } : {}),
      ...(cookie ? { cookie } : {}),
      origin: SERVER,
    },
    ...(body ? { body: JSON.stringify(body) } : {}),
  });
  const text = await res.text();
  const json = text ? JSON.parse(text) : null;
  if (!res.ok) throw new Error(`${method} ${path} → ${res.status} ${text.slice(0, 300)}`);
  const set = res.headers.get('set-cookie');
  if (set) cookie = set.split(';')[0];
  return json;
}

async function waitJob(id, ms = 300_000) {
  const end = Date.now() + ms;
  for (;;) {
    const d = await api('GET', `/compute/science-jobs/${id}`);
    if (['succeeded', 'failed', 'cancelled'].includes(d.job.status) && d.job.finishedAt) return d;
    if (Date.now() > end) throw new Error(`任务 ${id} 超时：${d.job.status}`);
    await sleep(1000);
  }
}

function startNode(name, token, extra = {}) {
  const cfg = {
    server: SERVER,
    token,
    name,
    discover: false,
    python: process.env.SRH_E2E_PYTHON ?? 'python',
    allowScripts: true,
    maxCores: extra.maxCores ?? 4,
    labels: ['e2e'],
    ...extra,
  };
  const file = join(work, `${name}.json`);
  writeFileSync(file, JSON.stringify(cfg));
  const child = spawn(process.execPath, [join(here, 'index.mjs'), '--config', file], {
    stdio: ['ignore', 'pipe', 'pipe'],
    env: { ...process.env, SRH_NODE_TOKEN: '' },
  });
  child.stdout.on('data', (d) => process.stdout.write(`  [${name}] ${d}`));
  child.stderr.on('data', (d) => process.stdout.write(`  [${name}!] ${d}`));
  children.push(child);
}

const out = {};
try {
  const email = `e2e${Date.now()}@example.com`;
  await api('POST', '/auth/register', { email, name: 'E2E', password: 'password123' });
  const pc = await api('POST', '/compute/nodes', { name: 'e2e-本机', tier: 'pc' });
  const p1 = await api('POST', '/compute/nodes', { name: 'e2e-私域1', tier: 'private' });
  const p2 = await api('POST', '/compute/nodes', { name: 'e2e-私域2', tier: 'private' });
  startNode('e2e-本机', pc.token, {
    maxCores: 4,
    gateway: { enabled: true, port: GW_PORT, origins: [SERVER] },
  });
  startNode('e2e-私域1', p1.token, { maxCores: 2 });
  startNode('e2e-私域2', p2.token, { maxCores: 2 });
  for (let i = 0; i < 60; i++) {
    const { nodes } = await api('GET', '/compute/nodes');
    if (nodes.filter((n) => n.status === 'online' && n.python).length >= 3) break;
    await sleep(1000);
  }
  const { nodes } = await api('GET', '/compute/nodes');
  out.nodes = nodes.map((n) => ({
    name: n.name,
    online: n.status === 'online',
    python: n.python,
    allowScripts: n.allowScripts,
  }));
  console.log('节点', JSON.stringify(out.nodes));

  // 1) 基准测试（三个节点各一次）
  for (const n of [pc, p1, p2]) {
    const { job } = await api('POST', `/compute/nodes/${n.node.id}/benchmark`);
    const d = await waitJob(job.id);
    console.log('基准', d.job.status, d.job.summary);
  }
  const after = (await api('GET', '/compute/nodes')).nodes;
  out.benchmarks = after.filter((n) => n.benchmark).map((n) => ({ name: n.name, ...n.benchmark }));

  // 2) 本机参数扫描（小任务，调度器应留在本机）
  const sweep = await api('POST', '/compute/science-jobs', {
    title: 'e2e 伊辛链能量扫描',
    script: [
      'import numpy as np',
      'def run(p):',
      '    rng = np.random.default_rng(int(p["seed"]))',
      '    s = rng.choice([-1, 1], size=4000)',
      '    T = float(p["T"])',
      '    for _ in range(200):',
      '        i = rng.integers(0, s.size, 4000)',
      '        dE = 2 * s[i] * (np.roll(s, 1)[i] + np.roll(s, -1)[i])',
      '        flip = (dE <= 0) | (rng.random(4000) < np.exp(-dE / T))',
      '        s[i[flip]] *= -1',
      '    return {"energy": float(-(s * np.roll(s, 1)).mean()), "m": float(abs(s.mean()))}',
      '',
    ].join('\n'),
    grid: { T: [0.5, 1, 1.5, 2, 2.5, 3], seed: [0, 1] },
  });
  const sd = await waitJob(sweep.job.id);
  out.localSweep = { status: sd.job.status, slices: sd.job.slices, summary: sd.job.summary };
  console.log('本机扫描', sd.job.status, '\n', sd.job.summary);

  // 3) 大任务：声明 2 CPU·小时，调度器应切片分给两个 private 节点
  const big = await api('POST', '/compute/science-jobs', {
    title: 'e2e 蒙特卡洛切片',
    script:
      'import numpy as np, json, os\n' +
      'def run(p):\n' +
      '    g = np.random.default_rng(int(p["k"]))\n' +
      '    x = g.random((200000, 2))\n' +
      '    pi = 4 * float(((x * x).sum(1) <= 1).mean())\n' +
      '    os.makedirs("out", exist_ok=True)\n' +
      '    open(f"out/k{p[\'k\']}.txt", "w").write(str(pi))\n' +
      '    return {"pi": pi}\n',
    grid: { k: Array.from({ length: 16 }, (_, i) => i) },
    estimate: { cpuHours: 2, memGb: 1 },
  });
  const bd = await waitJob(big.job.id);
  out.slicedSweep = {
    status: bd.job.status,
    slices: bd.job.slices.map((s) => ({
      node: s.nodeName,
      cases: s.caseEnd - s.caseStart,
      status: s.status,
      metrics: s.metrics,
    })),
    files: bd.job.files.length,
    summary: bd.job.summary,
  };
  console.log(
    '切片扫描',
    bd.job.status,
    JSON.stringify(out.slicedSweep.slices),
    '\n',
    bd.job.summary,
  );
  const { decisions } = await api('GET', '/compute/decisions?limit=10');
  out.decisions = decisions
    .filter((d) => d.task.startsWith('science'))
    .map((d) => ({
      task: d.task,
      ok: d.ok,
      reason: d.reason,
      estimateSec: d.estimateSec,
      estimateCostUsd: d.estimateCostUsd,
    }));

  // 4) 本机网关
  const gw = `http://127.0.0.1:${GW_PORT}`;
  const health = await (await fetch(`${gw}/health`, { headers: { origin: SERVER } })).json();
  const { token } = await api('GET', `/compute/gateway/token?nodeId=${pc.node.id}`);
  const unauth = (
    await fetch(`${gw}/jobs`, { method: 'POST', headers: { origin: SERVER }, body: '{}' })
  ).status;
  const evil = (await fetch(`${gw}/health`, { headers: { origin: 'https://evil.example' } }))
    .status;
  const sub = await (
    await fetch(`${gw}/jobs`, {
      method: 'POST',
      headers: {
        origin: SERVER,
        authorization: `Bearer ${token}`,
        'content-type': 'application/json',
      },
      body: JSON.stringify({
        script:
          'import numpy as np\ndef run(p):\n    return {"det": float(np.linalg.det(np.eye(3) * p["a"]))}\n',
        grid: { a: [1, 2, 3] },
      }),
    })
  ).json();
  let gj;
  for (let i = 0; i < 60; i++) {
    gj = (
      await (
        await fetch(`${gw}/jobs/${sub.job.id}`, { headers: { authorization: `Bearer ${token}` } })
      ).json()
    ).job;
    if (gj.status !== 'running') break;
    await sleep(500);
  }
  out.gateway = {
    healthNode: health.nodeId === pc.node.id,
    python: health.python,
    unauthorized: unauth,
    foreignOrigin: evil,
    localJob: {
      status: gj.status,
      results: gj.result?.results?.map((r) => r.value),
      metrics: gj.result?.metrics,
    },
  };
  console.log('网关', JSON.stringify(out.gateway));
  writeFileSync(join(work, 'e2e-result.json'), JSON.stringify(out, null, 2));
  console.log('E2E_RESULT', join(work, 'e2e-result.json'));
} catch (err) {
  console.error('E2E 失败：', err.message);
  process.exitCode = 1;
} finally {
  for (const c of children) c.kill();
}
