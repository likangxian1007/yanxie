#!/usr/bin/env node
/**
 * 研协算力节点（docs/compute.md §4）：零依赖、零构建，Node.js ≥ 22（自带 WebSocket）。
 *
 *   node index.mjs --server https://研协地址 --token <节点令牌>
 *   node index.mjs --config config.json
 *
 * 主动外连主站 /api/v1/compute/ws（只出不进），上报硬件与负载，把主站发来的推理请求转发到
 * 本机声明的 OpenAI 兼容服务（OpenVINO Model Server / Ollama / vLLM …），并只执行本地配置里
 * 声明过的任务模板（参数逐个校验，不经过 shell）。
 */
import { spawn, execFile } from 'node:child_process';
import { createHash, createHmac, timingSafeEqual } from 'node:crypto';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import {
  copyFile,
  mkdir,
  mkdtemp,
  readdir,
  readFile,
  realpath,
  rm,
  stat,
  writeFile,
} from 'node:fs/promises';
import http from 'node:http';
import os from 'node:os';
import { dirname, isAbsolute, join, relative, resolve, sep } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

export const AGENT_VERSION = '0.2.0';
const PROTOCOL = 1;
const HEARTBEAT_MS = 5_000;
/** 收到过主站的 heartbeat.ack 后，这么久没收到主站任何消息就当连接半开，主动断开重连 */
const SERVER_SILENT_MS = Number(process.env.SRH_SERVER_SILENT_MS) || 20_000;
/** 科研任务的结果与终态发出后保留多久，供重连补发 */
const RELIABLE_KEEP_MS = 3 * 60_000;
const MAX_JOBS = 2;
export const GATEWAY_PORT = 47831;
export const TEMPLATE_SCRIPT = 'python-script';
export const TEMPLATE_BENCHMARK = 'science-benchmark';

const log = (...a) => console.log(`[${new Date().toLocaleTimeString()}]`, ...a);
const warn = (...a) => console.warn(`[${new Date().toLocaleTimeString()}]`, ...a);

// ---------------------------------------------------------------- 配置

/** 解析命令行：--key value / --flag */
export function parseArgs(argv) {
  const out = {};
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (!a.startsWith('--')) continue;
    const key = a.slice(2);
    const next = argv[i + 1];
    if (next === undefined || next.startsWith('--')) out[key] = true;
    else {
      out[key] = next;
      i++;
    }
  }
  return out;
}

/** "--llm http://127.0.0.1:8000/v3,qwen3-4b,GPU" → 服务声明 */
export function parseServiceArg(kind, spec) {
  const [baseUrl, model, device] = String(spec).split(',');
  if (!baseUrl || !/^https?:\/\//u.test(baseUrl)) throw new Error(`--${kind} 需要 http 地址`);
  return {
    kind,
    baseUrl: baseUrl.replace(/\/+$/u, ''),
    model: model || null,
    device: device || null,
  };
}

/** --enroll 换来的节点令牌存在状态文件里（重启后直接用） */
function readState(args, cfg) {
  const f = resolve(
    typeof args.state === 'string' ? args.state : (cfg.stateFile ?? 'srh-node-state.json'),
  );
  try {
    return JSON.parse(readFileSync(f, 'utf8'));
  } catch {
    return {};
  }
}

export function loadConfig(argv = process.argv.slice(2), env = process.env) {
  const args = parseArgs(argv);
  const here = dirname(fileURLToPath(import.meta.url));
  const file =
    typeof args.config === 'string'
      ? resolve(args.config)
      : [resolve('srh-node.json'), resolve(here, 'config.json')].find((f) => existsSync(f));
  let cfg = {};
  if (file) {
    try {
      cfg = JSON.parse(readFileSync(file, 'utf8').replace(/^\uFEFF/u, ''));
    } catch (err) {
      throw new Error(`读取配置 ${file} 失败：${err.message}`, { cause: err });
    }
  }
  const services = Array.isArray(cfg.services)
    ? cfg.services.map((s) => ({
        kind: s.kind,
        baseUrl: String(s.baseUrl ?? '').replace(/\/+$/u, ''),
        model: s.model ?? null,
        device: s.device ?? null,
        apiKey: s.apiKey ?? null,
      }))
    : [];
  if (typeof args.llm === 'string') services.push(parseServiceArg('llm', args.llm));
  if (typeof args.embedding === 'string')
    services.push(parseServiceArg('embedding', args.embedding));
  return {
    file: file ?? null,
    server: String(args.server ?? cfg.server ?? env.SRH_SERVER ?? '').replace(/\/+$/u, ''),
    token: String(
      args.token ?? cfg.token ?? env.SRH_NODE_TOKEN ?? readState(args, cfg).token ?? '',
    ),
    name: typeof args.name === 'string' ? args.name : (cfg.name ?? null),
    labels: Array.isArray(cfg.labels) ? cfg.labels.map(String) : [],
    services,
    discover: args['no-discover'] ? false : cfg.discover !== false,
    device: typeof args.device === 'string' ? args.device : (cfg.device ?? null),
    jobs: cfg.jobs && typeof cfg.jobs === 'object' ? cfg.jobs : {},
    jobsCwd: cfg.jobsCwd ? resolve(file ? dirname(file) : '.', cfg.jobsCwd) : process.cwd(),
    python: typeof args.python === 'string' ? args.python : (cfg.python ?? null),
    once: Boolean(args.once),
    /** 研协本机助手（桌面客户端，docs/desktop-client.md）：托盘、本机控制台、能力开关、电脑控制 */
    desktop: Boolean(args.desktop || env.SRH_DESKTOP === '1'),
    // 科研计算（docs/compute.md §5）
    allowScripts: Boolean(args['allow-scripts'] || cfg.allowScripts === true),
    maxCores:
      Number(args['max-cores'] ?? cfg.maxCores) > 0
        ? Number(args['max-cores'] ?? cfg.maxCores)
        : null,
    dataDirs: Array.isArray(cfg.dataDirs)
      ? cfg.dataDirs.map((d) => resolve(file ? dirname(file) : '.', String(d)))
      : [],
    workRoot: cfg.workRoot
      ? resolve(file ? dirname(file) : '.', cfg.workRoot)
      : join(os.tmpdir(), 'srh-compute-jobs'),
    keepWorkDirs: cfg.keepWorkDirs === true,
    pricePerHourUsd:
      Number(args.price ?? cfg.pricePerHourUsd) >= 0 &&
      (args.price ?? cfg.pricePerHourUsd) !== undefined
        ? Number(args.price ?? cfg.pricePerHourUsd)
        : null,
    cloudInstanceId:
      typeof args['cloud-instance'] === 'string'
        ? args['cloud-instance']
        : (cfg.cloudInstanceId ?? null),
    enroll: typeof args.enroll === 'string' ? args.enroll : (env.SRH_ENROLL ?? null),
    stateFile: resolve(
      typeof args.state === 'string' ? args.state : (cfg.stateFile ?? 'srh-node-state.json'),
    ),
    gateway: {
      enabled: Boolean(args.gateway || cfg.gateway?.enabled === true),
      port: Number(args['gateway-port'] ?? cfg.gateway?.port) || GATEWAY_PORT,
      origins: Array.isArray(cfg.gateway?.origins) ? cfg.gateway.origins.map(String) : [],
      whisperUrl: cfg.gateway?.whisperUrl
        ? String(cfg.gateway.whisperUrl).replace(/\/+$/u, '')
        : null,
      whisperModel: cfg.gateway?.whisperModel ?? null,
      /** 转写跑在哪块芯片上（NPU / GPU / CPU），只用于界面显示 */
      whisperDevice: cfg.gateway?.whisperDevice ? String(cfg.gateway.whisperDevice) : null,
    },
  };
}

// ---------------------------------------------------------------- 任务模板

const SAFE_STRING = /^[\w.\-:/@+=,\u4e00-\u9fff]{1,200}$/u;

function paramSpec(spec) {
  if (Array.isArray(spec)) return { type: 'enum', values: spec.map(String), required: true };
  if (typeof spec === 'string') return { type: spec, required: true };
  if (spec && typeof spec === 'object') {
    const s = paramSpec(spec.values ?? spec.type ?? 'string');
    return {
      ...s,
      required: spec.required ?? spec.default === undefined,
      default: spec.default,
      label: spec.label,
    };
  }
  return { type: 'string', required: true };
}

function checkValue(name, spec, raw) {
  const v = String(raw);
  switch (spec.type) {
    case 'int':
      if (!/^-?\d{1,12}$/u.test(v)) throw new Error(`参数 ${name} 必须是整数`);
      return v;
    case 'number':
      if (!/^-?\d{1,12}(\.\d{1,8})?$/u.test(v)) throw new Error(`参数 ${name} 必须是数字`);
      return v;
    case 'enum':
      if (!spec.values.includes(v))
        throw new Error(`参数 ${name} 只能是 ${spec.values.join(' / ')}`);
      return v;
    case 'path':
      if (!/^[\w.\-/\\: \u4e00-\u9fff]{1,400}$/u.test(v) || v.split(/[\\/]/u).includes('..'))
        throw new Error(`参数 ${name} 不是允许的路径`);
      return v;
    default:
      if (!SAFE_STRING.test(v)) throw new Error(`参数 ${name} 含有不允许的字符`);
      return v;
  }
}

/** hello 里声明的模板（不含命令本身） */
export function templateList(jobs) {
  return Object.entries(jobs ?? {}).map(([name, t]) => ({
    name,
    ...(t.description ? { description: String(t.description) } : {}),
    params: Object.entries(t.params ?? {}).map(([p, spec]) => {
      const s = paramSpec(spec);
      return { name: p, required: s.required, ...(s.label ? { label: s.label } : {}) };
    }),
  }));
}

/**
 * 按模板生成要执行的命令。只接受配置里声明过的模板与参数；参数按类型校验后整体替换
 * 命令数组里的 {参数名}，命令以参数数组启动、不经过 shell。不合法就抛错（任务被拒绝）。
 */
export function buildJobCommand(jobs, name, params = {}) {
  if (!Object.prototype.hasOwnProperty.call(jobs ?? {}, name))
    throw new Error(`本节点没有声明任务模板「${name}」，已拒绝`);
  const t = jobs[name];
  if (!Array.isArray(t.command) || !t.command.length || typeof t.command[0] !== 'string')
    throw new Error(`任务模板「${name}」的 command 必须是非空数组`);
  const specs = Object.fromEntries(
    Object.entries(t.params ?? {}).map(([k, v]) => [k, paramSpec(v)]),
  );
  for (const k of Object.keys(params))
    if (!Object.prototype.hasOwnProperty.call(specs, k))
      throw new Error(`参数 ${k} 不在模板白名单里，已拒绝`);
  const values = {};
  for (const [k, spec] of Object.entries(specs)) {
    if (params[k] !== undefined && params[k] !== '') values[k] = checkValue(k, spec, params[k]);
    else if (spec.default !== undefined) values[k] = checkValue(k, spec, spec.default);
    else if (spec.required) throw new Error(`缺少参数 ${k}`);
  }
  const argv = [];
  for (const part of t.command) {
    const names = [...String(part).matchAll(/\{(\w+)\}/gu)].map((m) => m[1]);
    if (names.some((n) => !Object.prototype.hasOwnProperty.call(specs, n)))
      throw new Error(`任务模板「${name}」引用了未声明的参数`);
    if (names.some((n) => values[n] === undefined)) continue; // 可选参数没给：整段省略
    argv.push(String(part).replace(/\{(\w+)\}/gu, (_, n) => values[n]));
  }
  return {
    cmd: argv[0],
    args: argv.slice(1),
    cwd: t.cwd ?? null,
    timeoutSec: Number(t.timeoutSec) > 0 ? Number(t.timeoutSec) : 3600,
  };
}

// ---------------------------------------------------------------- 硬件探测

function run(cmd, args, timeout = 15_000) {
  return new Promise((res) => {
    execFile(cmd, args, { timeout, windowsHide: true, maxBuffer: 4 << 20 }, (err, stdout) =>
      res(err ? null : String(stdout)),
    );
  });
}

const ps = (script, timeout) =>
  run('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', script], timeout);

