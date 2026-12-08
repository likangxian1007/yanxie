/**
 * 研协本机助手（docs/desktop-client.md）：在算力节点程序上加一层「本机说了算」的桌面外壳。
 *
 *   node index.mjs --desktop            （打包后的 研协本机助手.exe 默认就是这个模式）
 *
 * - 能力开关（本地模型协同 / Python 脚本 / 电脑控制）只存在本机设置文件里，只能在本机控制台改；
 *   主站发来没打开的能力一律拒绝。
 * - 电脑控制：发起人必须是电脑主人；每个会话第一次控制时本机弹窗确认，授权 15 / 60 分钟后自动收回；
 *   控制期间屏幕顶部有红色横幅，托盘变红，Ctrl+Alt+Shift+Q（Mac：Control+Option+Shift+Q）或横幅按钮立即停止。
 *   Windows 原生部分在 desktop-win.mjs，macOS 在 desktop-mac.mjs（接口一致）。
 * - 节点令牌：Windows 用 DPAPI 加密存盘，macOS 存登录钥匙串（只有本机这个系统用户能取出）。
 * - 每条远程指令写本机审计日志（JSONL，每行带上一行的哈希，删改可发现），同时报给主站面板。
 * - 本机控制台 http://127.0.0.1:47832 只监听本机，校验 Host / Origin，数据接口要本次启动的随机口令。
 */
import { spawn, spawnSync } from 'node:child_process';
import { createHash, randomBytes, timingSafeEqual } from 'node:crypto';
import {
  appendFileSync,
  existsSync,
  mkdirSync,
  readFileSync,
  writeFileSync,
  rmSync,
} from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import { join } from 'node:path';

export const CONSOLE_PORT = 47832;
const GRANT_MINUTES = new Set([15, 60]);
/** 主人拒绝后，同一会话这么久内再来的请求直接拒绝，不再弹窗 */
const DECLINE_COOLDOWN_MS = 2 * 60_000;
const AUDIT_KEEP = 200;
/** open 不直接打开的：Windows 的脚本 / 安装包 / 快捷方式，以及 macOS 的脚本、安装包、自动化流程 */
export const BLOCKED_OPEN =
  /\.(bat|cmd|ps1|psm1|vbs|vbe|js|jse|wsf|wsh|hta|msi|scr|reg|lnk|com|pif|command|sh|zsh|bash|tool|pkg|mpkg|dmg|terminal|scpt|scptd|applescript|workflow|action|webloc|inetloc|fileloc)\/?$/iu;
/** open 的目标检查：只许 http(s) 网址、程序名、文件；网址不按扩展名拦（example.com 不是 .com 程序） */
export function openTargetError(t) {
  if (/^https?:\/\//iu.test(t)) return null;
  if (/^[a-z][\w+.-]*:/iu.test(t) && !/^[a-z]:[\\/]/iu.test(t))
    return '只能打开 http(s) 网址、程序或文件';
  if (BLOCKED_OPEN.test(t)) return '出于安全考虑，不直接打开脚本、安装包和快捷方式';
  return null;
}
/** 有原生实现、可以打开电脑控制的系统 */
export const COMPUTER_USE_PLATFORMS = new Set(['win32', 'darwin']);

export const DEFAULT_CAPABILITIES = { inference: true, scripts: false, computerUse: false };

// ---------------------------------------------------------------- 状态目录与设置

export function stateDir(env = process.env) {
  if (env.SRH_DESKTOP_DIR) return env.SRH_DESKTOP_DIR;
  if (process.platform === 'win32')
    return join(env.APPDATA ?? join(os.homedir(), 'AppData', 'Roaming'), 'Yanxie', 'desktop');
  if (process.platform === 'darwin')
    return join(os.homedir(), 'Library', 'Application Support', 'Yanxie', 'desktop');
  return join(env.XDG_CONFIG_HOME ?? join(os.homedir(), '.config'), 'yanxie-desktop');
}

export function loadSettings(dir) {
  try {
    const s = JSON.parse(readFileSync(join(dir, 'settings.json'), 'utf8'));
    return {
      server: typeof s.server === 'string' ? s.server : '',
      name: typeof s.name === 'string' ? s.name : os.hostname(),
      nodeId: typeof s.nodeId === 'string' ? s.nodeId : null,
      ownerUserId: typeof s.ownerUserId === 'string' ? s.ownerUserId : null,
      capabilities: { ...DEFAULT_CAPABILITIES, ...(s.capabilities ?? {}) },
    };
  } catch {
    return {
      server: '',
      name: os.hostname(),
      nodeId: null,
      ownerUserId: null,
      capabilities: { ...DEFAULT_CAPABILITIES },
    };
  }
}

function saveSettings(dir, s) {
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, 'settings.json'), JSON.stringify(s, null, 2), { mode: 0o600 });
}

// ---------------------------------------------------------------- 令牌加密

const PS_PROTECT =
  "Add-Type -AssemblyName System.Security; $b=[Text.Encoding]::UTF8.GetBytes([Console]::In.ReadToEnd()); [Convert]::ToBase64String([Security.Cryptography.ProtectedData]::Protect($b,$null,'CurrentUser'))";
const PS_UNPROTECT =
  "Add-Type -AssemblyName System.Security; $b=[Convert]::FromBase64String([Console]::In.ReadToEnd().Trim()); [Text.Encoding]::UTF8.GetString([Security.Cryptography.ProtectedData]::Unprotect($b,$null,'CurrentUser'))";

function ps(script, input) {
  const r = spawnSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', script], {
    input,
    encoding: 'utf8',
    windowsHide: true,
    timeout: 30_000,
  });
  if (r.status !== 0) throw new Error((r.stderr || '').trim().slice(0, 300) || 'PowerShell 失败');
  return r.stdout.trim();
}

