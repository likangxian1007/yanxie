#!/usr/bin/env node
/**
 * 云端按需开机真机端到端（docs/compute.md §6）：对一台已启动、开了 COMPUTE_NODES_ENABLED、
 * 配了 VULTR_API_KEY 与每日预算、COMPUTE_SERVER_URL 指向公网可达地址的研协：
 *
 *   1. 注册测试账号，添加并启动一个本机（pc）节点，跑固定基准测试；
 *   2. 提交一个声明约 2 CPU·小时、可上云的伊辛模型参数扫描（cores=4），调度器应临时开一台 Vultr；
 *   3. 记录时间线：开机 → 云节点接入 → 第一片开始 → 完成合并 → 自动销毁；
 *   4. 云节点一接入就在它上面跑同一个基准测试（扫描脚本开头先空等 warmupSec 秒，基准独占 CPU）；
 *   5. 无论成败，最后把仍在运行的自动实例手动销毁。
 *
 *   node tools/compute-node/e2e-vultr.mjs http://127.0.0.1:18788 <输出目录> [warmupSec]
 *
 * 本脚本不读 Vultr 密钥，只调研协的 API；输出里不含 IP、密钥或服务器公网地址。
 */
import { spawn } from 'node:child_process';
import { mkdirSync, writeFileSync, appendFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const SERVER = (process.argv[2] ?? 'http://127.0.0.1:18788').replace(/\/+$/u, '');
const OUT = process.argv[3] ?? join(process.cwd(), 'vultr-e2e-out');
const WARMUP = Number(process.argv[4] ?? 150);
const DEADLINE = Date.now() + 45 * 60_000;
const here = dirname(fileURLToPath(import.meta.url));
mkdirSync(OUT, { recursive: true });
const children = [];
let cookie = '';
const t0 = Date.now();
const out = { timeline: [], benchmarks: {} };

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
function mark(event, extra = {}) {
  const at = new Date().toISOString();
  const e = { at, tPlusSec: Math.round((Date.now() - t0) / 1000), event, ...extra };
  out.timeline.push(e);
  appendFileSync(join(OUT, 'timeline.jsonl'), JSON.stringify(e) + '\n');
  console.log(
    `[${at}] +${e.tPlusSec}s ${event}`,
    Object.keys(extra).length ? JSON.stringify(extra) : '',
  );
}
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
async function waitJob(id, ms = 600_000) {
  const end = Date.now() + ms;
  for (;;) {
    const d = await api('GET', `/compute/science-jobs/${id}`);
    if (['succeeded', 'failed', 'cancelled'].includes(d.job.status) && d.job.finishedAt) return d;
    if (Date.now() > end) throw new Error(`任务 ${id} 超时：${d.job.status}`);
    await sleep(1000);
  }
}
async function benchmark(nodeId) {
  const started = Date.now();
  const { job } = await api('POST', `/compute/nodes/${nodeId}/benchmark`);
  const d = await waitJob(job.id);
  const { nodes } = await api('GET', '/compute/nodes');
  const n = nodes.find((x) => x.id === nodeId);
  return {
    status: d.job.status,
    node: n?.name,
    tier: n?.tier,
    hardware: n
      ? {
          cpu: n.hardware?.cpu ?? null,
          cores: n.hardware?.cores ?? null,
          memoryGb: n.hardware?.memoryGb ?? null,
        }
      : null,
    python: n?.python ?? null,
    benchmark: n?.benchmark ?? null,
    jobWallSec: d.job.metrics?.wallSec ?? null,
    roundTripSec: Math.round((Date.now() - started) / 100) / 10,
    error: d.job.error,
  };
}

const ISING = [
  'import os, time',
  'import numpy as np',
  '',
  `WARMUP = ${WARMUP}  # 真机测试用：先空等，让基准测试独占 CPU`,
  "if WARMUP and not os.path.exists('.warm'):",
  "    open('.warm', 'w').close()",
  '    time.sleep(WARMUP)',
  '',
  'def run(p):',
  '    L = int(p["L"]); T = float(p["T"]); sweeps = int(p["sweeps"])',
  '    rng = np.random.default_rng(int(p["seed"]))',
  '    s = rng.choice(np.array([-1, 1], dtype=np.int8), size=(L, L))',
  '    ii, jj = np.indices((L, L))',
  '    masks = [((ii + jj) % 2) == c for c in (0, 1)]',
  '    es, ms = [], []',
  '    for k in range(sweeps):',
  '        for m in masks:',
  '            nb = np.roll(s, 1, 0) + np.roll(s, -1, 0) + np.roll(s, 1, 1) + np.roll(s, -1, 1)',
  '            dE = 2 * s * nb',
  '            flip = m & ((dE <= 0) | (rng.random((L, L)) < np.exp(-dE / T)))',
  '            s[flip] *= -1',
  '        if k >= sweeps // 2 and k % 10 == 0:',
  '            nb = np.roll(s, 1, 0) + np.roll(s, 1, 1)',
  '            es.append(float(-(s * nb).sum()) / (L * L))',
  '            ms.append(abs(float(s.mean())))',
  '    e = np.array(es); m = np.array(ms)',
  '    return {"energy": float(e.mean()), "magnetization": float(m.mean()),',
  '            "heat_capacity": float(e.var() * L * L / T ** 2),',
  '            "susceptibility": float(m.var() * L * L / T)}',
  '',
].join('\n');

let pcNodeId = null;
let jobId;
try {
  await api('POST', '/auth/register', {
    email: `vultr-e2e${Date.now()}@example.com`,
    name: 'Vultr E2E',
    password: 'password123',
  });
  const cloud0 = await api('GET', '/compute/cloud');
  mark('cloud-status', {
    enabled: cloud0.enabled,
    budget: cloud0.budgetPerDayUsd,
    region: cloud0.region,
  });
  if (!cloud0.enabled) throw new Error('服务端没有开启云端按需开机');

  const pc = await api('POST', '/compute/nodes', { name: '本机 PC', tier: 'pc' });
  pcNodeId = pc.node.id;
  const cfgFile = join(OUT, '..', 'pc-node.json');
  writeFileSync(
    cfgFile,
    JSON.stringify({
      server: SERVER,
      token: pc.token,
      name: '本机 PC',
      discover: false,
      python: process.env.SRH_E2E_PYTHON ?? 'python',
      allowScripts: true,
      labels: ['e2e', 'pc'],
    }),
  );
  const child = spawn(process.execPath, [join(here, 'index.mjs'), '--config', cfgFile], {
    stdio: ['ignore', 'pipe', 'pipe'],
    env: { ...process.env, SRH_NODE_TOKEN: '' },
  });
  child.stdout.on('data', (d) => appendFileSync(join(OUT, '..', 'pc-node.log'), d));
  child.stderr.on('data', (d) => appendFileSync(join(OUT, '..', 'pc-node.log'), d));
  children.push(child);
  for (let i = 0; i < 60; i++) {
    const { nodes } = await api('GET', '/compute/nodes');
    if (nodes.some((n) => n.id === pcNodeId && n.status === 'online' && n.python)) break;
    await sleep(1000);
  }
  mark('pc-node-online');

  out.benchmarks.local = await benchmark(pcNodeId);
  mark('pc-benchmark-done', {
    score: out.benchmarks.local.benchmark?.score,
    singleScore: out.benchmarks.local.benchmark?.singleScore,
    wallSec: out.benchmarks.local.jobWallSec,
  });

  const T = Array.from({ length: 16 }, (_, i) => Math.round((1.6 + i * 0.1) * 100) / 100);
  const { job } = await api('POST', '/compute/science-jobs', {
    title: '真机测试：二维伊辛模型温度扫描（Metropolis）',
    script: ISING,
    grid: { T, seed: [0, 1], L: [128], sweeps: [16000] },
    estimate: { cpuHours: 2, memGb: 1 },
    cores: 4,
    timeoutSec: 1800,
  });
  jobId = job.id;
  mark('job-submitted', { status: job.status, slices: job.slices.length, estimate: job.estimate });

  let instSeen = null;
  let cloudNodeId = null;
  let benchStarted = false;
  let firstSliceRunning = false;
  let jobDoneAt = null;
  let lastJob = job;
  for (;;) {
    if (Date.now() > DEADLINE) throw new Error('总时限 45 分钟已到');
    const [{ instances }, { nodes }, jd] = await Promise.all([
      api('GET', '/compute/cloud'),
      api('GET', '/compute/nodes'),
      api('GET', `/compute/science-jobs/${jobId}`),
    ]);
    lastJob = jd.job;
    const inst = instances[0];
    if (inst && inst.status !== instSeen) {
      instSeen = inst.status;
      mark(`instance-${inst.status}`, {
        plan: inst.plan,
        region: inst.region,
        hourlyUsd: inst.hourlyUsd,
        costUsd: inst.costUsd,
        error: inst.error,
      });
    }
    const cn = nodes.find((n) => n.tier === 'cloud' && n.status === 'online');
    if (cn && !cloudNodeId) {
      cloudNodeId = cn.id;
      mark('cloud-node-online', {
        name: cn.name,
        python: cn.python,
        hardware: { cores: cn.hardware?.cores, memoryGb: cn.hardware?.memoryGb },
      });
    }
    if (cloudNodeId && !benchStarted) {
      benchStarted = true;
      mark('cloud-benchmark-submitted');
      out.benchmarksPromise = benchmark(cloudNodeId)
        .then((b) => {
          out.benchmarks.cloud = b;
          mark('cloud-benchmark-done', {
            score: b.benchmark?.score,
            singleScore: b.benchmark?.singleScore,
            wallSec: b.jobWallSec,
            status: b.status,
            error: b.error,
          });
        })
        .catch((err) => mark('cloud-benchmark-failed', { error: err.message }));
    }
    const running = lastJob.slices.find((s) => s.status === 'running' || s.status === 'queued');
    if (running && !firstSliceRunning) {
      firstSliceRunning = true;
      mark('first-slice-dispatched', {
        node: running.nodeName,
        cases: running.caseEnd - running.caseStart,
      });
    }
    if (
      !jobDoneAt &&
      ['succeeded', 'failed', 'cancelled'].includes(lastJob.status) &&
      lastJob.finishedAt
    ) {
      jobDoneAt = Date.now();
      mark('job-finished', {
        status: lastJob.status,
        wallSec: lastJob.metrics?.wallSec,
        cpuSec: lastJob.metrics?.cpuSec,
        results: lastJob.results.length,
      });
    }
    if (jobDoneAt && (!inst || ['destroyed', 'failed'].includes(inst.status))) break;
    await sleep(3000);
  }
  if (out.benchmarksPromise) await out.benchmarksPromise;
  delete out.benchmarksPromise;

  const d = await api('GET', `/compute/science-jobs/${jobId}`);
  out.job = {
    status: d.job.status,
    caseCount: d.job.caseCount,
    estimate: d.job.estimate,
    metrics: d.job.metrics,
    slices: d.job.slices.map((s) => ({
      node: s.nodeName,
      cases: s.caseEnd - s.caseStart,
      status: s.status,
      metrics: s.metrics,
      error: s.error,
    })),
    summary: d.job.summary,
    results: d.job.results,
    error: d.job.error,
  };
  out.jobLogTail = d.log
    .split('\n')
    .filter((l) => !/https?:\/\//u.test(l))
    .slice(-40);
  const { decisions } = await api('GET', '/compute/decisions?limit=20');
  out.decisions = decisions;
  out.cloud = await api('GET', '/compute/cloud');
} catch (err) {
  mark('error', { message: err.message });
  process.exitCode = 1;
} finally {
  // 兜底：自动开的实例一律销毁
  try {
    const { instances } = await api('GET', '/compute/cloud');
    for (const i of instances)
      if (!['destroyed', 'failed'].includes(i.status)) {
        mark('fallback-destroy', { status: i.status });
        await api('POST', `/compute/cloud/instances/${i.id}/destroy`).catch((e) =>
          mark('fallback-destroy-failed', { error: e.message }),
        );
      }
    out.cloudFinal = await api('GET', '/compute/cloud');
  } catch (err) {
    mark('final-check-failed', { error: err.message });
  }
  writeFileSync(join(OUT, 'e2e-raw.json'), JSON.stringify(out, null, 2));
  for (const c of children) c.kill();
  console.log('E2E_OUT', OUT);
}