const VIRTUAL_GPU =
  /idd|virtual|remote|basic (display|render)|parsec|mirage|vmware|hyper-v|citrix/iu;

function vendorOf(name, compat = '') {
  const s = `${name} ${compat}`;
  if (/nvidia/iu.test(s)) return 'NVIDIA';
  if (/intel/iu.test(s)) return 'Intel';
  if (/amd|radeon|advanced micro/iu.test(s)) return 'AMD';
  if (/apple/iu.test(s)) return 'Apple';
  return compat || 'unknown';
}

async function nvidiaGpus() {
  const out = await run('nvidia-smi', [
    '--query-gpu=name,memory.total',
    '--format=csv,noheader,nounits',
  ]);
  if (!out) return [];
  return out
    .trim()
    .split(/\r?\n/u)
    .filter(Boolean)
    .map((l) => {
      const [name, mem] = l.split(',').map((x) => x.trim());
      return { vendor: 'NVIDIA', name, memoryGb: Math.round((Number(mem) / 1024) * 10) / 10 };
    });
}

async function detectHardware() {
  const cpus = os.cpus();
  const hw = {
    cpu: (cpus[0]?.model ?? '').replace(/\s+/gu, ' ').trim(),
    cores: cpus.length,
    memoryGb: Math.round((os.totalmem() / 1024 ** 3) * 10) / 10,
    gpus: [],
    npu: null,
  };
  let osName = `${os.type()} ${os.release()} ${os.arch()}`;
  const nv = await nvidiaGpus();
  if (process.platform === 'win32') {
    const out = await ps(
      "$ErrorActionPreference='SilentlyContinue';" +
        '$g=@(Get-CimInstance Win32_VideoController | Select-Object Name,AdapterCompatibility,AdapterRAM);' +
        "$n=@(Get-PnpDevice -PresentOnly | Where-Object { $_.Class -eq 'ComputeAccelerator' -or $_.FriendlyName -match 'AI Boost|\\bNPU\\b|Neural Processing' } | Sort-Object { $_.Class -ne 'ComputeAccelerator' } | Select-Object -ExpandProperty FriendlyName);" +
        '$o=(Get-CimInstance Win32_OperatingSystem).Caption;' +
        '@{gpus=$g;npu=$n;os=$o} | ConvertTo-Json -Compress -Depth 4',
      20_000,
    );
    try {
      const j = JSON.parse(out ?? 'null');
      if (j?.os) osName = `${j.os} ${os.arch()}`;
      for (const g of [].concat(j?.gpus ?? [])) {
        if (!g?.Name || VIRTUAL_GPU.test(g.Name)) continue;
        const vendor = vendorOf(g.Name, g.AdapterCompatibility ?? '');
        if (vendor === 'NVIDIA' && nv.length) continue; // nvidia-smi 的显存更准
        hw.gpus.push({
          vendor,
          name: g.Name,
          // 核显共用内存：不报显存；AdapterRAM 是 32 位字段，最多 4 GB
          memoryGb:
            vendor === 'Intel' || !g.AdapterRAM
              ? null
              : Math.round((g.AdapterRAM / 1024 ** 3) * 10) / 10,
        });
      }
      const npu = [].concat(j?.npu ?? []).find(Boolean);
      if (npu) hw.npu = { name: npu };
    } catch {
      /* 探测失败就少报一点 */
    }
  } else if (process.platform === 'linux') {
    const lspci = (await run('lspci', [])) ?? '';
    for (const l of lspci.split('\n')) {
      const m = /(VGA compatible controller|3D controller|Display controller): (.+)$/u.exec(l);
      if (m && !(nv.length && /nvidia/iu.test(m[2])))
        hw.gpus.push({ vendor: vendorOf(m[2]), name: m[2].trim(), memoryGb: null });
      const n =
        /(Processing accelerators|System peripheral).*: (.*(NPU|Neural|AI Boost).*)$/iu.exec(l);
      if (n) hw.npu = { name: n[2].trim() };
    }
    if (!hw.npu && existsSync('/dev/accel/accel0')) hw.npu = { name: 'NPU (/dev/accel/accel0)' };
    try {
      const rel = readFileSync('/etc/os-release', 'utf8');
      const pretty = /^PRETTY_NAME="?([^"\n]+)/mu.exec(rel)?.[1];
      if (pretty) osName = `${pretty} ${os.arch()}`;
    } catch {
      /* 没有 os-release */
    }
  }
  hw.gpus.unshift(...nv);
  return { hardware: hw, os: osName };
}

/** OpenVINO 可见设备（需要装了 openvino 的 Python）；没有就返回 [] */
async function openvinoDevices(python) {
  const code = 'import openvino as ov; print(",".join(ov.Core().available_devices))';
  for (const py of [python, 'python', 'python3'].filter(Boolean)) {
    const out = await run(py, ['-c', code], 30_000);
    if (out?.trim()) return out.trim().split(',').filter(Boolean);
  }
  return [];
}

// ---------------------------------------------------------------- 负载

let lastCpu = null;
function cpuPercent() {
  const now = os.cpus().map((c) => c.times);
  const prev = lastCpu;
  lastCpu = now;
  if (!prev) return null;
  let idle = 0;
  let total = 0;
  now.forEach((t, i) => {
    const p = prev[i];
    if (!p) return;
    const d = (k) => t[k] - p[k];
    const sum = d('user') + d('nice') + d('sys') + d('idle') + d('irq');
    total += sum;
    idle += d('idle');
  });
  return total > 0 ? Math.round((1 - idle / total) * 1000) / 10 : null;
}

/**
 * Windows：常驻一个 PowerShell，每 4 秒读一次 GPU 引擎与显存性能计数器（用 CIM 类名，
 * 不受系统语言影响），按适配器（luid）汇总。有 3D 引擎的适配器当 GPU，只有计算引擎的当 NPU
 * （Win11 上 Intel NPU 是单独的适配器）。读不到就一直是 null。
 */
