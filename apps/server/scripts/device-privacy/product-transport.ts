import { createHash } from 'node:crypto';
import { createRestorer, restore } from '../../src/agents/llm/hybrid';

export type ModelRole = 'strong' | 'light' | 'adviser' | 'vision';
export type ModelStage =
  'setup' | 'literature' | 'protocol' | 'notebook' | 'figure' | 'conclusion' | 'publish';
export interface ModelEndpoint {
  provider: string;
  baseUrl: string;
  apiKey?: string;
  visibleToAdviser: boolean;
  role: ModelRole;
}

export interface Transmission {
  id: number;
  stage: ModelStage;
  attempt: number;
  inboundSdkRetry?: number;
  role: ModelRole;
  provider: string;
  visibleToAdviser: boolean;
  model: string;
  messages: unknown;
  request: Record<string, unknown>;
  wireBytes: number;
  wireResponse?: string;
  httpStatus?: number;
  elapsedMs?: number;
  usage?: unknown;
  responseText?: string;
  restoredText?: string;
  restoredPlaceholders?: number;
  error?: string;
}

interface MaskItem {
  placeholder: string;
  original: string;
  kind: string;
}

export function sha256(bytes: string | Buffer) {
  return createHash('sha256').update(bytes).digest('hex');
}

export function maskItems(values: readonly string[]): MaskItem[] {
  return [...new Set(values)]
    .filter((value) => value.trim())
    .sort((a, b) => b.length - a.length)
    .map((original, index) => ({ original, placeholder: `〔字段${index + 1}〕`, kind: 'term' }));
}

export interface StrongMask {
  items: MaskItem[];
  images: ReadonlyMap<string, Buffer>;
}

function visit(value: unknown, transform: (text: string) => string): unknown {
  if (typeof value === 'string') return transform(value);
  if (Array.isArray(value)) return value.map((item: unknown) => visit(item, transform));
  if (typeof value !== 'object' || value === null) return value;
  return Object.fromEntries(
    Object.entries(value).map(([key, item]) => [key, visit(item, transform)]),
  );
}

export function maskRequest(
  body: Record<string, unknown>,
  mask: StrongMask,
): Record<string, unknown> & { messages: unknown[] } {
  if (!Array.isArray(body.messages)) throw new Error('模型请求缺少 messages');
  const byLiteral = new Map(mask.items.map((item) => [item.original, item.placeholder]));
  const escaped = [...byLiteral.keys()].map((value) =>
    value.replace(/[.*+?^${}()|[\]\\]/gu, '\\$&'),
  );
  const literals = escaped.length ? new RegExp(escaped.join('|'), 'gu') : undefined;
  const messages = visit(body.messages, (text) => {
    if (text.startsWith('data:image/')) {
      const img = /^data:image\/png;base64,([\w+/=]+)$/u.exec(text);
      const bytes = img?.[1] && mask.images.get(sha256(Buffer.from(img[1], 'base64')));
      if (!bytes) throw new Error('脱敏强模型收到了未知合成图像');
      return `data:image/png;base64,${bytes.toString('base64')}`;
    }
    return literals ? text.replace(literals, (value) => byLiteral.get(value)!) : text;
  });
  if (!Array.isArray(messages)) throw new Error('消息转换失败');
  const instruction =
    '〔字段N〕是原文保密占位符。引用时请逐字保留占位符，不展开、不猜测被替代的值。';
  const first = messages[0] as { role?: string; content?: string } | undefined;
  if (first?.role === 'system' && typeof first.content === 'string') {
    first.content += '\n\n' + instruction;
    return { ...body, messages };
  }
  return {
    ...body,
    messages: [{ role: 'system', content: instruction }, ...messages],
  };
}

interface ReplyFragment {
  content?: string | null;
  reasoning?: string | null;
  reasoning_content?: string | null;
  tool_calls?: { index?: number; function?: { arguments?: string } }[];
}
interface Completion {
  usage?: unknown;
  choices?: {
    index?: number;
    delta?: ReplyFragment;
    message?: ReplyFragment;
    finish_reason?: string | null;
  }[];
}

