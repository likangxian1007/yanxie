import { motion } from 'motion/react';
import {
  Activity,
  Clock,
  Cpu,
  Eye,
  EyeOff,
  Gauge,
  HardDrive,
  HardDriveDownload,
  Layers,
  MemoryStick,
  Plug,
  Settings,
  SquareTerminal,
  Trash2,
  Wallet,
} from 'lucide-react';
import { useState } from 'react';
import { Link } from 'react-router';
import type { ComputeCloudInstance, ComputeHost } from '@srh/shared';
import { Badge, Button, Skeleton, toast } from '@/components/ui';
import { tr, trServer } from '@/lib/i18n';
import {
  INSTANCE_TONE,
  authLabel,
  categoryLabel,
  fmtBytes,
  fmtMb,
  fmtSpan,
  fmtUptime,
  fmtUsd,
  hostReachable,
  instanceStatusLabel,
  maskIp,
  runningMs,
} from './format';
import { HostScaffold } from './HostPicker';
import { useCheckHost, useHostStats } from './queries';
import { DestroyDialog, liveCost, useNow } from './RentalsPage';
import { KV, Meter, Panel, StatTile, SubHeader } from './ui';

/**
 * 云主机概览（docs/compute.md §8）：规格、状态、费用、运行状态（负载 / 内存 / 磁盘）、
 * Slurm 分区与快捷操作。
 */

function Ip({ ip }: { ip: string | null }) {
  const [show, setShow] = useState(false);
  if (!ip) return <>—</>;
  return (
    <span className="inline-flex items-center gap-1">
      <span className="font-mono">{show ? ip : maskIp(ip)}</span>
      <button
        type="button"
        onClick={() => setShow((v) => !v)}
        aria-label={show ? tr('隐藏 IP') : tr('显示 IP')}
        className="rounded-sm p-0.5 text-fg-subtle hover:text-fg"
      >
        {show ? <EyeOff className="size-3.5" /> : <Eye className="size-3.5" />}
      </button>
    </span>
  );
}

function CloudStats({ c, now }: { c: ComputeCloudInstance; now: number }) {
  return (
    <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
      <StatTile
        icon={Activity}
        tone={c.status === 'ready' ? 'success' : 'accent'}
        label={tr('状态')}
        value={c.power === 'stopped' ? tr('已关机') : instanceStatusLabel(c.status)}
        hint={c.plan}
      />
      <StatTile icon={Clock} label={tr('已运行')} value={fmtSpan(runningMs(c, now))} />
      <StatTile
        icon={Wallet}
        tone="accent"
        label={tr('已计费')}
        value={fmtUsd(liveCost(c, now), 4)}
        hint={tr('{usd}/小时', { usd: fmtUsd(c.hourlyUsd, 4) })}
      />
      <StatTile
        icon={Gauge}
        tone={c.autoDestroyAt ? 'warning' : 'neutral'}
        label={tr('自动销毁')}
        value={
          c.autoDestroyAt
            ? fmtSpan(Math.max(0, new Date(c.autoDestroyAt).getTime() - now))
            : tr('不自动')
        }
        hint={c.autoDestroyAt ? tr('到时自动销毁并停止计费') : tr('在设置里可以改')}
      />
    </div>
  );
}

function ServerStats({ h }: { h: ComputeHost }) {
  return (
    <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
      <StatTile
        icon={Plug}
        tone={h.lastCheckOk ? 'success' : h.lastCheckOk === false ? 'warning' : 'neutral'}
        label={tr('连接')}
        value={h.lastCheckOk == null ? tr('未测试') : h.lastCheckOk ? tr('正常') : tr('失败')}
        hint={h.lastCheckMessage ? trServer(h.lastCheckMessage) : undefined}
      />
      <StatTile
        icon={Cpu}
        label={tr('CPU')}
        value={h.info?.cpus ? tr('{n} 核', { n: h.info.cpus }) : '—'}
        hint={h.info?.cpuModel}
      />
      <StatTile icon={MemoryStick} label={tr('内存')} value={fmtMb(h.info?.memMb)} />
      <StatTile
        icon={Layers}
        tone={h.info?.slurm?.length ? 'accent' : 'neutral'}
        label="Slurm"
        value={
          h.info?.slurm?.length ? tr('{n} 个分区', { n: h.info.slurm.length }) : tr('未检测到')
        }
      />
    </div>
  );
}

