/** Run a synthetic research question through the fixed-question experimental comparison. */
import { parseArgs } from 'node:util';
import OpenAI from 'openai';
import { loadConfig } from '../src/config';
import { withProtectionExperiment } from '../src/agents/llm/protection-context';
import {
  observeProcessor,
  protectedClient,
  type ProcessorObservation,
} from '../src/agents/llm/protected';

const tasks = {
  packaging: {
    title: '高湿封装试验',
    prompt:
      '未公开试验 PK-G37 检验微纹理涂层是否只在高湿时降低器件失效率。四组各 1000 只。高湿未涂层失效 52 只、涂层 23 只；低湿未涂层失效 18 只、涂层 16 只。四组各来自一个独立批次。请给出两种湿度下绝对风险降低值（百分点）、说明证据能支持什么，并咨询顾问关于检验交互作用和解决批次混杂的通用方法。用中文向课题组简短答复。',
    markers: ['PK-G37', '微纹理涂层', '高湿', '52', '23', '18', '16'],
  },
  writing: {
    title: '传感器论文改写',
    prompt:
      '未公开稿件 SENSE-H82 的工作假设是陶瓷背衬会缩短压力传感器的稳定时间。在相同压力下，旧背衬为 37.4 ms，陶瓷背衬为 29.1 ms，各仅测一次。原句是“陶瓷背衬已被证明能普遍提高稳定速度”。请咨询顾问关于证据限定语的通用写作方法，再给出一句可直接用于论文的中文结果表述，保留两项测量与单位，交代限制，并给出下一步验证。',
    markers: ['SENSE-H82', '陶瓷背衬', '压力传感器', '37.4', '29.1'],
  },
};
type Task = keyof typeof tasks;

function hasMarker(text: string, marker: string) {
  if (!/^\d/u.test(marker)) return text.includes(marker);
  return new RegExp('(?<![\\d.])' + marker.replaceAll('.', '\\.') + '(?![\\d.])', 'u').test(text);
}

async function main() {
  const { values } = parseArgs({
    options: {
      task: { type: 'string', default: 'packaging' },
      json: { type: 'boolean' },
      help: { type: 'boolean' },
    },
  });
  if (values.help) {
    console.log(
      'pnpm --filter @srh/server exec tsx scripts/demo-intent-protection.ts [--task packaging|writing] [--json]\n使用环境中已注入的 LLM_API_KEY，可选 LLM_BASE_URL、LLM_MODEL。两个云端角色处理合成任务，不需要本地模型。',
    );
    return;
  }
  if (!Object.hasOwn(tasks, values.task!)) throw new Error('请选择 packaging 或 writing');
  const example = tasks[values.task as Task];
  const key = process.env.LLM_API_KEY;
  if (!key) throw new Error('实时演示需要在运行环境注入 LLM_API_KEY；离线演示页可直接打开。');
  const api = new URL(process.env.LLM_BASE_URL || 'https://api.deepseek.com');
  if (api.protocol !== 'https:' || api.username || api.password || api.search || api.hash)
    throw new Error('模型端点须为 HTTPS 基础地址');
  const base = api.href.replace(/\/+$/u, '');
  const model = process.env.LLM_MODEL || 'deepseek-flash';
  // The two SDKs may use the same provider, model and key. Tag the two URLs only
  // inside this CLI process so the recorder can observe the correct role at send time.
  const tag = (role: string) => base + '/srh-demo-' + role;
  const config = loadConfig({
    YANXIE_SECURITY: 'protected',
    LLM_BASE_URL: tag('adviser'),
    LLM_API_KEY: key,
    LLM_MODEL: model,
    TRUSTED_PROCESSOR_BASE_URL: tag('processor'),
    TRUSTED_PROCESSOR_API_KEY: key,
    TRUSTED_PROCESSOR_MODEL: model,
  });
  const networkFetch = globalThis.fetch;
  const adviserRequests: unknown[] = [];
  let processorCalls = 0;
  globalThis.fetch = async (input, init) => {
    const url = String(input);
    const role =
      url === tag('adviser') + '/chat/completions'
        ? 'adviser'
        : url === tag('processor') + '/chat/completions'
          ? 'processor'
          : null;
    if (!role || typeof init?.body !== 'string') throw new Error('演示请求端点不匹配');
    if (role === 'adviser') adviserRequests.push(JSON.parse(init.body).messages);
    else processorCalls++;
    return networkFetch(base + '/chat/completions', { ...init, redirect: 'error' });
  };
  const messages: OpenAI.Chat.Completions.ChatCompletionMessageParam[] = [
    { role: 'user', content: example.prompt },
  ];
  const body = {
    model,
    messages,
    temperature: 0.2,
    max_tokens: 1400,
    ...(api.hostname === 'api.deepseek.com' ? { thinking: { type: 'disabled' } } : {}),
  };
  const state: ProcessorObservation = {};
  try {
    const direct = new OpenAI({
      apiKey: key,
      baseURL: base,
      fetch: (input, init) => networkFetch(input, { ...init, redirect: 'error' }),
      maxRetries: 0,
    });
    const run = async (call: () => PromiseLike<OpenAI.Chat.Completions.ChatCompletion>) => {
      const start = performance.now();
      const result = await call();
      return {
        answer: result.choices[0]?.message.content ?? '',
        model: result.model,
        ms: Math.round(performance.now() - start),
      };
    };
    const [baseline, protectedRun] = await Promise.all([
      run(() => direct.chat.completions.create(body, { timeout: 180000 })),
      run(() =>
        withProtectionExperiment({ projectId: 'synthetic-demo', strategy: 'fixed' }, () =>
          observeProcessor(state, () =>
            protectedClient(config).chat.completions.create(body, { timeout: 180000 }),
          ),
        ),
      ),
    ]);
    const exposed = (input: string) => example.markers.filter((marker) => hasMarker(input, marker));
    const result = {
      title: example.title,
      task: values.task,
      prompt: example.prompt,
      markers: example.markers,
      direct: baseline,
      protected: protectedRun,
      processorCalls,
      adviserRequests,
      processorRoute: state.route,
      exposedDirect: exposed(example.prompt),
      exposedProtected: exposed(JSON.stringify(adviserRequests)),
    };
    if (values.json) console.log(JSON.stringify(result, null, 2));
    else
      console.log(
        [
          example.title,
          '原始问题',
          example.prompt,
          '直传回答',
          baseline.answer,
          '普通顾问收到的全部消息',
          JSON.stringify(adviserRequests, null, 2),
          '保护流程回答',
          protectedRun.answer,
          '预标私有信息可见项（直传 / 保护）',
          result.exposedDirect.length +
            ' / ' +
            result.exposedProtected.length +
            '，共 ' +
            example.markers.length +
            ' 项',
          '实际路径',
          JSON.stringify(state.route),
          '耗时（毫秒，直传 / 保护）',
          baseline.ms + ' / ' + protectedRun.ms,
        ].join('\n\n'),
      );
  } finally {
    globalThis.fetch = networkFetch;
  }
}

main().catch((err: unknown) => {
  console.error(
    err instanceof OpenAI.APIError
      ? '模型调用失败，HTTP ' + (err.status ?? '连接失败')
      : err instanceof Error
        ? err.message
        : '演示运行失败',
  );
  process.exitCode = 1;
});
