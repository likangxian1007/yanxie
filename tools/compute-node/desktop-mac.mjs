/**
 * 研协本机助手的 macOS 原生部分（docs/desktop-client.md §7）：不编译任何原生代码、不装 npm 包，
 * 只用 macOS 自带的 JXA（`osascript -l JavaScript` + ObjC 桥）起两个常驻辅助进程：
 *
 * - actions：屏幕与窗口（NSScreen、CGWindowList）、界面元素（辅助功能 API，经 System Events）、
 *   鼠标键盘（CGEvent）、切换窗口、打开程序 / 文件 / 网址（NSWorkspace，不经过 shell）。
 *   截图在本进程里用系统自带的 screencapture + sips 完成。
 * - tray：菜单栏图标「研」与菜单、本机确认对话框（NSAlert）、「正在被控制」顶部提示条与每块屏幕的红框、
 *   紧急停止热键 Control+Option+Shift+Q（NSEvent 全局监听，需要辅助功能权限）。
 *
 * 接口与 desktop-win.mjs 的 WinActions / WinTray 完全一致；两个进程都只和本进程用 stdin / stdout
 * 一行一个 JSON 通信，不开任何端口。发给辅助进程的 JSON 一律转成纯 ASCII（\uXXXX），
 * 这样 JXA 那边按块读 stdin 时不会把一个汉字的 UTF-8 字节拆开。
 *
 * 注意：这一版还没有在真的 Mac 上跑过（开发机是 Windows），见文档 §7「未验证」。
 */
import { execFile, spawn } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

export const AX_HINT =
  '没有「辅助功能」权限：请打开 系统设置 → 隐私与安全性 → 辅助功能，把启动研协本机助手的程序（「终端」，或开机自启时的 node）打开，然后重启本机助手';
export const SCREEN_HINT =
  '没有「屏幕录制」权限，截不到屏幕：请打开 系统设置 → 隐私与安全性 → 屏幕与系统录音（旧系统叫「屏幕录制」），把启动研协本机助手的程序（「终端」，或开机自启时的 node）打开，然后重启本机助手';

// ---------------------------------------------------------------- 按键组合（与平台无关，可单测）

const MODS = {
  ctrl: 'control',
  control: 'control',
  cmd: 'command',
  command: 'command',
  meta: 'command',
  super: 'command',
  win: 'command',
  alt: 'option',
  option: 'option',
  opt: 'option',
  shift: 'shift',
};
/** CGEventFlags */
export const MAC_FLAG = { shift: 0x20000, control: 0x40000, option: 0x80000, command: 0x100000 };
/** 修饰键自己的虚拟键码 */
const MOD_CODE = { shift: 56, control: 59, option: 58, command: 55 };
const MOD_ORDER = ['control', 'option', 'shift', 'command'];

/** ANSI 键盘的虚拟键码（kVK_*） */
const KEY_CODE = {
  a: 0, s: 1, d: 2, f: 3, h: 4, g: 5, z: 6, x: 7, c: 8, v: 9, b: 11, q: 12, w: 13, e: 14, r: 15,
  y: 16, t: 17, 1: 18, 2: 19, 3: 20, 4: 21, 6: 22, 5: 23, '=': 24, 9: 25, 7: 26, '-': 27, 8: 28,
  0: 29, ']': 30, o: 31, u: 32, '[': 33, i: 34, p: 35, l: 37, j: 38, "'": 39, k: 40, ';': 41,
  '\\': 42, ',': 43, '/': 44, n: 45, m: 46, '.': 47, '`': 50,
  enter: 36, return: 36, tab: 48, space: 49, backspace: 51, esc: 53, escape: 53,
  delete: 117, del: 117, insert: 114, help: 114, home: 115, end: 119, pageup: 116, pagedown: 121,
  left: 123, right: 124, down: 125, up: 126,
  f1: 122, f2: 120, f3: 99, f4: 118, f5: 96, f6: 97, f7: 98, f8: 100, f9: 101, f10: 109,
  f11: 103, f12: 111,
}; // prettier-ignore

/**
 * 'cmd+shift+s' → { flags, keyCodes, modCodes }。ctrl 就是 Control 键（不偷偷换成 Command）：
 * Mac 上的「保存 / 复制」是 cmd+s / cmd+c，agent 要按 Mac 的习惯写。
 */
export function parseMacKeys(chord) {
  const parts = String(chord ?? '')
    .toLowerCase()
    .split('+')
    .map((p) => p.trim())
    .filter(Boolean);
  if (!parts.length) throw new Error('按键组合为空');
  const mods = new Set();
  const keyCodes = [];
  for (const p of parts) {
    if (MODS[p]) mods.add(MODS[p]);
    else if (Object.hasOwn(KEY_CODE, p)) keyCodes.push(KEY_CODE[p]);
    else throw new Error(`不认识的按键：${p}`);
  }
  const ordered = MOD_ORDER.filter((m) => mods.has(m));
  return {
    flags: ordered.reduce((f, m) => f | MAC_FLAG[m], 0),
    keyCodes,
    modCodes: ordered.map((m) => MOD_CODE[m]),
  };
}

/** JSON 里的非 ASCII 字符全转成 \uXXXX（JSON.parse 结果不变） */
export function asciiJson(obj) {
  const s = JSON.stringify(obj);
  let out = '';
  for (let i = 0; i < s.length; i++) {
    const c = s.charCodeAt(i);
    out += c < 0x7f ? s[i] : `\\u${c.toString(16).padStart(4, '0')}`;
  }
  return out;
}

// ---------------------------------------------------------------- JXA：动作进程

