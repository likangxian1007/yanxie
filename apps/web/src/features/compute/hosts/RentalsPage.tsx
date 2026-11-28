import { AnimatePresence, motion } from 'motion/react';
import {
  Activity,
  Clock,
  Cpu,
  History,
  LayoutGrid,
  Loader2,
  MapPin,
  Play,
  Power,
  RotateCw,
  SquareTerminal,
  Trash2,
  Wallet,
  Zap,
} from 'lucide-react';
import { useEffect, useState } from 'react';
import { Link } from 'react-router';
import type { ComputeCloudInstance } from '@srh/shared';
import { Badge, Button, Dialog, EmptyState, Skeleton, toast } from '@/components/ui';
import { cn } from '@/lib/cn';
import { tr, trServer } from '@/lib/i18n';
import { useComputeCloud } from '../queries';
import {
  INSTANCE_TONE,
  fmtMb,
  fmtSpan,
  fmtUsd,
  instanceStatusLabel,
  isLive,
  maskIp,
  runningMs,
} from './format';
import { useCatalog, useCloudHistory, useDestroyInstance, useInstanceAction } from './queries';
import { StatTile, Stagger, SubHeader, itemVariants } from './ui';

/** 每秒走一次的时钟（运行时长、费用实时跳） */
export function useNow(ms = 1000) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), ms);
    return () => clearInterval(t);
  }, [ms]);
  return now;
}

/** 按 Vultr 计费规则算到现在的费用：开始的小时整点计 */
export function liveCost(i: ComputeCloudInstance, now: number): number {
  if (!i.instanceId) return 0;
  const hours = Math.max(1, Math.ceil(runningMs(i, now) / 3600_000 - 1e-9));
  return hours * i.hourlyUsd;
}

export function DestroyDialog({
  instance,
  onClose,
}: {
  instance: ComputeCloudInstance | null;
  onClose: () => void;
}) {
  const destroy = useDestroyInstance();
  return (
    <Dialog
      open={!!instance}
      onOpenChange={(o) => !o && onClose()}
      title={tr('销毁这台云主机？')}
      description={instance ? (instance.label ?? instance.plan) : undefined}
      size="sm"
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            {tr('取消')}
          </Button>
          <Button
            variant="danger"
            loading={destroy.isPending}
            onClick={() =>
              instance &&
              destroy.mutate(instance.id, {
                onSuccess: () => {
                  toast.success(tr('已销毁'), tr('停止计费，记录保留在租用历史里'));
                  onClose();
                },
                onError: (e) => toast.error(tr('销毁失败'), trServer(e.message)),
              })
            }
          >
            {tr('销毁并停止计费')}
          </Button>
        </>
      }
    >
      <p className="text-small text-fg-muted">
        {tr('实例和硬盘上的数据会被永久删除，无法恢复。需要的文件请先在「存储」里下载。')}
      </p>
    </Dialog>
  );
}

