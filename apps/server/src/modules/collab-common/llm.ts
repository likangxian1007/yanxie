import { ApiError, type HybridPrivacy, type HybridTask } from '@srh/shared';
import type { AppContext } from '../../context';
import type { ProtectionScope } from '../../agents/llm/protection-context';
import { createLlmClient, type LlmClient } from '../../agents/llm/client';
import { isDeepSeekUrl } from '../../agents/llm/registry';
import {
  createRestorer,
  decide,
  localAvailable,
  localSystemSuffix,
  recordCall,
  redact,
  REDACT_NOTE,
  restore,
  stripThink,
  type HybridDecision,
  type LocalTarget,
  type Owner,
} from '../../agents/llm/hybrid';
import { computeFor } from '../compute/service';
import { completionUsage, modelUsage } from '../billing/model-usage';
import type { BillingContext, ProviderRef } from '../billing/service';

/**
 * 协作模块用的 LLM 调用（DeepSeek，OpenAI 兼容接口）。
 * 带 task 的调用走混合 AI 分流（agents/llm/hybrid.ts）：本地优先的任务交给本机模型，
 * 走云端的调用在配置了本地模型时先脱敏、回来再还原。
 */
export interface CompleteInput {
  system: string;
  user: string;
  /** true = 用推理模型（组会汇报、规划） */
  reasoning?: boolean;
  temperature?: number;
  maxTokens?: number;
  signal?: AbortSignal;
  /** 计费：谁付钱（不传则不计费）。走的是 .env 主 provider，属于平台 provider */
  billing?: BillingContext;
  /** 混合 AI：任务类型（不传 = 只走云端，与以前一样） */
  task?: HybridTask;
  /** local_only = 只用本机模型 */
  privacy?: HybridPrivacy;
  protection?: Pick<ProtectionScope, 'intent' | 'task'>;
  /** 告诉调用方这次实际走了哪边（流式接口用来写响应头） */
  onRoute?: (info: { target: 'local' | 'cloud'; fallback: boolean; redacted: number }) => void;
}

function envProvider(ctx: AppContext): ProviderRef {
  return { id: isDeepSeekUrl(ctx.config.LLM_BASE_URL) ? 'deepseek' : 'default', source: 'env' };
}

function finalRoute(
  ctx: AppContext,
  meter: ReturnType<typeof modelUsage>,
  fallback: boolean,
  redacted: number,
) {
  const actual = meter.route;
  return {
    target: actual?.processor === 'local' ? ('local' as const) : ('cloud' as const),
    fallback: actual
      ? actual.processor === 'trusted-cloud' &&
        Boolean(ctx.config.LOCAL_LLM_BASE_URL && ctx.config.LOCAL_LLM_MODEL)
      : fallback,
    redacted,
  };
}

const clients = new WeakMap<AppContext, LlmClient | null>();

function client(ctx: AppContext): LlmClient {
  if (!clients.has(ctx)) clients.set(ctx, createLlmClient(ctx.config));
  const c = clients.get(ctx);
  if (!c)
    throw new ApiError(
      'llm_unavailable',
      '还没有配置大模型 API Key（LLM_API_KEY），AI 功能暂不可用',
    );
  return c;
}

/** 测试注入：替换某个 ctx 的 LLM 客户端（null = 未配置） */
export function setLlmClientForTest(ctx: AppContext, c: LlmClient | null) {
  clients.set(ctx, c);
}

export function llmAvailable(ctx: AppContext): boolean {
  if (!clients.has(ctx)) clients.set(ctx, createLlmClient(ctx.config));
  return clients.get(ctx) !== null || localAvailable(ctx.config);
}

function wrap(err: unknown): never {
  if (err instanceof ApiError) throw err;
  if (err instanceof Error && err.name === 'AbortError') throw err;
  const status = (err as { status?: number }).status;
  if (status === 401 || status === 403) {
    throw new ApiError(
      'llm_unavailable',
      '大模型 API Key 无效或已过期，请在服务器 .env 里更新 LLM_API_KEY',
    );
  }
  if (status === 429) throw new ApiError('rate_limited', '大模型调用太频繁了，请稍等片刻再试');
  if (status === 402) throw new ApiError('llm_unavailable', '大模型账户余额不足，请充值后再试');
  throw new ApiError('llm_unavailable', '大模型暂时不可用，请稍后再试');
}

