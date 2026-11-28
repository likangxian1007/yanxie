import { detectGateway, gatewayFetch, type GatewayHealth } from '@/lib/local-gateway';
import { tr } from '@/lib/i18n';

/**
 * 组会录音转写（docs/compute.md §5.1）：录音文件从浏览器直接发给成员电脑上的本机网关
 * （127.0.0.1:47831 → OVMS Whisper，通常跑在 NPU 上），录音不经过研协服务器，
 * 只有转写出来的文字写进汇报。本机服务不在时不回退云端（录音属于原始数据）。
 */

export type LocalTranscriber =
  | { state: 'ready'; device: string | null; model: string | null; nodeName: string | null }
  | { state: 'no-gateway' }
  | { state: 'no-whisper'; nodeName: string | null };

export function transcriberFromHealth(health: GatewayHealth | null): LocalTranscriber {
  if (!health) return { state: 'no-gateway' };
  if (!health.transcription) return { state: 'no-whisper', nodeName: health.name };
  return {
    state: 'ready',
    device: health.transcriptionDevice ?? null,
    model: health.transcriptionModel ?? null,
    nodeName: health.name,
  };
}

export async function detectTranscriber(force = false): Promise<LocalTranscriber> {
  return transcriberFromHealth(await detectGateway(force));
}

/** 浏览器能直接交给 Whisper 的录音格式（OVMS 走 ffmpeg 之外的解码，wav/mp3/flac 最稳） */
export const AUDIO_ACCEPT = '.wav,.mp3,.m4a,.flac,.ogg,.webm,audio/*';
export const AUDIO_MAX_BYTES = 50 << 20;

export class TranscribeError extends Error {
  constructor(
    message: string,
    readonly kind: 'unavailable' | 'too-large' | 'failed',
  ) {
    super(message);
  }
}

export interface TranscribeResult {
  text: string;
  elapsedMs: number;
}

/** 发给本机网关转写；网关不在 / 没配 Whisper / 文件太大 / 转写失败都抛 TranscribeError */
export async function transcribeLocally(
  file: Blob,
  opts: { fileName?: string; model?: string | null; language?: string; signal?: AbortSignal } = {},
  now: () => number = () => performance.now(),
): Promise<TranscribeResult> {
  if (file.size > AUDIO_MAX_BYTES)
    throw new TranscribeError(tr('录音超过 50 MB，请先剪短或转成 mp3 再试。'), 'too-large');
  const t = transcriberFromHealth(await detectGateway());
  if (t.state !== 'ready') throw new TranscribeError(tr('本机转写服务未启动'), 'unavailable');
  const form = new FormData();
  form.append('file', file, opts.fileName ?? 'audio.wav');
  form.append('model', opts.model ?? t.model ?? 'whisper');
  if (opts.language) form.append('language', opts.language);
  const started = now();
  let res: Response;
  try {
    res = await gatewayFetch('/v1/audio/transcriptions', {
      method: 'POST',
      body: form,
      ...(opts.signal ? { signal: opts.signal } : {}),
    });
  } catch (err) {
    if (err instanceof DOMException && err.name === 'AbortError') throw err;
    throw new TranscribeError(tr('连不上本机转写服务'), 'unavailable');
  }
  if (!res.ok) {
    let detail = '';
    try {
      detail = ((await res.json()) as { error?: string }).error ?? '';
    } catch {
      // 不是 JSON：忽略
    }
    throw new TranscribeError(
      detail
        ? tr('转写失败：{detail}', { detail })
        : tr('转写失败（{status}）', { status: res.status }),
      res.status === 401 || res.status === 404 || res.status === 502 ? 'unavailable' : 'failed',
    );
  }
  const body = (await res.json()) as { text?: string };
  return { text: normalizeTranscript(body.text ?? ''), elapsedMs: now() - started };
}

/** Whisper 输出的首尾空白、连续空行收一收 */
export function normalizeTranscript(text: string): string {
  return text
    .replace(/\r\n?/gu, '\n')
    .replace(/[ \t]+\n/gu, '\n')
    .replace(/\n{3,}/gu, '\n\n')
    .trim();
}

