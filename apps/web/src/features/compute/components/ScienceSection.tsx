import { Cloud, FlaskConical, Laptop, Square } from 'lucide-react';
import { Badge, Button, EmptyState, RelativeTime, type BadgeTone } from '@/components/ui';
import { tr, trServer } from '@/lib/i18n';
import { fmtDuration } from '../format';
import { useCancelScienceJob, useDestroyCloudInstance } from '../queries';
import type {
  ComputeBenchmark,
  ComputeCloudInstance,
  ComputeCloudStatus,
  ComputeNode,
  ScienceJob,
  ScienceJobStatus,
} from '../types';

/**
 * 科研计算（docs/compute.md §5–§6）：科研计算任务列表、本机 vs 云端基准对比、云端按需开机状态。
 */

function fmtUsd(v: number | null | undefined): string {
  if (v == null) return '—';
  return `$${v < 1 ? v.toFixed(3) : v.toFixed(2)}`;
}

function scienceStatusLabel(s: ScienceJobStatus): string {
  switch (s) {
    case 'queued':
      return tr('排队中');
    case 'provisioning':
      return tr('开云主机中');
    case 'running':
      return tr('运行中');
    case 'succeeded':
      return tr('已完成');
    case 'failed':
      return tr('失败');
    case 'cancelled':
      return tr('已取消');
  }
}

const SCIENCE_TONE: Record<ScienceJobStatus, BadgeTone> = {
  queued: 'neutral',
  provisioning: 'warning',
  running: 'accent',
  succeeded: 'success',
  failed: 'danger',
  cancelled: 'neutral',
};

const scienceActive = (s: ScienceJobStatus) =>
  s === 'queued' || s === 'provisioning' || s === 'running';

function scienceDuration(j: ScienceJob): string {
  if (j.metrics.wallSec != null) return fmtDuration(j.metrics.wallSec * 1000);
  if (!j.startedAt) return '—';
  const end = j.finishedAt ? new Date(j.finishedAt).getTime() : Date.now();
  return fmtDuration(end - new Date(j.startedAt).getTime());
}

function sliceNodes(j: ScienceJob): string {
  const names = [...new Set(j.slices.map((s) => s.nodeName).filter((n): n is string => !!n))];
  return names.join('、');
}

