import { useCallback, useEffect, useRef, useState, type DragEvent } from 'react';
import {
  AudioLines,
  Cpu,
  FileAudio,
  RefreshCw,
  ShieldCheck,
  Sparkles,
  TriangleAlert,
  Upload,
  X,
} from 'lucide-react';
import { Badge, Button, Dialog, IconButton, Spinner, Textarea } from '@/components/ui';
import { cn } from '@/lib/cn';
import { gatewayChatStream } from '@/lib/local-gateway';
import { tr } from '@/lib/i18n';
import {
  AUDIO_ACCEPT,
  detectTranscriber,
  formatBytes,
  formatSeconds,
  minutesPrompt,
  readAudioDuration,
  realTimeFactor,
  stripThinking,
  transcribeLocally,
  TranscribeError,
  transcriptCaption,
  transcriptSection,
  type LocalTranscriber,
} from '../lib/transcribe';
import './transcribe.css';

type Phase =
  | { kind: 'idle' }
  | { kind: 'running'; file: File; startedAt: number; durationSec: number | null }
  | {
      kind: 'done';
      file: File;
      durationSec: number | null;
      elapsedMs: number;
      device: string | null;
    }
  | { kind: 'error'; message: string; unavailable: boolean };

/**
 * 「上传录音 → 本机转写」：录音只交给本机网关（NPU 上的 Whisper），转写稿可再用本机模型整理成纪要，
 * 确认后作为一节追加到汇报正文末尾。
 */