function InstanceRow({
  i,
  now,
  onDestroy,
}: {
  i: ComputeCloudInstance;
  now: number;
  onDestroy: () => void;
}) {
  const act = useInstanceAction();
  const ready = i.status === 'ready';
  const stopped = i.power === 'stopped';
  const booting = i.status === 'creating' || i.status === 'booting';
  const hostQ = i.hostId ? `?host=${encodeURIComponent(i.hostId)}` : '';
  const run = (action: 'reboot' | 'halt' | 'start') =>
    act.mutate(
      { id: i.id, action },
      {
        onSuccess: () =>
          toast.success(
            action === 'reboot'
              ? tr('正在重启')
              : action === 'halt'
                ? tr('已关机')
                : tr('正在开机'),
            action === 'halt' ? tr('关机后仍按小时计费，不用了请销毁') : undefined,
          ),
        onError: (e) => toast.error(tr('操作失败'), trServer(e.message)),
      },
    );
  return (
    <motion.li
      layout
      variants={itemVariants}
      exit={{ opacity: 0, x: -12, transition: { duration: 0.16 } }}
      className="flex min-w-0 flex-col gap-3 rounded-xl border border-line bg-surface p-4 shadow-xs lg:flex-row lg:items-center"
    >
      <div className="flex min-w-0 flex-1 items-start gap-3">
        <span
          className={cn(
            'relative mt-0.5 grid size-10 shrink-0 place-items-center rounded-lg',
            ready && !stopped ? 'bg-success-soft text-success' : 'bg-subtle text-fg-muted',
          )}
        >
          {booting ? (
            <Loader2 className="size-5 animate-spin" strokeWidth={1.75} aria-hidden />
          ) : (
            <Cpu className="size-5" strokeWidth={1.75} aria-hidden />
          )}
          {ready && !stopped && (
            <span className="absolute -top-0.5 -right-0.5 size-2.5 rounded-full border-2 border-surface bg-success" />
          )}
        </span>
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2">
            <span className="truncate text-h3 text-fg">{i.label ?? i.plan}</span>
            <Badge tone={stopped ? 'warning' : INSTANCE_TONE[i.status]}>
              {stopped ? tr('已关机') : instanceStatusLabel(i.status)}
            </Badge>
            {!i.manual && <Badge tone="neutral">{tr('调度器自动开机')}</Badge>}
          </div>
          <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-caption text-fg-subtle">
            <span className="font-mono">{i.plan}</span>
            {i.vcpus != null && (
              <span>
                {i.vcpus} vCPU · {fmtMb(i.ramMb)}
              </span>
            )}
            <span className="flex items-center gap-1">
              <MapPin className="size-3" aria-hidden />
              {i.region.toUpperCase()}
            </span>
            <span className="font-mono">{maskIp(i.mainIp)}</span>
          </div>
          {booting && (
            <div className="mt-2 h-1 w-full max-w-xs overflow-hidden rounded-full bg-subtle">
              <motion.div
                className="h-full w-1/3 rounded-full bg-accent"
                animate={{ x: ['-100%', '300%'] }}
                transition={{ duration: 1.4, repeat: Infinity, ease: 'easeInOut' }}
              />
            </div>
          )}
          {i.error && <p className="mt-1 truncate text-caption text-danger">{trServer(i.error)}</p>}
        </div>
      </div>
      <dl className="grid grid-cols-3 gap-3 text-small lg:w-80 lg:shrink-0">
        <div>
          <dt className="text-caption text-fg-subtle">{tr('已运行')}</dt>
          <dd className="text-fg tabular-nums">{fmtSpan(runningMs(i, now))}</dd>
        </div>
        <div>
          <dt className="text-caption text-fg-subtle">{tr('已计费')}</dt>
          <dd className="text-fg tabular-nums">{fmtUsd(liveCost(i, now), 4)}</dd>
        </div>
        <div>
          <dt className="text-caption text-fg-subtle">{tr('自动销毁')}</dt>
          <dd className="text-fg tabular-nums">
            {i.autoDestroyAt
              ? fmtSpan(Math.max(0, new Date(i.autoDestroyAt).getTime() - now))
              : i.manual
                ? tr('不自动')
                : tr('空闲即销毁')}
          </dd>
        </div>
      </dl>
      <div className="flex flex-wrap items-center gap-1.5 lg:justify-end">
        {i.hostId && (
          <>
            <Link to={`/compute/host${hostQ}`}>
              <Button
                size="sm"
                variant="secondary"
                leftIcon={<LayoutGrid className="size-3.5" aria-hidden />}
              >
                {tr('概览')}
              </Button>
            </Link>
            <Link to={`/compute/terminal${hostQ}`} aria-disabled={!ready}>
              <Button
                size="sm"
                variant="secondary"
                disabled={!ready || stopped}
                leftIcon={<SquareTerminal className="size-3.5" aria-hidden />}
              >
                {tr('终端')}
              </Button>
            </Link>
          </>
        )}
        {i.manual && ready && (
          <Button
            size="sm"
            variant="ghost"
            onClick={() => run(stopped ? 'start' : 'reboot')}
            disabled={act.isPending}
            leftIcon={
              stopped ? (
                <Play className="size-3.5" aria-hidden />
              ) : (
                <RotateCw className="size-3.5" aria-hidden />
              )
            }
          >
            {stopped ? tr('开机') : tr('重启')}
          </Button>
        )}
        {i.manual && ready && !stopped && (
          <Button
            size="sm"
            variant="ghost"
            onClick={() => run('halt')}
            disabled={act.isPending}
            leftIcon={<Power className="size-3.5" aria-hidden />}
          >
            {tr('关机')}
          </Button>
        )}
        <Button
          size="sm"
          variant="danger"
          onClick={onDestroy}
          disabled={i.status === 'destroying'}
          leftIcon={<Trash2 className="size-3.5" aria-hidden />}
        >
          {tr('销毁')}
        </Button>
      </div>
    </motion.li>
  );
}