export function ScienceJobsSection({ jobs }: { jobs: ScienceJob[] }) {
  const cancel = useCancelScienceJob();
  return (
    <section aria-labelledby="compute-science-jobs" className="min-w-0">
      <div className="mb-2 flex flex-wrap items-center gap-2">
        <h2 id="compute-science-jobs" className="text-h3 text-fg">
          {tr('科研计算')}
        </h2>
        <span className="text-caption text-fg-subtle tabular-nums">{jobs.length}</span>
        <span className="ml-auto text-caption text-fg-subtle">
          {tr('Agent 用 submit_compute_job 提交，参数网格自动切片到多台节点再合并')}
        </span>
      </div>
      {jobs.length === 0 ? (
        <EmptyState
          framed
          icon={FlaskConical}
          className="py-10"
          title={tr('还没有科研计算任务')}
          description={tr(
            '让 Agent 跑 Python 脚本或参数扫描时，调度器按基准速度、隐私和预算把它们分到本机或云端节点。',
          )}
        />
      ) : (
        <ul
          aria-label={tr('科研计算任务')}
          className="divide-y divide-line overflow-hidden rounded-lg border border-line bg-surface"
        >
          {jobs.map((j) => (
            <li key={j.id} className="flex min-w-0 flex-col gap-1 px-3 py-2.5">
              <div className="flex min-w-0 items-center gap-2">
                <span className="min-w-0 flex-1 truncate text-small text-fg">
                  {j.kind === 'benchmark' ? tr('基准测试') : j.title}
                </span>
                <span className="shrink-0 text-caption text-fg-subtle tabular-nums">
                  {scienceDuration(j)}
                </span>
                <Badge tone={SCIENCE_TONE[j.status]}>{scienceStatusLabel(j.status)}</Badge>
                {scienceActive(j.status) && (
                  <Button
                    size="sm"
                    variant="ghost"
                    onClick={() => cancel.mutate(j.id)}
                    disabled={cancel.isPending}
                    leftIcon={<Square strokeWidth={1.75} aria-hidden />}
                  >
                    {tr('取消任务')}
                  </Button>
                )}
              </div>
              <div className="truncate text-caption text-fg-subtle tabular-nums">
                {tr('{n} 组参数 · {s} 片', { n: j.caseCount, s: j.slices.length })}
                {sliceNodes(j) && ` · ${sliceNodes(j)}`}
                {j.estimate.costUsd != null &&
                  ` · ${tr('预估 {usd}', { usd: fmtUsd(j.estimate.costUsd) })}`}
                {' · '}
                <RelativeTime iso={j.createdAt} />
              </div>
              {j.error ? (
                <p className="truncate text-caption text-danger">{trServer(j.error)}</p>
              ) : (
                j.summary && <p className="truncate text-caption text-fg-muted">{j.summary}</p>
              )}
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

// ---------------------------------------------------------------- 本机 vs 云端基准

type Benched = { node: ComputeNode; b: ComputeBenchmark };

function best(nodes: ComputeNode[], local: boolean): Benched | null {
  let top: Benched | null = null;
  for (const n of nodes) {
    if ((n.tier === 'pc') !== local || !n.benchmark) continue;
    if (!top || n.benchmark.score > top.b.score) top = { node: n, b: n.benchmark };
  }
  return top;
}

const TESTS: { key: keyof ComputeBenchmark['seconds']; label: () => string }[] = [
  { key: 'matmul', label: () => tr('矩阵乘') },
  { key: 'fft', label: () => 'FFT' },
  { key: 'solve', label: () => tr('线性方程组') },
  { key: 'montecarlo', label: () => tr('蒙特卡洛（单核）') },
];

function BenchColumn({
  title,
  icon: Icon,
  item,
  max,
}: {
  title: string;
  icon: typeof Laptop;
  item: Benched | null;
  max: number;
}) {
  return (
    <div className="min-w-0 space-y-2">
      <div className="flex min-w-0 items-center gap-1.5 text-small font-medium text-fg">
        <Icon className="size-3.5 shrink-0 text-fg-subtle" aria-hidden />
        <span className="shrink-0">{title}</span>
        {item && <span className="truncate font-normal text-fg-subtle">{item.node.name}</span>}
      </div>
      {item ? (
        <>
          <div>
            <div className="text-h2 text-fg tabular-nums">{item.b.score.toFixed(2)}×</div>
            <div
              role="meter"
              aria-label={tr('{title}多线程得分', { title })}
              aria-valuemin={0}
              aria-valuemax={max}
              aria-valuenow={item.b.score}
              className="mt-1 h-1.5 overflow-hidden rounded-full bg-subtle"
            >
              <div
                className="h-full rounded-full bg-accent"
                style={{ width: `${Math.max(4, (item.b.score / max) * 100)}%` }}
              />
            </div>
            <div className="mt-1 text-caption text-fg-subtle tabular-nums">
              {tr('单核 {s}× · {t} 线程', { s: item.b.singleScore.toFixed(2), t: item.b.threads })}
              {item.b.blas && ` · ${item.b.blas}`}
            </div>
          </div>
          <dl className="grid grid-cols-2 gap-x-3 gap-y-0.5 text-caption tabular-nums">
            {TESTS.map((t) => (
              <div key={t.key} className="flex min-w-0 justify-between gap-2">
                <dt className="truncate text-fg-muted">{t.label()}</dt>
                <dd className="text-fg">{item.b.seconds[t.key].toFixed(2)} s</dd>
              </div>
            ))}
          </dl>
        </>
      ) : (
        <p className="rounded-md bg-subtle px-3 py-2 text-caption text-fg-muted">
          {tr('还没有基准：在节点卡片上点「跑基准测试」')}
        </p>
      )}
    </div>
  );
}

export function BenchmarkCompare({ nodes }: { nodes: ComputeNode[] }) {
  const local = best(nodes, true);
  const cloud = best(nodes, false);
  const max = Math.max(local?.b.score ?? 0, cloud?.b.score ?? 0, 1);
  const ratio = local && cloud ? cloud.b.score / local.b.score : null;
  return (
    <section
      aria-labelledby="compute-bench"
      className="min-w-0 rounded-lg border border-line bg-surface p-4"
    >
      <div className="mb-3 flex flex-wrap items-baseline gap-2">
        <h2 id="compute-bench" className="text-h3 text-fg">
          {tr('本机 vs 云端')}
        </h2>
        <span className="text-caption text-fg-subtle">
          {ratio == null
            ? tr('numpy / scipy 固定基准，参考机 = 1×')
            : ratio >= 1
              ? tr('云端多线程快 {x} 倍', { x: ratio.toFixed(1) })
              : tr('本机多线程快 {x} 倍', { x: (1 / ratio).toFixed(1) })}
        </span>
      </div>
      <div className="grid gap-4 sm:grid-cols-2">
        <BenchColumn title={tr('本机')} icon={Laptop} item={local} max={max} />
        <BenchColumn title={tr('云端')} icon={Cloud} item={cloud} max={max} />
      </div>
    </section>
  );
}

// ---------------------------------------------------------------- 云端按需开机

function instanceStatusLabel(s: ComputeCloudInstance['status']): string {
  switch (s) {
    case 'creating':
      return tr('创建中');
    case 'booting':
      return tr('启动中');
    case 'ready':
      return tr('就绪');
    case 'destroying':
      return tr('销毁中');
    case 'destroyed':
      return tr('已销毁');
    case 'failed':
      return tr('失败');
  }
}

const INSTANCE_TONE: Record<ComputeCloudInstance['status'], BadgeTone> = {
  creating: 'warning',
  booting: 'warning',
  ready: 'success',
  destroying: 'neutral',
  destroyed: 'neutral',
  failed: 'danger',
};

const live = (s: ComputeCloudInstance['status']) =>
  s === 'creating' || s === 'booting' || s === 'ready';

export function CloudPanel({ cloud }: { cloud: ComputeCloudStatus | undefined }) {
  const destroy = useDestroyCloudInstance();
  if (!cloud) return null;
  const used = cloud.budgetPerDayUsd > 0 ? cloud.spentTodayUsd / cloud.budgetPerDayUsd : 0;
  return (
    <section
      aria-labelledby="compute-cloud"
      className="min-w-0 rounded-lg border border-line bg-surface p-4"
    >
      <div className="mb-3 flex flex-wrap items-center gap-2">
        <h2 id="compute-cloud" className="text-h3 text-fg">
          {tr('云端按需开机')}
        </h2>
        <Badge tone={cloud.enabled ? 'success' : 'neutral'}>
          {cloud.enabled ? tr('已开启 · Vultr') : tr('未开启')}
        </Badge>
      </div>
      {!cloud.enabled ? (
        <p className="text-small text-fg-muted">
          {tr(
            '在服务端 .env 配置 VULTR_API_KEY 与 COMPUTE_CLOUD_BUDGET_USD_PER_DAY 后，本机算不动的科研计算会自动开云主机，跑完即销毁。',
          )}
        </p>
      ) : (
        <div className="space-y-3">
          <div>
            <div className="flex items-baseline justify-between gap-2 text-small">
              <span className="text-fg-muted">{tr('今日花费')}</span>
              <span className="text-fg tabular-nums">
                {fmtUsd(cloud.spentTodayUsd)} / {fmtUsd(cloud.budgetPerDayUsd)}
              </span>
            </div>
            <div
              role="meter"
              aria-label={tr('今日预算用量')}
              aria-valuemin={0}
              aria-valuemax={cloud.budgetPerDayUsd}
              aria-valuenow={cloud.spentTodayUsd}
              className="mt-1 h-1.5 overflow-hidden rounded-full bg-subtle"
            >
              <div
                className={used >= 0.9 ? 'h-full bg-danger' : 'h-full bg-accent'}
                style={{ width: `${Math.min(100, used * 100)}%` }}
              />
            </div>
            <p className="mt-1 text-caption text-fg-subtle">
              {tr('地区 {region} · 空闲 {m} 分钟后销毁 · 不足 1 小时按 1 小时计费', {
                region: cloud.region,
                m: cloud.idleMinutes,
              })}
            </p>
          </div>
          {cloud.instances.length === 0 ? (
            <p className="text-caption text-fg-subtle">{tr('目前没有云主机')}</p>
          ) : (
            <ul aria-label={tr('云主机')} className="divide-y divide-line border-t border-line">
              {cloud.instances.map((i) => (
                <li key={i.id} className="flex min-w-0 flex-col gap-0.5 py-2">
                  <div className="flex min-w-0 items-center gap-2">
                    <span className="min-w-0 flex-1 truncate font-mono text-small text-fg">
                      {i.plan}
                    </span>
                    <Badge tone={INSTANCE_TONE[i.status]}>{instanceStatusLabel(i.status)}</Badge>
                    {live(i.status) && (
                      <Button
                        size="sm"
                        variant="ghost"
                        onClick={() => destroy.mutate(i.id)}
                        disabled={destroy.isPending}
                      >
                        {tr('销毁')}
                      </Button>
                    )}
                  </div>
                  <div className="truncate text-caption text-fg-subtle tabular-nums">
                    {i.region} · {tr('{usd}/小时', { usd: fmtUsd(i.hourlyUsd) })} ·{' '}
                    {tr('已花 {usd}', { usd: fmtUsd(i.costUsd) })} ·{' '}
                    <RelativeTime iso={i.createdAt} />
                  </div>
                  {(i.error || i.reason) && (
                    <div
                      className={
                        i.error
                          ? 'truncate text-caption text-danger'
                          : 'truncate text-caption text-fg-muted'
                      }
                    >
                      {trServer(i.error ?? i.reason)}
                    </div>
                  )}
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
    </section>
  );
}