export function TranscribeDialog({
  open,
  onOpenChange,
  onInsert,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onInsert: (markdown: string) => void;
}) {
  const [svc, setSvc] = useState<LocalTranscriber | null>(null);
  const [checking, setChecking] = useState(false);
  const [phase, setPhase] = useState<Phase>({ kind: 'idle' });
  const [text, setText] = useState('');
  const [summary, setSummary] = useState('');
  const [summarizing, setSummarizing] = useState(false);
  const [summaryError, setSummaryError] = useState<string | null>(null);
  const [dragging, setDragging] = useState(false);
  const [liveSec, setLiveSec] = useState(0);
  const abort = useRef<AbortController | null>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  const check = useCallback(async (force: boolean) => {
    setChecking(true);
    try {
      setSvc(await detectTranscriber(force));
    } finally {
      setChecking(false);
    }
  }, []);

  useEffect(() => {
    if (!open) return;
    // 放到下一拍再查，避免在 effect 里同步 setState
    const id = setTimeout(() => void check(true), 0);
    return () => clearTimeout(id);
  }, [open, check]);

  // 转写中每 200ms 刷新一次计时
  const startedAt = phase.kind === 'running' ? phase.startedAt : null;
  useEffect(() => {
    if (startedAt === null) return;
    const id = setInterval(() => setLiveSec((performance.now() - startedAt) / 1000), 200);
    return () => clearInterval(id);
  }, [startedAt]);

  const reset = () => {
    abort.current?.abort();
    abort.current = null;
    setPhase({ kind: 'idle' });
    setText('');
    setSummary('');
    setSummaryError(null);
    setSummarizing(false);
  };

  const close = (next: boolean) => {
    if (!next) reset();
    onOpenChange(next);
  };

  const start = async (file: File) => {
    if (svc?.state !== 'ready') return;
    const ctrl = new AbortController();
    abort.current = ctrl;
    setText('');
    setSummary('');
    setSummaryError(null);
    const durationSec = await readAudioDuration(file);
    setLiveSec(0);
    setPhase({ kind: 'running', file, startedAt: performance.now(), durationSec });
    try {
      const res = await transcribeLocally(file, {
        fileName: file.name,
        model: svc.model,
        language: 'zh',
        signal: ctrl.signal,
      });
      setText(res.text);
      setPhase({ kind: 'done', file, durationSec, elapsedMs: res.elapsedMs, device: svc.device });
    } catch (err) {
      if (err instanceof DOMException && err.name === 'AbortError') {
        setPhase({ kind: 'idle' });
        return;
      }
      const unavailable = err instanceof TranscribeError && err.kind === 'unavailable';
      setPhase({
        kind: 'error',
        message: err instanceof Error ? err.message : String(err),
        unavailable,
      });
      if (unavailable) void check(true);
    } finally {
      abort.current = null;
    }
  };

  const pick = (files: FileList | null) => {
    const f = files?.[0];
    if (f) void start(f);
  };

  const onDrop = (e: DragEvent) => {
    e.preventDefault();
    setDragging(false);
    pick(e.dataTransfer.files);
  };

  const summarize = async () => {
    setSummarizing(true);
    setSummaryError(null);
    setSummary('');
    let acc = '';
    try {
      const ok = await gatewayChatStream(
        { messages: minutesPrompt(text), temperature: 0.3 },
        (c) => {
          acc += c;
          setSummary(stripThinking(acc));
        },
      );
      if (!ok) setSummaryError(tr('本机模型未启动，可以先插入原文，之后再整理。'));
    } catch (err) {
      setSummaryError(err instanceof Error ? err.message : String(err));
    } finally {
      setSummarizing(false);
    }
  };

  const insert = () => {
    if (phase.kind !== 'done') return;
    onInsert(
      transcriptSection(
        text,
        {
          fileName: phase.file.name,
          durationSec: phase.durationSec,
          elapsedMs: phase.elapsedMs,
          device: phase.device,
        },
        summary,
      ),
    );
    close(false);
  };

  const running = phase.kind === 'running';

  return (
    <Dialog
      open={open}
      onOpenChange={(v) => {
        if (!v && running) return;
        close(v);
      }}
      size="md"
      title={tr('组会录音转写')}
      description={tr('录音只在你的电脑上转写，不会上传到研协服务器；写进汇报的只有文字。')}
      footer={
        phase.kind === 'done' ? (
          <>
            <Button variant="ghost" onClick={reset}>
              {tr('换一个录音')}
            </Button>
            <Button variant="primary" disabled={!text.trim() || summarizing} onClick={insert}>
              {summary.trim() ? tr('插入纪要和原文') : tr('插入汇报')}
            </Button>
          </>
        ) : (
          <Button variant="ghost" disabled={running} onClick={() => close(false)}>
            {tr('关闭')}
          </Button>
        )
      }
    >
      <ServiceStrip svc={svc} checking={checking} onRecheck={() => void check(true)} />

      {phase.kind === 'idle' || phase.kind === 'error' ? (
        <>
          {phase.kind === 'error' && (
            <div
              role="alert"
              className="mb-3 flex items-start gap-2 rounded-lg border border-danger/30 bg-danger-soft/60 px-3 py-2.5 text-small text-fg"
            >
              <TriangleAlert
                size={16}
                strokeWidth={1.75}
                className="mt-0.5 shrink-0 text-danger"
                aria-hidden
              />
              <span className="min-w-0 flex-1 text-pretty">{phase.message}</span>
            </div>
          )}
          <button
            type="button"
            disabled={svc?.state !== 'ready'}
            onClick={() => inputRef.current?.click()}
            onDragOver={(e) => {
              e.preventDefault();
              if (svc?.state === 'ready') setDragging(true);
            }}
            onDragLeave={() => setDragging(false)}
            onDrop={onDrop}
            className={cn(
              'flex w-full flex-col items-center justify-center gap-2 rounded-xl border border-dashed px-4 py-8 text-center transition-colors',
              'border-line-strong bg-subtle/60 hover:border-accent hover:bg-accent-soft/30',
              'focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent',
              'disabled:cursor-not-allowed disabled:opacity-50 disabled:hover:border-line-strong disabled:hover:bg-subtle/60',
              dragging && 'border-accent bg-accent-soft/40',
            )}
          >
            <span className="grid size-10 place-items-center rounded-full bg-accent-soft text-accent-text">
              <Upload size={18} strokeWidth={1.75} aria-hidden />
            </span>
            <span className="text-body font-medium text-fg">{tr('选择或拖入组会录音')}</span>
            <span className="text-caption text-fg-subtle">
              {tr('支持 wav、mp3、m4a、flac，单个不超过 50 MB')}
            </span>
          </button>
          <input
            ref={inputRef}
            type="file"
            accept={AUDIO_ACCEPT}
            className="hidden"
            aria-label={tr('选择录音文件')}
            onChange={(e) => {
              pick(e.target.files);
              e.target.value = '';
            }}
          />
        </>
      ) : null}

      {running && (
        <div
          role="status"
          aria-live="polite"
          className="flex items-center gap-3 rounded-xl border border-line bg-surface px-4 py-4"
        >
          <span className="grid size-10 shrink-0 place-items-center rounded-full bg-agent-soft text-agent-text">
            <AudioLines
              size={18}
              strokeWidth={1.75}
              className="motion-safe:animate-pulse"
              aria-hidden
            />
          </span>
          <div className="min-w-0 flex-1">
            <p className="truncate text-body font-medium text-fg">{phase.file.name}</p>
            <p className="text-caption text-fg-muted">
              {tr('正在本机{device}上转写… {t}', {
                device: svc?.state === 'ready' && svc.device ? ` ${svc.device} ` : '',
                t: formatSeconds(liveSec),
              })}
              {phase.durationSec
                ? ` · ${tr('录音 {d}', { d: formatSeconds(phase.durationSec) })}`
                : ''}
            </p>
            <div className="mt-2 h-1 overflow-hidden rounded-full bg-muted">
              <div className="h-full w-1/3 transcribe-indeterminate rounded-full bg-agent" />
            </div>
          </div>
          <IconButton label={tr('取消转写')} variant="ghost" onClick={() => abort.current?.abort()}>
            <X strokeWidth={1.75} aria-hidden />
          </IconButton>
        </div>
      )}

      {phase.kind === 'done' && (
        <div className="flex flex-col gap-3">
          <ResultStats
            fileName={phase.file.name}
            size={phase.file.size}
            durationSec={phase.durationSec}
            elapsedMs={phase.elapsedMs}
            device={phase.device}
          />
          <Textarea
            aria-label={tr('转写原文')}
            value={text}
            onChange={(e) => setText(e.target.value)}
            className="min-h-40 text-small leading-relaxed"
            placeholder={tr('没有识别出文字')}
          />
          <div className="rounded-xl border border-line bg-surface px-3 py-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="flex items-center gap-1.5 text-small font-medium text-fg">
                <Sparkles size={14} strokeWidth={1.75} className="text-agent-text" aria-hidden />
                {tr('整理成纪要')}
                <span className="text-caption font-normal text-fg-subtle">
                  {tr('（本机模型，可选）')}
                </span>
              </span>
              <Button
                size="sm"
                variant="secondary"
                loading={summarizing}
                disabled={!text.trim()}
                onClick={() => void summarize()}
              >
                {summary ? tr('重新整理') : tr('整理')}
              </Button>
            </div>
            {summaryError && <p className="mt-2 text-caption text-warning">{summaryError}</p>}
            {(summary || summarizing) && (
              <Textarea
                aria-label={tr('纪要')}
                value={summary}
                readOnly={summarizing}
                onChange={(e) => setSummary(e.target.value)}
                className="mt-2 min-h-32 text-small leading-relaxed"
              />
            )}
          </div>
        </div>
      )}
    </Dialog>
  );
}

