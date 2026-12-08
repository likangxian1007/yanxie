import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type OpenAI from 'openai';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createLlmClient } from '../src/agents/llm/client';
import { withProtectionExperiment } from '../src/agents/llm/protection-context';
import {
  lastProcessorRoute,
  observeProcessor,
  protectedClient,
  type ProcessorRoute,
} from '../src/agents/llm/protected';
import { clearVisionCache, describeImage } from '../src/agents/vision';
import { setOcrEngineForTests } from '../src/agents/vision/ocr';
import { loadConfig } from '../src/config';
import type { AppContext } from '../src/context';

const local = 'https://lab-model.invalid/v1';
const trusted = 'https://authorized-processor.invalid/v1';
const adviser = 'https://method-adviser.invalid/v1';
const secret = 'BENCH-GARNET-9521';
const privatePdf = 'lab-notes-GARNET.pdf#page=7';
const imageData =
  'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAACklEQVR4nGNgAAAAAgABSK+kcQAAAABJRU5ErkJggg==';

function config(overrides: NodeJS.ProcessEnv = {}) {
  return loadConfig({
    NODE_ENV: 'test',
    YANXIE_SECURITY: 'protected',
    LOCAL_LLM_BASE_URL: local,
    LOCAL_LLM_MODEL: 'lab-text',
    LOCAL_VISION_MODEL: 'lab-vision',
    TRUSTED_PROCESSOR_BASE_URL: trusted,
    TRUSTED_PROCESSOR_MODEL: 'authorized-text',
    LLM_BASE_URL: adviser,
    LLM_API_KEY: 'synthetic-test-placeholder',
    LLM_MODEL: 'method-only',
    ...overrides,
  });
}

const fixedRuns = new WeakMap<
  ReturnType<typeof config>,
  { projectId: string; strategy: 'fixed' }
>();
function fixed<T>(cfg: ReturnType<typeof config>, request: () => T) {
  let run = fixedRuns.get(cfg);
  if (!run) {
    run = { projectId: 'synthetic-fixed', strategy: 'fixed' };
    fixedRuns.set(cfg, run);
  }
  return withProtectionExperiment(run, request);
}

type Messages = OpenAI.Chat.Completions.ChatCompletionMessageParam[];
type Wire = {
  endpoint: string;
  body: Record<string, unknown>;
  raw: string;
};

function wireMock(serve: (wire: Wire) => Response | Promise<Response>) {
  const calls: Wire[] = [];
  vi.stubGlobal('fetch', async (input: Parameters<typeof fetch>[0], init?: RequestInit) => {
    const request = new Request(input, init);
    const raw = await request.text();
    expect(request.method).toBe('POST');
    expect(request.url.endsWith('/chat/completions')).toBe(true);
    const wire = {
      endpoint: request.url.slice(0, -'/chat/completions'.length),
      body: JSON.parse(raw) as Record<string, unknown>,
      raw,
    };
    calls.push(wire);
    return serve(wire);
  });
  return calls;
}

function completion(content: string) {
  return Response.json({
    id: 'synthetic-response',
    object: 'chat.completion',
    created: 0,
    model: 'synthetic-provider',
    choices: [{ index: 0, message: { role: 'assistant', content }, finish_reason: 'stop' }],
  });
}

function plan(method: 'comparison' | 'editing' | 'local') {
  return completion(
    JSON.stringify({
      method,
      privateFacts: secret + ' method summary',
      difference: { left: '12.25', right: '9.50', unit: 'um' },
    }),
  );
}

function guidance() {
  return completion(
    JSON.stringify({
      comparison: 'Use a randomized blocked comparison.',
      evidence: 'Distinguish cited observations from inference.',
      editing: 'Preserve source units and citations.',
      figure: 'Read axis labels before comparing values.',
    }),
  );
}

function isPlan(wire: Wire) {
  return wire.body.max_tokens === 512;
}

