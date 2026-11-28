import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  detectGateway,
  gatewayChatStream,
  gatewayTranscribe,
  resetGatewayForTest,
} from './local-gateway';

/** 本机网关（docs/compute.md §5.1）：检测、配对令牌、流式转发、不可用时回退 */

const sse = (pieces: string[]) =>
  new Response(
    pieces
      .map((p) => `data: ${JSON.stringify({ choices: [{ delta: { content: p } }] })}\n\n`)
      .join('') + 'data: [DONE]\n\n',
    { status: 200, headers: { 'content-type': 'text/event-stream' } },
  );

describe('local gateway', () => {
  beforeEach(() => resetGatewayForTest());
  afterEach(() => vi.unstubAllGlobals());

  it('没有网关时检测为 null，聊天返回 false（调用方回退服务器）', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => Promise.reject(new TypeError('Failed to fetch'))),
    );
    expect(await detectGateway(true)).toBeNull();
    expect(await gatewayChatStream({ messages: [] }, () => undefined)).toBe(false);
    expect(await gatewayTranscribe(new FormData())).toBeNull();
  });

  it('不是研协节点（app 不对）也不算', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => new Response(JSON.stringify({ ok: true, app: 'other', nodeId: 'x' }))),
    );
    expect(await detectGateway(true)).toBeNull();
  });

  it('有网关：向服务器取配对令牌，带令牌直连本机并拼出流式文本', async () => {
    const calls: { url: string; auth: string | null }[] = [];
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = String(input);
        calls.push({ url, auth: new Headers(init?.headers).get('authorization') });
        if (url.endsWith('/health'))
          return new Response(
            JSON.stringify({
              ok: true,
              app: 'srh-compute-node',
              nodeId: 'cnd_1',
              services: [{ kind: 'llm' }],
            }),
          );
        if (url.includes('/compute/gateway/token'))
          return new Response(
            JSON.stringify({
              nodeId: 'cnd_1',
              token: 'gwt.cnd_1.usr.9999999999999.sig',
              expiresAt: '2999-01-01T00:00:00Z',
            }),
            { headers: { 'content-type': 'application/json' } },
          );
        if (url.endsWith('/v1/chat/completions')) return sse(['你', '好']);
        return new Response('{}', { status: 404 });
      }),
    );
    let text = '';
    expect(
      await gatewayChatStream({ messages: [{ role: 'user', content: 'hi' }] }, (c) => (text += c)),
    ).toBe(true);
    expect(text).toBe('你好');
    const chat = calls.find((c) => c.url.endsWith('/v1/chat/completions'))!;
    expect(chat.url).toBe('http://127.0.0.1:47831/v1/chat/completions');
    expect(chat.auth).toBe('Bearer gwt.cnd_1.usr.9999999999999.sig');
    // 第二次复用令牌，不再向服务器要
    await gatewayChatStream({ messages: [] }, () => undefined);
    expect(calls.filter((c) => c.url.includes('/gateway/token'))).toHaveLength(1);
  });
});
