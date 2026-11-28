#!/usr/bin/env node
/* global window, document -- page.evaluate 里跑在浏览器 */
/**
 * 组会录音转写本机端到端（docs/compute.md §5.5）：对一台已启动、COMPUTE_NODES_ENABLED=true 且托管了前端
 * （WEB_DIST_DIR）的研协，注册测试账号 → 建课题与一份空汇报 → 起一个开了本机网关、配了 Whisper 的节点
 * → 用无头浏览器打开汇报页，「录音转写」上传音频，插入汇报，截图。
 *
 *   node tools/compute-node/e2e-transcribe.mjs http://127.0.0.1:18788 <音频.wav> <截图目录> [whisperUrl] [device]
 *
 * 需要 playwright-core 和本机 Chromium（ms-playwright）；Whisper 服务需已启动（OVMS /v3/audio/transcriptions）。
 */
import { spawn } from 'node:child_process';
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';

const SERVER = (process.argv[2] ?? 'http://127.0.0.1:18788').replace(/\/+$/u, '');
const AUDIO = resolve(process.argv[3] ?? 'test.wav');
const SHOTS = resolve(process.argv[4] ?? 'shots');
const WHISPER = process.argv[5] ?? 'http://127.0.0.1:8002/v3/audio/transcriptions';
const DEVICE = process.argv[6] ?? 'NPU';
const here = dirname(fileURLToPath(import.meta.url));
const work = mkdtempSync(join(os.tmpdir(), 'srh-e2e-transcribe-'));
mkdirSync(SHOTS, { recursive: true });
let cookie = '';
let child;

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
  if (!res.ok) throw new Error(`${method} ${path} → ${res.status} ${text.slice(0, 300)}`);
  const set = res.headers.get('set-cookie');
  if (set) cookie = set.split(';')[0];
  return text ? JSON.parse(text) : null;
}

// playwright-core 不是任何包的直接依赖：优先按 PLAYWRIGHT_CORE 指定的路径加载
const require = createRequire(join(here, '..', '..', 'package.json'));
const { chromium } = require(process.env.PLAYWRIGHT_CORE ?? 'playwright-core');

