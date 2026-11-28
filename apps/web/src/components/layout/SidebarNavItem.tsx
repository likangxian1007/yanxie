import { useRoutePreload } from '@/app/route-preload';
import type { ReactNode } from 'react';
import { Link, NavLink, useLocation } from 'react-router';
import { motion } from 'motion/react';
import { Tooltip } from '@/components/ui';
import { cn } from '@/lib/cn';
import { useMotionPreset } from '@/lib/motion';
import { isNavItemActive, projectPath, type NavItem } from './nav-items';

export interface SidebarNavItemProps {
  item: NavItem;
  projectId: string;
  collapsed: boolean;
  /** 右侧附加内容（计数徽标）；收起时改为图标右上角的小圆点 */
  badge?: ReactNode;
  /** 项挂在分组竖线上：选中时在竖线上画一段强调色短条（随选中项滑动） */
  rail?: boolean;
  onNavigate?: (() => void) | undefined;
  children?: ReactNode;
}

const itemClass = (isActive: boolean, collapsed: boolean) =>
  cn(
    'group relative flex h-8 w-full items-center gap-2.5 rounded-sm px-2 text-small max-md:h-11 select-none',
    'transition-colors duration-(--dur-fast) ease-(--ease-standard)',
    isActive ? 'font-medium text-fg' : 'text-fg-muted hover:bg-muted/60 hover:text-fg',
    collapsed && 'justify-center px-0',
  );

/**
 * 折叠分组下的紧凑图标入口：分组收起后仍能一键直达，悬停显示名称；
 * 当前页高亮，待我处理等有计数时右上角一个小圆点。
 */
export function SidebarNavIcon({
  item,
  projectId,
  hasBadge = false,
  onNavigate,
}: {
  item: NavItem;
  projectId: string;
  hasBadge?: boolean;
  onNavigate?: (() => void) | undefined;
}) {
  const { pathname } = useLocation();
  const Icon = item.icon;
  const to = projectPath(projectId, item.to);
  const preload = useRoutePreload(to);
  const active = isNavItemActive(pathname, projectId, item);
  return (
    <li>
      <Tooltip content={item.label} side="bottom">
        <Link
          to={to}
          {...preload}
          onClick={onNavigate}
          aria-label={item.label}
          aria-current={active ? 'page' : undefined}
          data-nav-icon
          className={cn(
            'relative flex size-7 items-center justify-center rounded-sm select-none max-md:size-10',
            'transition-colors duration-(--dur-fast) ease-(--ease-standard)',
            active ? 'bg-muted text-fg' : 'text-fg-subtle hover:bg-muted/60 hover:text-fg-muted',
          )}
        >
          <Icon size={16} strokeWidth={1.75} aria-hidden />
          {hasBadge && (
            <span
              aria-hidden
              className="absolute top-0.5 right-0.5 size-1.5 rounded-full bg-warning ring-2 ring-subtle"
            />
          )}
        </Link>
      </Tooltip>
    </li>
  );
}

/**
 * 侧栏导航项：选中底色用 layoutId 在项之间滑动（spring.snappy）。
 * 图标和文字压在 z-10：底色滑过中间几项时只从文字下面经过，不会把它们盖住闪一下。
 */
export function SidebarNavItem({
  item,
  projectId,
  collapsed,
  badge,
  rail = false,
  onNavigate,
  children,
}: SidebarNavItemProps) {
  const { spring } = useMotionPreset();
  const { pathname } = useLocation();
  const Icon = item.icon;
  const to = projectPath(projectId, item.to);
  const preload = useRoutePreload(to);

  const inner = (isActive: boolean) => (
    <>
      {isActive && (
        <motion.span
          layoutId="sidebar-active-pill"
          transition={spring.snappy}
          aria-hidden
          className="absolute inset-0 rounded-sm bg-muted"
        />
      )}
      {isActive && rail && !collapsed && (
        <motion.span
          layoutId="sidebar-active-rail"
          transition={spring.snappy}
          aria-hidden
          data-rail-marker
          className="absolute top-1.5 bottom-1.5 -left-[7.5px] w-0.5 rounded-full bg-accent max-md:top-2.5 max-md:bottom-2.5"
        />
      )}
      <span className="relative z-10 flex shrink-0">
        <Icon
          size={18}
          strokeWidth={1.75}
          aria-hidden
          className={cn(isActive ? 'text-fg' : 'text-fg-subtle group-hover:text-fg-muted')}
        />
        {collapsed && badge && (
          <span
            aria-hidden
            className="absolute -top-0.5 -right-0.5 size-2 rounded-full bg-warning ring-2 ring-subtle"
          />
        )}
      </span>
      <span className={cn('relative z-10 min-w-0 flex-1 truncate', collapsed && 'sr-only')}>
        {item.label}
      </span>
      {!collapsed && badge && <span className="relative z-10">{badge}</span>}
    </>
  );

  // 带 match 的项（云主机、文献库）要把别的路径也算作当前页，NavLink 只认自己的 to，改用手算
  const active = item.match ? isNavItemActive(pathname, projectId, item) : null;

  return (
    <li>
      <Tooltip content={item.label} side="right" disabled={!collapsed} className="flex w-full">
        {active === null ? (
          <NavLink
            to={to}
            {...preload}
            end={item.to === ''}
            onClick={onNavigate}
            className={({ isActive }) => itemClass(isActive, collapsed)}
          >
            {({ isActive }) => inner(isActive)}
          </NavLink>
        ) : (
          <Link
            to={to}
            {...preload}
            onClick={onNavigate}
            aria-current={active ? 'page' : undefined}
            className={itemClass(active, collapsed)}
          >
            {inner(active)}
          </Link>
        )}
      </Tooltip>
      {children}
    </li>
  );
}
