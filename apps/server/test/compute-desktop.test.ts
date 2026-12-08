import { afterEach, describe, expect, it, vi } from 'vitest';
import type { ComputeServerMsg } from '@srh/shared';
import {
  DesktopDenied,
  DesktopManager,
  desktopDownloadPlatform,
  newPairCode,
  normalizePairCode,
} from '../src/modules/compute/desktop';
import type { ComputeHub, LiveNode } from '../src/modules/compute/service';

/**
 * 研协本机助手（docs/desktop-client.md）在主站的状态：配对码一次性 / 过期 / 限流，
 * 电脑控制只发给电脑主人、且本机打开了「电脑控制」。用最小的假 hub，不起应用。
 */

function fakeHub() {
  const sent: { nodeId: string; msg: ComputeServerMsg }[] = [];
  const hub = {
    live: new Map<string, LiveNode>(),
    send(n: LiveNode, msg: ComputeServerMsg) {
      sent.push({ nodeId: n.id, msg });
      return true;
    },
  };
  return { hub: hub as unknown as ComputeHub, sent };
}

function fakeNode(over: Partial<LiveNode> = {}): LiveNode {
  return {
    id: 'node-1',
    userId: 'owner',
    projectId: null,
    name: '办公室电脑',
    tier: 'pc',
    info: {
      agentVersion: '1',
      os: 'win32',
      desktop: {
        platform: 'win32',
        capabilities: { inference: false, scripts: false, computerUse: false },
      },
    },
    lastSeenAt: Date.now(),
    ...over,
  } as unknown as LiveNode;
}

const requester = { userId: 'owner', name: '主人' };
const session = { id: 'sess-1', label: '课题 · 线程' };

afterEach(() => {
  vi.useRealTimers();
});

describe('安装包', () => {
  it('按文件名区分 Windows / macOS，Mac 的脚本安装包 .tar.gz 也列出', () => {
    expect(desktopDownloadPlatform('研协本机助手.exe')).toBe('windows');
    expect(desktopDownloadPlatform('yanxie-desktop.zip')).toBe('windows');
    expect(desktopDownloadPlatform('yanxie-desktop-mac.tar.gz')).toBe('mac');
    expect(desktopDownloadPlatform('yanxie-desktop.dmg')).toBe('mac');
    expect(desktopDownloadPlatform('yanxie-desktop-mac.zip')).toBe('mac');
    expect(desktopDownloadPlatform('notes.txt')).toBeNull();
    expect(desktopDownloadPlatform('a.gz')).toBeNull();
    expect(desktopDownloadPlatform('../x.exe')).toBeNull();
  });
});

describe('配对码', () => {
  it('8 位、去掉易混字符', () => {
    for (let i = 0; i < 50; i++) expect(newPairCode()).toMatch(/^[A-HJKMNP-Z2-9]{8}$/u);
  });

  it('规范化：小写、横线、空格都能用', () => {
    expect(normalizePairCode('abcd-efgh')).toBe('ABCDEFGH');
    expect(normalizePairCode(' ab cd-ef gh ')).toBe('ABCDEFGH');
  });

  it('签发后只能用一次', () => {
    const m = new DesktopManager(fakeHub().hub);
    const { code, expiresAt } = m.createPairCode('u1');
    expect(Date.parse(expiresAt)).toBeGreaterThan(Date.now());
    const typed = `${code.slice(0, 4).toLowerCase()}-${code.slice(4).toLowerCase()}`;
    expect(m.consumePairCode(typed)).toBe('u1');
    expect(m.consumePairCode(code)).toBeNull();
  });

  it('10 分钟后过期', () => {
    vi.useFakeTimers();
    const m = new DesktopManager(fakeHub().hub);
    const { code } = m.createPairCode('u1');
    vi.advanceTimersByTime(10 * 60_000 + 1);
    expect(m.consumePairCode(code)).toBeNull();
  });

  it('每个成员同时有效的配对码有上限，旧的作废', () => {
    const m = new DesktopManager(fakeHub().hub);
    const codes = Array.from({ length: 4 }, () => m.createPairCode('u1').code);
    expect(m.consumePairCode(codes[0]!)).toBeNull();
    expect(m.consumePairCode(codes[3]!)).toBe('u1');
  });

  it('全站一分钟内错 20 次后，连正确的码也拒绝；过一分钟恢复', () => {
    vi.useFakeTimers();
    const m = new DesktopManager(fakeHub().hub);
    const { code } = m.createPairCode('u1');
    for (let i = 0; i < 20; i++) expect(m.consumePairCode('WRONG234')).toBeNull();
    expect(m.consumePairCode(code)).toBeNull();
    vi.advanceTimersByTime(60_001);
    // 被限流时不消耗配对码
    expect(m.consumePairCode(code)).toBe('u1');
  });
});