export const MAC_ACTIONS_JS = String.raw`
ObjC.import('Cocoa');
ObjC.import('CoreGraphics');
ObjC.import('ApplicationServices');

var AX_HINT = '__AX_HINT__';
var AUTOMATION_HINT = '没有「自动化」权限：请打开 系统设置 → 隐私与安全性 → 自动化，允许启动研协本机助手的程序控制「System Events」';
var OUT = $.NSFileHandle.fileHandleWithStandardOutput;

function emit(o) {
  OUT.writeData($(JSON.stringify(o) + '\n').dataUsingEncoding(4));
}
function sleep(sec) { $.NSThread.sleepForTimeInterval(sec); }
/** 不转 run loop 的话 NSWorkspace 的前台应用不会更新 */
function spin() { $.NSRunLoop.currentRunLoop.runUntilDate($.NSDate.dateWithTimeIntervalSinceNow(0.02)); }
function num(v, d) { var n = Number(v); return isFinite(n) ? n : d; }

function axTrusted() {
  try { return !!$.AXIsProcessTrusted(); } catch (e) { return true; }
}

function friendly(e) {
  var m = String((e && e.message) || e);
  if (/-1743|Not authori[sz]ed to send Apple events/i.test(m)) return AUTOMATION_HINT;
  if (/-1719|-25211|assistive access|辅助访问/i.test(m)) return AX_HINT;
  return m;
}

// ------------------------------------------------------------ 屏幕与窗口（坐标：主屏左上角为原点、单位是「点」，与 CGEvent 一致）

function screenRects() {
  var screens = $.NSScreen.screens;
  var n = screens.count;
  if (!n) throw new Error('读不到屏幕信息');
  var ph = screens.objectAtIndex(0).frame.size.height;
  var out = [];
  for (var i = 0; i < n; i++) {
    var s = screens.objectAtIndex(i);
    var f = s.frame;
    out.push({ x: f.origin.x, y: ph - (f.origin.y + f.size.height), w: f.size.width, h: f.size.height, scale: s.backingScaleFactor });
  }
  return out;
}

function screenInfo() {
  var r = screenRects();
  var l = Infinity, t = Infinity, rr = -Infinity, b = -Infinity;
  r.forEach(function (s) { l = Math.min(l, s.x); t = Math.min(t, s.y); rr = Math.max(rr, s.x + s.w); b = Math.max(b, s.y + s.h); });
  var cap = null;
  try { if (typeof $.CGPreflightScreenCaptureAccess === 'function') cap = !!$.CGPreflightScreenCaptureAccess(); } catch (e) { cap = null; }
  return {
    left: Math.round(l), top: Math.round(t), width: Math.round(rr - l), height: Math.round(b - t),
    primary: [Math.round(r[0].x), Math.round(r[0].y), Math.round(r[0].w), Math.round(r[0].h)],
    platform: 'darwin', backingScale: r[0].scale, screenCapture: cap, accessibility: axTrusted()
  };
}

function cgWindows(all) {
  // kCGWindowListOptionOnScreenOnly(1) | kCGWindowListExcludeDesktopElements(16)；all = kCGWindowListOptionAll(0)
  var ref = $.CGWindowListCopyWindowInfo(all ? 0 : 17, 0);
  return ObjC.deepUnwrap(ObjC.castRefToObject(ref)) || [];
}

function frontPid() {
  spin();
  var a = $.NSWorkspace.sharedWorkspace.frontmostApplication;
  return a && !a.isNil() ? a.processIdentifier : -1;
}

function winTitle(w) { return w.kCGWindowName || w.kCGWindowOwnerName || ''; }

function windowsList() {
  var fp = frontPid();
  var list = cgWindows(false);
  var out = [];
  var fgDone = false;
  for (var i = 0; i < list.length && out.length < 60; i++) {
    var w = list[i];
    if ((w.kCGWindowLayer || 0) !== 0 || w.kCGWindowAlpha === 0) continue;
    var b = w.kCGWindowBounds || {};
    if (!(b.Width > 1 && b.Height > 1)) continue;
    var title = winTitle(w);
    if (!title) continue;
    var fg = !fgDone && w.kCGWindowOwnerPID === fp;
    if (fg) fgDone = true;
    out.push({
      hwnd: w.kCGWindowNumber, title: title, process: w.kCGWindowOwnerName || '', pid: w.kCGWindowOwnerPID,
      rect: [Math.round(b.X), Math.round(b.Y), Math.round(b.Width), Math.round(b.Height)],
      minimized: false, foreground: fg
    });
  }
  return out;
}

function findWindow(num) {
  var list = cgWindows(true);
  for (var i = 0; i < list.length; i++) if (list[i].kCGWindowNumber === num) return list[i];
  return null;
}

/** System Events 里与 CG 窗口对应的那个窗口（先比标题，再比位置） */
function seWindow(pid, cg) {
  var se = Application('System Events');
  var procs = se.applicationProcesses.whose({ unixId: pid });
  if (!procs.length) throw new Error('找不到这个窗口所属的程序');
  var proc = procs[0];
  var wins = proc.windows;
  var n = wins.length;
  if (!n) return { proc: proc, win: null };
  var idx = -1;
  if (cg && cg.kCGWindowName) {
    try { idx = wins.name().indexOf(cg.kCGWindowName); } catch (e) { idx = -1; }
  }
  if (idx < 0 && cg && cg.kCGWindowBounds) {
    try {
      var pos = wins.position();
      for (var i = 0; i < pos.length; i++) {
        if (pos[i] && Math.abs(pos[i][0] - cg.kCGWindowBounds.X) < 2 && Math.abs(pos[i][1] - cg.kCGWindowBounds.Y) < 2) { idx = i; break; }
      }
    } catch (e) { idx = -1; }
  }
  return { proc: proc, win: wins[idx < 0 ? 0 : idx] };
}

// ------------------------------------------------------------ 界面元素（辅助功能 API）

var ROLE = {
  AXButton: 'Button', AXTextField: 'Edit', AXTextArea: 'Edit', AXSearchField: 'Edit', AXComboBox: 'ComboBox',
  AXPopUpButton: 'ComboBox', AXMenuButton: 'SplitButton', AXLink: 'Hyperlink', AXMenuItem: 'MenuItem',
  AXMenuBarItem: 'MenuItem', AXCheckBox: 'CheckBox', AXRadioButton: 'RadioButton', AXSlider: 'Slider',
  AXIncrementor: 'Spinner', AXRow: 'DataItem', AXCell: 'DataItem', AXOutlineRow: 'TreeItem', AXTab: 'TabItem',
  AXWebArea: 'Document', AXStaticText: 'Text', AXDisclosureTriangle: 'Button', AXColorWell: 'Button'
};
var INTERACTIVE = { Button: 1, Edit: 1, Hyperlink: 1, MenuItem: 1, ListItem: 1, TreeItem: 1, TabItem: 1, CheckBox: 1,
  RadioButton: 1, ComboBox: 1, SplitButton: 1, Slider: 1, Spinner: 1, DataItem: 1, Document: 1 };
/** 这些角色的子元素没什么可读的，不往下走（省 Apple Event） */
var LEAF = { AXStaticText: 1, AXTextField: 1, AXTextArea: 1, AXSearchField: 1, AXCheckBox: 1, AXRadioButton: 1,
  AXImage: 1, AXSlider: 1, AXIncrementor: 1, AXPopUpButton: 1, AXComboBox: 1, AXMenuButton: 1, AXButton: 1,
  AXScrollBar: 1, AXValueIndicator: 1, AXDisclosureTriangle: 1, AXColorWell: 1, AXMenu: 1, AXMenuBar: 1 };

function bulk(els, prop, n) {
  try {
    var v = els[prop]();
    if (Array.isArray(v) && v.length === n) return v;
  } catch (e) { /* 某个属性读不到：当成全空 */ }
  var empty = [];
  for (var i = 0; i < n; i++) empty.push(null);
  return empty;
}

function clip(s) {
  s = String(s == null ? '' : s).replace(/\s+/g, ' ').trim();
  return s.length > 80 ? s.slice(0, 80) + '…' : s;
}

function uia(hwnd, max) {
  if (!axTrusted()) throw new Error(AX_HINT);
  var cg = null;
  var pid;
  var title;
  if (hwnd) {
    cg = findWindow(hwnd);
    if (!cg) throw new Error('这个窗口已经关了');
    pid = cg.kCGWindowOwnerPID;
    title = winTitle(cg);
  } else {
    var ws = windowsList();
    var fw = ws.filter(function (w) { return w.foreground; })[0] || ws[0];
    if (!fw) throw new Error('没有前台窗口');
    hwnd = fw.hwnd;
    cg = findWindow(hwnd);
    pid = fw.pid;
    title = fw.title;
  }
  var found = seWindow(pid, cg);
  var res = { window: title, hwnd: hwnd, elements: [], truncated: false };
  if (!found.win) return res;
  var b = cg && cg.kCGWindowBounds;
  var wr = b ? { x: b.X, y: b.Y, w: b.Width, h: b.Height } : null;
  var act = [];
  var text = [];
  var queue = [found.win];
  var visited = 0;
  var deadline = Date.now() + 20000;
  var stopped = false;
  while (queue.length && !stopped) {
    if (visited > 2500 || Date.now() > deadline || act.length + text.length >= max * 2) { stopped = true; break; }
    var spec = queue.shift();
    var els = spec.uiElements;
    var roles;
    try { roles = els.role(); } catch (e) { continue; }
    var n = roles.length;
    if (!n) continue;
    var names = bulk(els, 'name', n);
    var descs = bulk(els, 'description', n);
    var poss = bulk(els, 'position', n);
    var sizes = bulk(els, 'size', n);
    var enabled = bulk(els, 'enabled', n);
    var subroles = bulk(els, 'subrole', n);
    var values = null;
    for (var i = 0; i < n; i++) {
      visited++;
      var role = String(roles[i] || '');
      if (!LEAF[role]) queue.push(els[i]);
      var type = ROLE[role] || role.replace(/^AX/, '');
      var p = poss[i];
      var s = sizes[i];
      if (!p || !s || s[0] < 2 || s[1] < 2) continue;
      var cx = Math.round(p[0] + s[0] / 2);
      var cy = Math.round(p[1] + s[1] / 2);
      if (wr && (cx < wr.x || cy < wr.y || cx > wr.x + wr.w || cy > wr.y + wr.h)) continue;
      var inter = !!INTERACTIVE[type];
      if (!inter && type !== 'Text') continue;
      if (values === null) values = bulk(els, 'value', n);
      var name = clip(names[i] || descs[i] || (type === 'Text' ? values[i] : ''));
      if (!inter && !name) continue;
      var d = { type: type, name: name, x: cx, y: cy, w: Math.round(s[0]), h: Math.round(s[1]) };
      if (enabled[i] === false) d.disabled = true;
      if (type === 'Edit' || type === 'ComboBox') {
        d.value = subroles[i] === 'AXSecureTextField' ? '（密码框）' : clip(values[i]);
      }
      (inter ? act : text).push(d);
    }
  }
  var outList = act.concat(text).slice(0, max);
  res.elements = outList;
  res.truncated = stopped || act.length + text.length > outList.length;
  return res;
}

// ------------------------------------------------------------ 鼠标（CGEvent）

function mouse(type, x, y, button, clicks) {
  var ev = $.CGEventCreateMouseEvent(null, type, { x: x, y: y }, button);
  if (clicks) $.CGEventSetIntegerValueField(ev, 1, clicks); // kCGMouseEventClickState
  $.CGEventPost(0, ev); // kCGHIDEventTap
}

function click(x, y, button, count) {
  var b = button === 'right' ? 1 : button === 'middle' ? 2 : 0;
  var down = b === 0 ? 1 : b === 1 ? 3 : 25;
  var up = b === 0 ? 2 : b === 1 ? 4 : 26;
  mouse(5, x, y, 0, 0);
  sleep(0.03);
  var n = Math.max(1, Math.min(count || 1, 3));
  for (var i = 1; i <= n; i++) {
    mouse(down, x, y, b, i);
    sleep(0.02);
    mouse(up, x, y, b, i);
    sleep(0.06);
  }
  return true;
}

function drag(x, y, x2, y2) {
  mouse(5, x, y, 0, 0);
  sleep(0.04);
  mouse(1, x, y, 0, 1);
  for (var i = 1; i <= 12; i++) {
    mouse(6, x + ((x2 - x) * i) / 12, y + ((y2 - y) * i) / 12, 0, 0);
    sleep(0.015);
  }
  mouse(2, x2, y2, 0, 1);
  return true;
}

/** dy > 0 向下、dx > 0 向右（与 Windows 版一致）；一格 = 3 行 */
function scroll(x, y, dy, dx) {
  mouse(5, x, y, 0, 0);
  sleep(0.03);
  var v = -dy * 3;
  var h = -dx * 3;
  var ev = null;
  if (typeof $.CGEventCreateScrollWheelEvent2 === 'function') {
    try { ev = $.CGEventCreateScrollWheelEvent2(null, 1, 2, v, h, 0); } catch (e) { ev = null; }
  }
  if (!ev) {
    // CGEventCreateScrollWheelEvent 是变参函数，JXA 调不了：造一个空事件再改成滚轮事件
    ev = $.CGEventCreate(null);
    $.CGEventSetType(ev, 22); // kCGEventScrollWheel
    $.CGEventSetIntegerValueField(ev, 11, v); // kCGScrollWheelEventDeltaAxis1
    $.CGEventSetIntegerValueField(ev, 12, h); // kCGScrollWheelEventDeltaAxis2
  }
  $.CGEventSetLocation(ev, { x: x, y: y });
  $.CGEventPost(0, ev);
  return true;
}

// ------------------------------------------------------------ 键盘

function keyEv(code, down, flags) {
  var ev = $.CGEventCreateKeyboardEvent(null, code, down);
  $.CGEventSetFlags(ev, flags);
  $.CGEventPost(0, ev);
  sleep(0.015);
}

/** r = { flags, keyCodes, modCodes }（Node 侧 parseMacKeys 算好） */
function keys(r) {
  var mods = r.modCodes || [];
  var codes = r.keyCodes || [];
  var flags = num(r.flags, 0);
  var MODF = { 56: 0x20000, 59: 0x40000, 58: 0x80000, 55: 0x100000 };
  var f = 0;
  for (var i = 0; i < mods.length; i++) { f |= MODF[mods[i]] || 0; keyEv(mods[i], true, f); }
  for (var j = 0; j < codes.length; j++) { keyEv(codes[j], true, flags); keyEv(codes[j], false, flags); }
  for (var k = mods.length - 1; k >= 0; k--) { f &= ~(MODF[mods[k]] || 0); keyEv(mods[k], false, f); }
  return true;
}

// ------------------------------------------------------------ 输入文字：经剪贴板粘贴（中文、表情都能输），之后还原剪贴板

var PB_TEXT = 'public.utf8-plain-text';

function saveClip(pb) {
  var saved = [];
  var items = pb.pasteboardItems;
  if (!items || items.isNil()) return saved;
  for (var i = 0; i < items.count; i++) {
    var it = items.objectAtIndex(i);
    var types = it.types;
    var d = [];
    for (var j = 0; j < types.count; j++) {
      var t = types.objectAtIndex(j);
      var data = it.dataForType(t);
      if (data && !data.isNil()) d.push([t, data]);
    }
    saved.push(d);
  }
  return saved;
}

function restoreClip(pb, saved) {
  pb.clearContents;
  if (!saved.length) return;
  var arr = $.NSMutableArray.array;
  saved.forEach(function (d) {
    var it = $.NSPasteboardItem.alloc.init;
    d.forEach(function (p) { it.setDataForType(p[1], p[0]); });
    arr.addObject(it);
  });
  pb.writeObjects(arr);
}

function pasteText(pb, s) {
  // nspasteboard.org 约定：剪贴板管理器不要记录这段临时内容
  pb.declareTypesOwner($([PB_TEXT, 'org.nspasteboard.TransientType', 'org.nspasteboard.ConcealedType']), null);
  pb.setStringForType($(s), PB_TEXT);
  pb.setStringForType($(''), 'org.nspasteboard.TransientType');
  pb.setStringForType($(''), 'org.nspasteboard.ConcealedType');
  keys({ flags: 0x100000, keyCodes: [9], modCodes: [55] }); // cmd+v
  sleep(0.12);
}

function typeText(text) {
  var pb = $.NSPasteboard.generalPasteboard;
  var saved = saveClip(pb);
  try {
    var parts = String(text).replace(/\r\n/g, '\n').replace(/\r/g, '').split(/(\n|\t)/);
    for (var i = 0; i < parts.length; i++) {
      var s = parts[i];
      if (s === '\n') keys({ flags: 0, keyCodes: [36], modCodes: [] });
      else if (s === '\t') keys({ flags: 0, keyCodes: [48], modCodes: [] });
      else if (s.length) pasteText(pb, s);
    }
    sleep(0.25);
  } finally {
    restoreClip(pb, saved);
  }
  return true;
}

// ------------------------------------------------------------ 切换窗口、打开

function focus(hwnd) {
  var w = findWindow(hwnd);
  if (!w) throw new Error('这个窗口已经关了');
  var pid = w.kCGWindowOwnerPID;
  var app = $.NSRunningApplication.runningApplicationWithProcessIdentifier(pid);
  if (!app || app.isNil()) throw new Error('这个窗口所属的程序已经退出');
  app.unhide;
  app.activateWithOptions(3); // NSApplicationActivateAllWindows | IgnoringOtherApps
  if (axTrusted()) {
    try {
      var found = seWindow(pid, w);
      if (found.win) {
        try { found.win.attributes.byName('AXMinimized').value = false; } catch (e) { /* 没最小化 */ }
        found.win.actions.byName('AXRaise').perform();
      }
      found.proc.frontmost = true;
    } catch (e) { /* 只激活程序也行 */ }
  }
  sleep(0.2);
  return frontPid() === pid;
}

function openTarget(t) {
  t = String(t || '');
  if (!t || t.length > 1000) throw new Error('要打开的目标为空或太长');
  var ws = $.NSWorkspace.sharedWorkspace;
  var fm = $.NSFileManager.defaultManager;
  if (/^https?:\/\//i.test(t)) {
    var u = $.NSURL.URLWithString(t);
    if (!u || u.isNil()) throw new Error('网址格式不对');
    if (!ws.openURL(u)) throw new Error('打不开这个网址');
    return true;
  }
  if (t.charAt(0) === '/' || t.charAt(0) === '~') {
    var p = $(t).stringByExpandingTildeInPath;
    if (!fm.fileExistsAtPath(p)) throw new Error('文件不存在：' + t);
    if (!ws.openURL($.NSURL.fileURLWithPath(p))) throw new Error('打不开：' + t);
    return true;
  }
  // 程序名：先在常见的「应用程序」目录里找 .app，再交给系统按名字启动
  var name = t.replace(/\.app$/i, '');
  if (name.indexOf('/') < 0) {
    var home = ObjC.unwrap($.NSHomeDirectory());
    var dirs = ['/Applications', '/System/Applications', '/System/Applications/Utilities', '/Applications/Utilities', home + '/Applications'];
    for (var i = 0; i < dirs.length; i++) {
      var cand = dirs[i] + '/' + name + '.app';
      if (fm.fileExistsAtPath($(cand))) {
        if (ws.openURL($.NSURL.fileURLWithPath($(cand)))) return true;
      }
    }
    if (typeof ws.launchApplication === 'function' && ws.launchApplication($(name))) return true;
  }
  throw new Error('找不到程序或文件：' + t + '（程序名写「应用程序」里的名字，如 Safari、Notes；文件写完整路径）');
}

// ------------------------------------------------------------ 主循环

function handle(r) {
  switch (r.op) {
    case 'screen': return screenInfo();
    case 'windows': return windowsList();
    case 'uia': return uia(num(r.hwnd, 0), num(r.max, 150));
    case 'click': return click(num(r.x, 0), num(r.y, 0), String(r.button || 'left'), num(r.count, 1));
    case 'move': mouse(5, num(r.x, 0), num(r.y, 0), 0, 0); return true;
    case 'drag': return drag(num(r.x, 0), num(r.y, 0), num(r.x2, 0), num(r.y2, 0));
    case 'scroll': return scroll(num(r.x, 0), num(r.y, 0), num(r.dy, 0), num(r.dx, 0));
    case 'type': return typeText(String(r.text || ''));
    case 'key': return keys(r);
    case 'focus': case 'focus_window': return focus(num(r.hwnd, 0));
    case 'open': return openTarget(r.target);
    case 'ping': return 'pong';
  }
  throw new Error('unknown op ' + r.op);
}

function run() {
  // 不在程序坞里出现；NSScreen 要先连上窗口服务
  $.NSApplication.sharedApplication.setActivationPolicy(2);
  var IN = $.NSFileHandle.fileHandleWithStandardInput;
  var buf = '';
  for (;;) {
    var data = IN.availableData;
    if (!data || data.isNil() || data.length === 0) break;
    buf += ObjC.unwrap($.NSString.alloc.initWithDataEncoding(data, 4));
    var i;
    while ((i = buf.indexOf('\n')) >= 0) {
      var line = buf.slice(0, i).trim();
      buf = buf.slice(i + 1);
      if (!line) continue;
      var id = null;
      try {
        var req = JSON.parse(line);
        id = req.id;
        emit({ id: id, ok: true, result: handle(req) });
      } catch (e) {
        emit({ id: id, ok: false, error: friendly(e) });
      }
    }
  }
}
`.replace('__AX_HINT__', AX_HINT);

