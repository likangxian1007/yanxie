import { useState } from 'react';
import {
  Activity,
  BookOpenText,
  Gauge,
  HardDrive,
  Search,
  Sparkles,
  SquareTerminal,
  Trash2,
  Zap,
} from 'lucide-react';
import { Badge, Button, Dialog, IconButton, RelativeTime, toast } from '@/components/ui';
import { cn } from '@/lib/cn';
import { tr } from '@/lib/i18n';
import { paletteSoft, paletteVar } from '@/lib/palette';
import {
  DEVICE_COLOR,
  fmtPct,
  gpuKind,
  isIntegratedGpu,
  orderedGpus,
  nodeOsLabel,
  serviceDeviceKind,
  serviceDeviceLabel,
  serviceTitle,
  shortGpuName,
  type DeviceKind,
} from '../format';
import { useRevokeNode, useRunBenchmark } from '../queries';
import type { ComputeNode, ComputeService } from '../types';

function Chip({ kind, children }: { kind: DeviceKind; children: React.ReactNode }) {
  const n = DEVICE_COLOR[kind];
  return (
    <span
      className="inline-flex h-6 max-w-full items-center gap-1.5 rounded-sm px-2 text-caption whitespace-nowrap"
      style={{ backgroundColor: paletteSoft(n), color: paletteVar(n) }}
    >
      <span aria-hidden className="size-1.5 shrink-0 rounded-full bg-current" />
      <span className="truncate">{children}</span>
    </span>
  );
}

function cpuShort(cpu: string): string {
  return cpu
    .replace(/\(R\)|\(TM\)|®|™/gu, '')
    .replace(/\s+(CPU|Processor)\b.*$/iu, '')
    .replace(/\s+@.*$/u, '')
    .replace(/\s+\d+-Core$/iu, '')
    .replace(/\s+/gu, ' ')
    .trim();
}

/** Intel 的 NPU 在 Windows 设备管理器里叫「Intel(R) AI Boost」或「Intel(R) NPU」 */
function npuLabel(name: string): string {
  return /intel|ai boost/iu.test(name) ? 'AI Boost NPU' : 'NPU';
}

export function HardwareChips({ node }: { node: ComputeNode }) {
  const hw = node.hardware;
  if (!hw) return null;
  return (
    <div className="flex flex-wrap gap-1.5">
      <Chip kind="cpu">CPU</Chip>
      {orderedGpus(hw.gpus)
        .filter(({ gpu }) => isIntegratedGpu(gpu))
        .map(({ gpu: g, index: i }) => {
          const kind = gpuKind(g);
          return (
            <Chip key={`${g.name}-${i}`} kind={kind}>
              {kind === 'igpu'
                ? tr('{name} 核显', { name: shortGpuName(g) })
                : g.memoryGb
                  ? `${shortGpuName(g)} · ${Math.round(g.memoryGb)} GB`
                  : shortGpuName(g)}
            </Chip>
          );
        })}
      {hw.npu && <Chip kind="npu">{npuLabel(hw.npu.name)}</Chip>}
      {orderedGpus(hw.gpus)
        .filter(({ gpu }) => !isIntegratedGpu(gpu))
        .map(({ gpu: g, index: i }) => {
          const kind = gpuKind(g);
          return (
            <Chip key={`${g.name}-${i}`} kind={kind}>
              {kind === 'igpu'
                ? tr('{name} 核显', { name: shortGpuName(g) })
                : g.memoryGb
                  ? `${shortGpuName(g)} · ${Math.round(g.memoryGb)} GB`
                  : shortGpuName(g)}
            </Chip>
          );
        })}
    </div>
  );
}

/** 一条负载：标签 + 细进度条（scaleX，不动宽度）+ 百分比；没有数据显示「—」 */
function LoadBar({
  label,
  value,
  kind,
}: {
  label: string;
  value: number | null;
  kind: DeviceKind;
}) {
  const v = value == null ? null : Math.max(0, Math.min(100, value));
  return (
    <div className="min-w-0">
      <div className="flex items-baseline justify-between gap-2 text-caption">
        <span className="truncate text-fg-muted">{label}</span>
        <span className={cn('tabular-nums', v == null ? 'text-fg-subtle' : 'text-fg')}>
          {fmtPct(v)}
        </span>
      </div>
      <div
        className="mt-1 h-1.5 overflow-hidden rounded-full bg-muted"
        role="meter"
        aria-label={label}
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={v ?? undefined}
        aria-valuetext={fmtPct(v)}
      >
        <div
          className="h-full w-full origin-left rounded-full transition-transform duration-(--dur-slow) ease-(--ease-out) motion-reduce:transition-none"
          style={{
            transform: `scaleX(${(v ?? 0) / 100})`,
            backgroundColor: paletteVar(DEVICE_COLOR[kind]),
          }}
        />
      </div>
    </div>
  );
}