describe('电脑控制', () => {
  it('不是电脑主人：拒绝，不发给本机', async () => {
    const { hub, sent } = fakeHub();
    const m = new DesktopManager(hub);
    const n = fakeNode();
    m.onState(n, {
      type: 'desk.state',
      capabilities: { inference: false, scripts: false, computerUse: true },
      grants: [],
    });
    const err = await m
      .action(n, 'observe', {}, { userId: 'someone-else', name: '别人' }, session)
      .catch((e: unknown) => e);
    expect(err).toBeInstanceOf(DesktopDenied);
    expect((err as DesktopDenied).reason).toBe('not-owner');
    expect(sent).toHaveLength(0);
  });

  it('本机没打开电脑控制：拒绝，不发给本机', async () => {
    const { hub, sent } = fakeHub();
    const m = new DesktopManager(hub);
    const err = await m
      .action(fakeNode(), 'observe', {}, requester, session)
      .catch((e: unknown) => e);
    expect(err).toBeInstanceOf(DesktopDenied);
    expect((err as DesktopDenied).reason).toBe('disabled');
    expect(sent).toHaveLength(0);
  });

  it('打开后发 cu.action，本机回 cu.result 完成；本机拒绝时带原因', async () => {
    const { hub, sent } = fakeHub();
    const m = new DesktopManager(hub);
    const n = fakeNode();
    m.onState(n, {
      type: 'desk.state',
      capabilities: { inference: false, scripts: false, computerUse: true },
      grants: [],
    });
    const p = m.action(n, 'observe', { maxElements: 5 }, requester, session);
    expect(sent).toHaveLength(1);
    const msg = sent[0]!.msg as Extract<ComputeServerMsg, { type: 'cu.action' }>;
    expect(msg).toMatchObject({ type: 'cu.action', action: 'observe', requester, session });
    m.onResult(n, { type: 'cu.result', id: msg.id, ok: true, result: { elements: [] } });
    await expect(p).resolves.toEqual({ elements: [] });

    const p2 = m.action(n, 'click', { x: 1, y: 2 }, requester, session);
    const id2 = (sent[1]!.msg as { id: string }).id;
    // 别的节点回同一个 id 不算数
    m.onResult(fakeNode({ id: 'node-2' }), { type: 'cu.result', id: id2, ok: true });
    m.onResult(n, { type: 'cu.result', id: id2, ok: false, error: '主人拒绝', denied: 'declined' });
    const err = await p2.catch((e: unknown) => e);
    expect(err).toBeInstanceOf(DesktopDenied);
    expect((err as DesktopDenied).reason).toBe('declined');
  });

  it('节点断开时在途请求失败；收回授权发 cu.revoke', async () => {
    const { hub, sent } = fakeHub();
    const m = new DesktopManager(hub);
    const n = fakeNode();
    m.onState(n, {
      type: 'desk.state',
      capabilities: { inference: false, scripts: false, computerUse: true },
      grants: [
        {
          sessionId: 'sess-1',
          label: 'x',
          requester: '主人',
          expiresAt: new Date(Date.now() + 60_000).toISOString(),
        },
      ],
    });
    expect(m.granted(n.id, 'sess-1')).toBe(true);
    const p = m.action(n, 'observe', {}, requester, session);
    m.disconnected(n.id);
    await expect(p).rejects.toThrow('断开');

    m.revoke(n, 'sess-1');
    expect(sent.at(-1)!.msg).toEqual({ type: 'cu.revoke', sessionId: 'sess-1' });
    expect(m.granted(n.id, 'sess-1')).toBe(false);
  });
});