function startWindowsSampler(state) {
  const script = `
$ErrorActionPreference='SilentlyContinue'
while ($true) {
  $e = @(Get-CimInstance Win32_PerfFormattedData_GPUPerformanceCounters_GPUEngine | Select-Object Name,UtilizationPercentage)
  $m = @(Get-CimInstance Win32_PerfFormattedData_GPUPerformanceCounters_GPUAdapterMemory | Select-Object Name,DedicatedUsage,SharedUsage)
  $b = @(Get-CimInstance Win32_Battery | Select-Object -ExpandProperty BatteryStatus)
  [Console]::Out.WriteLine((@{e=$e;m=$m;b=$b} | ConvertTo-Json -Compress -Depth 3))
  [Console]::Out.Flush()
  Start-Sleep -Seconds 4
}`;
  const child = spawn('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', script], {
    windowsHide: true,
    stdio: ['ignore', 'pipe', 'ignore'],
  });
  let buf = '';
  child.stdout.setEncoding('utf8');
  child.stdout.on('data', (d) => {
    buf += d;
    let i;
    while ((i = buf.indexOf('\n')) >= 0) {
      const line = buf.slice(0, i).trim();
      buf = buf.slice(i + 1);
      if (line) parseWindowsSample(state, line);
    }
  });
  child.on('error', () => undefined);
  process.on('exit', () => child.kill());
  return child;
}

export function parseWindowsSample(state, line) {
  let j;
  try {
    j = JSON.parse(line);
  } catch {
    return;
  }
  // luid → engtype → 各进程占用之和；适配器占用 = 各引擎类型里最大的那个（与任务管理器一致）
  const adapters = new Map();
  const get = (luid) => {
    let a = adapters.get(luid);
    if (!a) adapters.set(luid, (a = { engines: new Map(), dedicated: 0, shared: 0 }));
    return a;
  };
  for (const x of [].concat(j.e ?? [])) {
    const m = /luid_(0x[0-9a-f]+_0x[0-9a-f]+).*engtype_(\w+)/iu.exec(x?.Name ?? '');
    if (!m) continue;
    const a = get(m[1]);
    a.engines.set(m[2], (a.engines.get(m[2]) ?? 0) + Number(x.UtilizationPercentage ?? 0));
  }
  for (const x of [].concat(j.m ?? [])) {
    const m = /luid_(0x[0-9a-f]+_0x[0-9a-f]+)/iu.exec(x?.Name ?? '');
    if (!m || !adapters.has(m[1])) continue;
    const a = adapters.get(m[1]);
    a.dedicated += Number(x.DedicatedUsage ?? 0);
    a.shared += Number(x.SharedUsage ?? 0);
  }
  const gpus = [];
  let npu = null;
  const gb = (b) => Math.round((b / 1024 ** 3) * 100) / 100;
  for (const [luid, a] of [...adapters].sort(([x], [y]) => x.localeCompare(y))) {
    const util = Math.min(100, Math.round(Math.max(...a.engines.values(), 0) * 10) / 10);
    const names = [...a.engines.keys()];
    // Win11 上 NPU 是单独的适配器，引擎类型为 Neural（老驱动只有 Compute）
    if (a.engines.has('Neural') || (a.engines.has('Compute') && !a.engines.has('3D'))) {
      npu = Math.max(npu ?? 0, util);
      continue;
    }
    if (!a.engines.has('3D') || names.length <= 1) continue; // 只有 3D 引擎的是虚拟显示器
    // Intel 核显有 GSC 引擎、几乎全用共享内存；NVIDIA 有 OFA / JPEG / VR 引擎
    const vendor = a.engines.has('GSC')
      ? 'Intel'
      : names.some((n) => /^(OFA|JPEG|VR)/u.test(n))
        ? 'NVIDIA'
        : 'other';
    const integrated = vendor === 'Intel' || (vendor === 'other' && a.shared >= a.dedicated);
    gpus.push({ luid, vendor, util, memUsed: gb(integrated ? a.shared : a.dedicated) });
  }
  state.winGpus = gpus;
  state.npu = npu;
  // BatteryStatus：1 放电、4 低电量、5 严重低电量 = 在用电池；没有电池 = null
  const bat = []
    .concat(j.b ?? [])
    .map(Number)
    .filter(Number.isFinite);
  state.onBattery = bat.length ? [1, 4, 5].includes(bat[0]) : null;
}

async function nvidiaLoad() {
  const out = await run(
    'nvidia-smi',
    ['--query-gpu=utilization.gpu,memory.used', '--format=csv,noheader,nounits'],
    5_000,
  );
  if (!out) return null;
  return out
    .trim()
    .split(/\r?\n/u)
    .filter(Boolean)
    .map((l) => {
      const [u, m] = l.split(',').map((x) => Number(x.trim()));
      return {
        util: Number.isFinite(u) ? u : null,
        memUsed: Number.isFinite(m) ? Math.round((m / 1024) * 100) / 100 : null,
      };
    });
}

async function sampleLoad(state, hardware) {
  const load = {
    cpu: cpuPercent(),
    memory: Math.round((1 - os.freemem() / os.totalmem()) * 1000) / 10,
    gpu: [],
    npu: state.npu ?? null,
  };
  const nv = hardware.gpus.some((g) => g.vendor === 'NVIDIA') ? await nvidiaLoad() : null;
  // 与 hello 里 gpus 的顺序对齐：NVIDIA 优先用 nvidia-smi，其余按 Windows 计数器里猜出的厂商
  const win = (state.winGpus ?? []).slice();
  const take = (vendor) => {
    const i = win.findIndex((w) => w.vendor === vendor);
    return i >= 0 ? win.splice(i, 1)[0] : null;
  };
  for (const g of hardware.gpus) {
    const w =
      g.vendor === 'NVIDIA'
        ? (nv?.shift() ?? take('NVIDIA'))
        : take(g.vendor === 'Intel' ? 'Intel' : 'other');
    load.gpu.push(w ? { util: w.util, memUsed: w.memUsed } : { util: null, memUsed: null });
  }
  return load;
}

// ---------------------------------------------------------------- 服务发现

const KNOWN_ENDPOINTS = [
  'http://127.0.0.1:8000/v3', // OpenVINO Model Server
  'http://127.0.0.1:11434/v1', // Ollama
  'http://127.0.0.1:1234/v1', // LM Studio
];

async function discoverServices(device) {
  const found = [];
  for (const base of KNOWN_ENDPOINTS) {
    try {
      const res = await fetch(`${base}/models`, { signal: AbortSignal.timeout(1500) });
      if (!res.ok) continue;
      const j = await res.json();
      const model = j?.data?.[0]?.id;
      if (model) found.push({ kind: 'llm', baseUrl: base, model, device: device ?? null });
    } catch {
      /* 没有在跑 */
    }
  }
  return found;
}

// ---------------------------------------------------------------- 推理中继

async function relayInfer(node, msg) {
  const svc = node.cfg.services.find((s) => s.kind === msg.service);
  if (!svc) {
    node.send({
      type: 'infer.error',
      id: msg.id,
      message: `本节点没有 ${msg.service} 服务`,
      status: 404,
    });
    return;
  }
  const ac = new AbortController();
  node.inflight.set(msg.id, ac);
  const path = msg.service === 'embedding' ? '/embeddings' : '/chat/completions';
  const body = { ...msg.body };
  if (!body.model && svc.model) body.model = svc.model;
  try {
    const res = await fetch(`${svc.baseUrl}${path}`, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        ...(svc.apiKey ? { authorization: `Bearer ${svc.apiKey}` } : {}),
      },
      body: JSON.stringify(body),
      signal: ac.signal,
    });
    if (!res.ok) {
      const text = (await res.text().catch(() => '')).slice(0, 500);
      node.send({
        type: 'infer.error',
        id: msg.id,
        message: `本机服务 HTTP ${res.status} ${text}`.trim(),
        status: res.status,
      });
      return;
    }
    if (!msg.stream) {
      node.send({ type: 'infer.done', id: msg.id, response: await res.json() });
      return;
    }
    const decoder = new TextDecoder();
    let buf = '';
    for await (const part of res.body) {
      buf += decoder.decode(part, { stream: true });
      let i;
      while ((i = buf.indexOf('\n')) >= 0) {
        const line = buf.slice(0, i).trim();
        buf = buf.slice(i + 1);
        if (!line.startsWith('data:')) continue;
        const data = line.slice(5).trim();
        if (!data || data === '[DONE]') continue;
        try {
          node.send({ type: 'infer.chunk', id: msg.id, data: JSON.parse(data) });
        } catch {
          /* 不完整的分块：跳过 */
        }
      }
    }
    node.send({ type: 'infer.done', id: msg.id });
  } catch (err) {
    if (!ac.signal.aborted)
      node.send({ type: 'infer.error', id: msg.id, message: `本机服务连不上：${err.message}` });
  } finally {
    node.inflight.delete(msg.id);
  }
}

