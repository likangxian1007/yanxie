import { FitAddon } from '@xterm/addon-fit';
import { Terminal } from '@xterm/xterm';
import '@xterm/xterm/css/xterm.css';
import { Maximize2, Minimize2, Plug, PlugZap, RotateCw, ShieldCheck } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import type { ComputeHost } from '@srh/shared';
import { Badge, Button, IconButton } from '@/components/ui';
import { resolveApiUrl } from '@/lib/api';
import { cn } from '@/lib/cn';
import { tr, trServer } from '@/lib/i18n';
import { hostReachable } from './format';
import { HostScaffold, NotReady } from './HostPicker';
import { SubHeader } from './ui';

/**
 * 浏览器终端（docs/compute.md §8）：xterm.js ↔ WebSocket ↔ 研协服务端 ↔ SSH（ssh2）。
 * 输出走二进制帧，输入 / 窗口大小 / 状态走 JSON 帧。30 分钟无操作自动断开。
 */

type State = 'connecting' | 'ready' | 'closed' | 'error';

function wsUrl(hostId: string, cols: number, rows: number) {
  const path = resolveApiUrl(`/compute/hosts/${encodeURIComponent(hostId)}/terminal`, {
    cols,
    rows,
  });
  const u = new URL(path, window.location.href);
  u.protocol = u.protocol === 'https:' ? 'wss:' : 'ws:';
  return u.toString();
}

/**
 * 终端配色取应用的语义 token（明暗主题各自跟随），不另设颜色。
 * token 可能是 oklch()，xterm 只认 rgb / hex，所以先画到 1px 画布上读回 rgb。
 */
function tokenRgb(name: string, fallback: string): string {
  const v = getComputedStyle(document.documentElement).getPropertyValue(name).trim();
  if (!v) return fallback;
  try {
    const c = document.createElement('canvas');
    c.width = c.height = 1;
    const ctx = c.getContext('2d');
    if (!ctx) return fallback;
    ctx.fillStyle = v;
    ctx.fillRect(0, 0, 1, 1);
    const [r, g, b] = ctx.getImageData(0, 0, 1, 1).data;
    return `rgb(${r}, ${g}, ${b})`;
  } catch {
    return fallback;
  }
}

function termTheme() {
  const fg = tokenRgb('--color-fg', 'CanvasText');
  return {
    background: tokenRgb('--color-subtle', 'Canvas'),
    foreground: fg,
    cursor: fg,
    cursorAccent: tokenRgb('--color-surface', 'Canvas'),
    selectionBackground: tokenRgb('--color-accent-soft', 'Highlight'),
  };
}

