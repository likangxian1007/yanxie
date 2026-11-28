import { useMemo, useState } from 'react';
import { BookOpen, Plus, RotateCw, ServerCog } from 'lucide-react';
import { PageHeader } from '@/components/layout/Page';
import { Button, EmptyState, Skeleton } from '@/components/ui';
import { tr } from '@/lib/i18n';
import { paletteVar } from '@/lib/palette';
import { AddNodeDialog } from './components/AddNodeDialog';
import { DecisionLog } from './components/DecisionLog';
import { JobsSection } from './components/JobsSection';
import { PolicyPanel } from './components/PolicyPanel';
import { BenchmarkCompare, CloudPanel, ScienceJobsSection } from './components/ScienceSection';
import { Topology } from './components/Topology';
import {
  DEVICE_COLOR,
  countDevices,
  deviceKindLabel,
  fmtMs,
  isToday,
  type DeviceKind,
} from './format';
import {
  isComputeDisabled,
  useComputeCloud,
  useComputeDecisions,
  useComputeJobs,
  useComputeNodes,
  useComputePolicy,
  useScienceJobs,
} from './queries';
import type { ComputeDecision, ComputeNode } from './types';

/**
 * 算力页：端（Intel AI PC）- 边（私域算力）- 云 三层算力的节点状态、调度决策、策略与任务。
 * 数据每 3 秒刷新（页面在前台时）。接口说明见 docs/compute.md。
 */

export const COMPUTE_DOCS_URL =
  'https://github.com/likangxian1007/yanxie/blob/main/docs/compute.md';

function Stat({
  label,
  value,
  hint,
}: {
  label: string;
  value: React.ReactNode;
  hint?: React.ReactNode;
}) {
  return (
    <div className="min-w-0 rounded-lg border border-line bg-surface p-3 sm:p-4">
      <div className="text-caption text-fg-subtle">{label}</div>
      <div className="mt-1 text-h2 text-fg tabular-nums">{value}</div>
      {hint && <div className="mt-0.5 truncate text-caption text-fg-subtle">{hint}</div>}
    </div>
  );
}

const KINDS: DeviceKind[] = ['cpu', 'igpu', 'npu', 'dgpu'];

function Summary({ nodes, decisions }: { nodes: ComputeNode[]; decisions: ComputeDecision[] }) {
  const online = nodes.filter((n) => n.status === 'online');
  const dev = countDevices(nodes);
  const today = decisions.filter((d) => isToday(d.at));
  const local = today.filter((d) => d.chosen.kind === 'node').length;
  const share = today.length ? Math.round((local / today.length) * 100) : null;
  const fallbacks = today.filter((d) => d.fallback).length;
  const lat = today.map((d) => d.latencyMs).filter((v): v is number => v != null);
  const avg = lat.length ? lat.reduce((a, b) => a + b, 0) / lat.length : null;
  return (
    <section aria-label={tr('概览')} className="grid grid-cols-2 gap-3 lg:grid-cols-4">
      <Stat
        label={tr('在线节点')}
        value={
          <>
            {online.length}
            <span className="text-body text-fg-subtle"> / {nodes.length}</span>
          </>
        }
        hint={tr('端 {a} · 边 {b} · 云 {c}', {
          a: online.filter((n) => n.tier === 'pc').length,
          b: online.filter((n) => n.tier === 'private').length,
          c: online.filter((n) => n.tier === 'cloud').length,
        })}
      />
      <div className="min-w-0 rounded-lg border border-line bg-surface p-3 sm:p-4">
        <div className="text-caption text-fg-subtle">{tr('可调度设备')}</div>
        <dl className="mt-1.5 grid grid-cols-4 gap-1">
          {KINDS.map((k) => (
            <div key={k} className="min-w-0">
              <dd className="text-h2 text-fg tabular-nums">{dev[k]}</dd>
              <dt className="flex items-center gap-1 truncate text-caption text-fg-muted">
                <span
                  aria-hidden
                  className="size-1.5 shrink-0 rounded-full"
                  style={{ backgroundColor: paletteVar(DEVICE_COLOR[k]) }}
                />
                {deviceKindLabel(k)}
              </dt>
            </div>
          ))}
        </dl>
      </div>
      <Stat
        label={tr('今日调度')}
        value={tr('{n} 次', { n: today.length })}
        hint={tr('平均 {ms} · 回退 {n} 次', { ms: fmtMs(avg), n: fallbacks })}
      />
      <Stat
        label={tr('本地 / 私域完成')}
        value={share == null ? '—' : `${share}%`}
        hint={tr('云端 {n} 次', { n: today.length - local })}
      />
    </section>
  );
}

