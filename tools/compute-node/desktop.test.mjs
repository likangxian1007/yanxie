/**
 * 研协本机助手（docs/desktop-client.md）：审计哈希链、摘要不记输入原文、open 限制、
 * macOS 部分里与平台无关的东西（JXA 脚本语法、按键组合、ASCII JSON、钥匙串命令）。
 * 真正的 JXA / CGEvent / 菜单栏只能在 Mac 上验证。
 *
 *   node --test tools/compute-node/desktop.test.mjs
 */
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, describe, it } from 'node:test';
import {
  asciiJson,
  MAC_ACTIONS_JS,
  MAC_FLAG,
  MAC_TRAY_JS,
  parseMacKeys,
  parseSipsSize,
  writeHelperFiles,
} from './desktop-mac.mjs';
import {
  AuditLog,
  BLOCKED_OPEN,
  COMPUTER_USE_PLATFORMS,
  keychainAddCommand,
  loadSettings,
  openTargetError,
  stateDir,
  summarize,
} from './desktop.mjs';

const dir = mkdtempSync(join(tmpdir(), 'srh-desktop-test-'));
after(() => rmSync(dir, { recursive: true, force: true }));

describe('AuditLog', () => {
  it('追加 3 条后链完好；改动一行能定位到那一行', () => {
    const file = join(dir, 'audit.log');
    const log = new AuditLog(file);
    log.append({ action: 'grant', summary: '允许 15 分钟', ok: true });
    log.append({ action: 'type', summary: summarize('type', { text: 'hello' }), ok: true });
    log.append({ action: 'key', summary: summarize('key', { keys: 'ctrl+s' }), ok: true });
    assert.equal(AuditLog.verify(file), 0);

    const lines = readFileSync(file, 'utf8').trim().split('\n');
    assert.equal(lines.length, 3);
    const second = JSON.parse(lines[1]);
    second.summary = '改过的记录';
    lines[1] = JSON.stringify(second);
    writeFileSync(file, `${lines.join('\n')}\n`, 'utf8');
    assert.equal(AuditLog.verify(file), 2);
  });

  it('删掉中间一行也能发现', () => {
    const file = join(dir, 'audit-del.log');
    const log = new AuditLog(file);
    for (const action of ['a', 'b', 'c']) log.append({ action, ok: true });
    const lines = readFileSync(file, 'utf8').trim().split('\n');
    writeFileSync(file, `${[lines[0], lines[2]].join('\n')}\n`, 'utf8');
    assert.equal(AuditLog.verify(file), 2);
  });

  it('重新打开后接着原来的链写', () => {
    const file = join(dir, 'audit-reopen.log');
    new AuditLog(file).append({ action: 'first', ok: true });
    const again = new AuditLog(file);
    assert.equal(again.recent.length, 1);
    again.append({ action: 'second', ok: true });
    assert.equal(AuditLog.verify(file), 0);
  });
});

describe('summarize', () => {
  it('输入的文字只记长度，不记内容', () => {
    const secret = 'my-p4ssw0rd-秘密';
    const s = summarize('type', { text: secret });
    assert.ok(!s.includes(secret));
    assert.ok(!s.includes('p4ss'));
    assert.match(s, new RegExp(`${secret.length}`));
  });

  it('其他动作给出可读摘要', () => {
    assert.match(
      summarize('click', { x: 10, y: 20, button: 'left', count: 2 }),
      /双击 \(10, 20\)/u,
    );
    assert.match(summarize('click', { x: 1, y: 2, button: 'right' }), /右键/u);
    assert.equal(summarize('observe'), '读取窗口与界面元素');
    assert.equal(summarize('unknown-action'), 'unknown-action');
  });
});

describe('open 的安全限制', () => {
  it('不直接打开 Windows / macOS 的脚本和安装包', () => {
    for (const f of [
      'a.bat',
      'C:\\x\\run.PS1',
      'setup.msi',
      '/Users/a/run.command',
      '~/x.sh',
      '/tmp/a.pkg',
      '/Volumes/x/a.dmg',
      'flow.workflow/',
      'a.scpt',
      'b.applescript',
    ]) {
      assert.ok(BLOCKED_OPEN.test(f), f);
      assert.match(openTargetError(f), /安全/u, f);
    }
    for (const f of ['Safari', '/Users/a/paper.pdf', 'notepad', 'a.app', 'C:\\docs\\a.docx'])
      assert.equal(openTargetError(f), null, f);
  });

  it('网址不按扩展名拦，但别的协议一律不开', () => {
    assert.equal(openTargetError('https://example.com'), null);
    assert.equal(openTargetError('http://a.com/x.sh'), null);
    assert.match(openTargetError('file:///etc/passwd'), /只能打开/u);
    assert.match(openTargetError('javascript:alert(1)'), /只能打开/u);
    assert.match(openTargetError('x-apple.systempreferences:com.apple'), /只能打开/u);
  });

  it('电脑控制只在有原生实现的系统上可用', () => {
    assert.ok(COMPUTER_USE_PLATFORMS.has('win32'));
    assert.ok(COMPUTER_USE_PLATFORMS.has('darwin'));
    assert.ok(!COMPUTER_USE_PLATFORMS.has('linux'));
  });
});