// macOS：登录钥匙串（security 命令）。写入走 `security -i` 从 stdin 读命令，令牌不出现在进程参数里
// （ps 看不到）；读取用 find-generic-password -w 打印到 stdout。
const KEYCHAIN_SERVICE = 'yanxie-desktop';
const KEYCHAIN_ACCOUNT = 'node';

function security(args, input) {
  return spawnSync('/usr/bin/security', args, { input, encoding: 'utf8', timeout: 15_000 });
}

/** `security -i` 一行命令：令牌只允许安全字符，免得引号转义出问题 */
export function keychainAddCommand(token) {
  if (!/^[\w.~+/=-]{1,4096}$/u.test(token)) return null;
  return `add-generic-password -U -s ${KEYCHAIN_SERVICE} -a ${KEYCHAIN_ACCOUNT} -w "${token}"\n`;
}

function keychainLoad() {
  const r = security([
    'find-generic-password',
    '-s',
    KEYCHAIN_SERVICE,
    '-a',
    KEYCHAIN_ACCOUNT,
    '-w',
  ]);
  return r.status === 0 ? String(r.stdout).trim() : '';
}

function keychainSave(token) {
  const cmd = keychainAddCommand(token);
  if (!cmd) return false;
  security(['-i'], cmd);
  return keychainLoad() === token;
}

function keychainForget() {
  security(['delete-generic-password', '-s', KEYCHAIN_SERVICE, '-a', KEYCHAIN_ACCOUNT]);
}

/**
 * Windows：DPAPI 加密（只有这台电脑的这个系统用户能解开）；macOS：登录钥匙串，存不进去再退回文件；
 * 其他平台：仅本人可读的文件
 */
export function saveToken(dir, token) {
  mkdirSync(dir, { recursive: true });
  if (process.platform === 'win32')
    writeFileSync(join(dir, 'token.dpapi'), ps(PS_PROTECT, token), 'utf8');
  else if (process.platform === 'darwin' && keychainSave(token))
    rmSync(join(dir, 'token'), { force: true });
  else {
    // 钥匙串里可能还留着上次配对的旧令牌（loadToken 先读钥匙串）：先删掉
    if (process.platform === 'darwin') keychainForget();
    writeFileSync(join(dir, 'token'), token, { mode: 0o600 });
  }
}

export function loadToken(dir) {
  try {
    if (process.platform === 'win32') {
      const f = join(dir, 'token.dpapi');
      return existsSync(f) ? ps(PS_UNPROTECT, readFileSync(f, 'utf8')) : '';
    }
    if (process.platform === 'darwin') {
      const k = keychainLoad();
      if (k) return k;
    }
    return readFileSync(join(dir, 'token'), 'utf8').trim();
  } catch {
    return '';
  }
}

function forgetToken(dir) {
  for (const f of ['token.dpapi', 'token']) rmSync(join(dir, f), { force: true });
  if (process.platform === 'darwin') keychainForget();
}

// ---------------------------------------------------------------- 审计日志（哈希链）

export class AuditLog {
  constructor(file) {
    this.file = file;
    this.recent = [];
    this.prev = '0'.repeat(64);
    try {
      const lines = readFileSync(file, 'utf8').trim().split('\n').filter(Boolean);
      for (const l of lines.slice(-AUDIT_KEEP)) {
        const e = JSON.parse(l);
        this.recent.unshift(e);
      }
      if (lines.length) this.prev = JSON.parse(lines.at(-1)).hash;
    } catch {
      /* 新文件 */
    }
  }

  append(entry) {
    const body = { ...entry, at: entry.at ?? new Date().toISOString(), prev: this.prev };
    const hash = createHash('sha256').update(JSON.stringify(body)).digest('hex');
    const line = { ...body, hash };
    appendFileSync(this.file, `${JSON.stringify(line)}\n`, 'utf8');
    this.prev = hash;
    this.recent.unshift(line);
    if (this.recent.length > AUDIT_KEEP) this.recent.length = AUDIT_KEEP;
    return line;
  }

  /** 校验整条链：返回第一处断开的行号（从 1 开始），完好返回 0 */
  static verify(file) {
    let prev = '0'.repeat(64);
    const lines = readFileSync(file, 'utf8').trim().split('\n').filter(Boolean);
    for (let i = 0; i < lines.length; i++) {
      const { hash, ...body } = JSON.parse(lines[i]);
      if (body.prev !== prev) return i + 1;
      if (createHash('sha256').update(JSON.stringify(body)).digest('hex') !== hash) return i + 1;
      prev = hash;
    }
    return 0;
  }
}

/** 审计里不记输入的原文，只记长度 */
export function summarize(action, args = {}) {
  switch (action) {
    case 'type':
      return `输入 ${String(args.text ?? '').length} 个字符`;
    case 'key':
      return `按键 ${args.keys}`;
    case 'click':
      return `${args.button === 'right' ? '右键' : args.count === 2 ? '双击' : '点击'} (${args.x}, ${args.y})`;
    case 'drag':
      return `拖动 (${args.x}, ${args.y}) → (${args.x2}, ${args.y2})`;
    case 'scroll':
      return `滚动 (${args.x}, ${args.y}) ${args.dy || 0}/${args.dx || 0}`;
    case 'move':
      return `移动到 (${args.x}, ${args.y})`;
    case 'focus_window':
      return `切换窗口 ${args.hwnd}`;
    case 'open':
      return `打开 ${String(args.target ?? '').slice(0, 200)}`;
    case 'observe':
      return '读取窗口与界面元素';
    case 'screenshot':
      return '截屏';
    default:
      return action;
  }
}

// ---------------------------------------------------------------- 主体

/**
 * startDesktop(cfg, { log, warn }) → desk。会改写 cfg 的 server / token / name / allowScripts / services。
 * 没有令牌时先等主人在本机控制台里配对。
 */
