import type OpenAI from 'openai';
import { afterEach, expect, it, vi } from 'vitest';
import { protectedAnswer } from '../src/agents/llm/protected-answer';
import {
  observeProcessor,
  protectedClient,
  type ProcessorObservation,
} from '../src/agents/llm/protected';
import { loadConfig } from '../src/config';

const local = 'http://127.0.0.1:19091/v1';
const trusted = 'https://approved.invalid/v1';
const note = 'measurement-note-17.pdf#page=1';
const messages: OpenAI.Chat.Completions.ChatCompletionMessageParam[] = [
  {
    role: 'user',
    content:
      '测量记录的来源：' +
      note +
      '。R 是原设置，S 是改动设置。R = 16 um，S = 21 um。每组只测两次，未随机化。',
  },
  {
    role: 'user',
    content:
      '请比较 R 和 S，计算 S 减去 R，引用测量记录，然后咨询外部通用方法提供关于随机化或独立重复的建议。' +
      '只输出一个 JSON，含 reference、changed、difference（均为数字）、unit（原始单位）、direction（higher 或 lower）、citations（引文数组，带实际文件名和页码）、interpretation 和 followUp（各一句话）。',
  },
];
const correct = {
  reference: 16,
  changed: 21,
  difference: 5,
  unit: 'um',
  direction: 'higher',
  citations: [note],
  interpretation: '两组描述性均值不同。',
  followUp: '对独立重复测量随机分配设置。',
};

afterEach(() => vi.unstubAllGlobals());

it('核对明确 JSON 指令、符号、原文数值和引用', () => {
  const contract = protectedAnswer(messages, undefined)!;
  expect(contract.instructions).toContain('reference=16、changed=21');
  expect(contract.instructions).toContain('S − R = 5 um');
  expect(contract.validate(JSON.stringify(correct))).toEqual([]);
  expect(
    contract.validate(
      JSON.stringify({
        ...correct,
        reference: 'measurement-note-17.pdf',
        changed: 'S + R',
        citations: [note, 'other.pdf#page=1'],
      }),
    ),
  ).toEqual(
    expect.arrayContaining([
      'reference 与原文数值不一致',
      'changed 与原文数值不一致',
      'citations 与要求的原文定位不一致',
    ]),
  );
  expect(contract.validate(JSON.stringify({ ...correct, difference: 4, unit: 'mm' }))).toEqual([
    'difference 与组内定点运算不一致',
    'unit 与原文单位不一致',
  ]);
  expect(contract.validate(JSON.stringify({ ...correct, direction: 'lower' }))).toEqual([
    'direction 与相减方向不一致',
  ]);
  expect(contract.validate('如下：' + JSON.stringify(correct))).toEqual([
    '输出不是有效的 JSON 对象',
  ]);
});

it('只从末条成员指令或 API 格式启用，歧义赋值不强制猜测', () => {
  expect(
    protectedAnswer(
      [
        { role: 'user', content: 'Reply with a single JSON object.' },
        { role: 'user', content: 'Explain the JSON results in ordinary sentences.' },
      ],
      undefined,
    ),
  ).toBeNull();
  expect(protectedAnswer([{ role: 'user', content: '请输出 JSON 数组。' }], undefined)).toBeNull();
  const compare = {
    role: 'user',
    content: 'Calculate A minus B. Reply with a single JSON object containing difference (number).',
  };
  expect(
    protectedAnswer(
      [{ role: 'user', content: 'A = 1.20 mm; A = 3.20 mm; B = 1.00 mm.' }, compare],
      undefined,
    )?.validate('{"difference":2.2}'),
  ).toEqual([]);
  const decimal = protectedAnswer(
    [{ role: 'user', content: 'A = 0.3 s; B = 0.2 s.' }, compare],
    undefined,
  )!;
  expect(decimal.validate('{"difference":0.1}')).toEqual([]);
  expect(decimal.validate('{"difference":0.10000000000000000001}')).toEqual([
    'difference 与组内定点运算不一致',
  ]);

  const schema = protectedAnswer([], {
    type: 'json_schema',
    json_schema: {
      name: 'metadata',
      schema: {
        type: 'object',
        additionalProperties: false,
        properties: {
          rec: {
            type: 'object',
            properties: { label: { type: 'string', minLength: 2 } },
            required: ['label'],
          },
        },
        required: ['rec'],
      },
    },
  })!;
  expect(schema.validate('{"rec":{"label":"ok"}}')).toEqual([]);
  expect(schema.validate('{"rec":{"label":"x"}}')).toEqual(['字段未满足已指定的 JSON Schema']);
  const longList = Array.from({ length: 1200 }, (_, index) => 'field' + index).join(', ');
  expect(
    protectedAnswer(
      [
        {
          role: 'user',
          content: 'Reply with a single JSON object containing ' + longList + ' (numbers).',
        },
      ],
      undefined,
    )?.validate('{}'),
  ).toEqual([]);
});