function isAbort(err: unknown, signal?: AbortSignal) {
  return Boolean(signal?.aborted) || (err instanceof Error && err.name === 'AbortError');
}

/** 调用归属：算力网络只把本人的节点、或这个课题共享的节点当作候选 */
function ownerOf(input: CompleteInput): Owner | undefined {
  if (!input.billing) return undefined;
  return { userId: input.billing.payerUserId ?? null, projectId: input.billing.projectId ?? null };
}

async function route(ctx: AppContext, input: CompleteInput): Promise<HybridDecision | null> {
  if (ctx.config.YANXIE_SECURITY === 'protected' && input.privacy !== 'local_only') return null;
  if (!input.task && input.privacy === 'local_only')
    return decide(ctx.config, 'doc-generate', input.user.length, 'local_only', {
      owner: ownerOf(input),
    });
  if (!input.task) return null;
  const owner = ownerOf(input);
  return decide(
    ctx.config,
    input.task,
    input.system.length + input.user.length,
    input.privacy ?? 'auto',
    owner ? { owner } : {},
  );
}

/** 云端花费计入当日预算（算力网络策略 maxCloudSpendPerDay） */
function noteSpend(ctx: AppContext, input: CompleteInput, model: string, i: number, o: number) {
  const userId = input.billing?.payerUserId;
  if (userId && input.task) computeFor(ctx.config)?.noteCloudSpend(userId, model, i, o);
}

/** 云端调用前的脱敏（只在配置了本地模型、且开启 HYBRID_REDACT 时） */
async function prepareCloud(ctx: AppContext, input: CompleteInput) {
  if (
    ctx.config.YANXIE_SECURITY === 'protected' ||
    !input.task ||
    !localAvailable(ctx.config) ||
    !ctx.config.HYBRID_REDACT
  )
    return {
      system: input.system,
      user: input.user,
      items: [] as { placeholder: string; original: string; kind: string }[],
    };
  const owner = ownerOf(input);
  const r = await redact(ctx.config, [input.user], {
    ...(input.signal ? { signal: input.signal } : {}),
    ...(owner ? { owner } : {}),
  });
  return {
    system: r.items.length ? input.system + REDACT_NOTE : input.system,
    user: r.texts[0]!,
    items: r.items,
  };
}

// ---------------------------------------------------------------- 本地

async function completeLocal(input: CompleteInput, t: LocalTarget): Promise<string> {
  const t0 = Date.now();
  const res = await t.client.chat.completions.create(
    {
      model: t.model,
      messages: [
        { role: 'system', content: input.system + localSystemSuffix() },
        { role: 'user', content: input.user },
      ],
      temperature: input.temperature ?? 0.5,
      max_tokens: input.maxTokens ?? 2048,
    },
    { signal: input.signal },
  );
  recordCall({
    task: input.task!,
    target: 'local',
    model: t.model,
    fallback: false,
    redacted: 0,
    ms: Date.now() - t0,
    firstTokenMs: null,
    inputTokens: res.usage?.prompt_tokens ?? 0,
    outputTokens: res.usage?.completion_tokens ?? 0,
    ok: true,
    via: t.kind === 'node' ? t.name : null,
  });
  return stripThink(res.choices[0]?.message?.content ?? '').trim();
}