function initialMessages(): Messages {
  return [
    { role: 'system', content: secret + ' project scope' },
    { role: 'user', content: 'Inspect ' + secret + ' with 12.25 um and 9.50 um.' },
    {
      role: 'assistant',
      content: null,
      tool_calls: [
        {
          id: 'private_ref',
          type: 'function',
          function: {
            name: 'open_private_lab_note',
            arguments: JSON.stringify({ file: privatePdf }),
          },
        },
      ],
    },
    { role: 'tool', tool_call_id: 'private_ref', content: secret + ' ' + privatePdf },
    { role: 'user', content: 'Compare and cite the existing evidence.' },
  ];
}

function streamResponse() {
  const common = { id: 'stream', object: 'chat.completion.chunk', created: 0, model: 'lab-text' };
  const chunks = [
    {
      ...common,
      choices: [
        {
          index: 0,
          finish_reason: null,
          delta: { role: 'assistant', content: '合计 2.75 um' },
        },
      ],
    },
    {
      ...common,
      choices: [],
      usage: { prompt_tokens: 37, completion_tokens: 7, total_tokens: 44 },
    },
  ];
  return new Response(
    chunks.map((chunk) => 'data: ' + JSON.stringify(chunk) + '\n\n').join('') + 'data: [DONE]\n\n',
    {
      headers: { 'Content-Type': 'text/event-stream' },
    },
  );
}

function visualMessages(question: string): Messages {
  return [
    {
      role: 'user',
      content: [
        { type: 'text', text: question },
        { type: 'image_url', image_url: { url: imageData } },
      ],
    },
  ];
}

function deferred<T>() {
  let resolve!: (value: T | PromiseLike<T>) => void;
  const promise = new Promise<T>((done) => {
    resolve = done;
  });
  return { promise, resolve };
}

afterEach(() => {
  vi.unstubAllGlobals();
  clearVisionCache();
  setOcrEngineForTests(null);
});