export async function startDesktop(cfg, { log, warn, version }) {
  const dir = stateDir();
  mkdirSync(dir, { recursive: true });
  const settings = loadSettings(dir);
  if (!COMPUTER_USE_PLATFORMS.has(process.platform)) settings.capabilities.computerUse = false;
  const audit = new AuditLog(join(dir, 'audit.log'));
  const consoleKey = randomBytes(24).toString('hex');
  const consoleUrl = `http://127.0.0.1:${CONSOLE_PORT}/#k=${consoleKey}`;
  // 和 Jupyter 一样把带口令的地址写进只有本人可读的文件：本机同用户的程序本来就能控制这台电脑，
  // 口令防的是浏览器里别的网站（跨源请求拿不到口令）
  writeFileSync(join(dir, 'console.url'), consoleUrl, { mode: 0o600 });

  // win：本机动作（截图、窗口、界面元素、鼠标键盘）；tray：托盘 / 菜单栏、确认框、横幅。
  // Windows 用 desktop-win.mjs（PowerShell 编译的 C#），macOS 用 desktop-mac.mjs（JXA）；接口一致。
  let win = null;
  let tray = null;
  let native = null;
  if (process.platform === 'win32') {
    const m = await import('./desktop-win.mjs');
    native = { writeHelperFiles: m.writeHelperFiles, Actions: m.WinActions, Tray: m.WinTray };
  } else if (process.platform === 'darwin') {
    const m = await import('./desktop-mac.mjs');
    native = { writeHelperFiles: m.writeHelperFiles, Actions: m.MacActions, Tray: m.MacTray };
  }
  if (native) {
    const helperDir = join(dir, 'helper');
    native.writeHelperFiles(helperDir);
    win = new native.Actions(helperDir, warn);
    tray = new native.Tray(
      helperDir,
      (ev) => {
        if (ev.type === 'menu' && ev.item === 'console') openUrl(consoleUrl);
        else if ((ev.type === 'menu' && ev.item === 'stop') || ev.type === 'hotkey')
          desk.emergencyStop('本机主人按了紧急停止');
        else if (ev.type === 'menu' && ev.item === 'quit') {
          desk.close();
          process.exit(0);
        }
      },
      warn,
    );
  }

  /** 会话 id → { label, requester, expiresAt } */
  const grants = new Map();
  const declined = new Map();
  /** 同一会话同时只弹一个确认框 */
  const asking = new Map();
  let node = null;
  let connected = false;
  let tokenWaiters = [];
  let bannerTimer = null;

  const applyCaps = () => {
    cfg.allowScripts = settings.capabilities.scripts;
    cfg.services = settings.capabilities.inference ? (cfg.allServices ?? cfg.services) : [];
  };

  const activeGrants = () => {
    const now = Date.now();
    for (const [k, g] of grants) if (g.expiresAt <= now) grants.delete(k);
    return [...grants.entries()].map(([sessionId, g]) => ({
      sessionId,
      label: g.label,
      requester: g.requester,
      expiresAt: new Date(g.expiresAt).toISOString(),
    }));
  };

  const refreshTray = () => {
    const g = activeGrants();
    if (tray) {
      if (g.length) {
        const mins = Math.max(
          1,
          Math.ceil((Math.max(...g.map((x) => Date.parse(x.expiresAt))) - Date.now()) / 60_000),
        );
        tray.status('control', `正在被控制：${g[0].label}`);
        tray.banner(true, `${g[0].label.slice(0, 48)} · 剩 ${mins} 分钟`);
      } else {
        tray.banner(false);
        tray.status(
          connected ? 'idle' : 'offline',
          connected
            ? `已连接 ${settings.name}`
            : cfg.token
              ? '正在连接研协…'
              : '未配对，打开控制台配对',
        );
      }
    }
    if (g.length && !bannerTimer) bannerTimer = setInterval(() => refreshTray(), 30_000);
    if (!g.length && bannerTimer) {
      clearInterval(bannerTimer);
      bannerTimer = null;
    }
  };

  const sendState = () =>
    node?.send({
      type: 'desk.state',
      capabilities: { ...settings.capabilities },
      grants: activeGrants(),
    });

  const record = (entry) => {
    const line = audit.append(entry);
    node?.send({
      type: 'desk.audit',
      at: line.at,
      session: entry.session ?? null,
      requester: entry.requester ?? null,
      action: entry.action,
      summary: entry.summary ?? '',
      ok: entry.ok,
    });
  };

  const expireTimer = setInterval(() => {
    const before = grants.size;
    activeGrants();
    if (grants.size !== before) {
      sendState();
      refreshTray();
      record({ action: 'grant.expired', summary: '电脑控制授权到期，已自动收回', ok: true });
    }
  }, 5_000);
  expireTimer.unref();

  async function ensureGrant(msg) {
    const sid = msg.session.id;
    const g = grants.get(sid);
    if (g && g.expiresAt > Date.now()) return true;
    const d = declined.get(sid);
    if (d && Date.now() - d < DECLINE_COOLDOWN_MS) return false;
    if (!tray) return false;
    if (!asking.has(sid)) {
      asking.set(
        sid,
        tray.ask(msg.requester.name, msg.session.label, 60).finally(() => asking.delete(sid)),
      );
    }
    const ans = await asking.get(sid);
    if (!ans.allow || !GRANT_MINUTES.has(ans.minutes)) {
      declined.set(sid, Date.now());
      record({
        action: 'grant.declined',
        session: msg.session.label,
        requester: msg.requester.name,
        summary: '主人拒绝或没有回应',
        ok: false,
      });
      return false;
    }
    if (!grants.has(sid)) {
      grants.set(sid, {
        label: msg.session.label,
        requester: msg.requester.name,
        expiresAt: Date.now() + ans.minutes * 60_000,
      });
      record({
        action: 'grant',
        session: msg.session.label,
        requester: msg.requester.name,
        summary: `允许控制 ${ans.minutes} 分钟`,
        ok: true,
      });
      sendState();
      refreshTray();
    }
    return true;
  }

  async function runAction(action, args) {
    switch (action) {
      case 'observe': {
        const [screen, windows] = await Promise.all([win.call('screen'), win.call('windows')]);
        const fg = windows.find((w) => w.foreground) ?? windows[0];
        const max = Math.min(Math.max(Number(args.maxElements) || 120, 10), 300);
        const u = fg
          ? await win.call('uia', { hwnd: fg.hwnd, max }, 30_000).catch((e) => ({
              window: fg.title,
              hwnd: fg.hwnd,
              elements: [],
              truncated: false,
              error: e.message,
            }))
          : { window: '', hwnd: 0, elements: [], truncated: false };
        return { screen, windows, ...u };
      }
      case 'screenshot':
        return win.call('screenshot', { maxWidth: Math.min(Number(args.maxWidth) || 1600, 2560) });
      case 'click':
        return win.call('click', {
          x: Number(args.x),
          y: Number(args.y),
          button: ['left', 'right', 'middle'].includes(args.button) ? args.button : 'left',
          count: Number(args.count) === 2 ? 2 : 1,
        });
      case 'move':
        return win.call('move', { x: Number(args.x), y: Number(args.y) });
      case 'drag':
        return win.call('drag', {
          x: Number(args.x),
          y: Number(args.y),
          x2: Number(args.x2),
          y2: Number(args.y2),
        });
      case 'scroll':
        return win.call('scroll', {
          x: Number(args.x),
          y: Number(args.y),
          dy: Math.max(-30, Math.min(30, Number(args.dy) || 0)),
          dx: Math.max(-30, Math.min(30, Number(args.dx) || 0)),
        });
      case 'type':
        return win.call('type', { text: String(args.text ?? '').slice(0, 4000) }, 120_000);
      case 'key':
        return win.call('key', { keys: String(args.keys ?? '').slice(0, 60) });
      case 'focus_window':
        return win.call('focus_window', { hwnd: Number(args.hwnd) });
      case 'open': {
        const t = String(args.target ?? '').trim();
        const bad = openTargetError(t);
        if (bad) throw new Error(bad);
        return win.call('open', { target: t });
      }
    }
    throw new Error(`不支持的动作 ${action}`);
  }

  async function onCuAction(msg) {
    const reply = (o) => node?.send({ type: 'cu.result', id: msg.id, ...o });
    const who = { session: msg.session?.label ?? null, requester: msg.requester?.name ?? null };
    if (!settings.capabilities.computerUse || !win) {
      record({ ...who, action: msg.action, summary: '拒绝：本机没有打开电脑控制', ok: false });
      return reply({
        ok: false,
        denied: 'disabled',
        error: '这台电脑没有打开「电脑控制」（只能在本机控制台打开）',
      });
    }
    if (!settings.ownerUserId || msg.requester?.userId !== settings.ownerUserId) {
      record({ ...who, action: msg.action, summary: '拒绝：发起人不是电脑主人', ok: false });
      return reply({
        ok: false,
        denied: 'not-owner',
        error: '只有电脑主人本人的研协会话能控制这台电脑',
      });
    }
    if (!(await ensureGrant(msg))) {
      return reply({
        ok: false,
        denied: 'declined',
        error: '电脑主人拒绝了控制请求，或没有在 60 秒内确认',
      });
    }
    try {
      const result = await runAction(msg.action, msg.args ?? {});
      // 主人在动作执行期间按了紧急停止：结果不再回给主站
      if (!grants.has(msg.session.id)) {
        return reply({ ok: false, denied: 'stopped', error: '电脑主人刚刚停止了控制' });
      }
      if (msg.action !== 'observe' && msg.action !== 'screenshot')
        record({ ...who, action: msg.action, summary: summarize(msg.action, msg.args), ok: true });
      reply({ ok: true, result });
    } catch (err) {
      record({
        ...who,
        action: msg.action,
        summary: `${summarize(msg.action, msg.args)}：${err.message}`.slice(0, 300),
        ok: false,
      });
      reply({ ok: false, error: err.message });
    }
  }

  // ------------------------------------------------------------ 本机控制台

  const consoleServer = http.createServer(async (req, res) => {
    const send = (status, body, type = 'application/json; charset=utf-8') => {
      res.writeHead(status, {
        'content-type': type,
        'cache-control': 'no-store',
        'x-frame-options': 'DENY',
        'content-security-policy':
          "default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; connect-src 'self'; img-src data:; frame-ancestors 'none'",
        'referrer-policy': 'no-referrer',
      });
      res.end(typeof body === 'string' ? body : JSON.stringify(body));
    };
    const host = String(req.headers.host ?? '');
    if (host !== `127.0.0.1:${CONSOLE_PORT}` && host !== `localhost:${CONSOLE_PORT}`)
      return send(421, { error: 'bad host' });
    const origin = req.headers.origin;
    if (origin !== undefined && origin !== `http://${host}`)
      return send(403, { error: 'origin not allowed' });
    const url = new URL(req.url ?? '/', `http://${host}`);
    if (req.method === 'GET' && url.pathname === '/')
      return send(200, CONSOLE_HTML, 'text/html; charset=utf-8');
    const k = Buffer.from(String(req.headers['x-srh-console'] ?? ''));
    const want = Buffer.from(consoleKey);
    if (k.length !== want.length || !timingSafeEqual(k, want))
      return send(401, { error: '口令无效：请从托盘菜单重新打开本机控制台' });
    let body = {};
    if (req.method === 'POST') {
      const chunks = [];
      for await (const c of req) {
        chunks.push(c);
        if (chunks.reduce((a, b) => a + b.length, 0) > 64_000)
          return send(413, { error: 'too large' });
      }
      try {
        body = JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}');
      } catch {
        return send(400, { error: 'bad json' });
      }
    }
    try {
      if (req.method === 'GET' && url.pathname === '/api/state')
        return send(200, {
          version,
          platform: process.platform,
          paired: Boolean(cfg.token),
          connected,
          server: settings.server || cfg.server,
          name: settings.name,
          nodeId: settings.nodeId,
          capabilities: settings.capabilities,
          computerUseSupported: Boolean(win),
          grants: activeGrants(),
          audit: audit.recent.slice(0, 60),
          auditFile: audit.file,
          python: cfg.pythonInfo
            ? { version: cfg.pythonInfo.version, numpy: cfg.pythonInfo.numpy }
            : null,
          services: (cfg.allServices ?? cfg.services ?? []).map(({ kind, model, device }) => ({
            kind,
            model,
            device,
          })),
        });
      if (req.method === 'POST' && url.pathname === '/api/pair') {
        const server = String(body.server ?? '')
          .trim()
          .replace(/\/+$/u, '');
        if (
          !/^https:\/\//u.test(server) &&
          !/^http:\/\/(127\.0\.0\.1|localhost)(:\d+)?(\/|$)/u.test(server)
        )
          return send(400, { error: '研协地址必须是 https://（本机调试可用 http://127.0.0.1）' });
        const name =
          String(body.name ?? '')
            .trim()
            .slice(0, 60) || os.hostname();
        const r = await fetch(`${server}/api/v1/compute/desktop/pair`, {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ code: String(body.code ?? ''), name, platform: process.platform }),
          signal: AbortSignal.timeout(20_000),
        });
        const j = await r.json().catch(() => ({}));
        if (!r.ok) return send(400, { error: j?.error?.message ?? `配对失败（HTTP ${r.status}）` });
        saveToken(dir, j.token);
        Object.assign(settings, { server, name: j.name, nodeId: j.nodeId, ownerUserId: j.userId });
        saveSettings(dir, settings);
        cfg.server = server;
        cfg.name = j.name;
        cfg.token = j.token;
        if (!cfg.gateway.origins.includes(new URL(server).origin))
          cfg.gateway.origins.push(new URL(server).origin);
        record({ action: 'pair', summary: `已配对为「${j.name}」`, ok: true });
        for (const w of tokenWaiters) w(j.token);
        tokenWaiters = [];
        refreshTray();
        return send(200, { ok: true });
      }
      if (req.method === 'POST' && url.pathname === '/api/capabilities') {
        const before = { ...settings.capabilities };
        for (const k of ['inference', 'scripts', 'computerUse'])
          if (typeof body[k] === 'boolean') settings.capabilities[k] = body[k];
        if (!win) settings.capabilities.computerUse = false;
        saveSettings(dir, settings);
        const changed = Object.keys(before).filter((k) => before[k] !== settings.capabilities[k]);
        if (!changed.length) return send(200, { ok: true });
        if (before.computerUse && !settings.capabilities.computerUse)
          desk.revokeAll('本机关闭了电脑控制');
        applyCaps();
        record({
          action: 'capabilities',
          summary: changed
            .map((k) => `${CAP_LABEL[k]}${settings.capabilities[k] ? '开' : '关'}`)
            .join('，'),
          ok: true,
        });
        sendState();
        // 本地模型与脚本会改变 hello 里声明的服务和模板：重连一次让主站重新认识
        if (changed.some((k) => k !== 'computerUse')) node?.reconnect();
        return send(200, { ok: true });
      }
      if (req.method === 'POST' && url.pathname === '/api/revoke') {
        if (typeof body.sessionId === 'string' && grants.has(body.sessionId)) {
          const g = grants.get(body.sessionId);
          grants.delete(body.sessionId);
          record({ action: 'revoke', session: g.label, summary: '本机主人收回授权', ok: true });
          sendState();
          refreshTray();
        } else desk.revokeAll('本机主人收回全部授权');
        return send(200, { ok: true });
      }
      if (req.method === 'POST' && url.pathname === '/api/unpair') {
        desk.revokeAll('解除绑定');
        forgetToken(dir);
        Object.assign(settings, { nodeId: null, ownerUserId: null });
        saveSettings(dir, settings);
        cfg.token = '';
        record({ action: 'unpair', summary: '解除与研协的绑定', ok: true });
        node?.reconnect();
        refreshTray();
        return send(200, { ok: true });
      }
      if (req.method === 'GET' && url.pathname === '/api/verify-audit')
        return send(200, { brokenAt: existsSync(audit.file) ? AuditLog.verify(audit.file) : 0 });
      return send(404, { error: 'not found' });
    } catch (err) {
      return send(500, { error: err.message });
    }
  });
  consoleServer.on('error', (e) => warn(`本机控制台启动失败：${e.message}`));
  consoleServer.listen(CONSOLE_PORT, '127.0.0.1', () =>
    log(`本机控制台：${consoleUrl.replace(/#k=.*/u, '')}（从托盘菜单打开）`),
  );

  const desk = {
    dir,
    settings,
    consoleUrl,
    /** hello 里的 desktop 字段 */
    helloInfo: () => ({ platform: process.platform, capabilities: { ...settings.capabilities } }),
    applyCaps,
    attach(n) {
      node = n;
    },
    onConnected() {
      connected = true;
      sendState();
      refreshTray();
    },
    onDisconnected() {
      connected = false;
      refreshTray();
    },
    /** 主站消息：处理了返回 true */
    onMessage(msg) {
      if (msg.type === 'cu.action') {
        void onCuAction(msg);
        return true;
      }
      if (msg.type === 'cu.revoke') {
        if (msg.sessionId) {
          const g = grants.get(msg.sessionId);
          if (g) {
            grants.delete(msg.sessionId);
            record({ action: 'revoke', session: g.label, summary: '在网页上收回授权', ok: true });
          }
          sendState();
          refreshTray();
        } else desk.revokeAll('在网页上收回全部授权');
        return true;
      }
      return false;
    },
    revokeAll(why) {
      if (!grants.size) return;
      grants.clear();
      record({ action: 'revoke', summary: why, ok: true });
      sendState();
      refreshTray();
    },
    emergencyStop(why) {
      const had = grants.size;
      grants.clear();
      for (const [sid] of asking) declined.set(sid, Date.now());
      record({ action: 'stop', summary: why, ok: true });
      sendState();
      refreshTray();
      if (had) tray?.notify('已停止电脑控制，所有授权都已收回');
    },
    /** 令牌被吊销：清掉本地令牌，等重新配对 */
    onRevoked() {
      grants.clear();
      forgetToken(dir);
      cfg.token = '';
      connected = false;
      record({
        action: 'token.revoked',
        summary: '研协吊销了这台电脑的令牌，需要重新配对',
        ok: false,
      });
      tray?.notify('这台电脑在研协上被移除了，打开本机控制台重新配对');
      refreshTray();
    },
    waitForToken() {
      if (cfg.token) return Promise.resolve(cfg.token);
      openUrl(consoleUrl);
      return new Promise((r) => tokenWaiters.push(r));
    },
    close() {
      clearInterval(expireTimer);
      if (bannerTimer) clearInterval(bannerTimer);
      tray?.close();
      win?.close();
      consoleServer.close();
    },
  };

  // 把配置换成本机设置
  if (settings.server) cfg.server = settings.server;
  cfg.name = settings.name;
  cfg.token = loadToken(dir);
  cfg.gateway.enabled = true;
  if (cfg.server && !cfg.gateway.origins.includes(new URL(cfg.server).origin))
    cfg.gateway.origins.push(new URL(cfg.server).origin);
  applyCaps();
  refreshTray();
  return desk;
}