async function* streamLocal(input: CompleteInput, t: LocalTarget): AsyncGenerator<string> {
  const t0 = Date.now();
  const stream = await t.client.chat.completions.create(
    {
      model: t.model,
      messages: [
        { role: 'system', content: input.system + localSystemSuffix() },
        { role: 'user', content: input.user },
      ],
      temperature: input.temperature ?? 0.6,
      max_tokens: input.maxTokens ?? 2048,
      stream: true,
      stream_options: { include_usage: true },
    },
    { signal: input.signal },
  );
  let first: number | null = null;
  let inputTokens = 0;
  let outputTokens = 0;
  let chars = 0;
  // 去掉开头可能出现的空 <think></think>
  let head = '';
  let headDone = false;
  try {
    for await (const part of stream) {
      if (part.usage) {
        inputTokens = part.usage.prompt_tokens;
        outputTokens = part.usage.completion_tokens;
      }
      const delta = part.choices[0]?.delta?.content;
      if (!delta) continue;
      first ??= Date.now() - t0;
      chars += delta.length;
      if (headDone) {
        yield delta;
        continue;
      }
      head += delta;
      const t = head.trimStart();
      if (t.startsWith('<think>') ? !t.includes('</think>') : '<think>'.startsWith(t)) continue;
      headDone = true;
      const cleaned = stripThink(head).replace(/^\s+/u, '');
      if (cleaned) yield cleaned;
    }
    if (!headDone) {
      const cleaned = stripThink(head).trim();
      if (cleaned) yield cleaned;
    }
  } finally {
    recordCall({
      task: input.task!,
      target: 'local',
      model: t.model,
      fallback: false,
      redacted: 0,
      ms: Date.now() - t0,
      firstTokenMs: first,
      inputTokens,
      // 部分服务流式不报 usage：按约 1.6 字符 / token 估
      outputTokens: outputTokens || Math.round(chars / 1.6),
      ok: chars > 0,
      via: t.kind === 'node' ? t.name : null,
    });
  }
}

// ---------------------------------------------------------------- 入口

export async function completeText(ctx: AppContext, input: CompleteInput): Promise<string> {
  const d = await route(ctx, input);
  if (d?.target === 'local') {
    // 按调度顺序依次尝试本地算力（首选失败 → 下一个），都失败再按规则回退云端
    for (const t of d.locals) {
      d.log.attempt(t);
      try {
        const text = await completeLocal(input, t);
        d.log.done(true);
        input.onRoute?.({ target: 'local', fallback: false, redacted: 0 });
        return text;
      } catch (err) {
        if (isAbort(err, input.signal)) {
          d.log.done(false);
          throw err;
        }
        d.log.fail(t, err);
      }
    }
    if (!d.cloudAllowed) {
      d.log.exhausted(false);
      throw localError(new Error('本地算力全部失败'));
    }
    return completeCloud(ctx, input, true, d);
  }
  return completeCloud(ctx, input, d?.fallback ?? false, d);
}

function localError(err: unknown): ApiError {
  console.error('[hybrid] 本地模型调用失败', (err as Error).message);
  return new ApiError('llm_unavailable', '本地模型调用失败，内容设为仅本地处理，没有发往云端');
}

async function completeCloud(
  ctx: AppContext,
  input: CompleteInput,
  fallback: boolean,
  d?: HybridDecision | null,
): Promise<string> {
  if (d?.target === 'local') d.log.cloud(true);
  const c = client(ctx);
  const model = input.reasoning ? c.reasoningModel : c.model;
  const meter = modelUsage(ctx, input.billing, envProvider(ctx), {
    projectId: input.billing?.projectId ?? null,
    ...input.protection,
  });
  await meter.authorize();
  const prep = await prepareCloud(ctx, input);
  if (ctx.config.YANXIE_SECURITY !== 'protected')
    input.onRoute?.({ target: 'cloud', fallback, redacted: prep.items.length });
  const t0 = Date.now();
  try {
    const res = await meter.request(() =>
      c.client.chat.completions.create(
        {
          model,
          messages: [
            { role: 'system', content: prep.system },
            { role: 'user', content: prep.user },
          ],
          temperature: input.reasoning ? undefined : (input.temperature ?? 0.5),
          max_tokens: input.maxTokens ?? 4096,
        },
        { signal: input.signal },
      ),
    );
    const usage = completionUsage(res.usage);
    const route = finalRoute(ctx, meter, fallback, prep.items.length);
    const measuredModel = meter.route?.model ?? model;
    if (meter.route) input.onRoute?.(route);
    await meter.charge({ model: measuredModel, ...usage });
    if (input.task && (ctx.config.YANXIE_SECURITY !== 'protected' || meter.route))
      recordCall({
        task: input.task,
        ...route,
        model: measuredModel,
        ms: Date.now() - t0,
        firstTokenMs: null,
        inputTokens: usage.inputTokens,
        outputTokens: usage.outputTokens,
        ok: true,
      });
    if (route.target === 'cloud' && (ctx.config.YANXIE_SECURITY !== 'protected' || meter.route))
      noteSpend(ctx, input, measuredModel, usage.inputTokens, usage.outputTokens);
    d?.log.done(true);
    return restore(res.choices[0]?.message?.content?.trim() ?? '', prep.items);
  } catch (err) {
    d?.log.done(false);
    return wrap(err);
  }
}

