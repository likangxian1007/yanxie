import { motion } from 'motion/react';
import { ArrowRight, Cloud, Network, Plus, Route } from 'lucide-react';
import { useHybridStatus } from '@/features/hybrid/queries';
import { Badge, RelativeTime } from '@/components/ui';
import { cn } from '@/lib/cn';
import { tr } from '@/lib/i18n';
import { useMotionPreset } from '@/lib/motion';
import {
  chosenLabel,
  computeTaskLabel,
  deviceShortLabel,
  fmtMs,
  isToday,
  privacyLabel,
  privacyTone,
  tierHint,
  tierLabel,
  tierTitle,
} from '../format';
import type { ComputeDecision, ComputeNode, ComputePolicyView, ComputeTier } from '../types';
import { NodeCard } from './NodeCard';

const TIERS: ComputeTier[] = ['pc', 'private', 'cloud'];

/** 调度器 → 最新决策目标：一道细线上有一段高光流过（减少动态效果时静止） */
function FlowStrip({
  decision,
  nodes,
}: {
  decision: ComputeDecision | undefined;
  nodes: ComputeNode[];
}) {
  const { reduced } = useMotionPreset();
  const node = decision?.chosen.nodeId
    ? nodes.find((n) => n.id === decision.chosen.nodeId)
    : undefined;
  const device = decision ? deviceShortLabel(decision.chosen.device, node) : '';
  const cloud = decision?.chosen.kind === 'cloud';
  return (
    <div
      className="flex flex-col gap-3 rounded-lg border border-line bg-surface p-3 sm:flex-row sm:items-center sm:gap-4 sm:px-4"
      aria-live="polite"
    >
      <div className="flex shrink-0 items-center gap-2">
        <span className="grid size-8 place-items-center rounded-md bg-accent-soft text-accent-text">
          <Route className="size-4" aria-hidden />
        </span>
        <div className="leading-tight">
          <div className="text-small font-medium text-fg">{tr('调度器')}</div>
          <div className="text-caption text-fg-subtle">{tr('最新一次决策')}</div>
        </div>
      </div>

      <div className="hidden min-w-12 flex-1 items-center sm:flex" aria-hidden>
        <div className="relative h-0.5 flex-1 overflow-hidden rounded-full bg-linear-to-r from-line to-accent/40">
          {decision && !reduced && (
            <motion.div
              key={decision.id}
              className="absolute inset-y-0 left-0 w-full"
              initial={{ x: '-100%' }}
              animate={{ x: '100%' }}
              transition={{ duration: 1.8, ease: 'linear', repeat: Infinity, repeatDelay: 0.6 }}
            >
              <div className="ml-auto h-full w-1/3 rounded-full bg-linear-to-r from-transparent to-accent" />
            </motion.div>
          )}
        </div>
        <ArrowRight className="-ml-1 size-3.5 shrink-0 text-accent" />
      </div>

      {decision ? (
        <div className="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-1.5 sm:max-w-[60%] sm:flex-none">
          <span
            className={cn(
              'inline-flex h-7 max-w-full min-w-0 items-center gap-1.5 rounded-md px-2.5 text-small font-medium',
              cloud ? 'bg-subtle text-fg' : 'bg-accent-soft text-accent-text',
            )}
          >
            {cloud ? (
              <Cloud className="size-3.5 shrink-0" aria-hidden />
            ) : (
              <Network className="size-3.5 shrink-0" aria-hidden />
            )}
            <span className="truncate">{chosenLabel(decision)}</span>
            {device && <span className="shrink-0 font-normal opacity-80">· {device}</span>}
          </span>
          <span className="min-w-0 truncate text-small text-fg-muted">
            {computeTaskLabel(decision.task)}
          </span>
          <span className="flex items-center gap-2 text-caption text-fg-subtle tabular-nums">
            <Badge tone={privacyTone(decision.privacy)}>{privacyLabel(decision.privacy)}</Badge>
            {fmtMs(decision.latencyMs)}
            <RelativeTime iso={decision.at} />
          </span>
        </div>
      ) : (
        <p className="text-small text-fg-muted">
          {tr('还没有调度记录。在文档里用一次 AI 润色或翻译，这里会显示它被派到了哪台机器。')}
        </p>
      )}
    </div>
  );
}

