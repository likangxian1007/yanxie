import { useState } from 'react';
import { ChevronDown, Cloud, Network } from 'lucide-react';
import { Badge } from '@/components/ui';
import { cn } from '@/lib/cn';
import { tr, trServer } from '@/lib/i18n';
import { formatFullTimeZh } from '@/lib/time';
import {
  chosenLabel,
  computeTaskLabel,
  deviceShortLabel,
  fmtClock,
  fmtMs,
  privacyLabel,
  privacyTone,
} from '../format';
import type { ComputeDecision, ComputeNode } from '../types';

/** 默认只铺开最近几条，避免把策略和任务挤到很下面 */
const PAGE = 8;

function fmtScore(v: number | null): string {
  if (v == null) return '—';
  return Math.abs(v) < 10 ? v.toFixed(2) : v.toFixed(1);
}

function Candidates({ d }: { d: ComputeDecision }) {
  if (!d.candidates.length)
    return <p className="text-caption text-fg-subtle">{tr('这次没有可用的候选节点。')}</p>;
  const best = Math.max(0, ...d.candidates.map((c) => c.score ?? 0));
  return (
    <ul className="space-y-1.5" aria-label={tr('候选节点')}>
      {d.candidates.map((c) => {
        const chosen = d.chosen.kind === 'node' && d.chosen.nodeId === c.nodeId;
        // 有评分又有原因 = 试过但调用失败；没评分只有原因 = 硬约束排除
        const failed = !!c.rejected && c.score != null;
        const excluded = !!c.rejected && c.score == null;
        return (
          <li
            key={c.nodeId}
            className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-3 gap-y-0.5 text-small sm:grid-cols-[minmax(0,10rem)_minmax(0,1fr)_auto]"
          >
            <span
              className={cn(
                'truncate',
                chosen && !failed ? 'font-medium text-fg' : 'text-fg-muted',
              )}
            >
              {c.name}
            </span>
            {c.rejected ? (
              <span className="col-span-2 text-caption text-fg-subtle max-sm:order-last sm:order-none sm:col-span-1">
                {failed
                  ? tr('尝试失败：{reason}', { reason: trServer(c.rejected) })
                  : tr('排除：{reason}', { reason: trServer(c.rejected) })}
              </span>
            ) : (
              <span
                className="hidden h-1.5 overflow-hidden rounded-full bg-muted sm:block"
                aria-hidden
              >
                <span
                  className={cn(
                    'block h-full w-full origin-left rounded-full',
                    chosen ? 'bg-accent' : 'bg-line-strong',
                  )}
                  style={{
                    transform: `scaleX(${best > 0 && c.score != null ? c.score / best : 0})`,
                  }}
                />
              </span>
            )}
            <span className="flex items-center justify-end gap-2 text-caption tabular-nums">
              {chosen && !failed && <Badge tone="accent">{tr('选中')}</Badge>}
              {failed && <Badge tone="danger">{tr('失败')}</Badge>}
              {excluded ? (
                <Badge tone="neutral">{tr('已排除')}</Badge>
              ) : (
                <span className="text-fg-muted">{fmtScore(c.score)}</span>
              )}
            </span>
          </li>
        );
      })}
    </ul>
  );
}