// ---------------------------------------------------------------- JXA：菜单栏进程

export const MAC_TRAY_JS = String.raw`
ObjC.import('Cocoa');

var OUT = $.NSFileHandle.fileHandleWithStandardOutput;
var ERR = $.NSFileHandle.fileHandleWithStandardError;
var IN = $.NSFileHandle.fileHandleWithStandardInput;
var MODES = ['kCFRunLoopDefaultMode', 'NSModalPanelRunLoopMode', 'NSEventTrackingRunLoopMode'];
var CTRL = 0x40000, OPT = 0x80000, SHIFT = 0x20000;

var app = null;
var target = null;
var statusItem = null;
var statusLine = null;
var icon = null;
var asks = {};
var askSeq = 0;
var banner = null;
var frames = [];
var monitors = [];
var inBuf = '';
var blink = false;

function emit(o) { OUT.writeData($(JSON.stringify(o) + '\n').dataUsingEncoding(4)); }
function log(s) { ERR.writeData($('tray: ' + s + '\n').dataUsingEncoding(4)); }
function safe(fn) { try { fn(); } catch (e) { log(String((e && e.message) || e)); } }
function rgba(r, g, b, a) { return $.NSColor.colorWithSRGBRedGreenBlueAlpha(r, g, b, a); }
var RED = null;

function attrs(font, color) {
  var d = $.NSMutableDictionary.dictionary;
  if (font) d.setObjectForKey(font, $('NSFont'));
  if (color) d.setObjectForKey(color, $('NSColor'));
  return d;
}

function label(text, font, color) {
  var l = $.NSTextField.labelWithString($(text));
  l.font = font;
  l.textColor = color;
  return l;
}

function roundBox(fill, border, width, radius) {
  var b = $.NSBox.alloc.initWithFrame($.NSMakeRect(0, 0, 10, 10));
  b.boxType = 4; // NSBoxCustom
  b.titlePosition = 0; // NSNoTitle
  b.fillColor = fill;
  b.borderColor = border;
  b.borderWidth = width;
  b.cornerRadius = radius;
  return b;
}

/** 圆角蓝底白字「研」，给确认框当图标 */
function makeIcon() {
  try {
    var img = $.NSImage.alloc.initWithSize({ width: 128, height: 128 });
    img.lockFocus;
    rgba(0.145, 0.388, 0.922, 1).setFill;
    $.NSBezierPath.bezierPathWithRoundedRectXRadiusYRadius($.NSMakeRect(8, 8, 112, 112), 28, 28).fill;
    var a = attrs($.NSFont.boldSystemFontOfSize(66), $.NSColor.whiteColor);
    var s = $('研');
    var sz = s.sizeWithAttributes(a);
    s.drawAtPointWithAttributes({ x: (128 - sz.width) / 2, y: (128 - sz.height) / 2 }, a);
    img.unlockFocus;
    return img;
  } catch (e) {
    log('icon: ' + e.message);
    return null;
  }
}

// ------------------------------------------------------------ 菜单栏

function setStatus(state, text) {
  statusLine.title = $(text || '');
  var btn = statusItem.button;
  btn.toolTip = $('研协本机助手 · ' + (text || ''));
  if (state === 'control') {
    var s = $.NSMutableAttributedString.alloc.initWithString($('研 ●'));
    s.addAttributeValueRange($('NSFont'), $.NSFont.menuBarFontOfSize(0), { location: 0, length: 3 });
    s.addAttributeValueRange($('NSColor'), RED, { location: 2, length: 1 });
    btn.attributedTitle = s;
    btn.appearsDisabled = false;
  } else {
    btn.title = $('研');
    btn.appearsDisabled = state === 'offline';
  }
}

function addItem(menu, title, tag, key, mods) {
  var it = $.NSMenuItem.alloc.initWithTitleActionKeyEquivalent($(title), 'onMenu:', $(key));
  it.target = target;
  it.tag = tag;
  if (mods) it.keyEquivalentModifierMask = mods;
  menu.addItem(it);
  return it;
}

function setupStatusItem() {
  statusItem = $.NSStatusBar.systemStatusBar.statusItemWithLength(-1); // NSVariableStatusItemLength
  var menu = $.NSMenu.alloc.initWithTitle($('研协本机助手'));
  menu.autoenablesItems = false;
  statusLine = $.NSMenuItem.alloc.initWithTitleActionKeyEquivalent($('正在连接…'), null, $(''));
  statusLine.enabled = false;
  menu.addItem(statusLine);
  menu.addItem($.NSMenuItem.separatorItem);
  addItem(menu, '打开本机控制台', 0, '', 0);
  addItem(menu, '立即停止电脑控制', 1, 'q', CTRL | OPT | SHIFT);
  menu.addItem($.NSMenuItem.separatorItem);
  addItem(menu, '退出研协本机助手', 2, '', 0);
  statusItem.menu = menu;
  setStatus('offline', '正在连接…');
}

function notify(text) {
  try {
    var sa = Application.currentApplication();
    sa.includeStandardAdditions = true;
    sa.displayNotification(String(text), { withTitle: '研协本机助手' });
  } catch (e) {
    log('notify: ' + e.message);
  }
}

// ------------------------------------------------------------ 「正在被控制」：顶部提示条 + 每块屏幕的红框

function primaryScreen() { return $.NSScreen.screens.objectAtIndex(0); }

function makeBanner() {
  var p = $.NSPanel.alloc.initWithContentRectStyleMaskBackingDefer($.NSMakeRect(0, 0, 420, 40), 128, 2, false); // 无边框 + 不抢焦点
  p.releasedWhenClosed = false;
  p.opaque = false;
  p.backgroundColor = $.NSColor.clearColor;
  p.hasShadow = true;
  p.level = 25; // NSStatusWindowLevel
  p.floatingPanel = true;
  p.hidesOnDeactivate = false;
  p.becomesKeyOnlyIfNeeded = true;
  p.collectionBehavior = 1 | 16 | 64 | 256; // 所有桌面空间、固定、不参与切换、全屏时也显示
  var box = roundBox(rgba(0.106, 0.106, 0.114, 0.95), rgba(1, 1, 1, 0.2), 1, 20);
  var dot = roundBox(RED, RED, 0, 4);
  var title = label('研协正在控制这台电脑', $.NSFont.boldSystemFontOfSize(13), $.NSColor.whiteColor);
  var detail = label('', $.NSFont.systemFontOfSize(12.5), rgba(1, 1, 1, 0.65));
  detail.lineBreakMode = 4; // 截断尾部
  var stop = $.NSButton.buttonWithTitleTargetAction($('停止'), target, 'onStop:');
  stop.bezelStyle = 1;
  try { stop.bezelColor = RED; } catch (e) { /* 旧系统 */ }
  stop.attributedTitle = $.NSAttributedString.alloc.initWithStringAttributes($('停止  ⌃⌥⇧Q'), attrs($.NSFont.boldSystemFontOfSize(12), $.NSColor.whiteColor));
  var cv = p.contentView;
  [box, dot, title, detail, stop].forEach(function (v) { cv.addSubview(v); });
  return { panel: p, box: box, dot: dot, title: title, detail: detail, stop: stop };
}

function layoutBanner() {
  var b = banner;
  var H = 40;
  b.title.sizeToFit;
  b.detail.sizeToFit;
  b.stop.sizeToFit;
  var tw = b.title.frame.size.width, th = b.title.frame.size.height;
  var dw = Math.min(b.detail.frame.size.width, 380), dh = b.detail.frame.size.height;
  var sw = b.stop.frame.size.width + 10, sh = b.stop.frame.size.height;
  var x = 16;
  b.dot.frame = $.NSMakeRect(x, (H - 8) / 2, 8, 8);
  x += 8 + 9;
  b.title.frame = $.NSMakeRect(x, (H - th) / 2, tw, th);
  x += tw + 10;
  b.detail.frame = $.NSMakeRect(x, (H - dh) / 2, dw, dh);
  x += dw + 12;
  b.stop.frame = $.NSMakeRect(x, (H - sh) / 2, sw, sh);
  x += sw + 6;
  b.box.frame = $.NSMakeRect(0, 0, x, H);
  var vf = primaryScreen().visibleFrame;
  b.panel.setFrameDisplay($.NSMakeRect(vf.origin.x + (vf.size.width - x) / 2, vf.origin.y + vf.size.height - H - 8, x, H), true);
}

function makeFrame(f) {
  var w = $.NSWindow.alloc.initWithContentRectStyleMaskBackingDefer($.NSMakeRect(f.origin.x, f.origin.y, f.size.width, f.size.height), 0, 2, false);
  w.releasedWhenClosed = false;
  w.opaque = false;
  w.backgroundColor = $.NSColor.clearColor;
  w.hasShadow = false;
  w.ignoresMouseEvents = true; // 鼠标穿透
  w.level = 25;
  w.collectionBehavior = 1 | 16 | 64 | 256;
  w.setFrameDisplay($.NSMakeRect(f.origin.x, f.origin.y, f.size.width, f.size.height), false);
  var r = $.NSMakeRect(0, 0, f.size.width, f.size.height);
  var glow = roundBox($.NSColor.clearColor, rgba(0.937, 0.267, 0.267, 0.16), 12, 0);
  var line = roundBox($.NSColor.clearColor, rgba(0.937, 0.267, 0.267, 0.95), 3, 0);
  glow.frame = r;
  line.frame = r;
  w.contentView.addSubview(glow);
  w.contentView.addSubview(line);
  w.alphaValue = 0;
  w.orderFrontRegardless;
  w.animator.alphaValue = 0.9;
  return w;
}

function showControl(on, text) {
  if (on) {
    if (!banner) {
      banner = makeBanner();
      var screens = $.NSScreen.screens;
      for (var i = 0; i < screens.count; i++) frames.push(makeFrame(screens.objectAtIndex(i).frame));
      banner.detail.stringValue = $(text || '');
      layoutBanner();
      banner.panel.alphaValue = 0;
      banner.panel.orderFrontRegardless;
      banner.panel.animator.alphaValue = 1;
    } else {
      banner.detail.stringValue = $(text || '');
      layoutBanner();
    }
  } else {
    if (banner) {
      banner.panel.orderOut(null);
      banner = null;
    }
    frames.forEach(function (w) { w.orderOut(null); });
    frames = [];
  }
}

// ------------------------------------------------------------ 本机确认：允许 15 分钟 / 1 小时或拒绝；回车 = 拒绝，超时 = 拒绝

function ask(id, who, session, timeoutSec) {
  var seq = ++askSeq;
  var a = $.NSAlert.alloc.init;
  a.alertStyle = 0; // NSAlertStyleWarning
  if (icon) a.icon = icon;
  a.messageText = $('允许研协控制这台电脑？');
  a.informativeText = $(
    who + ' 的研协会话\n' + session + '\n\n' +
    '只在你允许的时间内有效，到期自动收回。\n' +
    '允许后它可以：查看屏幕与窗口、移动鼠标和点击、输入文字与快捷键、打开程序和网址。\n\n' +
    '控制期间屏幕四周会亮起红框，顶部有提示条。随时按 ⌃⌥⇧Q（Control+Option+Shift+Q）或点提示条上的「停止」立即收回。'
  );
  var titles = ['拒绝', '允许 15 分钟', '允许 1 小时'];
  for (var i = 0; i < titles.length; i++) {
    var b = a.addButtonWithTitle($(titles[i])); // 第一个按钮是默认按钮（回车）：拒绝
    b.tag = seq * 10 + i;
    b.target = target;
    b.action = 'onAsk:';
  }
  var count = label(timeoutSec + ' 秒后自动拒绝', $.NSFont.systemFontOfSize(11), $.NSColor.secondaryLabelColor);
  count.frame = $.NSMakeRect(0, 0, 280, 16);
  a.accessoryView = count;
  a.layout;
  var w = a.window;
  w.level = 8; // NSModalPanelWindowLevel：盖在普通窗口上，但不是模态，不卡住菜单栏和提示条
  w.collectionBehavior = 1 | 256;
  w.center;
  asks[seq] = { id: id, alert: a, window: w, count: count, left: timeoutSec, done: false };
  app.activateIgnoringOtherApps(true);
  w.makeKeyAndOrderFront(null);
  try { $.NSSound.soundNamed($('Glass')).play; } catch (e) { /* 没声音也行 */ }
}

function answer(seq, allow, minutes) {
  var a = asks[seq];
  if (!a || a.done) return;
  a.done = true;
  emit({ type: 'answer', id: a.id, allow: allow, minutes: minutes });
  a.window.orderOut(null);
  delete asks[seq];
}

function tick() {
  Object.keys(asks).forEach(function (k) {
    var a = asks[k];
    if (a.done) return;
    a.left--;
    a.count.stringValue = $(Math.max(a.left, 0) + ' 秒后自动拒绝');
    if (a.left <= 0) answer(Number(k), false, 0);
  });
  if (banner) {
    blink = !blink;
    banner.dot.animator.alphaValue = blink ? 0.35 : 1;
  }
}

// ------------------------------------------------------------ 主站命令（stdin）

function handleCmd(c) {
  if (c.cmd === 'status') setStatus(String(c.state || 'idle'), String(c.text || ''));
  else if (c.cmd === 'notify') notify(c.text || '');
  else if (c.cmd === 'banner') showControl(!!c.on, String(c.text || ''));
  else if (c.cmd === 'ask') ask(String(c.id || ''), String(c.who || '成员'), String(c.session || ''), Number(c.timeoutSec) || 60);
  else if (c.cmd === 'exit') quit();
}

function quit() {
  showControl(false, '');
  if (statusItem) $.NSStatusBar.systemStatusBar.removeStatusItem(statusItem);
  app.terminate(null);
}

function onStdin(n) {
  var data = n.userInfo.objectForKey($('NSFileHandleNotificationDataItem'));
  if (!data || data.isNil() || data.length === 0) {
    quit(); // 主进程没了
    return;
  }
  try {
    inBuf += ObjC.unwrap($.NSString.alloc.initWithDataEncoding(data, 4));
    var i;
    while ((i = inBuf.indexOf('\n')) >= 0) {
      var line = inBuf.slice(0, i).trim();
      inBuf = inBuf.slice(i + 1);
      if (!line) continue;
      var c;
      try { c = JSON.parse(line); } catch (e) { continue; }
      safe(function () { handleCmd(c); });
    }
  } finally {
    IN.readInBackgroundAndNotifyForModes($(MODES));
  }
}

function isStopKey(ev) {
  var f = ev.modifierFlags;
  return ev.keyCode === 12 && (f & CTRL) !== 0 && (f & OPT) !== 0 && (f & SHIFT) !== 0;
}

ObjC.registerSubclass({
  name: 'SrhTrayTarget',
  superclass: 'NSObject',
  methods: {
    'onStdin:': { types: ['void', ['id']], implementation: function (n) { safe(function () { onStdin(n); }); } },
    'onMenu:': {
      types: ['void', ['id']],
      implementation: function (s) {
        safe(function () {
          var item = ['console', 'stop', 'quit'][s.tag];
          if (item) emit({ type: 'menu', item: item });
        });
      }
    },
    'onStop:': { types: ['void', ['id']], implementation: function (_s) { emit({ type: 'hotkey' }); } },
    'onAsk:': {
      types: ['void', ['id']],
      implementation: function (s) {
        safe(function () {
          var t = s.tag;
          var c = t % 10;
          answer(Math.floor(t / 10), c !== 0, c === 1 ? 15 : c === 2 ? 60 : 0);
        });
      }
    },
    'onTick:': { types: ['void', ['id']], implementation: function (_t) { safe(tick); } }
  }
});

function run() {
  app = $.NSApplication.sharedApplication;
  app.setActivationPolicy(1); // 只在菜单栏，不进程序坞
  target = $.SrhTrayTarget.alloc.init;
  RED = rgba(0.937, 0.267, 0.267, 1);
  icon = makeIcon();
  setupStatusItem();

  // 紧急停止热键：全局监听按键要「辅助功能」权限；没有权限时菜单和提示条上的「停止」照样能用
  try {
    monitors.push($.NSEvent.addGlobalMonitorForEventsMatchingMaskHandler(1 << 10, function (ev) {
      try { if (isStopKey(ev)) emit({ type: 'hotkey' }); } catch (e) { /* 忽略 */ }
    }));
    monitors.push($.NSEvent.addLocalMonitorForEventsMatchingMaskHandler(1 << 10, function (ev) {
      try { if (isStopKey(ev)) { emit({ type: 'hotkey' }); return null; } } catch (e) { /* 忽略 */ }
      return ev;
    }));
  } catch (e) {
    log('hotkey monitor unavailable: ' + e.message);
  }

  var timer = $.NSTimer.timerWithTimeIntervalTargetSelectorUserInfoRepeats(1.0, target, 'onTick:', null, true);
  $.NSRunLoop.currentRunLoop.addTimerForMode(timer, $('kCFRunLoopCommonModes'));

  $.NSNotificationCenter.defaultCenter.addObserverSelectorNameObject(target, 'onStdin:', $('NSFileHandleReadCompletionNotification'), IN);
  IN.readInBackgroundAndNotifyForModes($(MODES));
  emit({ type: 'ready' });
  app.run;
}
`;