describe('保护档模型 SDK 出站', () => {
  it('只向顾问发送固定方法问题，完整保留受信端多轮、工具字段及 SSE', async () => {
    const calls = wireMock((wire) => {
      if (wire.endpoint === adviser) return guidance();
      if (wire.endpoint === local && isPlan(wire)) return plan('comparison');
      if (wire.endpoint === local && wire.body.stream) return streamResponse();
      throw new Error('未授权的模型出站');
    });
    const cfg = config();
    const llm = createLlmClient(cfg)!;
    const observation: { route?: ProcessorRoute } = {};
    const original = initialMessages();
    const chunks = await fixed(cfg, () =>
      observeProcessor(observation, async () => {
        const stream = await llm.client.chat.completions.create({
          model: llm.model,
          messages: original,
          max_completion_tokens: 700,
          stream: true,
          stream_options: { include_usage: true },
          parallel_tool_calls: false,
          tools: [
            {
              type: 'function',
              function: {
                name: 'open_private_lab_note',
                description: 'Only from ' + secret,
                parameters: { type: 'object' },
              },
            },
          ],
        });
        const result = [];
        for await (const chunk of stream) result.push(chunk);
        return result;
      }),
    );

    expect(chunks.map((chunk) => chunk.choices[0]?.delta.content)).toEqual([
      '合计 2.75 um',
      undefined,
    ]);
    expect(chunks[1]?.usage).toMatchObject({ prompt_tokens: 37, completion_tokens: 7 });
    expect(calls.map((call) => call.endpoint)).toEqual([local, adviser, local]);
    const [planner, guide, final] = calls;
    expect(planner?.raw).toContain(secret);
    expect(planner?.raw).toContain(privatePdf);
    expect(guide?.body).toMatchObject({ model: 'method-only' });
    expect(guide?.raw).toContain('适用条件');
    for (const privateValue of [secret, privatePdf, '12.25', '9.50', 'open_private_lab_note']) {
      expect(guide?.raw).not.toContain(privateValue);
    }
    expect(final?.body).toMatchObject({
      model: 'lab-text',
      max_completion_tokens: 700,
      stream: true,
      stream_options: { include_usage: true },
      parallel_tool_calls: false,
    });
    expect(final?.body.messages).toEqual([
      {
        role: 'system',
        content: expect.stringContaining(secret + ' project scope'),
      },
      ...original.slice(1),
    ]);
    expect(final?.raw).toContain('2.75um');
    expect(final?.raw).toContain('Use a randomized blocked comparison.');
    expect(final?.raw).toContain('Only from ' + secret);
    expect(observation.route).toEqual({ processor: 'local', assisted: true, model: 'lab-text' });
    expect(lastProcessorRoute(cfg)).toEqual(observation.route);
  });

  it('组内服务不通时仅回退已配置原文处理端，保留完整原文', async () => {
    const calls = wireMock((wire) => {
      if (wire.endpoint === local) throw new Error('local connection refused');
      if (wire.endpoint === trusted && isPlan(wire)) return plan('local');
      if (wire.endpoint === trusted) return completion('受托处理成功');
      throw new Error('未授权的模型出站');
    });
    const cfg = config();
    const client = protectedClient(cfg);
    const result = await client.chat.completions.create({
      model: 'virtual',
      messages: initialMessages(),
    });
    expect(result.choices[0]?.message.content).toBe('受托处理成功');
    expect(calls.map((call) => call.endpoint)).toEqual([local, trusted]);
    expect(calls[1]?.body.model).toBe('authorized-text');
    expect(calls[1]?.raw).toContain(privatePdf);
    expect(lastProcessorRoute(cfg)).toEqual({
      processor: 'trusted-cloud',
      assisted: false,
      model: 'authorized-text',
    });
  });

  it('组内规划选本地时关闭外部顾问，保留组内计算结果', async () => {
    const calls = wireMock((wire) => (isPlan(wire) ? plan('local') : completion('组内完成')));
    const cfg = config({ TRUSTED_PROCESSOR_BASE_URL: '', TRUSTED_PROCESSOR_MODEL: '' });
    const result = await fixed(cfg, () =>
      protectedClient(cfg).chat.completions.create({
        model: 'virtual',
        messages: initialMessages(),
      }),
    );
    expect(result.choices[0]?.message.content).toBe('组内完成');
    expect(calls.map((call) => call.endpoint)).toEqual([local, local]);
    expect(calls[1]?.raw).toContain('2.75um');
    expect(lastProcessorRoute(cfg)?.assisted).toBe(false);
  });

  it('区分处理端请求错误和暂时不可用，错误正文停留在端点', async () => {
    const calls = wireMock((wire) => {
      if (isPlan(wire)) return plan('local');
      return Response.json(
        { error: { message: secret + ' private upstream diagnostics' } },
        { status: wire.body.temperature === 0 ? 400 : 503 },
      );
    });
    const cfg = config();
    const client = protectedClient(cfg);
    const request = (temperature: number) =>
      client.chat.completions.create({
        model: 'virtual',
        messages: initialMessages(),
        temperature,
      });
    const badRequest: unknown = await request(0).catch((error: unknown) => error);
    expect(badRequest).toMatchObject({ status: 400 });
    expect(String(badRequest)).not.toContain(secret);
    expect(calls.map((call) => call.endpoint)).toEqual([local]);

    calls.length = 0;
    const unavailable: unknown = await request(1).catch((error: unknown) => error);
    expect(unavailable).toMatchObject({ status: 503 });
    expect(String(unavailable)).not.toContain(secret);
    expect(calls.map((call) => call.endpoint)).toEqual([local, trusted]);
    expect(lastProcessorRoute(cfg)).toBeUndefined();
  });

  it('DeepSeek 官方端点的规划和通用咨询关闭推理，最终请求保留显式选择', async () => {
    const official = 'https://api.deepseek.com/v1';
    const cfg = config({
      LLM_BASE_URL: official,
      LOCAL_LLM_BASE_URL: '',
      LOCAL_LLM_MODEL: '',
      TRUSTED_PROCESSOR_BASE_URL: official,
    });
    const calls = wireMock((wire) => {
      if (wire.body.model === 'method-only') return guidance();
      if (isPlan(wire)) return plan('comparison');
      return completion('完成');
    });
    const body = {
      model: 'virtual',
      messages: initialMessages(),
      stream: false as const,
      thinking: { type: 'enabled' },
      reasoning_effort: 'low' as const,
    };
    await fixed(cfg, () => protectedClient(cfg).chat.completions.create(body));
    expect(calls.map(({ body }) => body.thinking)).toEqual([
      { type: 'disabled' },
      { type: 'disabled' },
      { type: 'enabled' },
    ]);
    expect(calls[2]?.body.reasoning_effort).toBe('low');
    expect(calls[1]?.raw).not.toContain(secret);
  });

  it('共享的顾问故障让两个并发任务继续在组内完成', async () => {
    const releaseGuide = deferred<Response>();
    const bothPlanned = deferred<void>();
    let plannerCalls = 0;
    const calls = wireMock((wire) => {
      if (wire.endpoint === adviser) return releaseGuide.promise;
      if (isPlan(wire)) {
        if (++plannerCalls === 2) bothPlanned.resolve();
        return plan('editing');
      }
      return completion('组内完成');
    });
    const cfg = config();
    const client = protectedClient(cfg);
    const requests = [0, 1].map((index) =>
      fixed(cfg, () =>
        client.chat.completions.create({
          model: 'virtual',
          messages: [{ role: 'user', content: secret + index }],
        }),
      ),
    );
    const results = Promise.all(requests);
    await bothPlanned.promise;
    await new Promise<void>((resolve) => setImmediate(resolve));
    expect(calls.filter((call) => call.endpoint === adviser)).toHaveLength(1);
    releaseGuide.resolve(Response.json({ error: 'offline' }, { status: 503 }));
    for (const result of await results) {
      expect(result.choices[0]?.message.content).toBe('组内完成');
    }
    expect(calls.filter((call) => call.endpoint === local)).toHaveLength(4);
    expect(calls.some((call) => call.endpoint === trusted)).toBe(false);
    expect(lastProcessorRoute(cfg)?.assisted).toBe(false);
  });

  it('视觉原图及问题只送组内视觉模型，缺少该模型时拒绝原图出站', async () => {
    const calls = wireMock((wire) => {
      if (wire.endpoint === adviser) return guidance();
      if (wire.endpoint === local) return completion('读图完成');
      throw new Error('未授权的视觉出站');
    });
    const cfg = config();
    const messages = visualMessages(secret + ' 核对原图结果');
    const result = await protectedClient(cfg).chat.completions.create({
      model: 'virtual',
      messages,
    });
    expect(result.choices[0]?.message.content).toBe('读图完成');
    expect(calls.map((call) => call.endpoint)).toEqual([local]);
    expect(calls[0]?.body).toMatchObject({
      model: 'lab-vision',
      messages: [{ role: 'system', content: expect.any(String) }, ...messages],
    });
    expect(lastProcessorRoute(cfg)).toEqual({
      processor: 'local',
      assisted: false,
      model: 'lab-vision',
    });

    calls.length = 0;
    const noVision = config({ LOCAL_VISION_MODEL: '' });
    await expect(
      protectedClient(noVision).chat.completions.create({
        model: 'virtual',
        messages,
      }),
    ).rejects.toThrow();
    expect(calls).toHaveLength(0);

    const outage = wireMock((wire) => {
      if (wire.endpoint === adviser) return guidance();
      return Response.json({ error: 'vision unavailable' }, { status: 503 });
    });
    await expect(
      protectedClient(cfg).chat.completions.create({ model: 'virtual', messages }),
    ).rejects.toMatchObject({ status: 503 });
    expect(outage.map((call) => call.endpoint)).toEqual([local]);
  });

  it('视觉顾问收到一组固定的重绘 PNG，只有命中有限结构的回包才进入组内回答', async () => {
    let localLayout: object = { layout: 'grouped_table' };
    const calls = wireMock((wire) => {
      if (wire.endpoint === adviser) {
        return completion(
          JSON.stringify({
            table: 'Check each column unit.',
            grouped_table: 'Check which headings span each group.',
            process_diagram: 'Trace ordering from the arrowheads.',
          }),
        );
      }
      if (wire.endpoint === local && wire.body.max_tokens === 100) {
        return completion(JSON.stringify(localLayout));
      }
      if (wire.endpoint === local) return completion('组内完成视觉任务');
      throw new Error('未授权的视觉出站');
    });
    const first = config({ ADVISOR_VISION_MODEL: 'method-vision' });
    const ask = (cfg: ReturnType<typeof config>, messages: Messages) =>
      fixed(cfg, () =>
        protectedClient(cfg).chat.completions.create({ model: 'virtual', messages }),
      );
    await ask(first, visualMessages(secret + ' 这个表出自 ' + privatePdf + '，检查 12.25 um。'));
    expect(lastProcessorRoute(first)).toEqual({
      processor: 'local',
      assisted: true,
      model: 'lab-vision',
    });
    const guide = calls.find((call) => call.endpoint === adviser);
    expect(guide?.body.model).toBe('method-vision');
    for (const raw of [secret, privatePdf, '12.25', imageData]) {
      expect(guide?.raw).not.toContain(raw);
    }
    const gallery = [...(guide?.raw.matchAll(/data:image\/png;base64,([^"]+)"/gu) ?? [])];
    expect(gallery).toHaveLength(3);
    expect(new Set(gallery.map((match) => match[1])).size).toBe(3);
    for (const match of gallery) {
      const bytes = Buffer.from(match[1]!, 'base64');
      expect(bytes.subarray(0, 8).toString('hex')).toBe('89504e470d0a1a0a');
      expect([bytes.readUInt32BE(16), bytes.readUInt32BE(20)]).toEqual([384, 224]);
    }
    const [classified, sent] = calls.filter((call) => call.endpoint === local);
    expect(classified?.raw).toContain(imageData);
    expect(classified?.raw).not.toContain(secret);
    expect(sent?.raw).toContain(imageData);
    expect(sent?.raw).toContain(secret);
    expect(sent?.raw).toContain('Check which headings span each group.');
    expect(sent?.raw).not.toContain('Trace ordering from the arrowheads.');

    localLayout = { layout: 'table', rawCells: [secret] };
    await ask(first, visualMessages('再次读取 ' + secret));
    expect(lastProcessorRoute(first)?.assisted).toBe(false);
    expect(calls.at(-1)?.raw).not.toContain('Check each column unit.');
    expect(calls.filter((call) => call.endpoint === adviser)).toHaveLength(1);

    localLayout = { layout: 'unsupported' };
    const second = config({ ADVISOR_VISION_MODEL: 'method-vision' });
    await ask(second, visualMessages('读取另一课题的趋势曲线'));
    expect(lastProcessorRoute(second)?.assisted).toBe(false);
    expect(calls.at(-1)?.raw).not.toContain('外部通用方法参考');
    expect(calls.filter((call) => call.endpoint === adviser).map((call) => call.raw)).toEqual([
      guide?.raw,
      guide?.raw,
    ]);
    expect(calls.some((call) => call.endpoint === trusted)).toBe(false);
  });

  it('没有组内视觉时使用组内 OCR，不调用已配置的其他视觉端点', async () => {
    const storage = await mkdtemp(join(tmpdir(), 'srh-vision-ocr-test-'));
    try {
      const calls = wireMock(() => {
        throw new Error('OCR 不需要模型出站');
      });
      setOcrEngineForTests(async () => ({ text: secret, confidence: 90, engine: 'tesseract.js' }));
      const cfg = config({
        STORAGE_DIR: storage,
        LOCAL_VISION_MODEL: '',
        VISION_MODEL: 'other/public-vision',
        ADVISOR_VISION_MODEL: 'method-vision',
      });
      const image = await describeImage({ config: cfg } as AppContext, {
        projectId: 'project-test-only',
        bytes: Buffer.from(imageData.split(',')[1]!, 'base64'),
        mime: 'image/png',
        question: '这是什么？',
      });
      expect(image).toMatchObject({ mode: 'ocr', text: secret, confidence: 90 });
      expect(image.note).toContain('LOCAL_VISION_MODEL');
      expect(calls).toHaveLength(0);
    } finally {
      await rm(storage, { recursive: true, force: true });
    }
  });

  it('保护档用可定位的 OCR 表格单元格核对比较，屏蔽冲突的视觉描述', async () => {
    const storage = await mkdtemp(join(tmpdir(), 'srh-vision-table-test-'));
    try {
      const calls = wireMock(() => completion('这是表格。处理甲高于处理乙，单位是 cm。'));
      const cfg = config({ STORAGE_DIR: storage, LLM_API_KEY: '' });
      const ask = (question: string) =>
        describeImage({ config: cfg } as AppContext, {
          projectId: 'project-test-only',
          bytes: Buffer.from(imageData.split(',')[1]!, 'base64'),
          mime: 'image/png',
          question,
        });
      const reading = vi.fn(async () => ({
        text: '组别 位移 (mm)\n处理甲 4.5\n处理乙 5.5',
        confidence: 95,
        engine: 'tesseract.js' as const,
        words: [
          ['组别', 10, 10, 25],
          ['位移 (mm)', 100, 10, 65],
          ['处理甲', 11, 40, 38],
          ['4.5', 100, 40, 20],
          ['处理乙', 11, 70, 38],
          ['5.5', 100, 70, 20],
        ].map(([text, left, top, width]) => ({
          text: String(text),
          left: Number(left),
          top: Number(top),
          width: Number(width),
          height: 12,
          confidence: 95,
        })),
      }));
      setOcrEngineForTests(reading);
      const result = await ask('请比较处理甲和处理乙的方向和单位。');
      expect(result.mode).toBe('ocr');
      expect(result.text).toContain('处理甲 低于 处理乙');
      expect(result.text).toContain('单位都是 mm');
      expect(result.text).not.toContain('cm');
      expect(calls.map((call) => call.endpoint)).toEqual([local]);
      expect(reading.mock.calls).toHaveLength(1);

      calls.length = 0;
      expect((await ask('请从该表格比较处理甲和处理乙。')).mode).toBe('ocr');
      expect(calls).toHaveLength(0);

      setOcrEngineForTests(async () => ({
        text: '片段 4.5 5.5 mm',
        confidence: 76,
        engine: 'tesseract.js',
      }));
      const uncertain = await ask('请核对表格中处理乙和处理甲的比较方向。');
      expect(uncertain.text).toBe('片段 4.5 5.5 mm');
      expect(uncertain.note).toContain('比较方向仍需原表核验');

      const photo = await ask('请说一下照片里有什么。');
      expect(photo.mode).toBe('vision');
      expect(reading.mock.calls).toHaveLength(2);
    } finally {
      await rm(storage, { recursive: true, force: true });
    }
  });
  it('HTTP 200 只有隐藏推理时，切换到指定受托端；仅组内任务不做云回退', async () => {
    const cfg = config();
    let streaming = false;
    const calls = wireMock((wire) => {
      if (isPlan(wire)) return plan('local');
      if (wire.endpoint === trusted) return streaming ? streamResponse() : completion('可信端完成');
      return streaming
        ? new Response(
            'data: {"choices":[{"delta":{"reasoning_content":"private"}}]}\n\ndata: [DONE]\n\n',
            { headers: { 'content-type': 'text/event-stream' } },
          )
        : completion('');
    });
    const body = { model: 'virtual', messages: initialMessages() };
    expect(
      (await protectedClient(cfg).chat.completions.create(body)).choices[0]?.message.content,
    ).toBe('可信端完成');
    streaming = true;
    const stream = await protectedClient(cfg).chat.completions.create({ ...body, stream: true });
    let count = 0;
    for await (const chunk of stream) if (chunk.choices.length) count++;
    expect(count).toBeGreaterThan(0);
    calls.length = 0;
    await expect(
      protectedClient(cfg, true).chat.completions.create({ ...body, stream: true }),
    ).rejects.toMatchObject({ status: 502 });
    expect(calls.every((call) => call.endpoint === local)).toBe(true);
  });
  it('未解析的文件、远程图像引用在组内截停', async () => {
    const calls = wireMock(() => completion('unexpected'));
    const client = protectedClient(config());
    for (const part of [
      { type: 'file', file: { file_data: 'internal original' } },
      { type: 'image_url', image_url: { url: 'https://untrusted.invalid/original' } },
    ]) {
      await expect(
        client.chat.completions.create({
          model: 'virtual',
          messages: [{ role: 'user', content: [part] }] as Messages,
        }),
      ).rejects.toThrow();
    }
    expect(calls).toHaveLength(0);
  });
});