// ---------------------------------------------------------------- 任务执行

function killTree(child) {
  // 科研任务还在准备工作目录时 child 为 null：started 回调里会再杀
  if (!child?.pid) return;
  if (process.platform === 'win32')
    execFile(
      'taskkill',
      ['/PID', String(child.pid), '/T', '/F'],
      { windowsHide: true },
      () => undefined,
    );
  else child.kill('SIGTERM');
}

function startJob(node, msg) {
  const { jobId } = msg;
  const fail = (error) => node.send({ type: 'job.status', jobId, status: 'failed', error });
  if (node.jobs.size >= MAX_JOBS) return fail(`本节点同时最多运行 ${MAX_JOBS} 个任务`);
  if (msg.template === TEMPLATE_SCRIPT || msg.template === TEMPLATE_BENCHMARK)
    return void startScienceJob(node, msg);
  let spec;
  try {
    spec = buildJobCommand(node.cfg.jobs, msg.template, msg.params ?? {});
  } catch (err) {
    warn('拒绝任务', msg.template, err.message);
    return fail(err.message);
  }
  const cwd = spec.cwd
    ? isAbsolute(spec.cwd)
      ? spec.cwd
      : resolve(node.cfg.jobsCwd, spec.cwd)
    : node.cfg.jobsCwd;
  log(`任务 ${jobId}：${spec.cmd} ${spec.args.join(' ')}`);
  let child;
  try {
    child = spawn(spec.cmd, spec.args, { cwd, shell: false, windowsHide: true });
  } catch (err) {
    return fail(`启动失败：${err.message}`);
  }
  const job = { child, cancelled: false };
  node.jobs.set(jobId, job);
  node.send({ type: 'job.status', jobId, status: 'running' });
  node.send({
    type: 'job.log',
    jobId,
    stream: 'system',
    text: `$ ${spec.cmd} ${spec.args.join(' ')}`,
  });
  const timer = setTimeout(() => {
    node.send({
      type: 'job.log',
      jobId,
      stream: 'system',
      text: `超过 ${spec.timeoutSec} 秒，终止`,
    });
    killTree(child);
  }, spec.timeoutSec * 1000);
  for (const stream of ['stdout', 'stderr']) {
    child[stream].setEncoding('utf8');
    child[stream].on('data', (text) =>
      node.send({ type: 'job.log', jobId, stream, text: text.slice(0, 60_000) }),
    );
  }
  let finished = false;
  const done = (status, exitCode, error) => {
    if (finished) return;
    finished = true;
    clearTimeout(timer);
    node.jobs.delete(jobId);
    node.send({ type: 'job.status', jobId, status, exitCode, ...(error ? { error } : {}) });
  };
  child.on('error', (err) => done('failed', null, `启动失败：${err.message}`));
  child.on('close', (code) =>
    done(job.cancelled ? 'cancelled' : code === 0 ? 'succeeded' : 'failed', code ?? null),
  );
}

// ---------------------------------------------------------------- 科研计算（§5）

/** 探测 Python 科学计算环境：版本、numpy / scipy、numpy 链接的 BLAS（是否 Intel MKL / oneMKL） */
const PY_INFO = `
import json, sys
o = {"version": sys.version.split()[0], "numpy": None, "scipy": None, "blas": None, "mkl": False}
try:
    import numpy as np
    o["numpy"] = np.__version__
    try:
        cfg = np.show_config(mode="dicts")
        o["blas"] = (cfg.get("Build Dependencies", {}).get("blas", {}) or {}).get("name")
    except Exception:
        c = getattr(np, "__config__", None)
        for k in ("blas_mkl_info", "blas_ilp64_opt_info", "blas_opt_info", "openblas_info"):
            v = getattr(c, k, None) if c else None
            if v:
                libs = " ".join(v.get("libraries", [])) if isinstance(v, dict) else ""
                o["blas"] = "mkl" if ("mkl" in k or "mkl" in libs) else ("openblas" if "openblas" in (k + libs) else (o["blas"] or k))
                break
    o["mkl"] = "mkl" in str(o["blas"] or "").lower()
except Exception:
    pass
try:
    import scipy
    o["scipy"] = scipy.__version__
except Exception:
    pass
print(json.dumps(o))
`;

export async function detectPython(preferred) {
  const tried = new Set();
  for (const py of [preferred, 'python3', 'python'].filter(Boolean)) {
    if (tried.has(py)) continue;
    tried.add(py);
    const out = await run(py, ['-c', PY_INFO], 30_000);
    const line = out?.trim().split(/\r?\n/u).pop();
    try {
      const j = JSON.parse(line ?? '');
      if (j?.version) return { path: py, info: { ...j, mkl: Boolean(j.mkl) } };
    } catch {
      /* 不是这个 */
    }
  }
  return null;
}

/**
 * 在任务工作目录里执行的 Python 运行器：读 _srh_job.json，限制线程数，加载 job.py；
 * 有 run(params) 就每组参数调用一次（多组时用进程池按核数并行），结果写 _srh_results.json，
 * CPU 时间等写 _srh_metrics.json。没有 run() 时整个脚本跑一遍（只允许一组参数）。
 */
export const PY_RUNNER = String.raw`
import json, os, sys, time, traceback, importlib.util
SPEC = json.load(open("_srh_job.json", encoding="utf-8"))
CASES = SPEC["cases"]
CORES = max(1, int(SPEC.get("cores") or os.cpu_count() or 1))
WORKERS = max(1, min(CORES, len(CASES)))
THREADS = 1 if WORKERS > 1 else CORES
for k in ("OMP_NUM_THREADS", "MKL_NUM_THREADS", "OPENBLAS_NUM_THREADS", "NUMEXPR_NUM_THREADS", "VECLIB_MAXIMUM_THREADS"):
    os.environ[k] = str(THREADS)
try:
    if hasattr(os, "sched_setaffinity"):
        avail = sorted(os.sched_getaffinity(0))
        os.sched_setaffinity(0, set(avail[:CORES]))
    else:
        import psutil
        psutil.Process().cpu_affinity(list(range(min(CORES, psutil.cpu_count() or CORES))))
except Exception:
    pass
_mod = None
def _load():
    global _mod
    if _mod is None:
        spec = importlib.util.spec_from_file_location("srh_job", os.path.join(os.getcwd(), "job.py"))
        m = importlib.util.module_from_spec(spec)
        sys.modules["srh_job"] = m
        spec.loader.exec_module(m)
        _mod = m
    return _mod
def _case(c):
    t0 = time.perf_counter(); p0 = time.process_time()
    try:
        v = _load().run(dict(c["params"]))
        json.dumps(v)
        return {"index": c["index"], "ok": True, "value": v, "seconds": time.perf_counter() - t0, "cpu": time.process_time() - p0}
    except Exception:
        return {"index": c["index"], "ok": False, "error": traceback.format_exc()[-3000:], "seconds": time.perf_counter() - t0, "cpu": time.process_time() - p0}
def _rss():
    try:
        import resource
        r = resource.getrusage(resource.RUSAGE_SELF).ru_maxrss + resource.getrusage(resource.RUSAGE_CHILDREN).ru_maxrss
        return r / 1024 / (1024 if sys.platform == "darwin" else 1)
    except Exception:
        try:
            import psutil
            return psutil.Process().memory_info().peak_wset / 1048576
        except Exception:
            return None
def main():
    os.makedirs("out", exist_ok=True)
    results = []
    t0 = time.process_time()
    m = _load()
    if not hasattr(m, "run"):
        idx = CASES[0]["index"] if CASES else 0
        if len(CASES) > 1:
            results = [{"index": c["index"], "ok": False, "error": "脚本没有定义 run(params)，不能跑参数网格"} for c in CASES]
        else:
            value = None
            if os.path.exists(os.path.join("out", "result.json")):
                try: value = json.load(open(os.path.join("out", "result.json"), encoding="utf-8"))
                except Exception: value = None
            results = [{"index": idx, "ok": True, "value": value}]
    elif WORKERS > 1:
        from concurrent.futures import ProcessPoolExecutor, as_completed
        with ProcessPoolExecutor(max_workers=WORKERS) as ex:
            futs = [ex.submit(_case, c) for c in CASES]
            for i, f in enumerate(as_completed(futs)):
                results.append(f.result())
                if (i + 1) % max(1, len(CASES) // 10) == 0:
                    print(f"[srh] {i + 1}/{len(CASES)} 组完成", flush=True)
    else:
        for i, c in enumerate(CASES):
            results.append(_case(c))
            if len(CASES) > 1 and (i + 1) % max(1, len(CASES) // 10) == 0:
                print(f"[srh] {i + 1}/{len(CASES)} 组完成", flush=True)
    cpu = time.process_time() - t0 + sum(r.pop("cpu", 0) or 0 for r in results)
    json.dump(results, open("_srh_results.json", "w", encoding="utf-8"), default=str)
    json.dump({"cpuSec": cpu, "maxRssMb": _rss(), "cores": CORES}, open("_srh_metrics.json", "w", encoding="utf-8"))
if __name__ == "__main__":
    main()
`;