const out = {};
let browser;
try {
  const email = `mt${Date.now()}@example.com`;
  const password = 'password123';
  await api('POST', '/auth/register', { email, name: '组会测试', password });
  const project = await api('POST', '/projects', { name: '图自监督学习' });
  const pid = project.id ?? project.project?.id;
  const now = new Date();
  const report = await api('POST', `/projects/${pid}/reports`, {
    title: '第 12 周组会',
    periodStart: new Date(now.getTime() - 7 * 864e5).toISOString(),
    periodEnd: now.toISOString(),
    generate: false,
  });
  await api('PATCH', `/projects/${pid}/reports/${report.id}`, {
    content: '## 本周进展\n\n- 完成基线复现\n\n## 下周计划\n\n- 做消融实验\n',
  });
  const node = await api('POST', '/compute/nodes', { name: '我的电脑', tier: 'pc' });
  const cfg = {
    server: SERVER,
    token: node.token,
    name: '我的电脑',
    discover: false,
    labels: ['e2e'],
    gateway: {
      enabled: true,
      port: 47831,
      origins: [SERVER],
      whisperUrl: WHISPER,
      whisperModel: 'whisper',
      whisperDevice: DEVICE,
    },
  };
  const file = join(work, 'node.json');
  writeFileSync(file, JSON.stringify(cfg));
  child = spawn(process.execPath, [join(here, 'index.mjs'), '--config', file], {
    stdio: ['ignore', 'pipe', 'pipe'],
    env: { ...process.env, SRH_NODE_TOKEN: '' },
  });
  child.stdout.on('data', (d) => process.stdout.write(`  [node] ${d}`));
  child.stderr.on('data', (d) => process.stdout.write(`  [node!] ${d}`));
  for (let i = 0; i < 60; i++) {
    try {
      const h = await (await fetch('http://127.0.0.1:47831/health')).json();
      if (h.nodeId) {
        out.health = { transcription: h.transcription, device: h.transcriptionDevice };
        break;
      }
    } catch {
      // 还没起来
    }
    await sleep(1000);
  }
  console.log('网关', JSON.stringify(out.health));

  browser = await chromium.launch({ headless: true });
  const shoot = async (page, name) => {
    await page.screenshot({ path: join(SHOTS, name) });
    console.log('截图', name);
  };
  for (const v of [
    { name: 'desktop', width: 1440, height: 900, scheme: 'light' },
    { name: 'mobile', width: 390, height: 844, scheme: 'dark' },
  ]) {
    const ctx = await browser.newContext({
      viewport: { width: v.width, height: v.height },
      colorScheme: v.scheme,
      deviceScaleFactor: 2,
      locale: 'zh-CN',
    });
    const page = await ctx.newPage();
    page.on('console', (m) => {
      if (m.type() === 'error' || m.type() === 'warning') console.log('  [page]', m.text());
    });
    page.on('requestfailed', (r) => console.log('  [reqfail]', r.url(), r.failure()?.errorText));
    await page.goto(`${SERVER}/login`);
    await page.getByLabel(/邮箱/u).fill(email);
    await page.getByLabel(/密码/u).first().fill(password);
    await page.getByRole('button', { name: /登录/u }).click();
    await page.waitForURL((u) => !u.pathname.includes('/login'), { timeout: 30_000 });
    await page.goto(`${SERVER}/p/${pid}/reports/${report.id}`);
    await page.getByRole('button', { name: '更多操作' }).first().waitFor({ timeout: 30_000 });
    if (v.name === 'desktop') {
      await page.getByRole('button', { name: '录音转写' }).click();
    } else {
      await page.getByRole('button', { name: '更多操作' }).click();
      await page.getByRole('menuitem', { name: '录音转写' }).click();
    }
    await page
      .getByText('本机转写已就绪')
      .waitFor({ timeout: 15_000 })
      .catch(async (e) => {
        await shoot(page, `debug-${v.name}.png`);
        throw e;
      });
    await shoot(page, `${v.name === 'desktop' ? '01' : '05'}-${v.name}-就绪.png`);
    const t0 = Date.now();
    await page.getByLabel('选择录音文件').setInputFiles(AUDIO);
    await sleep(600);
    await shoot(page, `${v.name === 'desktop' ? '02' : '06'}-${v.name}-转写中.png`);
    await page.getByLabel('转写原文').waitFor({ timeout: 600_000 });
    const wall = Date.now() - t0;
    const stats = await page.locator('dl').first().innerText();
    const text = await page.getByLabel('转写原文').inputValue();
    out[v.name] = { wallMs: wall, stats: stats.replace(/\s+/gu, ' '), chars: text.length };
    console.log('转写完成', JSON.stringify(out[v.name]));
    await shoot(page, `${v.name === 'desktop' ? '03' : '07'}-${v.name}-结果.png`);
    if (v.name === 'desktop') {
      await page.getByRole('button', { name: '插入汇报' }).click();
      await page.getByText('已插入汇报末尾').first().waitFor({ timeout: 15_000 });
      for (let i = 0; i < 30; i++) {
        const r = await api('GET', `/projects/${pid}/reports/${report.id}`);
        if (r.content.includes('## 组会录音转写')) break;
        await sleep(500);
      }
      await sleep(800);
      await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight));
      await sleep(400);
      await shoot(page, '04-desktop-已插入汇报.png');
      const saved = await api('GET', `/projects/${pid}/reports/${report.id}`);
      out.saved = {
        hasSection: saved.content.includes('## 组会录音转写'),
        length: saved.content.length,
      };
    }
    await ctx.close();
  }

  // 服务不在时的状态：停掉节点再打开
  child.kill();
  await sleep(1500);
  {
    const ctx = await browser.newContext({
      viewport: { width: 1440, height: 900 },
      colorScheme: 'dark',
      deviceScaleFactor: 2,
    });
    const page = await ctx.newPage();
    await page.goto(`${SERVER}/login`);
    await page.getByLabel(/邮箱/u).fill(email);
    await page.getByLabel(/密码/u).first().fill(password);
    await page.getByRole('button', { name: /登录/u }).click();
    await page.waitForURL((u) => !u.pathname.includes('/login'), { timeout: 30_000 });
    await page.goto(`${SERVER}/p/${pid}/reports/${report.id}`);
    await page.getByRole('button', { name: '录音转写' }).click();
    await page.getByText('本机转写服务未启动').waitFor({ timeout: 15_000 });
    await shoot(page, '08-desktop-暗色-服务未启动.png');
    out.unavailableShown = true;
    await ctx.close();
  }
  console.log('结果', JSON.stringify(out));
} catch (err) {
  console.error('失败', err);
  process.exitCode = 1;
} finally {
  await browser?.close();
  child?.kill();
}