describe('macOS 原生部分（desktop-mac.mjs）', () => {
  it('JXA 脚本是语法正确的 JavaScript，且没有残留模板占位', () => {
    for (const [name, src] of [
      ['actions', MAC_ACTIONS_JS],
      ['tray', MAC_TRAY_JS],
    ]) {
      assert.doesNotThrow(() => new Function(src), name);
      assert.ok(!src.includes('${'), name);
      assert.ok(!src.includes('__AX_HINT__'), name);
      assert.match(src, /function run\(\)/u, name);
    }
    // 与 Windows 版同一套事件 / 命令
    for (const ev of [
      "'console'",
      "'stop'",
      "'quit'",
      "type: 'hotkey'",
      "type: 'ready'",
      "type: 'answer'",
    ])
      assert.ok(MAC_TRAY_JS.includes(ev), ev);
    for (const cmd of ["'status'", "'notify'", "'banner'", "'ask'", "'exit'"])
      assert.ok(MAC_TRAY_JS.includes(`c.cmd === ${cmd}`), cmd);
    for (const op of [
      'screen',
      'windows',
      'uia',
      'click',
      'move',
      'drag',
      'scroll',
      'type',
      'key',
      'focus_window',
      'open',
    ])
      assert.ok(MAC_ACTIONS_JS.includes(`case '${op}'`), op);
  });

  it('writeHelperFiles 写出两份脚本，node --check 也能过', () => {
    const helper = join(dir, 'mac-helper');
    writeHelperFiles(helper);
    for (const f of ['srh-actions.js', 'srh-tray.js']) {
      const r = spawnSync(process.execPath, ['--check', join(helper, f)], { encoding: 'utf8' });
      assert.equal(r.status, 0, r.stderr);
    }
  });

  it('按键组合：修饰键变成 CGEvent 标志，ctrl 不偷换成 cmd', () => {
    const save = parseMacKeys('cmd+s');
    assert.deepEqual(save, { flags: MAC_FLAG.command, keyCodes: [1], modCodes: [55] });
    assert.deepEqual(parseMacKeys('Command+S'), save);
    assert.deepEqual(parseMacKeys('meta+s'), save);
    const stop = parseMacKeys('ctrl+alt+shift+q');
    assert.equal(stop.flags, MAC_FLAG.control | MAC_FLAG.option | MAC_FLAG.shift);
    assert.deepEqual(stop.keyCodes, [12]);
    assert.deepEqual(stop.modCodes, [59, 58, 56]);
    assert.deepEqual(parseMacKeys('enter').keyCodes, [36]);
    assert.deepEqual(parseMacKeys('option+left').modCodes, [58]);
    assert.deepEqual(parseMacKeys('f5').keyCodes, [96]);
    assert.deepEqual(parseMacKeys('shift'), {
      flags: MAC_FLAG.shift,
      keyCodes: [],
      modCodes: [56],
    });
    assert.throws(() => parseMacKeys('ctrl+nope'), /不认识的按键：nope/u);
    assert.throws(() => parseMacKeys(''), /为空/u);
  });

  it('发给辅助进程的 JSON 是纯 ASCII，解析回来不变', () => {
    const obj = { cmd: 'ask', who: '张三', session: '课题 · 线程 😀', text: 'a\n"b"' };
    const s = asciiJson(obj);
    assert.ok(/^[\x20-\x7e]*$/u.test(s));
    assert.deepEqual(JSON.parse(s), obj);
  });

  it('sips 输出解析', () => {
    assert.deepEqual(parseSipsSize('/tmp/a.jpg\n  pixelWidth: 1600\n  pixelHeight: 1000\n'), {
      w: 1600,
      h: 1000,
    });
    assert.throws(() => parseSipsSize('nothing'));
  });

  it('钥匙串命令不接受会破坏引号的令牌', () => {
    assert.match(keychainAddCommand('srh_abc-123.XYZ'), /-w "srh_abc-123\.XYZ"\n$/u);
    assert.equal(keychainAddCommand('a" ; rm -rf ~'), null);
    assert.equal(keychainAddCommand('a\nb'), null);
  });
});

describe('设置', () => {
  it('SRH_DESKTOP_DIR 覆盖状态目录；没有设置文件时电脑控制默认关闭', () => {
    assert.equal(stateDir({ ...process.env, SRH_DESKTOP_DIR: dir }), dir);
    const s = loadSettings(join(dir, 'nope'));
    assert.equal(s.capabilities.computerUse, false);
    assert.equal(s.capabilities.scripts, false);
    assert.equal(s.nodeId, null);
  });
});