/**
 * 固定基准：矩阵乘（2048²，3 次）、FFT（2²² 点，5 次）、线性方程组（2000²，3 次）用全部线程，
 * 单线程蒙特卡洛（2×10⁷ 点估 π）。参考秒数取一台 4 核轻薄本的实测量级，分数 = 参考 / 实测。
 */
export const PY_BENCHMARK = String.raw`
import json, os, time
import numpy as np
REF = {"matmul": 0.6, "fft": 1.2, "solve": 0.5, "montecarlo": 0.6}
rng = np.random.default_rng(0)
def timed(fn, reps):
    fn()
    t = time.perf_counter()
    for _ in range(reps): fn()
    return time.perf_counter() - t
a = rng.standard_normal((2048, 2048)); b = rng.standard_normal((2048, 2048))
s = {}
s["matmul"] = timed(lambda: a @ b, 3)
x = rng.standard_normal(1 << 22) + 1j * rng.standard_normal(1 << 22)
try:
    import scipy.fft as sf
    s["fft"] = timed(lambda: sf.fft(x), 5)
except Exception:
    s["fft"] = timed(lambda: np.fft.fft(x), 5)
m = rng.standard_normal((2000, 2000)) + 2000 * np.eye(2000); v = rng.standard_normal(2000)
try:
    import scipy.linalg as sl
    s["solve"] = timed(lambda: sl.solve(m, v), 3)
except Exception:
    s["solve"] = timed(lambda: np.linalg.solve(m, v), 3)
def mc():
    g = np.random.default_rng(1); hit = 0
    for _ in range(20):
        p = g.random((1_000_000, 2)); hit += int(((p * p).sum(1) <= 1).sum())
    return 4 * hit / 20_000_000
t = time.perf_counter(); pi = mc(); s["montecarlo"] = time.perf_counter() - t
multi = (REF["matmul"] / s["matmul"] * REF["fft"] / s["fft"] * REF["solve"] / s["solve"]) ** (1 / 3)
blas = None
try:
    blas = (np.show_config(mode="dicts").get("Build Dependencies", {}).get("blas", {}) or {}).get("name")
except Exception:
    pass
out = {"score": round(multi, 3), "singleScore": round(REF["montecarlo"] / s["montecarlo"], 3),
       "seconds": {k: round(v, 4) for k, v in s.items()}, "threads": int(os.environ.get("SRH_CORES") or os.cpu_count() or 1),
       "numpy": np.__version__, "blas": blas, "pi": pi}
os.makedirs("out", exist_ok=True)
print("SRH_BENCH " + json.dumps(out), flush=True)
`;

/** 子进程环境：去掉令牌、密钥类变量，避免脚本读到 */
export function scrubEnv(env) {
  const out = {};
  for (const [k, v] of Object.entries(env)) {
    if (/^SRH_/u.test(k) || /TOKEN|SECRET|PASSWORD|API_?KEY|CREDENTIAL/iu.test(k)) continue;
    out[k] = v;
  }
  return out;
}

/** localPath 必须落在配置的 dataDirs 之内（解析符号链接后） */
export async function resolveDataPath(dataDirs, p) {
  if (!dataDirs?.length) throw new Error('本节点没有配置 dataDirs，不能读取本机数据文件');
  const real = await realpath(resolve(p)).catch(() => null);
  if (!real) throw new Error(`本机数据文件不存在：${p}`);
  for (const d of dataDirs) {
    const root = await realpath(d).catch(() => null);
    if (!root) continue;
    const rel = relative(root, real);
    if (rel && !rel.startsWith('..') && !isAbsolute(rel)) return real;
  }
  throw new Error(`本机数据文件不在允许的目录（dataDirs）里：${p}`);
}

const FILE_MAX = 1 << 20;
// 主站 WebSocket 单条消息上限 5 MB：文件 base64 后约 3.4 MB，给逐组结果留余量
const FILES_TOTAL_MAX = 2.5 * (1 << 20);
const RESULT_MSG_MAX = 4.5 * (1 << 20);
const FILES_MAX = 20;

async function collectOut(dir) {
  const files = [];
  let total = 0;
  const walk = async (d, depth) => {
    for (const e of await readdir(d, { withFileTypes: true }).catch(() => [])) {
      const abs = join(d, e.name);
      if (e.isDirectory()) {
        if (depth < 2) await walk(abs, depth + 1);
        continue;
      }
      if (!e.isFile() || files.length >= FILES_MAX) continue;
      const st = await stat(abs);
      if (st.size > FILE_MAX || total + st.size > FILES_TOTAL_MAX) continue;
      total += st.size;
      files.push({
        name: relative(join(dir, 'out'), abs).split(sep).join('/'),
        size: st.size,
        base64: (await readFile(abs)).toString('base64'),
      });
    }
  };
  await walk(join(dir, 'out'), 0);
  return files;
}

/**
 * 执行一片科研计算任务（主站发来，或本机网关 /jobs）：隔离的临时工作目录、指定 Python、
 * 超时、核数限制、流式日志，结束后回传逐组结果、out/ 小文件与耗时。返回 job.result 的内容。
 */
export async function runScience(cfg, msg, hooks) {
  const p = msg.payload ?? {};
  const isBench = msg.template === TEMPLATE_BENCHMARK;
  if (!cfg.pythonInfo?.numpy) throw new Error('本节点没有可用的 Python + numpy，已拒绝');
  if (!isBench && !cfg.allowScripts)
    throw new Error('本节点主人没有开启 allowScripts，不接受 python-script 任务，已拒绝');
  if (!isBench && typeof p.script !== 'string') throw new Error('python-script 任务缺少脚本');
  const cases = Array.isArray(p.cases) && p.cases.length ? p.cases : [{ index: 0, params: {} }];
  const coresAvail = Math.max(1, os.cpus().length);
  const cores = Math.max(
    1,
    Math.min(Number(p.cores) || coresAvail, cfg.maxCores ?? coresAvail, coresAvail),
  );
  const timeoutSec = Math.min(Math.max(Number(p.timeoutSec) || 3600, 10), 86_400);

  await mkdir(cfg.workRoot, { recursive: true });
  const dir = await mkdtemp(join(cfg.workRoot, 'job-'));
  try {
    await mkdir(join(dir, 'inputs'));
    await mkdir(join(dir, 'out'));
    for (const inp of Array.isArray(p.inputs) ? p.inputs : []) {
      if (!/^[\w.-]{1,100}$/u.test(String(inp.name ?? '')) || inp.name.startsWith('.'))
        throw new Error(`输入文件名不合法：${inp.name}`);
      const dst = join(dir, 'inputs', inp.name);
      if (typeof inp.localPath === 'string')
        await copyFile(await resolveDataPath(cfg.dataDirs, inp.localPath), dst);
      else await writeFile(dst, Buffer.from(String(inp.base64 ?? ''), 'base64'));
    }
    await writeFile(
      join(dir, 'job.py'),
      isBench ? PY_BENCHMARK : `# -*- coding: utf-8 -*-\n${p.script}`,
      'utf8',
    );
    await writeFile(join(dir, '_srh_runner.py'), PY_RUNNER, 'utf8');
    await writeFile(join(dir, '_srh_job.json'), JSON.stringify({ cases, cores }), 'utf8');

    const threads = String(cores);
    const env = {
      ...scrubEnv(process.env),
      PYTHONIOENCODING: 'utf-8',
      PYTHONUNBUFFERED: '1',
      PYTHONDONTWRITEBYTECODE: '1',
      SRH_CORES: threads,
      SRH_SLICE: String(p.sliceIndex ?? 0),
      SRH_SLICES: String(p.sliceCount ?? 1),
      ...(isBench
        ? { OMP_NUM_THREADS: threads, MKL_NUM_THREADS: threads, OPENBLAS_NUM_THREADS: threads }
        : {}),
    };
    const py = cfg.pythonPath ?? 'python';
    const args = isBench ? ['job.py'] : ['_srh_runner.py'];
    hooks.log(
      'system',
      `$ ${py} ${args.join(' ')}（${cases.length} 组参数，${cores} 核，超时 ${timeoutSec} 秒）`,
    );
    const started = Date.now();
    const child = spawn(py, args, { cwd: dir, env, shell: false, windowsHide: true });
    hooks.started?.(child);
    let benchLine = null;
    let timedOut = false;
    const timer = setTimeout(() => {
      timedOut = true;
      hooks.log('system', `超过 ${timeoutSec} 秒，终止`);
      killTree(child);
    }, timeoutSec * 1000);
    for (const stream of ['stdout', 'stderr']) {
      child[stream].setEncoding('utf8');
      child[stream].on('data', (text) => {
        if (stream === 'stdout' && text.includes('SRH_BENCH ')) {
          benchLine = /SRH_BENCH (\{.*\})/u.exec(text)?.[1] ?? benchLine;
          text = text.replace(/SRH_BENCH .*\n?/u, '');
          if (!text) return;
        }
        hooks.log(stream, text.slice(0, 60_000));
      });
    }
    const code = await new Promise((res) => {
      child.on('error', (err) => {
        hooks.log('system', `启动 Python 失败：${err.message}`);
        res(-1);
      });
      child.on('close', (c) => res(c ?? -1));
    });
    clearTimeout(timer);
    const wallSec = (Date.now() - started) / 1000;
    const readJson = async (f) =>
      JSON.parse(await readFile(join(dir, f), 'utf8').catch(() => 'null'));
    const metrics = (await readJson('_srh_metrics.json')) ?? {};
    let results = (await readJson('_srh_results.json')) ?? [];
    let benchmark = null;
    if (isBench && benchLine) {
      try {
        benchmark = JSON.parse(benchLine);
        results = [{ index: 0, ok: true, value: benchmark }];
      } catch {
        /* 输出被截断 */
      }
    }
    const result = {
      metrics: {
        wallSec: Math.round(wallSec * 1000) / 1000,
        cpuSec: Number.isFinite(metrics.cpuSec) ? Math.round(metrics.cpuSec * 1000) / 1000 : null,
        maxRssMb: Number.isFinite(metrics.maxRssMb) ? Math.round(metrics.maxRssMb) : null,
        cores,
      },
      results: Array.isArray(results) ? results : [],
      files: await collectOut(dir),
      ...(benchmark ? { benchmark } : {}),
    };
    const failed = results.length > 0 && results.every((r) => !r.ok);
    return {
      result,
      exitCode: code,
      status: timedOut ? 'failed' : code === 0 && !failed ? 'succeeded' : 'failed',
      error: timedOut
        ? `超时（${timeoutSec} 秒）`
        : code !== 0
          ? `Python 退出码 ${code}`
          : failed
            ? '所有参数组都失败了'
            : null,
    };
  } finally {
    if (!cfg.keepWorkDirs) await rm(dir, { recursive: true, force: true }).catch(() => undefined);
  }
}