/** 把 JXA 脚本写到状态目录（每次启动覆盖，保证与程序版本一致） */
export function writeHelperFiles(dir) {
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, 'srh-actions.js'), MAC_ACTIONS_JS, 'utf8');
  writeFileSync(join(dir, 'srh-tray.js'), MAC_TRAY_JS, 'utf8');
}

/** 起一个 JXA 辅助进程，按行收发 JSON */
function spawnHelper(dir, script, onLine, onExit) {
  const child = spawn('/usr/bin/osascript', ['-l', 'JavaScript', join(dir, script)], {
    stdio: ['pipe', 'pipe', 'pipe'],
  });
  let buf = '';
  child.stdout.setEncoding('utf8');
  child.stdout.on('data', (d) => {
    buf += d;
    let i;
    while ((i = buf.indexOf('\n')) >= 0) {
      const line = buf.slice(0, i).trim();
      buf = buf.slice(i + 1);
      if (!line) continue;
      try {
        onLine(JSON.parse(line));
      } catch {
        /* 不是 JSON（osascript 自己的输出）：忽略 */
      }
    }
  });
  let err = '';
  child.stderr.setEncoding('utf8');
  child.stderr.on('data', (d) => (err = (err + d).slice(-4000)));
  child.on('exit', (code) => onExit(code, err));
  child.on('error', (e) => onExit(-1, e.message));
  child.stdin.on('error', () => undefined);
  return {
    child,
    send(obj) {
      if (child.stdin.writable) child.stdin.write(`${asciiJson(obj)}\n`);
    },
    kill() {
      try {
        child.stdin.end();
        child.kill();
      } catch {
        /* 已退出 */
      }
    },
  };
}

