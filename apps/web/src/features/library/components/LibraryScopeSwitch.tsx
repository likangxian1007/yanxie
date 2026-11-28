import { Link } from 'react-router';
import { cn } from '@/lib/cn';
import { tr } from '@/lib/i18n';
import { lastProject, useMe } from '@/lib/session';

/**
 * 文献库顶部的「本课题 / 我的」切换：侧栏只有一个「文献库」入口，
 * 课题文献库（/p/:id/library）和个人文献库（/library）在这里互相跳转。
 * 个人页上的「本课题」回到最近打开的课题（与外壳侧栏用的是同一个课题）。
 */
export function LibraryScopeSwitch({
  personal,
  projectId,
  className,
}: {
  personal: boolean;
  /** 当前课题；个人页传空串，取最近打开的课题 */
  projectId: string;
  className?: string;
}) {
  const me = useMe();
  const projects = (me.data?.projects ?? []).filter((p) => !p.archivedAt);
  const target =
    projectId || (projects.find((p) => p.id === lastProject()) ?? projects[0])?.id || '';

  const items = [
    ...(target ? [{ key: 'project', to: `/p/${target}/library`, label: tr('本课题') }] : []),
    { key: 'mine', to: '/library', label: tr('我的') },
  ];
  const current = personal ? 'mine' : 'project';

  return (
    <nav
      aria-label={tr('文献库范围')}
      className={cn(
        'inline-flex w-fit self-start gap-0.5 rounded-md bg-subtle p-0.5 ring-1 ring-line',
        className,
      )}
    >
      {items.map((item) => {
        const active = item.key === current;
        return (
          <Link
            key={item.key}
            to={item.to}
            aria-current={active ? 'page' : undefined}
            className={cn(
              'relative inline-flex h-7 items-center rounded-sm px-3 text-small font-medium whitespace-nowrap select-none',
              'pointer-coarse:after:absolute pointer-coarse:after:inset-x-0 pointer-coarse:after:-inset-y-2',
              'transition-colors duration-(--dur-fast) ease-(--ease-standard)',
              active
                ? 'bg-surface text-fg shadow-xs ring-1 ring-line dark:bg-muted'
                : 'text-fg-muted hover:text-fg',
            )}
          >
            {item.label}
          </Link>
        );
      })}
    </nav>
  );
}