function CloudApiCard({
  latest,
  decisions,
  policy,
}: {
  latest: boolean;
  decisions: ComputeDecision[];
  policy: ComputePolicyView | undefined;
}) {
  const hybrid = useHybridStatus();
  const today = decisions.filter((d) => d.chosen.kind === 'cloud' && isToday(d.at)).length;
  const cloud = hybrid.data?.cloud;
  return (
    <article
      aria-label={tr('云端模型 API')}
      className={cn(
        'flex min-w-0 flex-col gap-3 rounded-lg border bg-surface p-4 shadow-xs',
        latest ? 'border-accent shadow-md ring-1 ring-accent' : 'border-line',
      )}
    >
      <header className="flex min-w-0 items-start gap-2">
        <Cloud className="mt-0.5 size-4 shrink-0 text-fg-muted" aria-hidden />
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
            <h3 className="text-h3 text-fg">{tr('云端模型 API')}</h3>
            {latest && <Badge tone="accent">{tr('刚刚调度')}</Badge>}
          </div>
          <p className="mt-0.5 truncate text-caption text-fg-subtle">
            {cloud
              ? cloud.configured
                ? cloud.model
                : tr('未配置')
              : tr('复杂推理、长文写作、组会汇报')}
          </p>
        </div>
        {policy && (
          <Badge tone={policy.allowCloudFallback ? 'success' : 'neutral'}>
            {policy.allowCloudFallback ? tr('可回退') : tr('不回退')}
          </Badge>
        )}
      </header>
      <dl className="grid grid-cols-2 gap-3 text-small">
        <div>
          <dt className="text-caption text-fg-subtle">{tr('今日调用')}</dt>
          <dd className="text-fg tabular-nums">{today}</dd>
        </div>
        <div>
          <dt className="text-caption text-fg-subtle">{tr('今日花费')}</dt>
          <dd className="text-fg tabular-nums">
            {policy ? `$${policy.cloudSpentToday.toFixed(2)}` : '—'}
            {policy?.maxCloudSpendPerDay != null && (
              <span className="text-fg-subtle"> / ${policy.maxCloudSpendPerDay.toFixed(2)}</span>
            )}
          </dd>
        </div>
      </dl>
      <p className="text-caption text-fg-subtle">
        {tr('只接收「可上云」的任务；发出前先在本地脱敏。')}
      </p>
    </article>
  );
}

function TierHeader({
  tier,
  count,
  active,
}: {
  tier: ComputeTier;
  count: number;
  active: boolean;
}) {
  return (
    <div className="flex items-start gap-3 px-1">
      <span
        className={cn(
          'grid size-8 shrink-0 place-items-center rounded-md text-small font-semibold',
          active ? 'bg-accent-soft text-accent-text' : 'bg-muted text-fg-muted',
        )}
        aria-hidden
      >
        {tierLabel(tier)}
      </span>
      <div className="min-w-0">
        <h3 className="flex items-center gap-2 text-small font-medium text-fg">
          {tierTitle(tier)}
          <span className="text-caption text-fg-subtle tabular-nums">{count}</span>
        </h3>
        <p className="text-caption text-fg-subtle">{tierHint(tier)}</p>
      </div>
    </div>
  );
}

export function Topology({
  nodes,
  decisions,
  policy,
  onAddNode,
}: {
  nodes: ComputeNode[];
  decisions: ComputeDecision[];
  policy: ComputePolicyView | undefined;
  onAddNode: () => void;
}) {
  const latest = decisions[0];
  const latestNodeId = latest?.chosen.kind === 'node' ? latest.chosen.nodeId : undefined;
  const latestTier: ComputeTier | undefined =
    latest?.chosen.kind === 'cloud' ? 'cloud' : nodes.find((n) => n.id === latestNodeId)?.tier;
  const byTier = (t: ComputeTier) =>
    nodes
      .filter((n) => n.tier === t)
      .sort(
        (a, b) =>
          Number(b.builtin) - Number(a.builtin) ||
          (a.status === b.status ? 0 : a.status === 'online' ? -1 : 1),
      );
  return (
    <section aria-labelledby="compute-topology" className="space-y-3">
      <h2 id="compute-topology" className="text-h3 text-fg">
        {tr('端 · 边 · 云')}
      </h2>
      <FlowStrip decision={latest} nodes={nodes} />
      <div className="grid gap-5 lg:grid-cols-3 lg:gap-4">
        {TIERS.map((tier) => {
          const list = byTier(tier);
          return (
            <div key={tier} className="flex min-w-0 flex-col gap-3" data-tier={tier}>
              <TierHeader
                tier={tier}
                count={list.length + (tier === 'cloud' ? 1 : 0)}
                active={latestTier === tier}
              />
              {tier === 'cloud' && (
                <CloudApiCard
                  latest={latest?.chosen.kind === 'cloud'}
                  decisions={decisions}
                  policy={policy}
                />
              )}
              {list.map((n) => (
                <NodeCard key={n.id} node={n} latest={n.id === latestNodeId} />
              ))}
              {list.length === 0 && (
                <button
                  type="button"
                  onClick={onAddNode}
                  className="flex min-h-24 flex-col items-center justify-center gap-1 rounded-lg border border-dashed border-line-strong px-4 py-5 text-center text-small text-fg-muted transition-colors hover:bg-subtle hover:text-fg"
                >
                  <Plus className="size-4" aria-hidden />
                  {tier === 'pc'
                    ? tr('把你的 Intel AI PC 接进来')
                    : tier === 'private'
                      ? tr('接入学校算力或租用的 GPU')
                      : tr('按需的云 GPU 也可以作为节点接入')}
                </button>
              )}
            </div>
          );
        })}
      </div>
    </section>
  );
}