function DisabledState() {
  return (
    <EmptyState
      framed
      icon={ServerCog}
      title={tr('算力节点功能未开启')}
      description={tr(
        '把 Intel AI PC、学校算力和云 GPU 接入研协统一调度。在服务端 .env 里加上这一行后重启：',
      )}
    >
      <code className="mt-3 rounded-sm bg-muted px-2 py-1 font-mono text-caption text-fg">
        COMPUTE_NODES_ENABLED=1
      </code>
      <a
        href={COMPUTE_DOCS_URL}
        target="_blank"
        rel="noreferrer"
        className="mt-5 inline-flex h-8 items-center gap-1.5 rounded-md border border-line-strong bg-surface px-3 text-small text-fg shadow-xs hover:bg-subtle"
      >
        <BookOpen className="size-4" aria-hidden />
        {tr('查看接入文档')}
      </a>
    </EmptyState>
  );
}

function Loading() {
  return (
    <div className="space-y-4" aria-busy>
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        {[0, 1, 2, 3].map((i) => (
          <Skeleton key={i} className="h-24" />
        ))}
      </div>
      <Skeleton className="h-14" />
      <div className="grid gap-4 lg:grid-cols-3">
        {[0, 1, 2].map((i) => (
          <Skeleton key={i} className="h-72" />
        ))}
      </div>
    </div>
  );
}

export function DisabledComputeState() {
  return <DisabledState />;
}

export function ComputePage() {
  const nodesQ = useComputeNodes();
  const disabled = isComputeDisabled(nodesQ.error) || nodesQ.data?.enabled === false;
  const ready = !!nodesQ.data && !disabled;
  const decisionsQ = useComputeDecisions(ready);
  const policyQ = useComputePolicy(ready);
  const jobsQ = useComputeJobs(ready);
  const scienceQ = useScienceJobs(ready);
  const cloudQ = useComputeCloud(ready);
  const [adding, setAdding] = useState(false);
  const nodes = useMemo(() => nodesQ.data?.nodes ?? [], [nodesQ.data]);
  const decisions = decisionsQ.data ?? [];

  return (
    <div className="flex min-w-0 flex-col">
      <PageHeader
        title={tr('调度总览')}
        description={tr(
          '每台能算的机器都是一个节点：调度器按隐私级别、负载和实测速度决定任务在哪儿算，每次决策都有记录。',
        )}
        actions={
          ready ? (
            <Button
              variant="primary"
              onClick={() => setAdding(true)}
              leftIcon={<Plus strokeWidth={1.75} aria-hidden />}
            >
              {tr('添加节点')}
            </Button>
          ) : undefined
        }
      />
      {disabled ? (
        <DisabledState />
      ) : nodesQ.isError ? (
        <EmptyState
          framed
          icon={ServerCog}
          title={tr('算力状态加载失败')}
          description={(nodesQ.error as Error).message}
          action={
            <Button
              onClick={() => void nodesQ.refetch()}
              leftIcon={<RotateCw strokeWidth={1.75} aria-hidden />}
            >
              {tr('重试')}
            </Button>
          }
        />
      ) : !nodesQ.data ? (
        <Loading />
      ) : (
        <div className="flex flex-col gap-8">
          <Summary nodes={nodes} decisions={decisions} />
          <Topology
            nodes={nodes}
            decisions={decisions}
            policy={policyQ.data}
            onAddNode={() => setAdding(true)}
          />
          <div className="grid items-start gap-8 xl:grid-cols-[minmax(0,1fr)_340px] xl:gap-6">
            <DecisionLog decisions={decisions} nodes={nodes} loading={decisionsQ.isLoading} />
            <PolicyPanel policy={policyQ.data} />
          </div>
          <div className="grid items-start gap-8 xl:grid-cols-[minmax(0,1fr)_340px] xl:gap-6">
            <ScienceJobsSection jobs={scienceQ.data ?? []} />
            <div className="flex min-w-0 flex-col gap-4">
              <BenchmarkCompare nodes={nodes} />
              <CloudPanel cloud={cloudQ.data} />
            </div>
          </div>
          <JobsSection jobs={jobsQ.data ?? []} nodes={nodes} />
        </div>
      )}
      <AddNodeDialog open={adding} onOpenChange={setAdding} />
    </div>
  );
}