const CAP_LABEL = { inference: '本地模型协同', scripts: 'Python 脚本', computerUse: '电脑控制' };

function openUrl(url) {
  // 冒烟测试 / 无人值守时不弹浏览器（地址仍写在状态目录的 console.url 里）
  if (process.env.SRH_DESKTOP_NO_OPEN === '1') return;
  if (process.platform === 'win32')
    spawn('rundll32.exe', ['url.dll,FileProtocolHandler', url], {
      detached: true,
      stdio: 'ignore',
      windowsHide: true,
    }).unref();
  else
    spawn(process.platform === 'darwin' ? 'open' : 'xdg-open', [url], {
      detached: true,
      stdio: 'ignore',
    }).unref();
}

// ---------------------------------------------------------------- 控制台页面

const CONSOLE_HTML = String.raw`<!doctype html>
<html lang="zh-CN"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>研协本机助手</title>
<style>
:root{--bg:#f6f6f3;--card:#fff;--fg:#1c1c1a;--mut:#6b6a65;--faint:#9b9a94;--line:#e8e7e2;--sub:#f4f4f1;--acc:#2563eb;--accs:rgba(37,99,235,.1);--red:#dc2626;--reds:rgba(220,38,38,.08);--ok:#16a34a;--sh:0 1px 2px rgba(0,0,0,.04),0 8px 24px -12px rgba(0,0,0,.08)}
@media(prefers-color-scheme:dark){:root{--bg:#141413;--card:#1f1f1d;--fg:#edece7;--mut:#9b9a94;--faint:#6f6e69;--line:#34332f;--sub:#292927;--acc:#5b93f8;--accs:rgba(91,147,248,.16);--red:#f87171;--reds:rgba(248,113,113,.1);--ok:#4ade80;--sh:none}}
*{box-sizing:border-box}html{-webkit-font-smoothing:antialiased}
body{margin:0;background:var(--bg);color:var(--fg);font:14px/1.6 "Segoe UI Variable Text","Segoe UI",system-ui,-apple-system,"Microsoft YaHei UI",sans-serif}
main{max-width:720px;margin:0 auto;padding:36px 20px 80px}
header{display:flex;align-items:center;gap:14px;margin-bottom:26px}
.mark{width:44px;height:44px;border-radius:13px;background:var(--acc);color:#fff;display:grid;place-items:center;font-weight:700;font-size:20px;box-shadow:0 6px 16px -6px var(--acc)}
h1{font-size:19px;margin:0;letter-spacing:.01em}.sub{color:var(--mut);font-size:13px;display:flex;align-items:center;gap:8px;margin-top:2px}
.dot{width:7px;height:7px;border-radius:50%;background:var(--faint);flex:none}.dot.on{background:var(--ok);box-shadow:0 0 0 3px color-mix(in srgb,var(--ok) 22%,transparent)}
.card{background:var(--card);border:1px solid var(--line);border-radius:16px;padding:20px 22px;margin-bottom:14px;box-shadow:var(--sh);animation:in .35s cubic-bezier(.2,.8,.2,1) both}
.card:nth-of-type(2){animation-delay:.04s}.card:nth-of-type(3){animation-delay:.08s}.card:nth-of-type(4){animation-delay:.12s}
@keyframes in{from{opacity:0;transform:translateY(6px)}}
@media(prefers-reduced-motion:reduce){.card{animation:none}*{transition:none!important}}
.card h2{font-size:14.5px;margin:0 0 4px;font-weight:600}.hint{color:var(--mut);font-size:13px;margin:0 0 8px}
.row{display:flex;align-items:center;gap:14px;padding:14px 0;border-top:1px solid var(--line)}.row:first-child{border-top:0}
.grow{flex:1;min-width:0}.t{font-weight:600}.d{color:var(--mut);font-size:13px;margin-top:2px}
.ic{width:34px;height:34px;border-radius:10px;background:var(--sub);display:grid;place-items:center;flex:none;color:var(--mut)}
.ic svg{width:18px;height:18px}.row.on .ic{background:var(--accs);color:var(--acc)}
.row.danger.on .ic{background:var(--reds);color:var(--red)}
.sw{position:relative;width:44px;height:26px;flex:none;cursor:pointer}.sw input{position:absolute;opacity:0;inset:0;margin:0;cursor:pointer}
.sw span{position:absolute;inset:0;border-radius:26px;background:var(--line);transition:background .2s}
.sw span:before{content:"";position:absolute;width:20px;height:20px;left:3px;top:3px;border-radius:50%;background:#fff;box-shadow:0 1px 3px rgba(0,0,0,.25);transition:transform .25s cubic-bezier(.3,1.4,.5,1)}
.sw input:checked+span{background:var(--acc)}.sw input:checked+span:before{transform:translateX(18px)}
.row.danger .sw input:checked+span{background:var(--red)}
.sw input:focus-visible+span{outline:2px solid var(--acc);outline-offset:2px}.sw input:disabled+span{opacity:.4}
label.f{display:block;margin:14px 0 6px;color:var(--mut);font-size:12.5px}
input.in{width:100%;padding:10px 12px;border:1px solid var(--line);border-radius:10px;background:var(--sub);color:var(--fg);font:inherit;transition:border-color .15s,box-shadow .15s}
input.in:focus{outline:0;border-color:var(--acc);box-shadow:0 0 0 3px var(--accs);background:var(--card)}
input.code{font:600 18px/1.4 ui-monospace,"Cascadia Mono",Consolas,monospace;letter-spacing:.18em;text-transform:uppercase}
button{border:1px solid var(--line);background:var(--card);color:var(--fg);padding:8px 16px;border-radius:10px;font:inherit;font-size:13.5px;cursor:pointer;transition:transform .1s,background .15s,opacity .15s}
button:hover{background:var(--sub)}button:active{transform:scale(.97)}
button.pri{background:var(--acc);border-color:var(--acc);color:#fff;font-weight:600;padding:10px 22px}button.pri:hover{opacity:.9}
button.danger{color:var(--red)}button.danger:hover{background:var(--reds)}
.grant{display:flex;align-items:center;gap:12px;padding:12px 14px;border-radius:12px;background:var(--reds);margin-top:10px}
.pulse{width:9px;height:9px;border-radius:50%;background:var(--red);flex:none;position:relative}
.pulse:after{content:"";position:absolute;inset:0;border-radius:50%;background:var(--red);animation:p 1.4s ease-out infinite}
@keyframes p{to{transform:scale(2.6);opacity:0}}
.empty{color:var(--mut);font-size:13px;padding:6px 0 2px;display:flex;align-items:center;gap:8px}
.log{list-style:none;margin:6px 0 0;padding:0}.log li{display:grid;grid-template-columns:86px 1fr;gap:12px;padding:9px 0;border-top:1px solid var(--line);font-size:13px}
.log li:first-child{border-top:0}.log time{color:var(--faint);font-variant-numeric:tabular-nums}.log .bad{color:var(--red)}
.log .who{color:var(--mut);font-size:12px}.path{font:12px ui-monospace,Consolas,monospace;color:var(--mut);word-break:break-all}
.err{color:var(--red);font-size:13px;min-height:0;margin:0 0 10px}.hidden{display:none!important}
.chips{display:flex;flex-wrap:wrap;gap:6px;margin-top:8px}.chip{font-size:12px;padding:3px 9px;border-radius:8px;background:var(--sub);color:var(--mut)}
</style></head><body><main>
<header><div class="mark">研</div><div><h1>研协本机助手</h1><div class="sub" id="sub"><span class="dot"></span>正在读取…</div></div></header>
<p id="err" class="err"></p>
<section class="card hidden" id="pair"><h2>配对这台电脑</h2>
<p class="hint">在研协网页「算力 → 我的电脑」点「添加这台电脑」，把配对码填在这里。配对码 10 分钟内有效，只能用一次。</p>
<label class="f" for="code">配对码</label><input class="in code" id="code" placeholder="XXXX-XXXX" autocomplete="off" spellcheck="false" maxlength="12">
<label class="f" for="name">这台电脑的名字</label><input class="in" id="name">
<details style="margin-top:12px"><summary class="hint" style="cursor:pointer;margin:0">研协地址</summary><input class="in" id="server" value="https://co.thinkloft.io/app" style="margin-top:8px"></details>
<p style="margin:18px 0 0"><button class="pri" id="doPair">配对</button></p></section>
<section class="card hidden" id="caps"><h2>这台电脑允许研协做什么</h2>
<p class="hint">只能在这里改，研协网页和服务器都改不了。没打开的能力，研协发来的指令一律拒绝。</p>
<div id="capRows"></div></section>
<section class="card hidden" id="grantsCard"><h2>电脑控制授权</h2><div id="grants"></div></section>
<section class="card hidden" id="auditCard"><h2>操作记录</h2><p class="hint">每条远程指令都记在本机，带哈希链，删改可以发现。<span id="verify"></span></p><ul class="log" id="audit"></ul><p class="path" id="auditFile"></p></section>
<section class="card hidden" id="danger"><div class="row"><div class="grow"><div class="t" id="bound"></div><div class="d">解除后这台电脑不再接收研协的任何指令，要用时重新配对。</div></div><button class="danger" id="unpair">解除绑定</button></div></section>
</main><script>
const K=(location.hash.match(/k=([0-9a-f]+)/)||[])[1]||sessionStorage.getItem('k')||'';try{sessionStorage.setItem('k',K)}catch(e){}history.replaceState(null,'',location.pathname);
const $=id=>document.getElementById(id);const esc=s=>String(s??'').replace(/[&<>"]/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[c]));
async function api(p,b){const r=await fetch(p,{method:b?'POST':'GET',headers:{'x-srh-console':K,'content-type':'application/json'},body:b?JSON.stringify(b):undefined});const j=await r.json().catch(()=>({}));if(!r.ok)throw new Error(j.error||('HTTP '+r.status));return j}
const IC={inference:'<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><rect x="4" y="4" width="16" height="16" rx="3"/><path d="M9 9h6v6H9zM9 1v3M15 1v3M9 20v3M15 20v3M20 9h3M20 14h3M1 9h3M1 14h3"/></svg>',scripts:'<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="m8 9-4 3 4 3M16 9l4 3-4 3M13.5 6l-3 12"/></svg>',computerUse:'<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><rect x="2" y="4" width="20" height="13" rx="2"/><path d="M8 21h8M12 17v4M10 9l5 2.5-2.2.8-.8 2.2z"/></svg>'};
const CAPS=[['inference','本地模型协同','把这台电脑上的本地模型（OpenVINO / Ollama / LM Studio）交给研协调度。'],['scripts','运行 Python 脚本','研协可以把科研计算放到这台电脑上跑：独立目录、限时、不经过命令行。'],['computerUse','电脑控制','研协的 Agent 可以看屏幕、点鼠标、打字。每个会话第一次控制时还会弹窗请你确认，并且限时。']];
const ACT={grant:'允许控制',revoke:'收回授权',stop:'紧急停止',pair:'配对',unpair:'解除绑定',capabilities:'修改能力','grant.declined':'拒绝控制','grant.expired':'授权到期','token.revoked':'令牌被吊销'};
const tm=a=>{const d=new Date(a),n=new Date();return d.toDateString()===n.toDateString()?d.toLocaleTimeString([], {hour:'2-digit',minute:'2-digit',second:'2-digit'}):d.toLocaleDateString([], {month:'numeric',day:'numeric'})+' '+d.toLocaleTimeString([], {hour:'2-digit',minute:'2-digit'})};
let S=null,last='';
function render(){const s=S;const key=JSON.stringify(s);if(key===last)return;last=key;
$('sub').innerHTML=s.paired?('<span class="dot '+(s.connected?'on':'')+'"></span>'+(s.connected?'已连接 ':'正在连接 ')+esc(s.server.replace(/^https?:\/\//,''))+' · v'+esc(s.version)):'<span class="dot"></span>还没有和研协配对';
$('pair').classList.toggle('hidden',s.paired);['caps','grantsCard','auditCard','danger'].forEach(i=>$(i).classList.toggle('hidden',!s.paired));
if(!s.paired){if(!$('name').value)$('name').value=s.name||'';return}
$('capRows').innerHTML=CAPS.map(([k,t,d])=>{const dis=k==='computerUse'&&!s.computerUseSupported;const on=s.capabilities[k];return '<div class="row'+(on?' on':'')+(k==='computerUse'?' danger':'')+'"><div class="ic">'+IC[k]+'</div><div class="grow"><div class="t">'+t+'</div><div class="d">'+d+(dis?'（这个系统暂不支持）':'')+'</div>'+(k==='inference'&&on&&s.services.length?'<div class="chips">'+s.services.map(x=>'<span class="chip">'+esc(x.model||x.kind)+(x.device?' · '+esc(x.device):'')+'</span>').join('')+'</div>':'')+(k==='scripts'&&s.python?'<div class="chips"><span class="chip">Python '+esc(s.python.version)+(s.python.numpy?' · numpy '+esc(s.python.numpy):'')+'</span></div>':'')+'</div><label class="sw" title="'+t+'"><input type="checkbox" aria-label="'+t+'" data-k="'+k+'" '+(on?'checked':'')+(dis?' disabled':'')+'><span></span></label></div>'}).join('');
document.querySelectorAll('[data-k]').forEach(el=>el.onchange=async()=>{try{if(el.dataset.k==='computerUse'&&el.checked&&!confirm('打开电脑控制后，研协的 Agent 在你每次确认后可以操作这台电脑。确定打开？')){el.checked=false;return}await api('/api/capabilities',{[el.dataset.k]:el.checked});load()}catch(e){$('err').textContent=e.message}});
$('grants').innerHTML=s.grants.length?s.grants.map(g=>'<div class="grant"><span class="pulse"></span><div class="grow"><div class="t">'+esc(g.label)+'</div><div class="d">发起人 '+esc(g.requester)+' · '+tm(g.expiresAt)+' 自动收回</div></div><button class="danger" data-sid="'+esc(g.sessionId)+'">立即收回</button></div>').join(''):'<div class="empty"><span class="dot"></span>没有。研协现在不能控制这台电脑。</div>';
document.querySelectorAll('[data-sid]').forEach(b=>b.onclick=()=>api('/api/revoke',{sessionId:b.dataset.sid}).then(load));
$('auditFile').textContent=s.auditFile;
$('audit').innerHTML=s.audit.map(a=>'<li><time>'+tm(a.at)+'</time><div><span class="'+(a.ok?'':'bad')+'">'+esc(ACT[a.action]?ACT[a.action]+(a.summary&&a.summary!==ACT[a.action]?'：'+a.summary:''):(a.summary||a.action))+'</span>'+(a.session?'<div class="who">'+esc(a.session)+(a.requester?' · '+esc(a.requester):'')+'</div>':'')+'</div></li>').join('')||'<li><time></time><span class="empty">还没有记录</span></li>';
$('bound').textContent='已绑定为「'+s.name+'」';}
async function load(){try{S=await api('/api/state');$('err').textContent='';render()}catch(e){$('err').textContent=e.message}}
$('doPair').onclick=async()=>{$('err').textContent='';const b=$('doPair');b.disabled=true;b.textContent='正在配对…';try{await api('/api/pair',{server:$('server').value,code:$('code').value,name:$('name').value});load()}catch(e){$('err').textContent=e.message}finally{b.disabled=false;b.textContent='配对'}};
$('code').addEventListener('keydown',e=>{if(e.key==='Enter')$('doPair').click()});
$('unpair').onclick=async()=>{if(confirm('解除绑定后要重新配对才能再用。确定？')){await api('/api/unpair',{});load()}};
api('/api/verify-audit').then(r=>{$('verify').textContent=r.brokenAt?' 记录在第 '+r.brokenAt+' 行被改动过。':' 校验通过。'}).catch(()=>{});
load();setInterval(load,3000);
</script></body></html>`;