function Row({ d, nodes }: { d: ComputeDecision; nodes: ComputeNode[] }) {
  const [open, setOpen] = useState(false);
  const cloud = d.chosen.kind === 'cloud';
  const node = d.chosen.nodeId ? nodes.find((n) => n.id === d.chosen.nodeId) : undefined;
  const device = deviceShortLabel(d.chosen.device, node);
  const panelId = `decision-${d.id}`;
  return (
    <li className={cn(open && 'bg-subtle/60')}>
      <button
        type="button"
        aria-expanded={open}
        aria-controls={panelId}
        onClick={() => setOpen((v) => !v)}
        className="flex w-full items-start gap-3 px-3 py-2.5 text-left transition-colors hover:bg-subtle sm:px-4"
      >
        <time
          dateTime={d.at}
          title={formatFullTimeZh(d.at)}
          className="mt-0.5 w-14 shrink-0 font-mono text-caption text-fg-subtle tabular-nums"
        >
          {fmtClock(d.at)}
        </time>
        <div className="min-w-0 flex-1 space-y-1">
          <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
            <span className="text-small font-medium text-fg">{computeTaskLabel(d.task)}</span>
            <Badge tone={privacyTone(d.privacy)}>{privacyLabel(d.privacy)}</Badge>
            {d.fallback && <Badge tone="warning">{tr('已回退')}</Badge>}
            {!d.ok && <Badge tone="danger">{tr('失败')}</Badge>}
          </div>
          <div className="flex min-w-0 flex-col gap-0.5 text-caption sm:flex-row sm:items-center sm:gap-2">
            <span
              className={cn(
                'inline-flex max-w-full shrink-0 items-center gap-1',
                cloud ? 'text-fg-muted' : 'text-accent-text',
              )}
            >
              {cloud ? (
                <Cloud className="size-3 shrink-0" aria-hidden />
              ) : (
                <Network className="size-3 shrink-0" aria-hidden />
              )}
              <span className="truncate">
                {chosenLabel(d)}
                {device && ` · ${device}`}
              </span>
            </span>
            <span className={cn('min-w-0 text-fg-subtle', !open && 'sm:truncate')}>
              {trServer(d.reason)}
            </span>
          </div>
        </div>
        <span className="mt-0.5 shrink-0 text-caption text-fg-muted tabular-nums">
          {fmtMs(d.latencyMs)}
        </span>
        <ChevronDown
          className={cn(
            'mt-0.5 size-4 shrink-0 text-fg-subtle transition-transform duration-(--dur-fast)',
            open && 'rotate-180',
          )}
          aria-hidden
        />
      </button>
      {open && (
        <div id={panelId} className="space-y-2 px-3 pb-3 sm:pl-21 sm:pr-4">
          <div className="text-caption text-fg-subtle">{tr('候选节点与评分')}</div>
          <Candidates d={d} />
        </div>
      )}
    </li>
  );
}

export function DecisionLog({
  decisions,
  nodes,
  loading,
}: {
  decisions: ComputeDecision[];
  nodes: ComputeNode[];
  loading?: boolean;
}) {
  const [all, setAll] = useState(false);
  const shown = all ? decisions : decisions.slice(0, PAGE);
  return (
    <section aria-labelledby="compute-decisions" className="min-w-0">
      <div className="mb-2 flex items-baseline gap-2">
        <h2 id="compute-decisions" className="text-h3 text-fg">
          {tr('调度决策')}
        </h2>
        <span className="text-caption text-fg-subtle tabular-nums">
          {tr('最近 {n} 条', { n: decisions.length })}
        </span>
      </div>
      {decisions.length === 0 ? (
        <div className="rounded-lg border border-line bg-surface px-4 py-8 text-center text-small text-fg-muted">
          {loading
            ? tr('加载中…')
            : tr('还没有调度记录。AI 请求经过调度器后，每次选了谁、为什么都会记在这里。')}
        </div>
      ) : (
        <ul className="divide-y divide-line overflow-hidden rounded-lg border border-line bg-surface">
          {shown.map((d) => (
            <Row key={d.id} d={d} nodes={nodes} />
          ))}
          {decisions.length > PAGE && (
            <li>
              <button
                type="button"
                onClick={() => setAll((v) => !v)}
                className="flex min-h-10 w-full items-center justify-center text-small text-accent-text transition-colors hover:bg-subtle"
              >
                {all ? tr('收起') : tr('显示全部 {n} 条', { n: decisions.length })}
              </button>
            </li>
          )}
        </ul>
      )}
    </section>
  );
}
