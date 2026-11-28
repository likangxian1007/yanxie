import { randomUUID } from 'node:crypto';
import type { ComputeHub } from './service';

/**
 * 推理中继（docs/compute.md §2）：把 OpenAI SDK 的一次 HTTP 请求变成发给节点的 `infer` 消息，
 * 再把节点回来的 infer.chunk / infer.done / infer.error 拼回一个 OpenAI 兼容的 HTTP 响应
 * （流式为 text/event-stream）。调用方（collab-common/llm.ts 等）拿到的就是普通的 OpenAI 客户端，
 * 不用关心请求其实跑在哪台机器上。
 */

/** 节点多久没有任何回包就算超时（模型冷启动可能要几十秒） */
export const FIRST_RESPONSE_MS = 60_000;

export interface InferHandler {
  chunk(data: unknown): void;
  done(response: unknown): void;
  error(message: string, status?: number): void;
  /** 节点断开等主站侧的失败 */
  fail(err: Error): void;
}

const enc = new TextEncoder();

function jsonResponse(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json' },
  });
}

function abortError(): Error {
  const e = new Error('Request was aborted.');
  e.name = 'AbortError';
  return e;
}

/** 从 OpenAI 流式分块里取输出 token 数与文本长度 */
function measure(data: unknown): { completion: number | null; chars: number } {
  const d = data as {
    usage?: { completion_tokens?: number } | null;
    choices?: { delta?: { content?: string | null } }[];
  };
  return {
    completion: d?.usage?.completion_tokens ?? null,
    chars: d?.choices?.[0]?.delta?.content?.length ?? 0,
  };
}

export function relayFetch(hub: ComputeHub, nodeId: string) {
  return async (input: string | URL | Request, init?: RequestInit): Promise<Response> => {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
    const path = new URL(url).pathname;
    const service = path.endsWith('/embeddings')
      ? ('embedding' as const)
      : path.endsWith('/chat/completions')
        ? ('llm' as const)
        : null;
    if (!service) return jsonResponse(404, { error: { message: `节点中继不支持 ${path}` } });
    const n = hub.live.get(nodeId);
    if (!n?.info) throw new Error('算力节点已离线');
    let body: Record<string, unknown>;
    try {
      body = JSON.parse(typeof init?.body === 'string' ? init.body : '{}') as Record<
        string,
        unknown
      >;
    } catch {
      return jsonResponse(400, { error: { message: '请求体不是 JSON' } });
    }
    const stream = body.stream === true;
    const signal = init?.signal ?? undefined;
    if (signal?.aborted) throw abortError();

    const id = randomUUID();
    const t0 = Date.now();
    let firstAt: number | null = null;
    let completion: number | null = null;
    let chars = 0;
    let settled = false;

    return new Promise<Response>((resolve, reject) => {
      let controller: ReadableStreamDefaultController<Uint8Array> | null = null;
      let started = false;
      const timer = setTimeout(() => {
        if (started) return;
        hub.send(n, { type: 'infer.cancel', id });
        finish();
        reject(new Error(`算力节点 ${Math.round(FIRST_RESPONSE_MS / 1000)} 秒内没有响应`));
      }, FIRST_RESPONSE_MS);
      timer.unref();

      const onAbort = () => {
        if (settled) return;
        hub.send(n, { type: 'infer.cancel', id });
        finish();
        if (started) controller?.error(abortError());
        else reject(abortError());
      };
      signal?.addEventListener('abort', onAbort, { once: true });

      function finish() {
        settled = true;
        clearTimeout(timer);
        signal?.removeEventListener('abort', onAbort);
        n!.inflight.delete(id);
      }

      function startStream() {
        if (started) return;
        started = true;
        clearTimeout(timer);
        resolve(
          new Response(
            new ReadableStream<Uint8Array>({
              start(c) {
                controller = c;
              },
              cancel() {
                if (!settled) {
                  hub.send(n!, { type: 'infer.cancel', id });
                  finish();
                }
              },
            }),
            { status: 200, headers: { 'content-type': 'text/event-stream' } },
          ),
        );
      }

      const handler: InferHandler = {
        chunk(data) {
          if (settled || !stream) return;
          firstAt ??= Date.now();
          const m = measure(data);
          if (m.completion !== null) completion = m.completion;
          chars += m.chars;
          startStream();
          controller?.enqueue(enc.encode(`data: ${JSON.stringify(data)}\n\n`));
        },
        done(response) {
          if (settled) return;
          finish();
          const end = Date.now();
          if (stream) {
            startStream();
            controller?.enqueue(enc.encode('data: [DONE]\n\n'));
            controller?.close();
            const out = completion ?? (chars ? Math.round(chars / 1.6) : 0);
            const genMs = end - (firstAt ?? t0);
            hub.recordSpeed(nodeId, out > 0 && genMs > 0 ? (out * 1000) / genMs : null);
          } else {
            const usage = (response as { usage?: { completion_tokens?: number } } | undefined)
              ?.usage;
            const out = usage?.completion_tokens ?? 0;
            // 嵌入请求没有输出 token，速度只对大模型有意义（嵌入由 embedLocal 自己记次数）
            if (service === 'llm')
              hub.recordSpeed(nodeId, out > 0 ? (out * 1000) / Math.max(end - t0, 1) : null);
            resolve(jsonResponse(200, response ?? {}));
          }
        },
        error(message, status) {
          if (settled) return;
          finish();
          const msg = message || '节点上的模型服务出错';
          if (started) controller?.error(new Error(msg));
          else
            resolve(
              jsonResponse(status && status >= 400 ? status : 502, { error: { message: msg } }),
            );
        },
        fail(err) {
          if (settled) return;
          finish();
          if (started) controller?.error(err);
          else reject(err);
        },
      };
      n.inflight.set(id, handler);
      if (!hub.send(n, { type: 'infer', id, service, body, stream })) {
        handler.fail(new Error('算力节点连接已关闭'));
      }
    });
  };
}