async function startScienceJob(node, msg) {
  const { jobId } = msg;
  const job = { child: null, cancelled: false };
  node.jobs.set(jobId, job);
  node.send({ type: 'job.status', jobId, status: 'running' });
  try {
    const out = await runScience(node.cfg, msg, {
      log: (stream, text) => node.send({ type: 'job.log', jobId, stream, text }),
      started: (child) => {
        job.child = child;
        if (job.cancelled) killTree(child);
      },
    });
    node.sendReliable({
      type: 'job.result',
      jobId,
      ...fitResult(out.result, (t) =>
        node.send({ type: 'job.log', jobId, stream: 'system', text: t }),
      ),
    });
    node.sendReliable({
      type: 'job.status',
      jobId,
      status: job.cancelled ? 'cancelled' : out.status,
      exitCode: out.exitCode,
      ...(out.error && !job.cancelled ? { error: out.error } : {}),
    });
  } catch (err) {
    warn('拒绝 / 失败的科研任务', msg.template, err.message);
    node.sendReliable({ type: 'job.status', jobId, status: 'failed', error: err.message });
  } finally {
    node.jobs.delete(jobId);
  }
}

/** job.result 超过单条消息上限时先丢文件、再截断逐组结果的 value（保留 ok / error / 耗时） */
export function fitResult(result, note = () => undefined, max = RESULT_MSG_MAX) {
  const size = (r) => Buffer.byteLength(JSON.stringify(r));
  if (size(result) <= max) return result;
  let r = { ...result, files: [] };
  if (result.files.length) note(`结果太大，没有带回 out/ 文件（${result.files.length} 个）`);
  if (size(r) <= max) return r;
  r = {
    ...r,
    results: r.results.map((x) => {
      const v = JSON.stringify(x.value ?? null);
      return v.length > 2000 ? { ...x, value: { truncated: true, preview: v.slice(0, 500) } } : x;
    }),
  };
  note('逐组结果太大，较长的 value 已截断');
  if (size(r) <= max) return r;
  note('逐组结果仍然太大，只保留成功 / 失败与耗时');
  return {
    ...r,
    results: r.results.map(({ index, ok, error, seconds }) => ({
      index,
      ok,
      error: error?.slice(0, 500) ?? null,
      seconds,
    })),
  };
}

/** hello 里声明的内置科研模板：有 numpy 就有基准测试；主人开了 allowScripts 才有 python-script */
export function scienceTemplates(cfg) {
  const out = [];
  if (cfg.pythonInfo?.numpy)
    out.push({
      name: TEMPLATE_BENCHMARK,
      description: '固定的 numpy / scipy 基准（矩阵乘、FFT、解线性方程组、蒙特卡洛）',
      params: [],
    });
  if (cfg.pythonInfo?.numpy && cfg.allowScripts)
    out.push({
      name: TEMPLATE_SCRIPT,
      description: '运行 Agent 写的 Python 科研计算脚本（隔离工作目录）',
      params: [],
    });
  return out;
}

// ---------------------------------------------------------------- 本机网关（§5.1）

/** 网关签名密钥：由节点令牌推出（主站用库里的令牌 sha256 推出同一个），不需要额外传输 */
export function gatewayKeyFromTokenHash(tokenHash) {
  return createHmac('sha256', tokenHash).update('srh-gateway-v1').digest();
}
export function gatewayKeyFromNodeToken(token) {
  return gatewayKeyFromTokenHash(createHash('sha256').update(token).digest('hex'));
}

/** 配对令牌 gwt.<nodeId>.<userId>.<过期毫秒>.<签名>，主站 GET /compute/gateway/token 签发 */
export function verifyGatewayToken(token, key, now = Date.now()) {
  const m = /^gwt\.([\w-]+)\.([\w-]+)\.(\d{10,16})\.([\w-]{20,})$/u.exec(String(token ?? ''));
  if (!m || !key) return null;
  const [, nodeId, userId, exp, sig] = m;
  if (Number(exp) < now) return null;
  const want = createHmac('sha256', key).update(`${nodeId}.${userId}.${exp}`).digest('base64url');
  const a = Buffer.from(sig);
  const b = Buffer.from(want);
  if (a.length !== b.length || !timingSafeEqual(a, b)) return null;
  return { nodeId, userId, exp: Number(exp) };
}

const BODY_MAX = 5 << 20;
const AUDIO_MAX = 50 << 20;

function readBody(req, max) {
  return new Promise((res, rej) => {
    const chunks = [];
    let size = 0;
    req.on('data', (c) => {
      size += c.length;
      if (size > max) {
        rej(Object.assign(new Error('请求体太大'), { status: 413 }));
        req.destroy();
        return;
      }
      chunks.push(c);
    });
    req.on('end', () => res(Buffer.concat(chunks)));
    req.on('error', rej);
  });
}

/**
 * 本机网关：只监听 127.0.0.1，网页直连本机算力（原文不经过服务器）。
 * - Origin 必须在 origins 白名单里（否则 403，且不回 CORS 头）；预检回 Private-Network-Access 头。
 * - Host 必须是 127.0.0.1 / localhost（防 DNS rebinding）。
 * - 除 /health 外都要配对令牌（Authorization: Bearer gwt.…）。
 * deps: { cfg, key(): Buffer|null, health(): object, services, runJob(body), getJob(id) }
 */