/** 实时率 RTF = 处理用时 / 录音时长；越小越快。时长未知时返回 null */
export function realTimeFactor(elapsedMs: number, durationSec: number | null): number | null {
  if (!durationSec || durationSec <= 0 || !Number.isFinite(durationSec)) return null;
  return elapsedMs / 1000 / durationSec;
}

export function formatSeconds(sec: number): string {
  if (sec < 60) return tr('{n} 秒', { n: sec < 10 ? sec.toFixed(1) : Math.round(sec) });
  const m = Math.floor(sec / 60);
  const s = Math.round(sec % 60);
  return tr('{m} 分 {s} 秒', { m, s });
}

export function formatBytes(n: number): string {
  if (n < 1024 * 1024) return `${Math.max(1, Math.round(n / 1024))} KB`;
  return `${(n / 1024 / 1024).toFixed(1)} MB`;
}

export interface TranscriptMeta {
  fileName: string;
  durationSec: number | null;
  elapsedMs: number;
  device: string | null;
  date?: Date;
}

/** 一行来源说明：在哪块芯片上、录音多长、用了多久 */
export function transcriptCaption(meta: TranscriptMeta): string {
  const parts = [
    meta.device ? tr('本机 {device} 转写', { device: meta.device }) : tr('本机转写'),
    meta.fileName,
  ];
  if (meta.durationSec) parts.push(tr('录音 {d}', { d: formatSeconds(meta.durationSec) }));
  parts.push(tr('用时 {t}', { t: formatSeconds(meta.elapsedMs / 1000) }));
  const rtf = realTimeFactor(meta.elapsedMs, meta.durationSec);
  if (rtf !== null) parts.push(tr('实时率 {r}', { r: rtf.toFixed(3) }));
  return parts.join(' · ');
}

/** 拼成追加到汇报末尾的一节 markdown */
export function transcriptSection(text: string, meta: TranscriptMeta, summary?: string): string {
  const lines = [`## ${tr('组会录音转写')}`, '', `> ${transcriptCaption(meta)}`, ''];
  if (summary?.trim())
    lines.push(`### ${tr('纪要')}`, '', summary.trim(), '', `### ${tr('原文')}`, '');
  lines.push(text.trim());
  return lines.join('\n');
}

export function appendSection(content: string, section: string): string {
  const head = content.replace(/\s+$/u, '');
  return head ? `${head}\n\n${section}\n` : `${section}\n`;
}

/** 浏览器读录音时长（读不出来返回 null，不影响转写） */
export function readAudioDuration(file: Blob, timeoutMs = 4000): Promise<number | null> {
  return new Promise((resolve) => {
    if (typeof Audio === 'undefined' || typeof URL.createObjectURL !== 'function')
      return resolve(null);
    const url = URL.createObjectURL(file);
    const audio = new Audio();
    const done = (v: number | null) => {
      clearTimeout(timer);
      URL.revokeObjectURL(url);
      resolve(v);
    };
    const timer = setTimeout(() => done(null), timeoutMs);
    audio.preload = 'metadata';
    audio.onloadedmetadata = () =>
      done(Number.isFinite(audio.duration) && audio.duration > 0 ? audio.duration : null);
    audio.onerror = () => done(null);
    audio.src = url;
  });
}

/** 用本机模型把转写稿整理成纪要的提示词（转写稿不出本机） */
export function minutesPrompt(transcript: string): { role: string; content: string }[] {
  return [
    {
      role: 'system',
      content: tr(
        '你是课题组的组会记录员。根据组会录音的转写稿整理纪要，用 Markdown，分「讨论要点」「结论与决定」「待办（负责人 / 截止）」三节，每节 3–8 条短句；转写稿里没有的内容不要编造，听不清的地方标「（待确认）」。只输出纪要本身。',
      ),
    },
    { role: 'user', content: transcript.slice(0, 20000) },
  ];
}

/** Qwen3 之类的模型会先输出 <think>…</think>，纪要里不要 */
export function stripThinking(text: string): string {
  return text.replace(/<think>[\s\S]*?(<\/think>|$)/gu, '').trim();
}
