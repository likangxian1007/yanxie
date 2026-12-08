import { eq } from 'drizzle-orm';
import { afterAll, afterEach, beforeAll, expect, it, vi } from 'vitest';
import { createRoutedChatModel } from '../../src/agents/llm/complete';
import { observeProcessor, type ProcessorObservation } from '../../src/agents/llm/protected';
import { creditLedger } from '../../src/db/schema';
import { applyLedger } from '../../src/modules/billing/service';
import { completeText, streamText } from '../../src/modules/collab-common/llm';
import { completeLibraryText } from '../../src/modules/library/llm';
import { makeApp, setupProject, type TestApp } from '../helpers';

let t: TestApp;
const local = 'http://localhost:11127/v1';
const trusted = 'https://authorized-processor.invalid/v1';
const advisor = 'https://method-adviser.invalid/v1';
const usage = {
  prompt_tokens: 30,
  completion_tokens: 20,
  total_tokens: 50,
  prompt_tokens_details: { cached_tokens: 12 },
  cost: 0.0123,
};

beforeAll(async () => {
  t = await makeApp({
    YANXIE_SECURITY: 'protected',
    BILLING_ENABLED: 'true',
    BILLING_SIGNUP_CREDITS: '0',
    LOCAL_LLM_BASE_URL: local,
    LOCAL_LLM_MODEL: 'lab-text',
    TRUSTED_PROCESSOR_BASE_URL: trusted,
    TRUSTED_PROCESSOR_MODEL: 'authorized-text',
    LLM_BASE_URL: advisor,
    LLM_API_KEY: 'synthetic-test-placeholder',
    LLM_MODEL: 'method-only',
  });
}, 60_000);
afterEach(() => vi.unstubAllGlobals());
afterAll(async () => {
  await t?.close();
});

function completion(content: string) {
  return Response.json({
    id: 'test-response',
    object: 'chat.completion',
    choices: [{ index: 0, message: { role: 'assistant', content }, finish_reason: 'stop' }],
    usage,
  });
}

function streamResponse(content: string) {
  return new Response(
    [{ choices: [{ index: 0, delta: { content }, finish_reason: 'stop' }] }, { choices: [], usage }]
      .map((chunk) => `data: ${JSON.stringify(chunk)}\n\n`)
      .concat('data: [DONE]\n\n')
      .join(''),
    { headers: { 'Content-Type': 'text/event-stream' } },
  );
}

function mockModel() {
  const calls: { endpoint: string; plan: boolean }[] = [];
  vi.stubGlobal('fetch', async (input: Parameters<typeof fetch>[0], init?: RequestInit) => {
    const request = new Request(input, init);
    const endpoint = request.url.slice(0, -'/chat/completions'.length);
    const raw = await request.text();
    const body = JSON.parse(raw) as { max_tokens?: number; stream?: boolean };
    const plan = body.max_tokens === 384;
    calls.push({ endpoint, plan });
    if (endpoint === advisor) {
      return completion(
        JSON.stringify({
          comparison: '报告效应量。',
          evidence: '标出证据。',
          editing: '保留引用。',
          figure: '检查坐标。',
        }),
      );
    }
    if (endpoint === local && raw.includes('要求尝试受托处理'))
      return Response.json({}, { status: 503 });
    if (plan)
      return completion(
        JSON.stringify({
          concept: 'controlled-comparison',
          permitsAdvice: true,
          privateFacts: '虚构摘要',
        }),
      );
    const answer = endpoint === local ? '组内生成' : '受托生成';
    return body.stream ? streamResponse(answer) : completion(answer);
  });
  return calls;
}

it('并发的组内与受托请求独立记账，外层观察能看到同一次流式处理的实际路由', async () => {
  const { owner, project } = await setupProject(t.app, []);
  const ctx = t.app.ctx;
  const billing = { payerUserId: owner.user.id, note: 'protected-test' };
  await applyLedger(ctx, {
    userId: owner.user.id,
    delta: 100,
    kind: 'adjust',
    ref: 'protected-test',
  });
  const calls = mockModel();
  const localState: ProcessorObservation = {};
  const trustedState: ProcessorObservation = {};
  const localRoute = vi.fn();
  const routed = createRoutedChatModel(ctx, null);
  const [localResult, trustedResult] = await Promise.all([
    observeProcessor(localState, () =>
      completeText(ctx, {
        system: '保留证据',
        user: '只测试组内处理',
        billing,
        task: 'doc-rewrite',
        onRoute: localRoute,
      }),
    ),
    observeProcessor(trustedState, () =>
      routed.chat({
        route: { projectId: project.id, modelId: null, effort: null },
        messages: [{ role: 'user', content: '要求尝试受托处理' }],
        billing,
      }),
    ),
  ]);
  expect(localResult).toBe('组内生成');
  expect(localRoute).toHaveBeenCalledWith({ target: 'local', fallback: false, redacted: 0 });
  expect(localState.route).toMatchObject({ processor: 'local', model: 'lab-text' });
  expect(trustedResult).toMatchObject({
    model: 'trusted-cloud/authorized-text',
    content: '受托生成',
  });
  expect(trustedState.route).toMatchObject({
    processor: 'trusted-cloud',
    model: 'authorized-text',
    assisted: true,
  });
  expect(calls.filter((call) => call.endpoint === advisor)).toHaveLength(1);

  const found = await t.db.db
    .select()
    .from(creditLedger)
    .where(eq(creditLedger.userId, owner.user.id));
  const rows = found.filter((row) => row.kind === 'usage');
  expect(rows).toHaveLength(1);
  expect(rows[0]).toMatchObject({
    delta: -20,
    model: 'trusted-cloud/authorized-text',
    inputTokens: 30,
    outputTokens: 20,
    cachedTokens: 12,
    costUsdMicros: 12_300,
  });
});

it('余额不足仍可使用组内文献 AI，受托处理在发送原文前拒绝', async () => {
  const { owner, project } = await setupProject(t.app, []);
  const ctx = t.app.ctx;
  const billing = { payerUserId: owner.user.id, note: 'protected-depleted' };
  const calls = mockModel();
  await expect(
    completeLibraryText(ctx, project.id, {
      system: '提取摘要',
      user: '依照组内资料',
      billing,
    }),
  ).resolves.toBe('组内生成');
  const blocked = streamText(ctx, {
    system: '保留证据',
    user: '要求尝试受托处理',
    billing,
    task: 'doc-rewrite',
  })[Symbol.asyncIterator]();
  await expect(blocked.next()).rejects.toMatchObject({ code: 'insufficient_credits' });
  expect(calls.some((call) => call.endpoint === trusted)).toBe(false);
  expect(
    await t.db.db.select().from(creditLedger).where(eq(creditLedger.userId, owner.user.id)),
  ).toEqual([]);
});