export function createGateway(deps) {
  const { cfg } = deps;
  // 每次请求现读：本机助手配对后会加上研协的网址
  const allowed = (o) => cfg.gateway.origins.some((x) => x.replace(/\/+$/u, '') === o);
  return http.createServer(async (req, res) => {
    const origin = req.headers.origin;
    const send = (status, body, extra = {}) => {
      res.writeHead(status, { 'content-type': 'application/json; charset=utf-8', ...extra });
      res.end(JSON.stringify(body));
    };
    const host = String(req.headers.host ?? '').replace(/:\d+$/u, '');
    if (!['127.0.0.1', 'localhost', '[::1]'].includes(host))
      return send(421, { error: 'bad host' });
    if (origin !== undefined && !allowed(origin)) return send(403, { error: 'origin not allowed' });
    if (origin) {
      res.setHeader('Access-Control-Allow-Origin', origin);
      res.setHeader('Vary', 'Origin');
    }
    if (req.method === 'OPTIONS') {
      res.writeHead(204, {
        'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
        'Access-Control-Allow-Headers': 'authorization, content-type',
        'Access-Control-Max-Age': '600',
        ...(req.headers['access-control-request-private-network'] === 'true'
          ? { 'Access-Control-Allow-Private-Network': 'true' }
          : {}),
      });
      return res.end();
    }
    const url = new URL(req.url ?? '/', 'http://127.0.0.1');
    if (req.method === 'GET' && url.pathname === '/health') return send(200, deps.health());
    const bearerTok = /^Bearer\s+(\S+)$/iu.exec(String(req.headers.authorization ?? ''))?.[1];
    const claims = verifyGatewayToken(bearerTok, deps.key());
    if (!claims) return send(401, { error: '配对令牌无效或已过期' });
    try {
      if (
        req.method === 'POST' &&
        (url.pathname === '/v1/chat/completions' || url.pathname === '/v1/embeddings')
      ) {
        const kind = url.pathname.endsWith('embeddings') ? 'embedding' : 'llm';
        const svc = deps.services().find((s) => s.kind === kind);
        if (!svc) return send(404, { error: `本机没有 ${kind} 服务` });
        const body = JSON.parse((await readBody(req, BODY_MAX)).toString('utf8') || '{}');
        if (!body.model && svc.model) body.model = svc.model;
        return void (await pipeUpstream(
          res,
          `${svc.baseUrl}${kind === 'llm' ? '/chat/completions' : '/embeddings'}`,
          {
            'content-type': 'application/json',
            ...(svc.apiKey ? { authorization: `Bearer ${svc.apiKey}` } : {}),
          },
          JSON.stringify(body),
        ));
      }
      if (req.method === 'POST' && url.pathname === '/v1/audio/transcriptions') {
        if (!cfg.gateway.whisperUrl)
          return send(404, { error: '本机没有配置语音转写（gateway.whisperUrl）' });
        const raw = await readBody(req, AUDIO_MAX);
        return void (await pipeUpstream(
          res,
          cfg.gateway.whisperUrl,
          {
            'content-type': String(req.headers['content-type'] ?? 'application/octet-stream'),
          },
          raw,
        ));
      }
      if (req.method === 'POST' && url.pathname === '/jobs') {
        const body = JSON.parse((await readBody(req, BODY_MAX)).toString('utf8') || '{}');
        return send(202, { job: deps.runJob(body) });
      }
      const jm = /^\/jobs\/([\w-]+)$/u.exec(url.pathname);
      if (req.method === 'GET' && jm) {
        const j = deps.getJob(jm[1]);
        return j ? send(200, { job: j }) : send(404, { error: '任务不存在' });
      }
      return send(404, { error: 'not found' });
    } catch (err) {
      if (!res.headersSent) send(err.status ?? 400, { error: err.message });
      else res.end();
    }
  });
}

async function pipeUpstream(res, url, headers, body) {
  let up;
  try {
    up = await fetch(url, { method: 'POST', headers, body, signal: AbortSignal.timeout(600_000) });
  } catch (err) {
    res.writeHead(502, { 'content-type': 'application/json; charset=utf-8' });
    return res.end(JSON.stringify({ error: `本机服务连不上：${err.message}` }));
  }
  res.writeHead(up.status, {
    'content-type': up.headers.get('content-type') ?? 'application/json',
    'cache-control': 'no-store',
  });
  if (!up.body) return res.end();
  for await (const chunk of up.body) res.write(chunk);
  res.end();
}

/** 网关 /jobs：只在本机跑的任务（仅本机数据），不经过主站 */
export function localJobRunner(cfg, cap = 50) {
  const jobs = new Map();
  let seq = 0;
  return {
    jobs,
    runJob(body) {
      const id = `local-${Date.now().toString(36)}-${(++seq).toString(36)}`;
      const grid = body.grid && typeof body.grid === 'object' ? body.grid : {};
      let cases = [{}];
      for (const [k, vs] of Object.entries(grid)) {
        if (!/^[A-Za-z_]\w{0,39}$/u.test(k) || !Array.isArray(vs) || !vs.length)
          throw new Error(`参数 ${k} 不合法`);
        cases = cases.flatMap((c) => vs.map((v) => ({ ...c, [k]: v })));
        if (cases.length > 5000) throw new Error('参数组数超过 5000');
      }
      const j = {
        id,
        status: 'running',
        log: [],
        result: null,
        error: null,
        createdAt: new Date().toISOString(),
        finishedAt: null,
      };
      jobs.set(id, j);
      if (jobs.size > cap)
        for (const k of jobs.keys()) {
          if (jobs.size <= cap) break;
          if (jobs.get(k).status !== 'running') jobs.delete(k);
        }
      const msg = {
        template: body.template === TEMPLATE_BENCHMARK ? TEMPLATE_BENCHMARK : TEMPLATE_SCRIPT,
        payload: {
          script: body.script,
          cases: cases.map((params, index) => ({ index, params })),
          inputs: Array.isArray(body.inputs) ? body.inputs : [],
          timeoutSec: body.timeoutSec,
          cores: body.cores,
          sliceIndex: 0,
          sliceCount: 1,
        },
      };
      runScience(cfg, msg, {
        log: (stream, text) => {
          for (const line of String(text).split(/\r?\n/u))
            if (line) j.log.push(`${stream === 'system' ? '[srh] ' : ''}${line}`);
          if (j.log.length > 400) j.log.splice(0, j.log.length - 400);
        },
      })
        .then((out) =>
          Object.assign(j, { status: out.status, result: out.result, error: out.error }),
        )
        .catch((err) => Object.assign(j, { status: 'failed', error: err.message }))
        .finally(() => (j.finishedAt = new Date().toISOString()));
      return { id, status: j.status };
    },
    getJob(id) {
      const j = jobs.get(id);
      return j ? { ...j, log: j.log.join('\n') } : null;
    },
  };
}

/** --enroll：用一次性注册码换节点令牌（自动开机的云主机用），存进状态文件 */
async function enroll(cfg) {
  const res = await fetch(`${cfg.server}/api/v1/compute/enroll`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ code: cfg.enroll }),
    signal: AbortSignal.timeout(20_000),
  });
  if (!res.ok) throw new Error(`注册失败：HTTP ${res.status} ${(await res.text()).slice(0, 200)}`);
  const j = await res.json();
  writeFileSync(cfg.stateFile, JSON.stringify({ token: j.token, nodeId: j.nodeId }), {
    mode: 0o600,
  });
  log(`已注册为节点「${j.name}」（${j.nodeId}）`);
  return j.token;
}

/** 是否在用电池：Linux 读 /sys/class/power_supply；Windows 由常驻采样器读 Win32_Battery */
function linuxOnBattery() {
  try {
    for (const name of ['AC', 'AC0', 'ACAD', 'ADP1']) {
      const f = `/sys/class/power_supply/${name}/online`;
      if (existsSync(f)) return readFileSync(f, 'utf8').trim() === '0';
    }
  } catch {
    /* 没有 */
  }
  return null;
}

// ---------------------------------------------------------------- 连接

async function isSea() {
  try {
    return (await import('node:sea')).isSea();
  } catch {
    return false;
  }
}

