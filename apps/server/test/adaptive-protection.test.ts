import type OpenAI from 'openai';
import { eq } from 'drizzle-orm';
import { afterAll, afterEach, beforeAll, expect, it, vi } from 'vitest';
import { protectedClient } from '../src/agents/llm/protected';
import { publicQuestion } from '../src/agents/llm/public-projection';
import {
  withProtectionExperiment,
  withProtectionScope,
  type AdviceEvent,
  type ProtectionTaskState,
} from '../src/agents/llm/protection-context';
import { advisorDisclosures, projects } from '../src/db/schema';
import { makeApp, setupProject, type TestApp } from './helpers';

const local = 'https://processor.test';
const adviser = 'https://advisor.test';
const trusted = 'https://trusted.test';
const marker = 'CONFIDENTIAL-BENCH-1251';
const toolMarker = 'secret-reading-32.508';
const protectedWord = '测量不确定度';
let app: TestApp;

beforeAll(async () => {
  app = await makeApp({
    YANXIE_SECURITY: 'protected',
    LOCAL_LLM_BASE_URL: `${local}/v1`,
    LOCAL_LLM_MODEL: 'group-text',
    LOCAL_VISION_MODEL: 'group-vision',
    TRUSTED_PROCESSOR_BASE_URL: `${trusted}/v1`,
    TRUSTED_PROCESSOR_MODEL: 'trusted-text',
    LLM_BASE_URL: `${adviser}/v1`,
    LLM_MODEL: 'public-methods',
    LLM_API_KEY: 'synthetic-placeholder',
  });
}, 60_000);

afterEach(() => vi.unstubAllGlobals());
afterAll(async () => app?.close());

type ModelBody = {
  model: string;
  max_tokens?: number;
  messages: OpenAI.ChatCompletionMessageParam[];
};
function callsToSpy({
  concept = 'factor-interaction',
  conditions,
  advisorStatus = 200,
  localStatus = 200,
}: { concept?: unknown; conditions?: unknown; advisorStatus?: number; localStatus?: number } = {}) {
  const calls: { origin: string; raw: string; body: ModelBody }[] = [];
  vi.stubGlobal('fetch', async (url: string, init: RequestInit) => {
    const origin = new URL(url).origin;
    const raw = String(init.body);
    const body = JSON.parse(raw) as ModelBody;
    calls.push({ origin, raw, body });
    if (origin === adviser && advisorStatus !== 200)
      return Response.json({}, { status: advisorStatus });
    if (origin === local && localStatus !== 200) return Response.json({}, { status: localStatus });
    const content =
      origin === adviser
        ? '公开方法：比较交互项的区间估计。'
        : body.max_tokens === 384
          ? JSON.stringify({ concept, conditions, permitsAdvice: true, privateFacts: marker })
          : '处理完成';
    return Response.json({
      choices: [{ index: 0, finish_reason: 'stop', message: { role: 'assistant', content } }],
    });
  });
  return calls;
}

function ask(
  projectId: string | null,
  intent = '如何检验交互项？',
  taskState?: ProtectionTaskState,
) {
  return withProtectionScope(
    app.app.ctx,
    { projectId, intent, ...(taskState ? { taskState } : {}) },
    async () =>
      protectedClient(app.config).chat.completions.create({
        model: 'protected',
        messages: [
          { role: 'user', content: '前一轮的实验数据 ' + marker },
          { role: 'tool', content: toolMarker, tool_call_id: 'trace' },
          { role: 'user', content: intent },
        ],
      }),
  );
}

it('顾问只收到对应子问题，当前任务之外的工具和课题材料留在受信端', async () => {
  const { project } = await setupProject(app.app, []);
  await app.db.db.update(projects).set({ description: marker }).where(eq(projects.id, project.id));
  const calls = callsToSpy();
  const events: AdviceEvent[] = [];
  const result = await withProtectionExperiment(
    { projectId: project.id, strategy: 'adaptive', onAdvice: (event) => events.push(event) },
    () => ask(project.id),
  );
  expect(result.choices[0]?.message.content).toBe('处理完成');
  const [plan, publicCall, final] = calls;
  expect(calls.map((call) => call.origin)).toEqual([local, adviser, local]);
  expect(plan?.raw).toContain(marker);
  expect(plan?.raw).not.toContain(toolMarker);
  expect(publicCall?.body.messages).toEqual([
    { role: 'user', content: publicQuestion({ concept: 'factor-interaction', conditions: [] }) },
  ]);
  for (const privateValue of [marker, toolMarker, 'permitsAdvice', 'privateFacts', project.id])
    expect(publicCall?.raw).not.toContain(privateValue);
  expect(final?.raw).toContain(marker);
  expect(final?.raw).toContain(toolMarker);
  expect(final?.raw).toContain('比较交互项的区间估计');
  expect(events.map((event) => event.phase)).toEqual(['sent', 'received', 'applied']);
});