export function RentalsPage() {
  const q = useComputeCloud(true);
  const cat = useCatalog();
  const now = useNow();
  const [destroying, setDestroying] = useState<ComputeCloudInstance | null>(null);
  const live = (q.data?.instances ?? []).filter(
    (i) => isLive(i.status) || i.status === 'destroying',
  );
  const hourly = live.reduce((s, i) => s + i.hourlyUsd, 0);
  const cost = live.reduce((s, i) => s + liveCost(i, now), 0);
  return (
    <>
      <SubHeader
        title={tr('租用中')}
        toolbarTitle={tr('算力 · 租用中')}
        description={tr('正在计费的云主机。费用按开机小时实时累计，不用了随时销毁。')}
        actions={
          <Link to="/compute/plans">
            <Button variant="primary" leftIcon={<Zap className="size-4" aria-hidden />}>
              {tr('租用新主机')}
            </Button>
          </Link>
        }
      />
      {!q.data ? (
        <div className="space-y-3" aria-busy>
          <div className="grid gap-3 sm:grid-cols-3">
            {[0, 1, 2].map((k) => (
              <Skeleton key={k} className="h-20 rounded-xl" />
            ))}
          </div>
          <Skeleton className="h-28 rounded-xl" />
        </div>
      ) : (
        <div className="flex flex-col gap-5">
          <div className="grid gap-3 sm:grid-cols-3">
            <StatTile
              icon={Activity}
              tone={live.length ? 'success' : 'neutral'}
              label={tr('在租实例')}
              value={live.length}
              hint={cat.data ? tr('上限 {n} 台', { n: cat.data.maxInstances }) : undefined}
            />
            <StatTile
              icon={Clock}
              tone="accent"
              label={tr('当前每小时')}
              value={fmtUsd(hourly, 4)}
            />
            <StatTile
              icon={Wallet}
              tone={q.data.spentTodayUsd >= q.data.budgetPerDayUsd * 0.9 ? 'warning' : 'neutral'}
              label={tr('今日已花 / 预算')}
              value={`${fmtUsd(q.data.spentTodayUsd)} / ${fmtUsd(q.data.budgetPerDayUsd, 2)}`}
              hint={live.length ? tr('在租部分 {usd}', { usd: fmtUsd(cost, 4) }) : undefined}
            />
          </div>
          {live.length === 0 ? (
            <EmptyState
              framed
              icon={Activity}
              title={tr('没有正在租用的云主机')}
              description={tr(
                '在「可租规格」里挑一台，开机后就能在终端里跑计算；调度器自动开的实例也会出现在这里。',
              )}
              action={
                <div className="flex flex-wrap justify-center gap-2">
                  <Link to="/compute/plans">
                    <Button variant="primary" leftIcon={<Zap className="size-4" aria-hidden />}>
                      {tr('查看可租规格')}
                    </Button>
                  </Link>
                  <Link to="/compute/history">
                    <Button leftIcon={<History className="size-4" aria-hidden />}>
                      {tr('租用历史')}
                    </Button>
                  </Link>
                </div>
              }
            />
          ) : (
            <Stagger as="ul" className="flex flex-col gap-3" aria-label={tr('租用中')}>
              <AnimatePresence initial={false}>
                {live.map((i) => (
                  <InstanceRow key={i.id} i={i} now={now} onDestroy={() => setDestroying(i)} />
                ))}
              </AnimatePresence>
            </Stagger>
          )}
        </div>
      )}
      <DestroyDialog instance={destroying} onClose={() => setDestroying(null)} />
    </>
  );
}