async function main() {
  const cfg = loadConfig();
  // 打包成单文件 exe（Node SEA）时默认就是本机助手
  if (!cfg.desktop && (await isSea())) cfg.desktop = true;
  let desk = null;
  if (cfg.desktop) {
    const { startDesktop } = await import('./desktop.mjs');
    desk = await startDesktop(cfg, { log, warn, version: AGENT_VERSION });
    if (!cfg.token) {
      log('还没有配对：已打开本机控制台，填入研协网页上的配对码');
      await desk.waitForToken();
    }
  }
  if (cfg.server && !cfg.token && cfg.enroll) cfg.token = await enroll(cfg);
  if (!cfg.server || !cfg.token) {
    console.error(
      '用法：node index.mjs --server <研协地址> --token <节点令牌> [--llm <地址>,<模型>,<设备>] [--allow-scripts] [--python <路径>] [--gateway] [--config config.json]',
    );
    process.exit(1);
  }
  log(`研协算力节点 v${AGENT_VERSION}，Node ${process.version}`);
  if (cfg.file) log(`配置：${cfg.file}`);
  const { hardware, os: osName } = await detectHardware();
  const py = await detectPython(cfg.python);
  cfg.pythonPath = py?.path ?? null;
  cfg.pythonInfo = py?.info ?? null;
  if (py)
    log(
      `Python ${py.info.version}（${py.path}）：numpy ${py.info.numpy ?? '无'}，scipy ${py.info.scipy ?? '无'}，BLAS ${py.info.blas ?? '未知'}${py.info.mkl ? '（Intel MKL）' : ''}；脚本任务${cfg.allowScripts ? '已开启' : '未开启（allowScripts）'}`,
    );
  else log('没有找到可用的 Python：科研计算任务不可用');
  const devices = await openvinoDevices(cfg.pythonPath ?? cfg.python);
  if (!cfg.services.length && cfg.discover) {
    cfg.services = await discoverServices(cfg.device);
    for (const s of cfg.services) log(`发现本机服务：${s.baseUrl}（${s.model}）`);
  }
  cfg.allServices = cfg.services;
  desk?.applyCaps();
  const buildHello = () => ({
    type: 'hello',
    protocol: PROTOCOL,
    agentVersion: AGENT_VERSION,
    ...(cfg.name ? { name: cfg.name } : {}),
    os: osName,
    hardware,
    devices,
    services: cfg.services.map(({ kind, model, device }) => ({ kind, model, device })),
    executors: [
      ...(Object.keys(cfg.jobs).length ? ['shell'] : []),
      ...(cfg.pythonInfo?.numpy ? ['python'] : []),
    ],
    labels: cfg.labels,
    // 内置科研模板在前；配置里同名的模板被忽略（名字保留）
    templates: [
      ...scienceTemplates(cfg),
      ...templateList(cfg.jobs).filter(
        (t) => t.name !== TEMPLATE_SCRIPT && t.name !== TEMPLATE_BENCHMARK,
      ),
    ],
    python: cfg.pythonInfo,
    science: {
      allowScripts: cfg.allowScripts,
      ...(cfg.maxCores ? { maxCores: cfg.maxCores } : {}),
      ...(cfg.pricePerHourUsd !== null ? { pricePerHourUsd: cfg.pricePerHourUsd } : {}),
      ...(cfg.cloudInstanceId ? { cloudInstanceId: cfg.cloudInstanceId } : {}),
    },
    ...(desk ? { desktop: desk.helloInfo() } : {}),
  });
  log(
    `硬件：${hardware.cpu}（${hardware.cores} 线程，${hardware.memoryGb} GB）` +
      (hardware.gpus.length ? `；GPU：${hardware.gpus.map((g) => g.name).join('、')}` : '') +
      (hardware.npu ? `；NPU：${hardware.npu.name}` : '') +
      (devices.length ? `；OpenVINO：${devices.join(',')}` : ''),
  );
  if (cfg.once) {
    console.log(JSON.stringify(buildHello(), null, 2));
    return;
  }

  const state = { winGpus: null, npu: null, onBattery: null };
  if (process.platform === 'win32') startWindowsSampler(state);
  cpuPercent();

  if (cfg.gateway.enabled) {
    const local = localJobRunner(cfg);
    // 本机助手重新配对后令牌会变：每次按当前令牌推出密钥
    let keyFor = null;
    let key = null;
    const gw = createGateway({
      cfg,
      key: () => {
        if (!cfg.token) return null;
        if (keyFor !== cfg.token) {
          key = gatewayKeyFromNodeToken(cfg.token);
          keyFor = cfg.token;
        }
        return key;
      },
      services: () => cfg.services,
      health: () => ({
        ok: true,
        app: 'srh-compute-node',
        agentVersion: AGENT_VERSION,
        nodeId: state.nodeId ?? null,
        name: state.nodeName ?? cfg.name,
        hardware,
        devices,
        python: cfg.pythonInfo,
        allowScripts: cfg.allowScripts,
        services: cfg.services.map(({ kind, model, device }) => ({ kind, model, device })),
        transcription: Boolean(cfg.gateway.whisperUrl),
        transcriptionModel: cfg.gateway.whisperUrl ? cfg.gateway.whisperModel : null,
        transcriptionDevice: cfg.gateway.whisperUrl ? cfg.gateway.whisperDevice : null,
        load: state.lastLoad ?? null,
      }),
      runJob: (body) => local.runJob(body),
      getJob: (id) => local.getJob(id),
    });
    gw.on('error', (err) => warn(`本机网关启动失败：${err.message}`));
    gw.listen(cfg.gateway.port, '127.0.0.1', () =>
      log(
        `本机网关：http://127.0.0.1:${cfg.gateway.port}（允许来源：${cfg.gateway.origins.join('、') || '无，请在配置 gateway.origins 里加上研协网址'}）`,
      ),
    );
  }

  const node = {
    cfg,
    ws: null,
    inflight: new Map(),
    jobs: new Map(),
    /**
     * 科研任务的结果与终态：发出后仍留 3 分钟，重连（welcome）时再发一遍——断线期间没发出去的、
     * 以及发进半开连接里丢了的都能补上（主站对重复的终态幂等）
     */
    reliable: [],
    send(msg) {
      if (this.ws?.readyState === 1) this.ws.send(JSON.stringify(msg));
    },
    sendReliable(msg) {
      this.reliable.push({ at: Date.now(), msg });
      if (this.reliable.length > 64) this.reliable.shift();
      this.send(msg);
    },
    /** 重新连接一次（本机助手改了能力开关：让主站重新收 hello） */
    reconnect() {
      try {
        this.ws?.close(4000, 'reconfigure');
      } catch {
        /* 已关闭 */
      }
    },
  };
  desk?.attach(node);
  let backoff = 1_000;
  let heartbeat = null;

  /** 连不上时用一次普通 HTTP 请求区分「令牌无效」和「网络问题」 */
  async function tokenRejected() {
    try {
      const res = await fetch(`${cfg.server}/api/v1/compute/ws`, {
        headers: { authorization: `Bearer ${cfg.token}` },
        signal: AbortSignal.timeout(5000),
      });
      return res.status === 401;
    } catch {
      return false;
    }
  }

  const connect = () => {
    let opened = false;
    // 旧主站不回 heartbeat.ack：只有收到过 ack 才按「主站沉默」判断半开
    let acked = false;
    let lastServerMsg = Date.now();
    const wsUrl = `${cfg.server.replace(/^http/u, 'ws')}/api/v1/compute/ws`;
    const ws = new WebSocket(wsUrl, { headers: { authorization: `Bearer ${cfg.token}` } });
    node.ws = ws;
    ws.addEventListener('open', () => {
      opened = true;
      backoff = 1_000;
      ws.send(JSON.stringify({ ...buildHello(), runningJobs: [...node.jobs.keys()] }));
      heartbeat = setInterval(async () => {
        if (acked && Date.now() - lastServerMsg > SERVER_SILENT_MS) {
          warn(
            `主站 ${Math.round((Date.now() - lastServerMsg) / 1000)} 秒没有回应，连接可能已半开，重连`,
          );
          clearInterval(heartbeat);
          for (const ac of node.inflight.values()) ac.abort();
          node.inflight.clear();
          try {
            ws.close(4000, 'server silent');
          } catch {
            /* 已关闭 */
          }
          // close 事件在半开连接上可能迟迟不来：直接重连，旧连接的 close 不再触发重连
          ws.__abandoned = true;
          if (node.ws === ws) setTimeout(connect, 1_000);
          return;
        }
        const load = await sampleLoad(state, hardware);
        state.lastLoad = load;
        node.send({
          type: 'heartbeat',
          load,
          queue: node.inflight.size,
          running: node.jobs.size,
          onBattery: process.platform === 'linux' ? linuxOnBattery() : (state.onBattery ?? null),
        });
      }, HEARTBEAT_MS);
    });
    ws.addEventListener('message', (ev) => {
      if (ws.__abandoned) return;
      lastServerMsg = Date.now();
      let msg;
      try {
        msg = JSON.parse(String(ev.data));
      } catch {
        return;
      }
      switch (msg.type) {
        case 'heartbeat.ack':
          acked = true;
          break;
        case 'welcome':
          log(`已连接主站 ${cfg.server}，节点「${msg.name}」（${msg.nodeId}）`);
          state.nodeId = msg.nodeId;
          state.nodeName = msg.name;
          desk?.onConnected();
          node.reliable = node.reliable.filter((r) => Date.now() - r.at < RELIABLE_KEEP_MS);
          if (node.reliable.length) {
            log(`重连后补发最近 ${node.reliable.length} 条任务结果 / 状态`);
            for (const r of node.reliable) node.send(r.msg);
          }
          break;
        case 'infer':
          void relayInfer(node, msg);
          break;
        case 'infer.cancel':
          node.inflight.get(msg.id)?.abort();
          break;
        case 'job.start':
          startJob(node, msg);
          break;
        case 'job.cancel': {
          const j = node.jobs.get(msg.jobId);
          if (j) {
            j.cancelled = true;
            killTree(j.child);
          }
          break;
        }
        default:
          desk?.onMessage(msg);
      }
    });
    ws.addEventListener('close', async (ev) => {
      clearInterval(heartbeat);
      if (ws.__abandoned) return;
      for (const ac of node.inflight.values()) ac.abort();
      node.inflight.clear();
      desk?.onDisconnected();
      if (desk && !cfg.token) {
        // 本机解除了绑定：等重新配对
        await desk.waitForToken();
        backoff = 1_000;
        return connect();
      }
      if (ev.code === 4401 || (!opened && (await tokenRejected()))) {
        if (desk) {
          desk.onRevoked();
          await desk.waitForToken();
          backoff = 1_000;
          return connect();
        }
        console.error('节点令牌无效或已被吊销，退出。请在研协「算力」页重新添加节点。');
        process.exit(2);
      }
      warn(
        `与主站断开（${ev.code}${ev.reason ? ` ${ev.reason}` : ''}），${backoff / 1000} 秒后重连`,
      );
      setTimeout(connect, backoff);
      backoff = Math.min(backoff * 2, 30_000);
    });
    ws.addEventListener('error', () => undefined);
  };
  connect();
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  main().catch((err) => {
    console.error(err.message ?? err);
    process.exit(1);
  });
}
