import { Cloud, GraduationCap, Plus, Server, Zap } from 'lucide-react';
import { useEffect } from 'react';
import { Link, useSearchParams } from 'react-router';
import type { ComputeHost } from '@srh/shared';
import { Button, EmptyState, Select, Skeleton } from '@/components/ui';
import { cn } from '@/lib/cn';
import { tr } from '@/lib/i18n';
import { categoryLabel, hostReachable, instanceStatusLabel } from './format';
import { useHosts } from './queries';

/**
 * 云主机组（概览 / 存储 / 终端 / 设置）共用：选中的主机放在 ?host=，没选就选第一台可连的。
 */
export function useSelectedHost() {
  const q = useHosts();
  const [params, setParams] = useSearchParams();
  const want = params.get('host');
  const hosts = q.data ?? [];
  const host = hosts.find((h) => h.id === want) ?? hosts.find(hostReachable) ?? hosts[0] ?? null;
  useEffect(() => {
    if (host && host.id !== want) {
      const next = new URLSearchParams(params);
      next.set('host', host.id);
      setParams(next, { replace: true });
    }
  }, [host, want, params, setParams]);
  const select = (id: string) => {
    const next = new URLSearchParams(params);
    next.set('host', id);
    setParams(next);
  };
  return { q, hosts, host, select };
}

function HostIcon({ h }: { h: ComputeHost }) {
  const cls = 'size-4';
  if (h.category === 'school')
    return <GraduationCap className={cls} strokeWidth={1.75} aria-hidden />;
  if (h.category === 'cloud') return <Cloud className={cls} strokeWidth={1.75} aria-hidden />;
  return <Server className={cls} strokeWidth={1.75} aria-hidden />;
}

function optionLabel(h: ComputeHost): string {
  const state = h.cloud ? ` · ${instanceStatusLabel(h.cloud.status)}` : '';
  return `${h.name}（${categoryLabel(h.category)}${state}）`;
}

/** 顶部的主机切换条 */
export function HostSwitcher({
  hosts,
  host,
  onSelect,
}: {
  hosts: ComputeHost[];
  host: ComputeHost;
  onSelect: (id: string) => void;
}) {
  const ready = hostReachable(host);
  return (
    <div className="mb-5 flex min-w-0 items-center gap-3 rounded-xl border border-line bg-surface p-2 pl-3 shadow-xs">
      <span className="relative grid size-8 shrink-0 place-items-center rounded-lg bg-subtle text-fg-muted">
        <HostIcon h={host} />
        <span
          className={cn(
            'absolute -top-0.5 -right-0.5 size-2.5 rounded-full border-2 border-surface',
            ready ? 'bg-success' : 'bg-fg-subtle',
          )}
        />
      </span>
      <Select
        aria-label={tr('选择主机')}
        value={host.id}
        onChange={(e) => onSelect(e.target.value)}
        wrapperClassName="min-w-0 flex-1 sm:max-w-sm"
        options={hosts.map((h) => ({ value: h.id, label: optionLabel(h) }))}
      />
      <div className="ml-auto hidden shrink-0 gap-1.5 sm:flex">
        <Link to="/compute/plans">
          <Button size="sm" variant="ghost" leftIcon={<Zap className="size-3.5" aria-hidden />}>
            {tr('租用')}
          </Button>
        </Link>
        <Link to="/compute/servers">
          <Button size="sm" variant="ghost" leftIcon={<Plus className="size-3.5" aria-hidden />}>
            {tr('添加服务器')}
          </Button>
        </Link>
      </div>
    </div>
  );
}

/** 没有任何主机时的空状态 */
export function NoHosts() {
  return (
    <EmptyState
      framed
      icon={Server}
      title={tr('还没有云主机或服务器')}
      description={tr(
        '租一台按小时计费的云主机，或者把学校算力的登录节点加进来，就能在这里看状态、传文件、开终端。',
      )}
      action={
        <div className="flex flex-wrap justify-center gap-2">
          <Link to="/compute/plans">
            <Button variant="primary" leftIcon={<Zap className="size-4" aria-hidden />}>
              {tr('查看可租规格')}
            </Button>
          </Link>
          <Link to="/compute/servers">
            <Button leftIcon={<Plus className="size-4" aria-hidden />}>{tr('添加服务器')}</Button>
          </Link>
        </div>
      }
    />
  );
}

/** 云主机组页面的骨架：加载、无主机、主机切换条 */
export function HostScaffold({ children }: { children: (host: ComputeHost) => React.ReactNode }) {
  const { q, hosts, host, select } = useSelectedHost();
  if (q.isLoading)
    return (
      <div className="space-y-4" aria-busy>
        <Skeleton className="h-12 rounded-xl" />
        <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
          {[0, 1, 2, 3].map((k) => (
            <Skeleton key={k} className="h-20 rounded-xl" />
          ))}
        </div>
        <Skeleton className="h-64 rounded-xl" />
      </div>
    );
  if (!host) return <NoHosts />;
  return (
    <>
      <HostSwitcher hosts={hosts} host={host} onSelect={select} />
      {children(host)}
    </>
  );
}

/** 主机还没准备好（云主机开机中 / 已关机）时的提示 */
export function NotReady({ host }: { host: ComputeHost }) {
  const booting =
    host.cloud && (host.cloud.status === 'creating' || host.cloud.status === 'booting');
  return (
    <EmptyState
      framed
      icon={Cloud}
      title={booting ? tr('云主机正在开机') : tr('主机暂时连不上')}
      description={
        booting
          ? tr('通常 1–3 分钟。开机完成后这里会自动刷新。')
          : tr('云主机已关机或还没有 IP 地址。')
      }
    />
  );
}