// ---------------------------------------------------------------- 租用历史

export function HistoryPage() {
  const q = useCloudHistory();
  const rows = q.data ?? [];
  const total = rows.reduce((s, r) => s + r.costUsd, 0);
  const hours = rows.reduce((s, r) => s + (r.instanceId ? runningMs(r) / 3600_000 : 0), 0);
  return (
    <>
      <SubHeader
        title={tr('租用历史')}
        toolbarTitle={tr('算力 · 租用历史')}
        description={tr('所有开过的云主机：手动租用和调度器为科研计算自动开的，含时长与费用。')}
      />
      {q.isLoading ? (
        <Skeleton className="h-64 rounded-xl" />
      ) : rows.length === 0 ? (
        <EmptyState
          framed
          icon={History}
          title={tr('还没有租用记录')}
          description={tr('租过的云主机会记在这里，销毁后也保留。')}
        />
      ) : (
        <div className="flex flex-col gap-5">
          <div className="grid gap-3 sm:grid-cols-3">
            <StatTile icon={History} label={tr('累计次数')} value={rows.length} />
            <StatTile
              icon={Clock}
              label={tr('累计时长')}
              value={tr('{h} 小时', { h: hours.toFixed(1) })}
            />
            <StatTile icon={Wallet} tone="accent" label={tr('累计费用')} value={fmtUsd(total, 4)} />
          </div>
          <div className="overflow-hidden rounded-xl border border-line bg-surface shadow-xs">
            <table className="w-full text-small">
              <thead className="hidden bg-subtle text-left text-caption text-fg-subtle md:table-header-group">
                <tr>
                  <th className="px-4 py-2 font-normal">{tr('名称 / 规格')}</th>
                  <th className="px-4 py-2 font-normal">{tr('状态')}</th>
                  <th className="px-4 py-2 font-normal">{tr('开机时间')}</th>
                  <th className="px-4 py-2 font-normal">{tr('时长')}</th>
                  <th className="px-4 py-2 text-right font-normal">{tr('费用')}</th>
                </tr>
              </thead>
              <motion.tbody
                variants={{ visible: { transition: { staggerChildren: 0.025 } } }}
                initial="hidden"
                animate="visible"
                className="divide-y divide-line"
              >
                {rows.map((r) => (
                  <motion.tr
                    key={r.id}
                    variants={itemVariants}
                    className="grid grid-cols-2 gap-x-3 gap-y-1 px-4 py-3 md:table-row md:p-0"
                  >
                    <td className="col-span-2 min-w-0 md:px-4 md:py-2.5">
                      <div className="truncate text-fg">
                        {r.label ?? (r.manual ? r.plan : tr('科研计算自动开机'))}
                      </div>
                      <div className="truncate font-mono text-caption text-fg-subtle">
                        {r.plan} · {r.region.toUpperCase()}
                      </div>
                    </td>
                    <td className="md:px-4 md:py-2.5">
                      <Badge tone={INSTANCE_TONE[r.status]}>{instanceStatusLabel(r.status)}</Badge>
                    </td>
                    <td className="text-right text-caption text-fg-muted tabular-nums md:px-4 md:py-2.5 md:text-left md:text-small">
                      {new Date(r.createdAt).toLocaleString(undefined, {
                        month: '2-digit',
                        day: '2-digit',
                        hour: '2-digit',
                        minute: '2-digit',
                      })}
                    </td>
                    <td className="text-fg-muted tabular-nums md:px-4 md:py-2.5">
                      {r.instanceId ? fmtSpan(runningMs(r)) : '—'}
                    </td>
                    <td className="text-right text-fg tabular-nums md:px-4 md:py-2.5">
                      {fmtUsd(r.costUsd, 4)}
                    </td>
                  </motion.tr>
                ))}
              </motion.tbody>
            </table>
          </div>
          <p className="text-caption text-fg-subtle">
            {tr(
              '费用按 Vultr 规则估算：月价 ÷ 672 为小时价，不足 1 小时按 1 小时。实际以 Vultr 账单为准。',
            )}
          </p>
        </div>
      )}
    </>
  );
}