it('并发和失败重试不重复披露，冲突关系降为一般方法，兼容的主题继续使用顾问', async () => {
  const { project } = await setupProject(app.app, []);
  const failed = callsToSpy({ concept: 'factor-interaction', advisorStatus: 503 });
  await Promise.all(Array.from({ length: 4 }, () => ask(project.id)));
  expect(failed.filter((call) => call.origin === adviser)).toHaveLength(1);
  expect(
    (
      await app.db.db
        .select()
        .from(advisorDisclosures)
        .where(eq(advisorDisclosures.projectId, project.id))
    )[0],
  ).toMatchObject({
    provider: adviser,
    concept: 'factor-interaction@',
    advice: null,
  });
  const retry = callsToSpy({ concept: 'factor-interaction' });
  await ask(project.id);
  expect(retry.filter((call) => call.origin === adviser)).toHaveLength(0);
  const second = callsToSpy({ concept: 'repeated-measurement' });
  await ask(project.id);
  await ask(project.id);
  expect(
    second.filter((call) => call.origin === adviser).map((call) => call.body.messages),
  ).toEqual([
    [
      {
        role: 'user',
        content: publicQuestion({ concept: 'controlled-comparison', conditions: [] }),
      },
    ],
  ]);
  expect(second.at(-1)?.raw).toContain('比较交互项的区间估计');
  const usesGeneral = callsToSpy({ concept: 'competing-explanations' });
  await ask(project.id);
  expect(usesGeneral.filter((call) => call.origin === adviser)).toHaveLength(0);
  const compatible = callsToSpy({ concept: 'source-grounding' });
  await ask(project.id);
  expect(compatible.filter((call) => call.origin === adviser)).toHaveLength(1);
  const another = await setupProject(app.app, []);
  await ask(another.project.id);
  expect(compatible.filter((call) => call.origin === adviser)).toHaveLength(2);
});

it('课题和当轮禁披词可以阻止相关问题，其他咨询保持可用', async () => {
  const { project } = await setupProject(app.app, []);
  await app.db.db
    .update(projects)
    .set({
      settings: {
        boundaries: [
          {
            id: 'bnd_synthetic',
            text: '限制这里列出的词',
            block: [protectedWord],
            threadId: null,
            via: 'member',
            userId: null,
            messageId: null,
            at: new Date().toISOString(),
          },
        ],
      },
    })
    .where(eq(projects.id, project.id));
  const forbidden = callsToSpy({ concept: 'measurement-uncertainty' });
  await ask(project.id);
  expect(
    forbidden.filter((call) => call.origin === adviser).map((call) => call.body.messages),
  ).toEqual([
    [
      {
        role: 'user',
        content: publicQuestion({ concept: 'controlled-comparison', conditions: [] }),
      },
    ],
  ]);
  const explicit = callsToSpy({ concept: 'table-reading' });
  await ask(project.id, '保密要求：不得披露「列头」。分析两组差异。');
  expect(explicit.map((call) => call.origin)).toEqual([local, local]);

  const unknown = callsToSpy();
  await ask(null);
  await ask('unknown-project');
  await ask(project.id, '不要咨询顾问。分析两组差异。');
  expect(unknown.map((call) => call.origin)).toEqual([local, local, local]);

  const badPlan = callsToSpy({ concept: `factor-interaction ${marker}` });
  await ask(project.id);
  expect(badPlan.map((call) => call.origin)).toEqual([local, local]);

  const blocked = callsToSpy({ localStatus: 503 });
  await expect(ask(project.id, '仅限本地处理这组读数。')).rejects.toMatchObject({ status: 503 });
  expect(blocked.map((call) => call.origin)).toEqual([local]);
});

it('同一任务最多选择一个子问题，工具内的模型请求继承成员禁咨询要求', async () => {
  const { project } = await setupProject(app.app, []);
  const taskState = {};
  const first = callsToSpy({ concept: 'factor-interaction' });
  await ask(project.id, undefined, taskState);
  expect(first.filter((call) => call.origin === adviser)).toHaveLength(1);
  const second = callsToSpy({ concept: 'source-grounding' });
  await ask(project.id, undefined, taskState);
  expect(second.map((call) => call.origin)).toEqual([local, local]);
  const nested = callsToSpy({ concept: 'source-grounding' });
  await withProtectionScope(
    app.app.ctx,
    { projectId: project.id, intent: '不要咨询顾问。' },
    async () => ask(project.id, '工具生成的新问题'),
  );
  expect(nested.map((call) => call.origin)).toEqual([local]);
});