function LoadBars({ node }: { node: ComputeNode }) {
  const hw = node.hardware;
  if (!hw) return null;
  const load = node.status === 'online' ? node.load : null;
  return (
    <div className="grid grid-cols-2 gap-x-4 gap-y-2.5">
      <LoadBar label="CPU" value={load?.cpu ?? null} kind="cpu" />
      <LoadBar label={tr('内存')} value={load?.memory ?? null} kind="cpu" />
      {orderedGpus(hw.gpus).map(({ gpu: g, index: i }) => {
        const kind = gpuKind(g);
        return (
          <LoadBar
            key={`${g.name}-${i}`}
            label={kind === 'igpu' ? tr('核显') : shortGpuName(g)}
            value={load?.gpu[i]?.util ?? null}
            kind={kind}
          />
        );
      })}
      {hw.npu && <LoadBar label="NPU" value={load?.npu ?? null} kind="npu" />}
    </div>
  );
}

function ServiceIcon({ s }: { s: ComputeService }) {
  const Icon = s.kind === 'llm' ? Sparkles : s.kind === 'embedding' ? Search : SquareTerminal;
  return <Icon className="size-3.5 shrink-0 text-fg-subtle" aria-hidden />;
}

export function ServiceList({ node }: { node: ComputeNode }) {
  if (!node.services.length) return null;
  return (
    <ul className="space-y-1">
      {node.services.map((s, i) => {
        const kind = serviceDeviceKind(node, s.device);
        return (
          <li
            key={`${s.kind}-${s.model}-${i}`}
            className="flex min-w-0 items-center gap-2 text-small"
          >
            <ServiceIcon s={s} />
            <span className="min-w-0 truncate text-fg">{serviceTitle(s)}</span>
            <span aria-hidden className="text-fg-subtle">
              ·
            </span>
            <span className="shrink-0" style={{ color: paletteVar(DEVICE_COLOR[kind]) }}>
              {serviceDeviceLabel(kind)}
            </span>
          </li>
        );
      })}
    </ul>
  );
}

function RevokeButton({ node }: { node: ComputeNode }) {
  const [open, setOpen] = useState(false);
  const m = useRevokeNode();
  const revoke = () =>
    m.mutate(node.id, {
      onSuccess: () => {
        setOpen(false);
        toast.success(tr('已吊销「{name}」', { name: node.name }));
      },
    });
  return (
    <>
      <IconButton label={tr('吊销节点')} size="sm" onClick={() => setOpen(true)}>
        <Trash2 />
      </IconButton>
      <Dialog
        open={open}
        onOpenChange={setOpen}
        size="sm"
        title={tr('吊销「{name}」？', { name: node.name })}
        description={tr(
          '节点令牌立即失效，这台机器会断开连接、不再接收推理和任务。之后要接入需重新添加节点。',
        )}
        footer={
          <>
            <Button variant="secondary" onClick={() => setOpen(false)}>
              {tr('取消')}
            </Button>
            <Button variant="danger" onClick={revoke} disabled={m.isPending}>
              {m.isPending ? tr('吊销中…') : tr('吊销')}
            </Button>
          </>
        }
      >
        {m.error && <p className="text-small text-danger">{(m.error as Error).message}</p>}
      </Dialog>
    </>
  );
}

function BenchmarkButton({ node }: { node: ComputeNode }) {
  const m = useRunBenchmark();
  return (
    <button
      type="button"
      disabled={m.isPending}
      onClick={() =>
        m.mutate(node.id, {
          onSuccess: () => toast.success(tr('已在「{name}」上开始基准测试', { name: node.name })),
          onError: (e) => toast.error((e as Error).message),
        })
      }
      className="rounded-xs px-1 text-accent hover:bg-subtle disabled:opacity-50"
    >
      {node.benchmark ? tr('重测基准') : tr('跑基准测试')}
    </button>
  );
}

