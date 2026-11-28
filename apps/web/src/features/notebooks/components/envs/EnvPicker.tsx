import type { NotebookEnv, NotebookEnvId } from '@srh/shared';
import { Badge, Skeleton } from '@/components/ui';
import { cn } from '@/lib/cn';
import { tr } from '@/lib/i18n';
import { ENV_ICON, envName, envSummary, selfTestLabel } from './env-meta';

/**
 * 计算环境选择：一组单选卡片（手机上单列，宽屏两列）。
 * 卡片：图标 + 名字 + 自检状态 + 一句话 + 主要包。服务器未安装的环境不能选。
 */
export function EnvPicker({
  envs,
  value,
  onChange,
  defaultEnv,
  disabled,
  onShowDetail,
  label = tr('计算环境'),
}: {
  envs: NotebookEnv[];
  value: NotebookEnvId;
  onChange: (env: NotebookEnvId) => void;
  /** 课题默认环境：卡片上标「默认」 */
  defaultEnv?: NotebookEnvId;
  disabled?: boolean;
  onShowDetail?: (env: NotebookEnvId) => void;
  label?: string;
}) {
  return (
    <div role="radiogroup" aria-label={label} className="grid gap-2 sm:grid-cols-2">
      {envs.map((env) => {
        const Icon = ENV_ICON[env.id];
        const selected = env.id === value;
        const st = selfTestLabel(env.selfTest);
        const off = disabled || !env.available;
        return (
          <div
            key={env.id}
            className={cn(
              'group relative flex min-w-0 flex-col gap-2 rounded-lg border bg-surface p-3 transition-colors',
              selected ? 'border-accent ring-1 ring-accent' : 'border-line',
              !off && !selected && 'hover:border-line-strong hover:bg-subtle',
              off && !selected && 'opacity-60',
            )}
          >
            <button
              type="button"
              role="radio"
              aria-checked={selected}
              disabled={off}
              onClick={() => onChange(env.id)}
              className="absolute inset-0 rounded-lg focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent disabled:cursor-not-allowed"
            >
              <span className="sr-only">
                {envName(env)}
                {!env.available ? tr('（服务器未安装）') : ''}
              </span>
            </button>
            <div className="pointer-events-none flex items-center gap-2.5">
              <span
                className={cn(
                  'grid size-8 shrink-0 place-items-center rounded-md border',
                  selected
                    ? 'border-accent/30 bg-accent-soft text-accent-text'
                    : 'border-line bg-subtle text-fg-muted',
                )}
              >
                <Icon size={16} strokeWidth={1.75} aria-hidden />
              </span>
              <span className="min-w-0 flex-1 truncate text-small font-medium text-fg">
                {envName(env)}
              </span>
              {defaultEnv === env.id && <Badge tone="accent">{tr('默认')}</Badge>}
              {env.language === 'r' && <Badge>R</Badge>}
            </div>
            <p className="pointer-events-none line-clamp-2 text-caption text-fg-muted">
              {envSummary(env)}
            </p>
            <p className="pointer-events-none truncate font-mono text-caption text-fg-subtle">
              {env.highlights.map((h) => h.name).join(' · ')}
            </p>
            <div className="flex items-center gap-2">
              <span
                className={cn(
                  'pointer-events-none inline-flex items-center gap-1.5 text-caption',
                  st.tone === 'success'
                    ? 'text-success'
                    : st.tone === 'warning'
                      ? 'text-warning'
                      : st.tone === 'danger'
                        ? 'text-danger'
                        : 'text-fg-subtle',
                )}
              >
                <span aria-hidden className="size-1.5 rounded-full bg-current" />
                {st.text}
              </span>
              {onShowDetail && (
                <button
                  type="button"
                  onClick={() => onShowDetail(env.id)}
                  className="relative ml-auto -my-2 -mr-2 inline-flex min-h-11 items-center rounded-md px-2 text-caption text-accent-text hover:underline focus-visible:outline-2 focus-visible:outline-accent"
                >
                  {tr('{count} 个包', { count: env.packageCount })}
                </button>
              )}
            </div>
          </div>
        );
      })}
    </div>
  );
}

export function EnvPickerSkeleton() {
  return (
    <div role="status" aria-label={tr('正在加载')} className="grid gap-2 sm:grid-cols-2">
      {[0, 1, 2, 3].map((i) => (
        <Skeleton key={i} className="h-32 rounded-lg" />
      ))}
    </div>
  );
}