function LivePanel({ h }: { h: ComputeHost }) {
  const ok = hostReachable(h);
  const s = useHostStats(h.id, ok);
  const d = s.data;
  return (
    <Panel
      title={tr('运行状态')}
      icon={Activity}
      actions={d ? <Badge tone="success">{tr('实时')}</Badge> : null}
    >
      {!ok ? (
        <p className="text-small text-fg-muted">{tr('主机开机完成后显示负载、内存和磁盘。')}</p>
      ) : s.isLoading ? (
        <div className="space-y-3">
          <Skeleton className="h-8" />
          <Skeleton className="h-8" />
          <Skeleton className="h-8" />
        </div>
      ) : s.isError ? (
        <p className="text-small text-danger">{trServer((s.error as Error).message)}</p>
      ) : d ? (
        <div className="space-y-4">
          <div className="grid grid-cols-2 gap-3 text-small">
            <div>
              <div className="text-caption text-fg-subtle">{tr('开机时长')}</div>
              <div className="text-fg tabular-nums">{fmtUptime(d.uptimeSec)}</div>
            </div>
            <div>
              <div className="text-caption text-fg-subtle">{tr('负载（1 / 5 / 15 分钟）')}</div>
              <div className="text-fg tabular-nums">
                {d.load ? d.load.map((x) => x.toFixed(2)).join(' / ') : '—'}
              </div>
            </div>
          </div>
          {d.memTotalMb != null && d.memUsedMb != null && (
            <div>
              <div className="mb-1 flex justify-between text-small">
                <span className="text-fg-muted">{tr('内存')}</span>
                <span className="text-fg tabular-nums">
                  {fmtMb(d.memUsedMb)} / {fmtMb(d.memTotalMb)}
                </span>
              </div>
              <Meter value={d.memUsedMb} max={d.memTotalMb} label={tr('内存')} />
            </div>
          )}
          {d.disks.slice(0, 4).map((k) => (
            <div key={k.mount}>
              <div className="mb-1 flex justify-between gap-2 text-small">
                <span className="truncate font-mono text-caption text-fg-muted">{k.mount}</span>
                <span className="shrink-0 text-fg tabular-nums">
                  {fmtBytes(k.usedKb * 1024)} / {fmtBytes(k.sizeKb * 1024)}
                </span>
              </div>
              <Meter value={k.usedKb} max={k.sizeKb} label={k.mount} />
            </div>
          ))}
        </div>
      ) : null}
    </Panel>
  );
}