export function NodeCard({ node, latest }: { node: ComputeNode; latest?: boolean }) {
  const online = node.status === 'online';
  const hw = node.hardware;
  const os = nodeOsLabel(node.os);
  return (
    <article
      aria-label={node.name}
      data-node-id={node.id}
      className={cn(
        'relative flex min-w-0 flex-col gap-3 rounded-lg border bg-surface p-4 shadow-xs transition-[border-color,box-shadow] duration-(--dur-base)',
        latest ? 'border-accent shadow-md ring-1 ring-accent' : 'border-line',
      )}
    >
      <header className="flex min-w-0 items-start gap-2">
        <span
          role="img"
          aria-label={online ? tr('在线') : tr('离线')}
          className={cn(
            'mt-1.5 size-2 shrink-0 rounded-full',
            online ? 'bg-success' : 'bg-fg-subtle',
          )}
        />
        <div className="min-w-0 flex-1">
          <div className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1">
            <h3 className="min-w-0 truncate text-h3 text-fg">{node.name}</h3>
            {node.builtin && <Badge tone="neutral">{tr('内置')}</Badge>}
            {latest && <Badge tone="accent">{tr('刚刚调度')}</Badge>}
          </div>
          <p className="mt-0.5 truncate text-caption text-fg-subtle">
            {online ? tr('在线') : tr('离线')}
            {node.lastSeenAt && (
              <>
                {' · '}
                {online ? tr('心跳') : tr('最后在线')} <RelativeTime iso={node.lastSeenAt} />
              </>
            )}
            {os && ` · ${os}`}
            {node.agentVersion && ` · v${node.agentVersion}`}
          </p>
        </div>
        {!node.builtin && <RevokeButton node={node} />}
      </header>

      {hw ? (
        <>
          <div className="space-y-2">
            <p className="flex min-w-0 items-center gap-1.5 text-small text-fg-muted">
              <HardDrive className="size-3.5 shrink-0 text-fg-subtle" aria-hidden />
              <span className="truncate">
                {cpuShort(hw.cpu) || tr('未知 CPU')}
                {hw.cores ? ` · ${tr('{n} 核', { n: hw.cores })}` : ''}
                {hw.memoryGb ? ` · ${Math.round(hw.memoryGb)} GB` : ''}
              </span>
            </p>
            <HardwareChips node={node} />
          </div>
          <LoadBars node={node} />
        </>
      ) : (
        <p className="rounded-md bg-subtle px-3 py-2 text-small text-fg-muted">
          {tr('等待节点首次连接：在那台机器上运行添加节点时给出的命令。')}
        </p>
      )}

      {node.services.length > 0 && (
        <div className="border-t border-line pt-3">
          <ServiceList node={node} />
        </div>
      )}

      <footer className="flex flex-wrap items-center gap-x-3 gap-y-1 text-caption text-fg-subtle tabular-nums">
        <span className="inline-flex items-center gap-1">
          <Gauge className="size-3" aria-hidden />
          {tr('{n} 次请求', { n: node.stats.requests })}
        </span>
        {node.stats.avgTokPerSec != null && (
          <span className="inline-flex items-center gap-1">
            <Zap className="size-3" aria-hidden />
            {node.stats.avgTokPerSec.toFixed(1)} tok/s
          </span>
        )}
        {node.queue > 0 && <span>{tr('排队 {n}', { n: node.queue })}</span>}
        {node.templates.length > 0 && (
          <span className="inline-flex items-center gap-1">
            <BookOpenText className="size-3" aria-hidden />
            {tr('{n} 个任务模板', { n: node.templates.length })}
          </span>
        )}
        {node.benchmark && (
          <span
            className="inline-flex items-center gap-1"
            title={tr('基准测试：多线程 {score}×、单核 {single}× 参考机（{threads} 线程）', {
              score: node.benchmark.score.toFixed(2),
              single: node.benchmark.singleScore.toFixed(2),
              threads: node.benchmark.threads,
            })}
          >
            <Activity className="size-3" aria-hidden />
            {tr('基准 {score}×', { score: node.benchmark.score.toFixed(2) })}
          </span>
        )}
        {online && !node.builtin && node.python && <BenchmarkButton node={node} />}
        {node.labels.length > 0 && (
          <span className="flex min-w-0 flex-wrap gap-1">
            {node.labels.slice(0, 4).map((l) => (
              <span key={l} className="rounded-xs bg-subtle px-1.5 text-fg-muted">
                {l}
              </span>
            ))}
          </span>
        )}
      </footer>
    </article>
  );
}