function ServiceStrip({
  svc,
  checking,
  onRecheck,
}: {
  svc: LocalTranscriber | null;
  checking: boolean;
  onRecheck: () => void;
}) {
  const base = 'mb-4 flex items-center gap-2.5 rounded-lg px-3 py-2 text-small';
  if (!svc) {
    return (
      <div className={cn(base, 'bg-muted text-fg-muted')} role="status">
        <Spinner size={14} />
        {tr('正在查找本机转写服务…')}
      </div>
    );
  }
  if (svc.state === 'ready') {
    return (
      <div className={cn(base, 'bg-success-soft/60 text-fg')} role="status">
        <ShieldCheck size={16} strokeWidth={1.75} className="shrink-0 text-success" aria-hidden />
        <span className="min-w-0 flex-1 truncate">
          {tr('本机转写已就绪')}
          {svc.nodeName ? <span className="text-fg-muted"> · {svc.nodeName}</span> : null}
        </span>
        {svc.device && (
          <Badge tone="agent" className="shrink-0">
            <Cpu size={12} strokeWidth={1.75} aria-hidden className="mr-1" />
            {svc.device}
          </Badge>
        )}
      </div>
    );
  }
  return (
    <div className={cn(base, 'items-start bg-warning-soft/60 text-fg')} role="status">
      <TriangleAlert
        size={16}
        strokeWidth={1.75}
        className="mt-0.5 shrink-0 text-warning"
        aria-hidden
      />
      <div className="min-w-0 flex-1">
        <p className="font-medium">{tr('本机转写服务未启动')}</p>
        <p className="mt-0.5 text-caption text-fg-muted text-pretty">
          {svc.state === 'no-gateway'
            ? tr(
                '没有检测到这台电脑上的研协算力节点。在「算力」页添加本机节点并开启本机网关后再试；录音不会改传到云端。',
              )
            : tr(
                '本机节点已连上，但没有配置语音转写。在节点配置的 gateway.whisperUrl 填上本机 Whisper 服务地址后重启节点。',
              )}
        </p>
      </div>
      <Button
        size="sm"
        variant="ghost"
        className="shrink-0"
        loading={checking}
        leftIcon={<RefreshCw strokeWidth={1.75} aria-hidden />}
        onClick={onRecheck}
      >
        {tr('重新检测')}
      </Button>
    </div>
  );
}

function ResultStats({
  fileName,
  size,
  durationSec,
  elapsedMs,
  device,
}: {
  fileName: string;
  size: number;
  durationSec: number | null;
  elapsedMs: number;
  device: string | null;
}) {
  const rtf = realTimeFactor(elapsedMs, durationSec);
  const items = [
    { label: tr('芯片'), value: device ?? tr('本机') },
    { label: tr('录音时长'), value: durationSec ? formatSeconds(durationSec) : '—' },
    { label: tr('转写用时'), value: formatSeconds(elapsedMs / 1000) },
    { label: tr('实时率'), value: rtf !== null ? rtf.toFixed(3) : '—' },
  ];
  return (
    <div className="rounded-xl border border-line bg-surface px-3 py-3">
      <p className="mb-2 flex min-w-0 items-center gap-1.5 text-small text-fg">
        <FileAudio size={14} strokeWidth={1.75} className="shrink-0 text-fg-muted" aria-hidden />
        <span className="truncate">{fileName}</span>
        <span className="shrink-0 text-caption text-fg-subtle">{formatBytes(size)}</span>
      </p>
      <dl className="grid grid-cols-2 gap-2 sm:grid-cols-4">
        {items.map((it) => (
          <div key={it.label} className="rounded-lg bg-subtle px-2.5 py-1.5">
            <dt className="text-caption text-fg-subtle">{it.label}</dt>
            <dd className="text-body font-medium tabular-nums text-fg">{it.value}</dd>
          </div>
        ))}
      </dl>
      <p className="sr-only">{transcriptCaption({ fileName, durationSec, elapsedMs, device })}</p>
    </div>
  );
}
