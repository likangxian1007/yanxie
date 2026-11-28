import { LayoutGroup, motion } from 'motion/react';
import {
  Activity,
  HardDrive,
  History,
  LayoutGrid,
  Laptop,
  Network,
  Server,
  Settings,
  SquareTerminal,
  Zap,
  type LucideIcon,
} from 'lucide-react';
import { NavLink, Outlet, useLocation, useSearchParams } from 'react-router';
import { cn } from '@/lib/cn';
import { tr } from '@/lib/i18n';
import { spring } from '@/lib/motion';
import { DisabledComputeState } from '../ComputePage';
import { isComputeDisabled, useComputeNodes } from '../queries';

/**
 * 算力页的二级导航（docs/compute.md §8）：云主机（概览、存储、终端、设置）、
 * 算力（可租规格、租用中、租用历史、我的服务器、我的电脑）、调度（调度总览）。
 * 桌面左侧一列，手机顶部横向滚动。选中的主机放在 ?host= 里，切换子页时保留。
 */

interface NavItem {
  to: string;
  label: string;
  icon: LucideIcon;
  /** 云主机组：带上 ?host= */
  host?: boolean;
  end?: boolean;
}

function groups(): { title: string; items: NavItem[] }[] {
  return [
    {
      title: tr('云主机'),
      items: [
        { to: '/compute/host', label: tr('概览'), icon: LayoutGrid, host: true },
        { to: '/compute/storage', label: tr('存储'), icon: HardDrive, host: true },
        { to: '/compute/terminal', label: tr('终端'), icon: SquareTerminal, host: true },
        { to: '/compute/settings', label: tr('设置'), icon: Settings, host: true },
      ],
    },
    {
      title: tr('算力'),
      items: [
        { to: '/compute/plans', label: tr('可租规格'), icon: Zap },
        { to: '/compute/rentals', label: tr('租用中'), icon: Activity },
        { to: '/compute/history', label: tr('租用历史'), icon: History },
        { to: '/compute/servers', label: tr('我的服务器'), icon: Server },
        { to: '/compute/pcs', label: tr('我的电脑'), icon: Laptop },
      ],
    },
    {
      title: tr('调度'),
      items: [{ to: '/compute', label: tr('调度总览'), icon: Network, end: true }],
    },
  ];
}

function NavItemLink({
  item,
  hostQuery,
  layoutId,
  compact,
}: {
  item: NavItem;
  hostQuery: string;
  layoutId: string;
  compact?: boolean;
}) {
  const Icon = item.icon;
  return (
    <NavLink
      to={item.host && hostQuery ? `${item.to}?host=${encodeURIComponent(hostQuery)}` : item.to}
      end={item.end ?? true}
      className={({ isActive }) =>
        cn(
          'relative flex shrink-0 items-center gap-2 rounded-md text-small outline-none transition-colors duration-(--dur-fast)',
          'focus-visible:ring-2 focus-visible:ring-ring',
          compact ? 'h-8 px-3' : 'h-8 px-2.5',
          isActive ? 'text-fg' : 'text-fg-muted hover:bg-subtle hover:text-fg',
        )
      }
    >
      {({ isActive }) => (
        <>
          {isActive && (
            <motion.span
              layoutId={layoutId}
              transition={spring.snappy}
              className={cn(
                'absolute inset-0 rounded-md',
                compact ? 'bg-surface shadow-xs ring-1 ring-line' : 'bg-subtle',
              )}
              aria-hidden
            />
          )}
          <Icon className="relative size-4 shrink-0" strokeWidth={1.75} aria-hidden />
          <span className="relative whitespace-nowrap">{item.label}</span>
        </>
      )}
    </NavLink>
  );
}

export function ComputeNav() {
  const [params] = useSearchParams();
  const hostQuery = params.get('host') ?? '';
  const gs = groups();
  return (
    <>
      {/* 手机：横向滚动 */}
      <nav
        aria-label={tr('算力导航')}
        className="-mx-4 mb-4 overflow-x-auto px-4 pb-1 md:hidden [scrollbar-width:none]"
      >
        <LayoutGroup id="compute-nav-m">
          <div className="flex w-max items-center gap-1 rounded-lg bg-subtle p-1">
            {gs.map((g, gi) => (
              <div key={g.title} className="flex items-center gap-1">
                {gi > 0 && <span aria-hidden className="mx-1 h-4 w-px bg-line-strong" />}
                {g.items.map((it) => (
                  <NavItemLink
                    key={it.to}
                    item={it}
                    hostQuery={hostQuery}
                    layoutId="compute-nav-pill-m"
                    compact
                  />
                ))}
              </div>
            ))}
          </div>
        </LayoutGroup>
      </nav>
      {/* 桌面：左侧一列 */}
      <nav
        aria-label={tr('算力导航')}
        className="sticky top-4 hidden w-44 shrink-0 self-start md:block"
      >
        <LayoutGroup id="compute-nav-d">
          {gs.map((g) => (
            <div key={g.title} className="mb-5">
              <div className="mb-1 px-2.5 text-caption text-fg-subtle">{g.title}</div>
              <div className="flex flex-col gap-0.5">
                {g.items.map((it) => (
                  <NavItemLink
                    key={it.to}
                    item={it}
                    hostQuery={hostQuery}
                    layoutId="compute-nav-pill-d"
                  />
                ))}
              </div>
            </div>
          ))}
        </LayoutGroup>
      </nav>
    </>
  );
}

/** 子页切换时淡入 */
export function ComputeLayout() {
  const loc = useLocation();
  // 功能开关关闭时服务端不注册接口（404）：子页统一显示未开启，不各自报错
  const nodesQ = useComputeNodes();
  const disabled = isComputeDisabled(nodesQ.error) || nodesQ.data?.enabled === false;
  if (disabled && loc.pathname.replace(/\/+$/u, '') !== '/compute')
    return (
      <div className="mx-auto flex w-full max-w-[1440px] flex-1 flex-col px-4 pt-5 pb-10 md:px-6 md:pt-6">
        <DisabledComputeState />
      </div>
    );
  return (
    <div className="mx-auto flex w-full max-w-[1440px] flex-1 flex-col px-4 pt-5 pb-10 md:flex-row md:gap-8 md:px-6 md:pt-6">
      <ComputeNav />
      <motion.div
        key={loc.pathname}
        initial={{ opacity: 0, y: 6 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.22, ease: [0.16, 1, 0.3, 1] }}
        className="flex min-w-0 flex-1 flex-col"
      >
        <Outlet />
      </motion.div>
    </div>
  );
}