export async function* streamText(ctx: AppContext, input: CompleteInput): AsyncIterable<string> {
  const d = await route(ctx, input);
  if (d?.target === 'local') {
    let lastErr: unknown = null;
    for (const t of d.locals) {
      let produced = false;
      d.log.attempt(t);
      try {
        input.onRoute?.({ target: 'local', fallback: false, redacted: 0 });
        for await (const piece of streamLocal(input, t)) {
          produced = true;
          yield piece;
        }
        d.log.done(true);
        return;
      } catch (err) {
        // 已经输出了一部分就不能再换别的算力重来
        if (produced || isAbort(err, input.signal)) {
          d.log.done(false);
          throw err instanceof ApiError ? err : localError(err);
        }
        d.log.fail(t, err);
        lastErr = err;
      }
    }
    if (!d.cloudAllowed) {
      d.log.exhausted(false);
      throw lastErr instanceof ApiError ? lastErr : localError(lastErr);
    }
    yield* streamCloud(ctx, input, true, d);
    return;
  }
  yield* streamCloud(ctx, input, d?.fallback ?? false, d);
}

async function* streamCloud(
  ctx: AppContext,
  input: CompleteInput,
  fallback: boolean,
  d?: HybridDecision | null,
): AsyncGenerator<string> {
  if (d?.target === 'local') d.log.cloud(true);
  const c = client(ctx);
  const model = input.reasoning ? c.reasoningModel : c.model;
  const meter = modelUsage(ctx, input.billing, envProvider(ctx), {
    projectId: input.billing?.projectId ?? null,
    ...input.protection,
  });
  await meter.authorize();
  const prep = await prepareCloud(ctx, input);
  if (ctx.config.YANXIE_SECURITY !== 'protected')
    input.onRoute?.({ target: 'cloud', fallback, redacted: prep.items.length });
  const t0 = Date.now();
  let stream;
  try {
    stream = await meter.request(() =>
      c.client.chat.completions.create(
        {
          model,
          messages: [
            { role: 'system', content: prep.system },
            { role: 'user', content: prep.user },
          ],
          temperature: input.reasoning ? undefined : (input.temperature ?? 0.6),
          max_tokens: input.maxTokens ?? 4096,
          stream: true,
          stream_options: { include_usage: true },
        },
        { signal: input.signal },
      ),
    );
  } catch (err) {
    d?.log.done(false);
    wrap(err);
  }
  const route = finalRoute(ctx, meter, fallback, prep.items.length);
  const measuredModel = meter.route?.model ?? model;
  if (meter.route) input.onRoute?.(route);
  const restorer = createRestorer(prep.items);
  let usage = completionUsage();
  let first: number | null = null;
  try {
    for await (const part of stream) {
      if (part.usage) usage = completionUsage(part.usage);
      const delta = part.choices[0]?.delta?.content;
      if (!delta) continue;
      first ??= Date.now() - t0;
      const out = restorer.push(delta);
      if (out) yield out;
    }
    const rest = restorer.flush();
    if (rest) yield rest;
  } finally {
    // 中途取消也按已产生的用量记账（拿不到 usage 时 tokens 为 0，不扣）
    await meter.charge({ model: measuredModel, ...usage });
    if (input.task && (ctx.config.YANXIE_SECURITY !== 'protected' || meter.route))
      recordCall({
        task: input.task,
        ...route,
        model: measuredModel,
        ms: Date.now() - t0,
        firstTokenMs: first,
        inputTokens: usage.inputTokens,
        outputTokens: usage.outputTokens,
        ok: first !== null,
      });
    if (route.target === 'cloud' && (ctx.config.YANXIE_SECURITY !== 'protected' || meter.route))
      noteSpend(ctx, input, measuredModel, usage.inputTokens, usage.outputTokens);
    d?.log.done(first !== null);
  }
}