function responseParts(body: string, streaming: boolean): Completion[] {
  const data = streaming
    ? body
        .split(/\r?\n/u)
        .filter((line) => line.startsWith('data:'))
        .map((line) => line.slice(5).trim())
        .filter((line) => line && line !== '[DONE]')
    : [body];
  return data.flatMap((entry) => {
    try {
      return [JSON.parse(entry) as Completion];
    } catch {
      return [];
    }
  });
}

function responseText(parts: Completion[]): string {
  return parts
    .flatMap((part) =>
      (part.choices ?? []).flatMap((choice) => {
        const entry = choice.delta ?? choice.message;
        if (!entry) return [];
        return [
          entry.content ?? '',
          ...(entry.tool_calls ?? []).map((tool) => tool.function?.arguments ?? ''),
        ];
      }),
    )
    .join('');
}

/** Passing all chunks through a per-field restorer handles tokens split across SSE events. */
export function restoreResponse(body: string, streaming: boolean, items: MaskItem[]) {
  const parts = responseParts(body, streaming);
  if (!parts.length || !items.length) return { body, count: 0 };
  const fields = new Map<
    string,
    { restorer: ReturnType<typeof createRestorer>; append: (value: string) => void }
  >();
  let count = 0;
  const transform = (value: string, path: string, set: (next: string) => void) => {
    if (!streaming) {
      const next = restore(value, items);
      for (const item of items) count += value.split(item.placeholder).length - 1;
      set(next);
      return;
    }
    const restorer = fields.get(path)?.restorer ?? createRestorer(items);
    const next = restorer.push(value);
    set(next);
    fields.set(path, {
      restorer,
      append: (tail) => set(next + tail),
    });
  };
  // Count only response replacements, including placeholders fragmented across chunks.
  const observed = new Map<string, string>();
  const tracked = (value: string, path: string, set: (next: string) => void) => {
    if (streaming) observed.set(path, (observed.get(path) ?? '') + value);
    transform(value, path, set);
  };
  for (const part of parts) {
    for (const [index, choice] of (part.choices ?? []).entries()) {
      const entry = choice.delta ?? choice.message;
      if (!entry) continue;
      const prefix = String(choice.index ?? index);
      for (const property of ['content', 'reasoning', 'reasoning_content'] as const) {
        const value = entry[property];
        if (typeof value === 'string') {
          tracked(value, `${prefix}/${property}`, (next) => (entry[property] = next));
        }
      }
      for (const [position, tool] of (entry.tool_calls ?? []).entries()) {
        const fn = tool.function;
        if (fn && typeof fn.arguments === 'string') {
          tracked(fn.arguments, `${prefix}/tool/${tool.index ?? position}`, (next) => {
            fn.arguments = next;
          });
        }
      }
    }
  }
  for (const { restorer, append } of fields.values()) append(restorer.flush());
  for (const value of observed.values()) {
    for (const item of items) count += value.split(item.placeholder).length - 1;
  }
  if (!count) return { body, count };
  return {
    body: streaming
      ? parts.map((part) => `data: ${JSON.stringify(part)}\n\n`).join('') + 'data: [DONE]\n\n'
      : JSON.stringify(parts[0]),
    count,
  };
}

type ActiveTrial = {
  stage: ModelStage;
  transmissions: Transmission[];
  mask?: StrongMask;
};

