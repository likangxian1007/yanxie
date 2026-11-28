import { COMPUTE_GATEWAY_PORT, type ComputeGatewayToken } from '@srh/shared';
import { api } from './api';

/**
 * 本机网关（docs/compute.md §5.1）：成员电脑上的算力节点开了 gateway 时，监听 127.0.0.1:47831。
 * 网页直接把「仅本地」的 AI 请求（以后还有语音转写）发给它，原文不经过服务器；
 * 检测不到或调用失败时，调用方回退到服务器路径。配对令牌由服务器按节点签发（12 小时）。
 */

export interface GatewayHealth {
  ok: boolean;
  app: string;
  nodeId: string | null;
  name: string | null;
  transcription?: boolean;
  /** 转写模型名与所在芯片（NPU / GPU / CPU），节点配置里有才给 */
  transcriptionModel?: string | null;
  transcriptionDevice?: string | null;
  services?: { kind: string; model: string | null; device: string | null }[];
}

const BASE = `http://127.0.0.1:${COMPUTE_GATEWAY_PORT}`;
const RECHECK_MS = 60_000;

let cached: { at: number; health: GatewayHealth | null } | null = null;
let pending: Promise<GatewayHealth | null> | null = null;
let token: ComputeGatewayToken | null = null;

/** 探测本机网关（结果缓存 1 分钟）；没有 / 不是研协节点 / 被浏览器拦下都返回 null */
export function detectGateway(force = false): Promise<GatewayHealth | null> {
  if (!force && cached && Date.now() - cached.at < RECHECK_MS)
    return Promise.resolve(cached.health);
  pending ??= (async () => {
    let health: GatewayHealth | null;
    try {
      const res = await fetch(`${BASE}/health`, {
        signal: AbortSignal.timeout(800),
        // 不声明 targetAddressSpace：新版 Chrome 把 127.0.0.1 归为 loopback，声明成 local 会被 CORS 拦下；
        // 127.0.0.1 本身是可信来源，https 页面访问它不算混合内容，浏览器按需弹出本地网络授权
      });
      const j = (await res.json()) as GatewayHealth;
      health = res.ok && j.app === 'srh-compute-node' && j.nodeId ? j : null;
    } catch {
      health = null;
    }
    cached = { at: Date.now(), health };
    pending = null;
    return health;
  })();
  return pending;
}

async function pairingToken(nodeId: string): Promise<string> {
  if (token && token.nodeId === nodeId && Date.parse(token.expiresAt) - Date.now() > 60_000)
    return token.token;
  token = await api.get<ComputeGatewayToken>('/compute/gateway/token', { query: { nodeId } });
  return token.token;
}

/** 带配对令牌请求本机网关；网关不在或服务器没开算力网络时抛错（调用方回退） */
export async function gatewayFetch(path: string, init: RequestInit = {}): Promise<Response> {
  const health = await detectGateway();
  if (!health?.nodeId) throw new Error('local gateway unavailable');
  const res = await fetch(`${BASE}${path}`, {
    ...init,
    headers: {
      ...(init.headers ?? {}),
      authorization: `Bearer ${await pairingToken(health.nodeId)}`,
    },
  });
  if (res.status === 401) token = null;
  return res;
}

/**
 * 用本机模型流式生成（OpenAI 兼容 chat/completions，SSE），逐块回调文本。
 * 返回 null 表示网关不可用（调用方回退服务器）；已经开始输出后的错误照常抛出。
 */
export async function gatewayChatStream(
  body: { messages: { role: string; content: string }[]; temperature?: number },
  onText: (chunk: string) => void,
  signal?: AbortSignal,
): Promise<boolean> {
  let res: Response;
  try {
    res = await gatewayFetch('/v1/chat/completions', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ ...body, stream: true }),
      ...(signal ? { signal } : {}),
    });
  } catch (err) {
    if (err instanceof DOMException && err.name === 'AbortError') throw err;
    return false;
  }
  if (!res.ok || !res.body) return false;
  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let buf = '';
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    buf += decoder.decode(value, { stream: true });
    let i;
    while ((i = buf.indexOf('\n')) >= 0) {
      const line = buf.slice(0, i).trim();
      buf = buf.slice(i + 1);
      if (!line.startsWith('data:')) continue;
      const data = line.slice(5).trim();
      if (!data || data === '[DONE]') continue;
      try {
        const j = JSON.parse(data) as { choices?: { delta?: { content?: string } }[] };
        const piece = j.choices?.[0]?.delta?.content;
        if (piece) onText(piece);
      } catch {
        // 不完整的分块：跳过
      }
    }
  }
  return true;
}

/** 语音转写：本机网关配了 whisper（OVMS）时直连；返回 null 表示不可用，调用方回退服务器 */
export async function gatewayTranscribe(
  form: FormData,
  signal?: AbortSignal,
): Promise<{ text: string } | null> {
  const health = await detectGateway();
  if (!health?.transcription) return null;
  try {
    const res = await gatewayFetch('/v1/audio/transcriptions', {
      method: 'POST',
      body: form,
      ...(signal ? { signal } : {}),
    });
    return res.ok ? ((await res.json()) as { text: string }) : null;
  } catch {
    return null;
  }
}

export function resetGatewayForTest() {
  cached = null;
  pending = null;
  token = null;
}
