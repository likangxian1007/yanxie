import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { resetGatewayForTest } from '@/lib/local-gateway';
import {
  appendSection,
  detectTranscriber,
  normalizeTranscript,
  realTimeFactor,
  stripThinking,
  transcribeLocally,
  TranscribeError,
  transcriberFromHealth,
  transcriptSection,
} from './transcribe';

/** 组会录音转写：只走本机网关，服务不在时明确报「未启动」，不回退云端 */

const health = (extra: Record<string, unknown> = {}) =>
  new Response(
    JSON.stringify({
      ok: true,
      app: 'srh-compute-node',
      nodeId: 'cnd_1',
      name: '本机',
      transcription: true,
      transcriptionModel: 'whisper',
      transcriptionDevice: 'NPU',
      ...extra,
    }),
  );
const token = () =>
  new Response(
    JSON.stringify({ nodeId: 'cnd_1', token: 'gwt.t', expiresAt: '2999-01-01T00:00:00Z' }),
    { headers: { 'content-type': 'application/json' } },
  );

describe('meeting transcription', () => {
  beforeEach(() => resetGatewayForTest());
  afterEach(() => vi.unstubAllGlobals());

  it('从网关健康信息判断状态', () => {
    expect(transcriberFromHealth(null)).toEqual({ state: 'no-gateway' });
    expect(
      transcriberFromHealth({ ok: true, app: 'srh-compute-node', nodeId: 'n', name: 'pc' }),
    ).toEqual({ state: 'no-whisper', nodeName: 'pc' });
    expect(
      transcriberFromHealth({
        ok: true,
        app: 'srh-compute-node',
        nodeId: 'n',
        name: 'pc',
        transcription: true,
        transcriptionDevice: 'NPU',
      }),
    ).toEqual({ state: 'ready', device: 'NPU', model: null, nodeName: 'pc' });
  });

  it('没有本机网关：抛「未启动」，不请求任何服务器转写接口', async () => {
    const fetchMock = vi.fn(async () => Promise.reject(new TypeError('Failed to fetch')));
    vi.stubGlobal('fetch', fetchMock);
    expect(await detectTranscriber(true)).toEqual({ state: 'no-gateway' });
    const err = await transcribeLocally(new Blob(['x'])).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(TranscribeError);
    expect((err as TranscribeError).kind).toBe('unavailable');
    for (const call of fetchMock.mock.calls as unknown as [RequestInfo | URL][])
      expect(String(call[0])).toContain('127.0.0.1');
  });

  it('文件超过 50 MB 直接拒绝', async () => {
    const big = { size: 51 << 20 } as Blob;
    const err = await transcribeLocally(big).catch((e: unknown) => e);
    expect((err as TranscribeError).kind).toBe('too-large');
  });

  it('录音直接发给本机网关（带配对令牌），返回整理过的文字和用时', async () => {
    const calls: { url: string; auth: string | null; body: unknown }[] = [];
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = String(input);
        calls.push({
          url,
          auth: new Headers(init?.headers).get('authorization'),
          body: init?.body,
        });
        if (url.endsWith('/health')) return health();
        if (url.includes('/compute/gateway/token')) return token();
        if (url.endsWith('/v1/audio/transcriptions'))
          return new Response(JSON.stringify({ text: '  第一句。\r\n\n\n\n第二句。  ' }));
        return new Response('{}', { status: 404 });
      }),
    );
    let t = 1000;
    const res = await transcribeLocally(
      new Blob(['RIFF'], { type: 'audio/wav' }),
      { fileName: 'm.wav', language: 'zh' },
      () => (t += 2500),
    );
    expect(res).toEqual({ text: '第一句。\n\n第二句。', elapsedMs: 2500 });
    const up = calls.find((c) => c.url.endsWith('/v1/audio/transcriptions'))!;
    expect(up.url).toBe('http://127.0.0.1:47831/v1/audio/transcriptions');
    expect(up.auth).toBe('Bearer gwt.t');
    const form = up.body as FormData;
    expect(form.get('model')).toBe('whisper');
    expect(form.get('language')).toBe('zh');
    expect((form.get('file') as File).name).toBe('m.wav');
  });

  it('网关报 502（Whisper 没起来）算作不可用，并带上原因', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: RequestInfo | URL) => {
        const url = String(input);
        if (url.endsWith('/health')) return health();
        if (url.includes('/gateway/token')) return token();
        return new Response(JSON.stringify({ error: '本机服务连不上' }), { status: 502 });
      }),
    );
    const err = (await transcribeLocally(new Blob(['x'])).catch(
      (e: unknown) => e,
    )) as TranscribeError;
    expect(err.kind).toBe('unavailable');
    expect(err.message).toContain('本机服务连不上');
  });

  it('实时率、追加段落、去掉思考过程', () => {
    expect(realTimeFactor(2940, 66.6)).toBeCloseTo(0.0441, 3);
    expect(realTimeFactor(1000, null)).toBeNull();
    expect(appendSection('', '## A')).toBe('## A\n');
    expect(appendSection('正文\n\n\n', '## A')).toBe('正文\n\n## A\n');
    const md = transcriptSection(
      '原文内容',
      { fileName: 'a.wav', durationSec: 66.6, elapsedMs: 2940, device: 'NPU' },
      '- 要点',
    );
    expect(md).toContain('## 组会录音转写');
    expect(md).toContain('本机 NPU 转写');
    expect(md).toContain('实时率 0.044');
    expect(md.indexOf('- 要点')).toBeLessThan(md.indexOf('原文内容'));
    expect(stripThinking('<think>想一想</think>\n## 纪要')).toBe('## 纪要');
    expect(stripThinking('<think>还没想完')).toBe('');
    expect(normalizeTranscript(' a \n')).toBe('a');
  });
});