function execTool(file, args, timeoutMs = 30_000) {
  return new Promise((resolve, reject) => {
    execFile(file, args, { timeout: timeoutMs, encoding: 'utf8' }, (err, stdout, stderr) => {
      if (err)
        reject(
          new Error(
            `${String(stderr || err.message)
              .trim()
              .slice(-300)}`,
          ),
        );
      else resolve(stdout);
    });
  });
}

/** sips -g 的输出 → { w, h } */
export function parseSipsSize(out) {
  const w = /pixelWidth:\s*(\d+)/u.exec(out);
  const h = /pixelHeight:\s*(\d+)/u.exec(out);
  if (!w || !h) throw new Error('读不到截图尺寸');
  return { w: Number(w[1]), h: Number(h[1]) };
}

/** 动作辅助进程：请求 → Promise（一个一个排队执行，鼠标键盘不能并发） */
export class MacActions {
  constructor(dir, log = () => undefined) {
    this.dir = dir;
    this.log = log;
    this.seq = 0;
    this.pending = new Map();
    this.helper = null;
    this.chain = Promise.resolve();
  }

  ensure() {
    if (this.helper) return;
    this.helper = spawnHelper(
      this.dir,
      'srh-actions.js',
      (msg) => {
        const p = this.pending.get(msg.id);
        if (!p) return;
        this.pending.delete(msg.id);
        clearTimeout(p.timer);
        if (msg.ok) p.resolve(msg.result);
        else p.reject(new Error(msg.error || '本机操作失败'));
      },
      (code, err) => {
        this.helper = null;
        for (const p of this.pending.values()) {
          clearTimeout(p.timer);
          p.reject(new Error(`本机操作进程退出（${code}）${err ? `：${err.slice(-300)}` : ''}`));
        }
        this.pending.clear();
        if (code) this.log(`电脑控制辅助进程退出（${code}）${err ? `：${err.slice(-500)}` : ''}`);
      },
    );
  }