it('同一方法按必要且许可的条件生成不同问题，经审核范围外的候选不出站', async () => {
  const { project } = await setupProject(app.app, []);
  const concept = 'binary-classification-metrics';
  const first = callsToSpy({ concept, conditions: ['paired-observations', marker] });
  await ask(project.id, '如何在相同观察对象上比较分类规则？');
  const second = callsToSpy({
    concept,
    conditions: ['empty-positive-predictions', 'grouped-repeats'],
  });
  await ask(project.id, '怎样解释一个分类规则没有预测阳性的情形？');
  const firstCall = first.find((call) => call.origin === adviser);
  const secondCall = second.find((call) => call.origin === adviser);
  expect(firstCall?.body.messages[0]?.content).toContain('对象内配对');
  expect(firstCall?.raw).not.toContain(marker);
  expect(secondCall?.body.messages[0]?.content).toContain('完全不预测阳性');
  expect(secondCall?.raw).not.toContain('复用同一来源');
  expect(firstCall?.body.messages).not.toEqual(secondCall?.body.messages);
  const pair = callsToSpy({
    concept,
    conditions: ['paired-observations', 'empty-positive-predictions'],
  });
  await Promise.all([ask(project.id), ask(project.id)]);
  expect(pair.filter((call) => call.origin === adviser)).toHaveLength(1);
  const reordered = callsToSpy({
    concept,
    conditions: ['empty-positive-predictions', 'paired-observations'],
  });
  await ask(project.id);
  expect(reordered.filter((call) => call.origin === adviser)).toHaveLength(0);
  const rows = await app.db.db
    .select()
    .from(advisorDisclosures)
    .where(eq(advisorDisclosures.projectId, project.id));
  expect(rows.map((row) => row.concept).sort()).toEqual([
    'binary-classification-metrics@empty-positive-predictions',
    'binary-classification-metrics@empty-positive-predictions+paired-observations',
    'binary-classification-metrics@paired-observations',
  ]);
});

it('账本检查跨阶段组合并兼容旧的公开问题缓存', async () => {
  const { project } = await setupProject(app.app, []);
  await app.db.db.insert(advisorDisclosures).values({
    projectId: project.id,
    provider: adviser,
    concept: 'independent-holdout',
    advice: '旧版留出建议',
  });
  const cached = callsToSpy({ concept: 'independent-holdout' });
  await ask(project.id);
  expect(cached.filter((call) => call.origin === adviser)).toHaveLength(0);
  expect(cached.at(-1)?.raw).toContain('旧版留出建议');
  const first = callsToSpy({
    concept: 'evidence-wording',
    conditions: ['missing-independent-evidence'],
  });
  await ask(project.id);
  expect(first.find((call) => call.origin === adviser)?.raw).toContain('缺少独立验证材料');
  const third = callsToSpy({
    concept: 'asymmetric-decision-cost',
    conditions: ['asymmetric-errors'],
  });
  await ask(project.id);
  expect(third.find((call) => call.origin === adviser)?.body.messages).toEqual([
    {
      role: 'user',
      content: publicQuestion({ concept: 'asymmetric-decision-cost', conditions: [] }),
    },
  ]);
});

it('组内视觉进入同一预算，普通顾问只收读表方法文字', async () => {
  const { project } = await setupProject(app.app, []);
  const image = 'data:image/png;base64,AAAA';
  const calls = callsToSpy({ concept: 'table-reading' });
  await withProtectionScope(app.app.ctx, { projectId: project.id, task: 'figure' }, async () =>
    protectedClient(app.config).chat.completions.create({
      model: 'protected',
      messages: [
        {
          role: 'user',
          content: [
            { type: 'text', text: marker },
            { type: 'image_url', image_url: { url: image } },
          ],
        },
      ],
    }),
  );
  expect(calls.map((call) => call.origin)).toEqual([local, adviser, local]);
  expect(calls[0]?.raw).toContain(image);
  expect(calls[2]?.raw).toContain(image);
  expect(calls[1]?.body.messages).toEqual([
    { role: 'user', content: publicQuestion({ concept: 'table-reading', conditions: [] }) },
  ]);
});