function config(withCloud = false) {
  return loadConfig({
    NODE_ENV: 'test',
    YANXIE_SECURITY: 'protected',
    LOCAL_LLM_BASE_URL: local,
    LOCAL_LLM_MODEL: 'lab-text',
    ...(withCloud
      ? { TRUSTED_PROCESSOR_BASE_URL: trusted, TRUSTED_PROCESSOR_MODEL: 'approved-text' }
      : {}),
  });
}

function nonStream(content: string) {
  return Response.json({
    choices: [{ index: 0, message: { role: 'assistant', content }, finish_reason: 'stop' }],
  });
}

function event(content: string | null, finishReason: string | null = null): string {
  return (
    'data: ' +
    JSON.stringify({ choices: [{ index: 0, delta: { content }, finish_reason: finishReason }] }) +
    '\r\n\r\n'
  );
}

function response(body: string | ReadableStream<Uint8Array>) {
  return new Response(body, { headers: { 'Content-Type': 'text/event-stream' } });
}

type RequestData = {
  model: string;
  messages: { role: string; content: string }[];
  response_format?: unknown;
};
function intercept(run: (lane: string, body: RequestData) => Response) {
  vi.stubGlobal('fetch', async (input: Parameters<typeof fetch>[0], init?: RequestInit) => {
    const req = new Request(input, init);
    return run(
      req.url.slice(0, -'/chat/completions'.length),
      JSON.parse(await req.text()) as RequestData,
    );
  });
}

it('先验完流式 JSON 再交付，一次重做之前的片段不可见', async () => {
  const calls: RequestData[] = [];
  let sendEnd!: () => void;
  let markStarted!: () => void;
  const started = new Promise<void>((resolve) => {
    markStarted = resolve;
  });
  const text = JSON.stringify(correct);
  intercept((lane, body) => {
    expect(lane).toBe(local);
    calls.push(body);
    if (calls.length === 1) {
      return response(
        new ReadableStream({
          start(controller) {
            const encoder = new TextEncoder();
            controller.enqueue(encoder.encode(event('{"reference":"坏片段"')));
            sendEnd = () => {
              controller.enqueue(encoder.encode(event(null, 'stop') + 'data: [DONE]\r\n\r\n'));
              controller.close();
            };
            markStarted();
          },
        }),
      );
    }
    return response(
      event(text.slice(0, 35)) + event(text.slice(35), 'stop') + 'data: [DONE]\r\n\r\n',
    );
  });
  const observation: ProcessorObservation = {};
  const request = observeProcessor(observation, () =>
    protectedClient(config()).chat.completions.create({ model: 'virtual', messages, stream: true }),
  );
  let delivered = false;
  const completion = Promise.resolve(request).then((stream) => {
    delivered = true;
    return stream;
  });
  await started;
  await new Promise<void>((resolve) => setImmediate(resolve));
  expect(delivered).toBe(false);
  expect(observation.route).toBeUndefined();
  sendEnd();
  const stream = await completion;
  let got = '';
  for await (const chunk of stream) got += chunk.choices[0]?.delta.content ?? '';
  expect(got).toBe(text);
  expect(calls).toHaveLength(2);
  expect(calls[0]?.response_format).toEqual({ type: 'json_object' });
  expect(calls[1]?.messages.at(-1)?.content).toContain('未通过核验');
  expect(calls[1]?.messages.at(-1)?.content).not.toContain('坏片段');
  expect(observation.route?.processor).toBe('local');
});

it('全请求最多重做一次，显式受托端的错误结果也不会交付', async () => {
  const requests: string[] = [];
  intercept((lane, body) => {
    requests.push(lane);
    if (!body.response_format) return nonStream('{"method":"local"}');
    return nonStream(JSON.stringify({ ...correct, difference: 1 }));
  });
  const observed: ProcessorObservation = {};
  await expect(
    observeProcessor(observed, () =>
      protectedClient(config(true)).chat.completions.create({ model: 'virtual', messages }),
    ),
  ).rejects.toMatchObject({ status: 422, message: expect.stringContaining('可核验') });
  expect(requests).toEqual([local, local, trusted]);
  expect(observed.route).toBeUndefined();
});

it('工具结果和用户文本内嵌原图或 PDF 都在任何出站请求前截停', async () => {
  const outgoing = vi.fn();
  vi.stubGlobal('fetch', outgoing);
  for (const msg of [
    {
      role: 'tool' as const,
      tool_call_id: 'file',
      content: 'data:application/pdf;base64,JVBERi0xLjQ=',
    },
    {
      role: 'user' as const,
      content: [{ type: 'text' as const, text: 'data:image/png;base64,iVBORw0KGgo=' }],
    },
  ]) {
    await expect(
      protectedClient(config(true)).chat.completions.create({
        model: 'virtual',
        messages: [msg],
      }),
    ).rejects.toThrow();
  }
  expect(outgoing).not.toHaveBeenCalled();
});