export function OverviewPage() {
  const now = useNow();
  const check = useCheckHost();
  const [destroying, setDestroying] = useState<ComputeCloudInstance | null>(null);
  return (
    <>
      <SubHeader title={tr('概览')} toolbarTitle={tr('云主机 · 概览')} />
      <HostScaffold>
        {(h) => {
          const q = `?host=${encodeURIComponent(h.id)}`;
          const ok = hostReachable(h);
          return (
            <motion.div
              key={h.id}
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              className="flex flex-col gap-5"
            >
              {h.cloud ? <CloudStats c={h.cloud} now={now} /> : <ServerStats h={h} />}
              <div className="flex flex-wrap gap-2">
                <Link to={`/compute/terminal${q}`}>
                  <Button
                    variant="primary"
                    disabled={!ok}
                    leftIcon={<SquareTerminal className="size-4" aria-hidden />}
                  >
                    {tr('打开终端')}
                  </Button>
                </Link>
                <Link to={`/compute/storage${q}`}>
                  <Button
                    disabled={!ok}
                    leftIcon={<HardDriveDownload className="size-4" aria-hidden />}
                  >
                    {tr('文件与存储')}
                  </Button>
                </Link>
                <Button
                  variant="secondary"
                  disabled={!ok || check.isPending}
                  loading={check.isPending}
                  onClick={() =>
                    check.mutate(h.id, {
                      onSuccess: (r) =>
                        r.ok
                          ? toast.success(
                              tr('连接成功'),
                              r.latencyMs != null
                                ? tr('握手 {ms} 毫秒', { ms: r.latencyMs })
                                : undefined,
                            )
                          : toast.error(tr('连接失败'), trServer(r.message)),
                    })
                  }
                  leftIcon={<Plug className="size-4" aria-hidden />}
                >
                  {tr('测试连接')}
                </Button>
                <Link to={`/compute/settings${q}`}>
                  <Button variant="ghost" leftIcon={<Settings className="size-4" aria-hidden />}>
                    {tr('设置')}
                  </Button>
                </Link>
                {h.cloud && h.cloud.status !== 'destroyed' && (
                  <Button
                    variant="ghost"
                    className="text-danger"
                    onClick={() => setDestroying(h.cloud)}
                    leftIcon={<Trash2 className="size-4" aria-hidden />}
                  >
                    {tr('销毁')}
                  </Button>
                )}
              </div>
              <div className="grid items-start gap-4 xl:grid-cols-2">
                <Panel title={tr('基本信息')} icon={HardDrive}>
                  <dl className="divide-y divide-line">
                    <KV k={tr('名称')} v={h.name} />
                    <KV k={tr('类型')} v={categoryLabel(h.category)} />
                    {h.cloud && (
                      <>
                        <KV k={tr('规格')} v={h.cloud.plan} mono />
                        <KV
                          k={tr('配置')}
                          v={`${h.cloud.vcpus ?? '—'} vCPU · ${fmtMb(h.cloud.ramMb)} · ${h.cloud.diskGb ?? '—'} GB`}
                        />
                        <KV k={tr('机房')} v={h.cloud.region.toUpperCase()} />
                        <KV
                          k={tr('状态')}
                          v={
                            <Badge tone={INSTANCE_TONE[h.cloud.status]}>
                              {instanceStatusLabel(h.cloud.status)}
                            </Badge>
                          }
                        />
                      </>
                    )}
                    <KV
                      k={tr('地址')}
                      v={h.kind === 'vultr' ? <Ip ip={h.host} /> : `${h.host}:${h.port}`}
                    />
                    <KV k={tr('登录')} v={`${h.username} · ${authLabel(h.authType)}`} />
                    {h.info?.os && <KV k={tr('系统')} v={h.info.os} />}
                    {h.info?.kernel && <KV k={tr('内核')} v={h.info.kernel} mono />}
                    <KV k={tr('主机指纹')} v={h.hostKeySha256 ?? tr('首次连接时记录')} mono />
                  </dl>
                </Panel>
                <LivePanel h={h} />
              </div>
              {h.info?.slurm && h.info.slurm.length > 0 && (
                <Panel title={tr('Slurm 分区')} icon={Layers} bodyClassName="p-0">
                  <table className="w-full text-small">
                    <thead className="bg-subtle text-left text-caption text-fg-subtle">
                      <tr>
                        <th className="px-4 py-2 font-normal">{tr('分区')}</th>
                        <th className="px-4 py-2 font-normal">{tr('状态')}</th>
                        <th className="px-4 py-2 font-normal">{tr('节点')}</th>
                        <th className="px-4 py-2 font-normal">{tr('每节点 CPU')}</th>
                        <th className="px-4 py-2 font-normal">{tr('每节点内存')}</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-line">
                      {h.info.slurm.map((p) => (
                        <tr key={p.partition}>
                          <td className="px-4 py-2 font-mono text-fg">{p.partition}</td>
                          <td className="px-4 py-2">
                            <Badge tone={p.avail === 'up' ? 'success' : 'neutral'}>{p.avail}</Badge>
                          </td>
                          <td className="px-4 py-2 tabular-nums">{p.nodes}</td>
                          <td className="px-4 py-2 tabular-nums">{p.cpus}</td>
                          <td className="px-4 py-2 tabular-nums">{p.memMb} MB</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </Panel>
              )}
            </motion.div>
          );
        }}
      </HostScaffold>
      <DestroyDialog instance={destroying} onClose={() => setDestroying(null)} />
    </>
  );
}