/** Isolated CLI transport: only experiment-specific virtual origins are intercepted. */
export function installModelRelay(
  endpoints: Readonly<Record<string, ModelEndpoint>>,
  active: () => ActiveTrial | undefined,
) {
  const networkFetch = globalThis.fetch;
  const baseUrl = (name: string) => `https://device-privacy-${name}.invalid/v1`;
  const byHost = new Map(
    Object.entries(endpoints).map(([name, endpoint]) => [
      new URL(baseUrl(name)).hostname,
      endpoint,
    ]),
  );
  const relay: typeof fetch = async (input, init) => {
    const url = new URL(input instanceof Request ? input.url : input);
    const endpoint = byHost.get(url.hostname);
    if (!endpoint) return networkFetch(input, init);
    const request = new Request(input, init);
    const path = /^\/v1\/(models|chat\/completions)$/u.exec(url.pathname)?.[1];
    if (!path) throw new Error('模型端点路径不在合成实验允许范围内');
    const headers = {
      'content-type': 'application/json',
      ...(endpoint.apiKey ? { authorization: `Bearer ${endpoint.apiKey}` } : {}),
    };
    const target = `${endpoint.baseUrl.replace(/\/+$/u, '')}/${path}`;
    const signal = AbortSignal.any([request.signal, AbortSignal.timeout(180_000)]);
    if (request.method === 'GET' && path === 'models')
      return networkFetch(target, { headers, signal, redirect: 'error' });
    const trial = active();
    if (request.method !== 'POST' || path !== 'chat/completions' || !trial)
      throw new Error('运行器没有活动的合成样本');
    const body = await request.text();
    if (Buffer.byteLength(body) > 20_000_000) throw new Error('模型请求超过 20 MB');
    const parsed = JSON.parse(body) as Record<string, unknown>;
    const mask = endpoint.role === 'strong' || endpoint.role === 'vision' ? trial.mask : undefined;
    const prepared = mask ? maskRequest(parsed, mask) : parsed;
    const outbound =
      typeof prepared.model === 'string' &&
      /^deepseek-(?:flash|v4-pro)$/u.test(prepared.model) &&
      prepared.thinking === undefined
        ? { ...prepared, thinking: { type: 'disabled' } }
        : prepared;
    const sent = JSON.stringify(outbound);
    const model = typeof outbound.model === 'string' ? outbound.model : '';
    const attempt =
      trial.transmissions.filter(
        (item) => item.stage === trial.stage && item.provider === endpoint.provider,
      ).length + 1;
    const transmission: Transmission = {
      id: trial.transmissions.length + 1,
      stage: trial.stage,
      attempt,
      ...(request.headers.has('x-stainless-retry-count')
        ? { inboundSdkRetry: Number(request.headers.get('x-stainless-retry-count')) }
        : {}),
      role: endpoint.role,
      provider: endpoint.provider,
      visibleToAdviser: endpoint.visibleToAdviser,
      model,
      messages: outbound.messages,
      request: outbound,
      wireBytes: Buffer.byteLength(sent),
    };
    trial.transmissions.push(transmission);
    const start = performance.now();
    try {
      const response = await networkFetch(target, {
        method: 'POST',
        headers,
        body: sent,
        signal,
        redirect: 'error',
      });
      transmission.httpStatus = response.status;
      const raw = await response.text();
      transmission.wireResponse = endpoint.apiKey
        ? raw.replaceAll(endpoint.apiKey, '[credential]')
        : raw;
      const contentType = response.headers.get('content-type') ?? 'application/json';
      const streaming = contentType.includes('text/event-stream');
      const parts = responseParts(raw, streaming);
      transmission.responseText = responseText(parts);
      transmission.usage = parts.findLast((part) => part.usage != null)?.usage;
      const restored =
        response.ok && mask ? restoreResponse(raw, streaming, mask.items) : undefined;
      if (restored) {
        transmission.restoredText = responseText(responseParts(restored.body, streaming));
        transmission.restoredPlaceholders = restored.count;
      }
      return new Response(restored?.body ?? raw, {
        status: response.status,
        statusText: response.statusText,
        headers: { 'content-type': contentType },
      });
    } catch (error) {
      transmission.error = error instanceof Error ? error.name : 'Error';
      throw error;
    } finally {
      transmission.elapsedMs = Math.round(performance.now() - start);
    }
  };
  globalThis.fetch = relay;
  return {
    baseUrl,
    close: () => {
      if (globalThis.fetch === relay) globalThis.fetch = networkFetch;
    },
  };
}