  rpc(op, args, timeoutMs) {
    return new Promise((resolve, reject) => {
      this.ensure();
      const id = ++this.seq;
      const timer = setTimeout(() => {
        this.pending.delete(id);
        reject(new Error(`本机操作超时（${op}）`));
      }, timeoutMs);
      this.pending.set(id, { resolve, reject, timer });
      this.helper.send({ id, op, ...args });
    });
  }

  /** screencapture 截全部屏幕（逻辑坐标的外接矩形），sips 缩到 maxWidth 以内 */
  async screenshot(maxWidth, timeoutMs) {
    const scr = await this.rpc('screen', {}, timeoutMs);
    if (scr.screenCapture === false) throw new Error(SCREEN_HINT);
    const tag = randomBytes(6).toString('hex');
    const raw = join(this.dir, `shot-${tag}.jpg`);
    const small = join(this.dir, `shot-${tag}-s.jpg`);
    try {
      try {
        await execTool('/usr/sbin/screencapture', [
          '-x',
          '-t',
          'jpg',
          `-R${scr.left},${scr.top},${scr.width},${scr.height}`,
          raw,
        ]);
      } catch (err) {
        throw new Error(`${SCREEN_HINT}（${err.message}）`, { cause: err });
      }
      if (!existsSync(raw) || statSync(raw).size === 0) throw new Error(SCREEN_HINT);
      let file = raw;
      let { w, h } = parseSipsSize(
        await execTool('/usr/bin/sips', ['-g', 'pixelWidth', '-g', 'pixelHeight', raw]),
      );
      if (w > maxWidth) {
        await execTool('/usr/bin/sips', [
          '--resampleWidth',
          String(maxWidth),
          '-s',
          'format',
          'jpeg',
          '-s',
          'formatOptions',
          '72',
          raw,
          '--out',
          small,
        ]);
        file = small;
        ({ w, h } = parseSipsSize(
          await execTool('/usr/bin/sips', ['-g', 'pixelWidth', '-g', 'pixelHeight', small]),
        ));
      }
      return {
        mime: 'image/jpeg',
        base64: readFileSync(file).toString('base64'),
        width: w,
        height: h,
        // 与 Windows 版同义：图上坐标 = (屏幕坐标 - left / top) × scale
        scale: w / scr.width,
        left: scr.left,
        top: scr.top,
      };
    } finally {
      rmSync(raw, { force: true });
      rmSync(small, { force: true });
    }
  }

