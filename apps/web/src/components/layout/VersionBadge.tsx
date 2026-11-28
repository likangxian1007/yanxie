import { CheckCircle2, History, RefreshCw } from 'lucide-react';
import { Link } from 'react-router';
import { Button } from '@/components/ui/Button';
import { Popover } from '@/components/ui/Popover';
import { BUILD_INFO, useDeployedBuild } from '@/lib/build-info';
import { cn } from '@/lib/cn';
import { locale, tr } from '@/lib/i18n';

function builtAtText(iso: string): string {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  return d.toLocaleString(locale(), {
    month: 'numeric',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

/**
 * 侧栏 logo 下的版本徽标：显示当前页面的构建版本，点开看构建信息、检查更新、进更新日志。
 * 服务器上已经部署了更新的版本时，徽标出提示点，弹层里可以一键刷新到新版本。
 */
export function VersionBadge({ className }: { className?: string }) {
  const deployed = useDeployedBuild();
  const { latest, updateAvailable } = deployed;
  const built = builtAtText(BUILD_INFO.builtAt);

  return (
    <Popover
      label={tr('版本信息')}
      side="bottom"
      align="start"
      className="w-64"
      trigger={
        <button
          type="button"
          data-version-badge=""
          title={tr('构建 {sha}', { sha: BUILD_INFO.sha })}
          className={cn(
            'relative inline-flex h-4 items-center rounded-xs border border-line px-1 text-caption leading-none font-normal tabular-nums text-fg-subtle',
            'transition-colors hover:border-line-strong hover:text-fg-muted focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent',
            className,
          )}
        >
          v{BUILD_INFO.version}
          {updateAvailable && (
            <span
              aria-label={tr('有新版本')}
              className="absolute -top-1 -right-1 size-2 rounded-full bg-accent ring-2 ring-canvas"
            />
          )}
        </button>
      }
    >
      {(close) => (
        <div className="p-2">
          <div className="flex items-center justify-between">
            <span className="text-small text-fg-muted">{tr('当前版本')}</span>
            <button
              type="button"
              aria-label={tr('检查更新')}
              title={tr('检查更新')}
              onClick={() => void deployed.refetch()}
              className="flex size-7 items-center justify-center rounded-sm text-fg-subtle hover:bg-muted/60 hover:text-fg"
            >
              <RefreshCw
                size={14}
                strokeWidth={1.75}
                aria-hidden
                className={cn(deployed.isFetching && 'animate-spin motion-reduce:animate-none')}
              />
            </button>
          </div>

          <div className="mt-2 flex flex-col items-center gap-1 pb-3 text-center">
            <div className="flex items-center gap-1.5">
              <span className="text-h2 tabular-nums text-fg">v{BUILD_INFO.version}</span>
              {!updateAvailable && latest && (
                <CheckCircle2 size={16} strokeWidth={1.75} aria-hidden className="text-success" />
              )}
            </div>
            <span className="text-caption font-normal text-fg-subtle tabular-nums">
              {built
                ? tr('构建 {sha} · {time}', { sha: BUILD_INFO.sha, time: built })
                : tr('构建 {sha}', { sha: BUILD_INFO.sha })}
            </span>
            <span
              role="status"
              className={cn(
                'mt-1 text-small',
                updateAvailable ? 'text-accent-text' : 'text-fg-muted',
              )}
            >
              {updateAvailable && latest
                ? tr('有新版本 v{version}（{sha}）', { version: latest.version, sha: latest.sha })
                : latest
                  ? tr('已是最新版本')
                  : deployed.isFetching
                    ? tr('正在检查更新…')
                    : tr('暂时无法检查更新')}
            </span>
            {updateAvailable && (
              <Button
                size="sm"
                variant="primary"
                className="mt-2"
                onClick={() => window.location.reload()}
              >
                {tr('立即更新')}
              </Button>
            )}
          </div>

          <div className="border-t border-line pt-1">
            <Link
              to="/feedback?tab=changelog"
              onClick={close}
              className="flex h-8 items-center gap-2 rounded-sm px-2 text-small text-fg-muted hover:bg-muted/60 hover:text-fg"
            >
              <History size={14} strokeWidth={1.75} aria-hidden />
              {tr('查看更新日志')}
            </Link>
          </div>
        </div>
      )}
    </Popover>
  );
}
