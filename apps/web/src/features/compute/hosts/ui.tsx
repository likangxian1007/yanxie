import { motion } from 'motion/react';
import type { LucideIcon } from 'lucide-react';
import type { ReactNode } from 'react';
import { PageHeader } from '@/components/layout/Page';
import { cn } from '@/lib/cn';

/**
 * 算力子页的通用外观：标题区（顶栏标题 + 页内大标题与说明）、统计块、
 * 带图标的面板、交错入场的列表。
 */

export function SubHeader({
  title,
  description,
  actions,
  toolbarTitle,
}: {
  title: ReactNode;
  description?: ReactNode;
  actions?: ReactNode;
  toolbarTitle?: ReactNode;
}) {
  return (
    <>
      <PageHeader title={toolbarTitle ?? title} className="hidden" />
      <header className="mb-6 flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div className="min-w-0">
          <h1 className="text-h1 text-fg">{title}</h1>
          {description && (
            <p className="mt-1.5 max-w-[46em] text-small text-pretty text-fg-muted">
              {description}
            </p>
          )}
        </div>
        {actions && <div className="flex shrink-0 flex-wrap items-center gap-2">{actions}</div>}
      </header>
    </>
  );
}

export function Panel({
  title,
  icon: Icon,
  actions,
  children,
  className,
  bodyClassName,
}: {
  title?: ReactNode;
  icon?: LucideIcon;
  actions?: ReactNode;
  children: ReactNode;
  className?: string;
  bodyClassName?: string;
}) {
  return (
    <section
      className={cn(
        'min-w-0 overflow-hidden rounded-xl border border-line bg-surface shadow-xs',
        className,
      )}
    >
      {(title || actions) && (
        <div className="flex min-h-12 items-center gap-2 border-b border-line px-4 py-2.5">
          {Icon && (
            <Icon className="size-4 shrink-0 text-fg-muted" strokeWidth={1.75} aria-hidden />
          )}
          {title && <h2 className="min-w-0 flex-1 truncate text-h3 text-fg">{title}</h2>}
          {actions && <div className="flex shrink-0 items-center gap-1.5">{actions}</div>}
        </div>
      )}
      <div className={cn('p-4', bodyClassName)}>{children}</div>
    </section>
  );
}

export function StatTile({
  icon: Icon,
  label,
  value,
  hint,
  tone = 'neutral',
}: {
  icon: LucideIcon;
  label: ReactNode;
  value: ReactNode;
  hint?: ReactNode;
  tone?: 'neutral' | 'accent' | 'success' | 'warning';
}) {
  const toneCls = {
    neutral: 'bg-subtle text-fg-muted',
    accent: 'bg-accent-soft text-accent-text',
    success: 'bg-success-soft text-success',
    warning: 'bg-warning-soft text-warning',
  }[tone];
  return (
    <div className="flex min-w-0 items-start gap-3 rounded-xl border border-line bg-surface p-4 shadow-xs">
      <span className={cn('grid size-9 shrink-0 place-items-center rounded-lg', toneCls)}>
        <Icon className="size-[18px]" strokeWidth={1.75} aria-hidden />
      </span>
      <div className="min-w-0">
        <div className="text-caption text-fg-subtle">{label}</div>
        <div className="mt-0.5 truncate text-h2 text-fg tabular-nums">{value}</div>
        {hint && <div className="mt-0.5 truncate text-caption text-fg-subtle">{hint}</div>}
      </div>
    </div>
  );
}

/** 交错淡入的列表容器 / 项 */
export const listVariants = {
  hidden: {},
  visible: { transition: { staggerChildren: 0.035, delayChildren: 0.02 } },
};
export const itemVariants = {
  hidden: { opacity: 0, y: 8 },
  visible: { opacity: 1, y: 0, transition: { duration: 0.24, ease: [0.16, 1, 0.3, 1] as const } },
};

export function Stagger({
  children,
  className,
  as = 'div',
  ...rest
}: {
  children: ReactNode;
  className?: string;
  as?: 'div' | 'ul';
  'aria-label'?: string;
}) {
  const C = as === 'ul' ? motion.ul : motion.div;
  return (
    <C variants={listVariants} initial="hidden" animate="visible" className={className} {...rest}>
      {children}
    </C>
  );
}

/** 小号键值行 */
export function KV({ k, v, mono }: { k: ReactNode; v: ReactNode; mono?: boolean }) {
  return (
    <div className="flex min-w-0 items-baseline justify-between gap-3 py-1.5 text-small">
      <dt className="shrink-0 text-fg-muted">{k}</dt>
      <dd className={cn('min-w-0 truncate text-right text-fg', mono && 'font-mono text-caption')}>
        {v}
      </dd>
    </div>
  );
}

/** 用量条 */
export function Meter({ value, max, label }: { value: number; max: number; label: string }) {
  const pct = max > 0 ? Math.min(100, (value / max) * 100) : 0;
  return (
    <div
      role="meter"
      aria-label={label}
      aria-valuemin={0}
      aria-valuemax={max}
      aria-valuenow={value}
      className="h-1.5 overflow-hidden rounded-full bg-subtle"
    >
      <motion.div
        initial={{ width: 0 }}
        animate={{ width: `${pct}%` }}
        transition={{ duration: 0.6, ease: [0.16, 1, 0.3, 1] }}
        className={cn(
          'h-full rounded-full',
          pct >= 90 ? 'bg-danger' : pct >= 70 ? 'bg-warning' : 'bg-accent',
        )}
      />
    </div>
  );
}