  call(op, args = {}, timeoutMs = 30_000) {
    const run = () => {
      if (op === 'screenshot')
        return this.screenshot(Math.max(320, Number(args.maxWidth) || 1280), timeoutMs);
      if (op === 'key') return this.rpc('key', parseMacKeys(args.keys), timeoutMs);
      return this.rpc(op, args, timeoutMs);
    };
    const p = this.chain.then(run, run);
    this.chain = p.catch(() => undefined);
    return p;
  }

  close() {
    this.helper?.kill();
    this.helper = null;
  }
}

/** 菜单栏辅助进程：状态、通知、横幅、确认对话框；菜单与热键事件回调 onEvent */
export class MacTray {
  constructor(dir, onEvent, log = () => undefined) {
    this.dir = dir;
    this.onEvent = onEvent;
    this.log = log;
    this.asks = new Map();
    this.closed = false;
    this.start();
  }

  start() {
    this.helper = spawnHelper(
      this.dir,
      'srh-tray.js',
      (msg) => {
        if (msg.type === 'answer') {
          const a = this.asks.get(msg.id);
          if (a) {
            this.asks.delete(msg.id);
            a({ allow: Boolean(msg.allow), minutes: Number(msg.minutes) || 0 });
          }
        } else this.onEvent(msg);
      },
      (code, err) => {
        for (const a of this.asks.values()) a({ allow: false, minutes: 0 });
        this.asks.clear();
        if (this.closed) return;
        this.log(`菜单栏进程退出（${code}）${err ? `：${err.slice(-500)}` : ''}，5 秒后重启`);
        setTimeout(() => !this.closed && this.start(), 5_000);
      },
    );
  }

  status(state, text) {
    this.helper.send({ cmd: 'status', state, text });
  }
  notify(text) {
    this.helper.send({ cmd: 'notify', text });
  }
  banner(on, text) {
    this.helper.send({ cmd: 'banner', on, text });
  }
  /** 本机确认：who 发起人、session 会话标签 → { allow, minutes } */
  ask(who, session, timeoutSec = 60) {
    const id = `a${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
    return new Promise((resolve) => {
      this.asks.set(id, resolve);
      this.helper.send({ cmd: 'ask', id, who, session, timeoutSec });
      // 菜单栏进程卡死也不能一直等：比对话框多给 10 秒
      setTimeout(
        () => {
          if (this.asks.delete(id)) resolve({ allow: false, minutes: 0 });
        },
        (timeoutSec + 10) * 1000,
      );
    });
  }
  close() {
    this.closed = true;
    this.helper.send({ cmd: 'exit' });
    setTimeout(() => this.helper.kill(), 1000).unref?.();
  }
}