function TermView({ host }: { host: ComputeHost }) {
  const box = useRef<HTMLDivElement>(null);
  const [state, setState] = useState<State>('connecting');
  const [message, setMessage] = useState<string | null>(null);
  const [fingerprint, setFingerprint] = useState<string | null>(null);
  const [nonce, setNonce] = useState(0);
  const [full, setFull] = useState(false);

  useEffect(() => {
    const el = box.current;
    if (!el) return;
    const term = new Terminal({
      cursorBlink: true,
      fontFamily: 'ui-monospace, SFMono-Regular, Menlo, Consolas, "Liberation Mono", monospace',
      fontSize: 13,
      lineHeight: 1.2,
      scrollback: 5000,
      theme: termTheme(),
      allowProposedApi: false,
    });
    const fit = new FitAddon();
    term.loadAddon(fit);
    term.open(el);
    try {
      fit.fit();
    } catch {
      // 容器还没尺寸时忽略
    }
    setState('connecting');
    setMessage(null);
    term.writeln(`\x1b[90m${tr('正在连接 {name}…', { name: host.name })}\x1b[0m`);
    const ws = new WebSocket(wsUrl(host.id, term.cols, term.rows));
    ws.binaryType = 'arraybuffer';
    ws.onmessage = (ev) => {
      if (ev.data instanceof ArrayBuffer) {
        term.write(new Uint8Array(ev.data));
        return;
      }
      let m: { type?: string; state?: string; message?: string; fingerprint?: string };
      try {
        m = JSON.parse(String(ev.data)) as typeof m;
      } catch {
        term.write(String(ev.data));
        return;
      }
      if (m.type === 'status' && m.state === 'ready') {
        setState('ready');
        if (m.fingerprint) setFingerprint(m.fingerprint);
        term.focus();
      } else if (m.type === 'error') {
        setState('error');
        setMessage(m.message ?? null);
        term.writeln(`\r\n\x1b[31m${trServer(m.message ?? '')}\x1b[0m`);
      } else if (m.type === 'closed') {
        setState('closed');
        setMessage(m.message ?? null);
        term.writeln(`\r\n\x1b[90m${trServer(m.message ?? '')}\x1b[0m`);
      }
    };
    ws.onclose = () => setState((s) => (s === 'error' ? s : 'closed'));
    ws.onerror = () => {
      setState('error');
      setMessage(tr('WebSocket 连接失败'));
    };
    const onData = term.onData((d) => {
      if (ws.readyState === WebSocket.OPEN) ws.send(JSON.stringify({ type: 'input', data: d }));
    });
    const onResize = term.onResize(({ cols, rows }) => {
      if (ws.readyState === WebSocket.OPEN) ws.send(JSON.stringify({ type: 'resize', cols, rows }));
    });
    const ro = new ResizeObserver(() => {
      try {
        fit.fit();
      } catch {
        // 隐藏时忽略
      }
    });
    ro.observe(el);
    return () => {
      ro.disconnect();
      onData.dispose();
      onResize.dispose();
      ws.close();
      term.dispose();
    };
  }, [host.id, host.name, nonce]);

  const tone =
    state === 'ready'
      ? 'success'
      : state === 'connecting'
        ? 'accent'
        : state === 'error'
          ? 'danger'
          : 'neutral';
  const label =
    state === 'ready'
      ? tr('已连接')
      : state === 'connecting'
        ? tr('连接中')
        : state === 'error'
          ? tr('连接失败')
          : tr('已断开');

  return (
    <div
      className={cn(
        'flex min-w-0 flex-col overflow-hidden rounded-xl border border-line bg-surface shadow-xs',
        full && 'fixed inset-2 z-50 shadow-lg md:inset-6',
      )}
    >
      <div className="flex min-h-11 items-center gap-2 border-b border-line px-3 py-1.5">
        <span className="flex gap-1.5" aria-hidden>
          <span className="size-2.5 rounded-full bg-danger/70" />
          <span className="size-2.5 rounded-full bg-warning/70" />
          <span className="size-2.5 rounded-full bg-success/70" />
        </span>
        <span className="ml-1 min-w-0 truncate font-mono text-caption text-fg-muted">
          {host.username}@{host.name}
        </span>
        <Badge tone={tone}>{label}</Badge>
        <div className="ml-auto flex items-center gap-1">
          {fingerprint && (
            <span
              className="hidden items-center gap-1 text-caption text-fg-subtle lg:flex"
              title={fingerprint}
            >
              <ShieldCheck className="size-3.5" aria-hidden />
              {tr('指纹已核对')}
            </span>
          )}
          <IconButton label={tr('重新连接')} size="sm" onClick={() => setNonce((n) => n + 1)}>
            <RotateCw />
          </IconButton>
          <IconButton
            label={full ? tr('退出全屏') : tr('全屏')}
            size="sm"
            onClick={() => setFull((f) => !f)}
          >
            {full ? <Minimize2 /> : <Maximize2 />}
          </IconButton>
        </div>
      </div>
      <div
        className={cn('relative bg-subtle p-2', full ? 'flex-1' : 'h-[min(62vh,620px)] min-h-80')}
      >
        <div ref={box} className="size-full" />
        {(state === 'error' || state === 'closed') && (
          <div className="absolute inset-x-0 bottom-4 flex justify-center">
            <div className="flex items-center gap-2 rounded-lg border border-line bg-surface px-3 py-2 shadow-md">
              {state === 'error' ? (
                <PlugZap className="size-4 text-danger" aria-hidden />
              ) : (
                <Plug className="size-4 text-fg-muted" aria-hidden />
              )}
              <span className="max-w-[28em] truncate text-small text-fg">
                {message ? trServer(message) : label}
              </span>
              <Button size="sm" variant="primary" onClick={() => setNonce((n) => n + 1)}>
                {tr('重新连接')}
              </Button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}

export function TerminalPage() {
  return (
    <>
      <SubHeader title={tr('终端')} toolbarTitle={tr('云主机 · 终端')} />
      <HostScaffold>
        {(h) => (hostReachable(h) ? <TermView key={h.id} host={h} /> : <NotReady host={h} />)}
      </HostScaffold>
    </>
  );
}
