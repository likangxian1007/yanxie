import { useState, type CSSProperties, type ReactNode } from 'react';
import { Link } from 'react-router';
import { BarChart3, Copy, Lock, RotateCw } from 'lucide-react';
import type {
  ProjectUsage,
  UsageDay,
  UsageMemberRow,
  UsageRange,
  UsageThreadRow,
} from '@srh/shared';
import { projectPath } from '@/components/layout/nav-items';
import {
  Avatar,
  Badge,
  Button,
  EmptyState,
  IconButton,
  RelativeTime,
  Select,
  Skeleton,
  Tabs,
  toast,
} from '@/components/ui';
import { errorMessage } from '@/features/settings/lib';
import { copyText } from '@/lib/clipboard';
import { cn } from '@/lib/cn';
import { tr } from '@/lib/i18n';
import { useProjectUsage } from '../api';
import {
  formatCompact,
  formatFull,
  formatPercent,
  rowLabel,
  shortModel,
  sortRows,
  usageSummaryText,
  type UsageSort,
} from '../format';

/**
 * 课题用量（对标 DSH Projects 的 Settings → Usage，按研协的多人 + 积分改写）。
 * 用容器查询排版：放进 400px 的辅助面板和整页时都能自适应，不依赖视口宽度。
 */
export interface UsageViewProps {
  projectId: string;
  projectName?: string | undefined;
  className?: string;
}

/** Token 构成三段：未命中缓存的输入、命中缓存的输入、输出 */
const SERIES = [
  { key: 'fresh', color: 'var(--palette-1)', label: () => tr('输入（未命中缓存）') },
  { key: 'cached', color: 'var(--palette-3)', label: () => tr('输入（缓存命中）') },
  { key: 'output', color: 'var(--palette-5)', label: () => tr('输出') },
] as const;

const swatch = (color: string): CSSProperties => ({ background: color });
const modelColor = (i: number) => `var(--palette-${[1, 3, 5, 0, 4, 2, 6, 7][i % 8]})`;

export function UsageView({ projectId, projectName, className }: UsageViewProps) {
  const [range, setRange] = useState<UsageRange>('30d');
  const usage = useProjectUsage(projectId, range);

  const rangeTabs = (
    <Tabs<UsageRange>
      variant="segmented"
      size="sm"
      aria-label={tr('统计范围')}
      layoutId="usage-range"
      value={range}
      onValueChange={setRange}
      items={[
        { value: '7d', label: tr('7 天') },
        { value: '30d', label: tr('30 天') },
        { value: 'all', label: tr('全部') },
      ]}
    />
  );

  if (usage.isPending) {
    return (
      <div className={cn('@container flex flex-col gap-5', className)} aria-busy="true">
        <div className="flex items-center justify-between gap-3">
          <Skeleton className="h-5 w-24" />
          {rangeTabs}
        </div>
        <div className="grid grid-cols-2 gap-3 @2xl:grid-cols-5">
          {Array.from({ length: 5 }, (_, i) => (
            <Skeleton key={i} className="h-20 w-full rounded-lg" />
          ))}
        </div>
        <Skeleton className="h-28 w-full rounded-lg" />
        <Skeleton className="h-48 w-full rounded-lg" />
      </div>
    );
  }
  if (usage.isError) {
    return (
      <div className={cn('@container', className)}>
        <EmptyState
          icon={BarChart3}
          title={tr('用量加载失败')}
          description={errorMessage(usage.error)}
          action={
            <Button
              className="max-md:h-11"
              leftIcon={<RotateCw strokeWidth={1.75} aria-hidden />}
              onClick={() => void usage.refetch()}
            >
              {tr('重试')}
            </Button>
          }
        />
      </div>
    );
  }

  const u = usage.data;
  const copy = async () => {
    const ok = await copyText(usageSummaryText(u, projectName ?? tr('本课题')));
    if (ok) toast.success(tr('已复制用量汇总'));
    else toast.error(tr('复制失败，请手动选择文字复制'));
  };

  return (
    <div
      className={cn(
        '@container flex flex-col gap-6 transition-opacity duration-(--dur-fast)',
        usage.isPlaceholderData && 'opacity-60',
        className,
      )}
    >
      <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
        <h2 className="text-small font-medium text-fg">{tr('本课题')}</h2>
        {!u.billingEnabled && <Badge tone="neutral">{tr('计费未开启')}</Badge>}
        <div className="ml-auto flex items-center gap-1">
          {rangeTabs}
          <IconButton label={tr('复制汇总')} onClick={() => void copy()} className="max-md:size-11">
            <Copy size={16} strokeWidth={1.75} aria-hidden />
          </IconButton>
        </div>
      </div>

      <StatCards u={u} />
      <Composition u={u} />
      <DailyTrend days={u.days} />
      <ThreadTable projectId={projectId} rows={u.threads} />
      <MemberList members={u.members} detailed={u.membersDetailed} />

      <p className="text-caption text-pretty text-fg-subtle">
        {u.range === 'all'
          ? tr(
              '个人会话的用量只有你自己能看到。全部时间里，会话的 tokens 按会话累计（含项目自配模型等不收费的调用）；积分、模型、成员与走势按计费记录。',
            )
          : tr(
              '个人会话的用量只有你自己能看到。统计按计费记录：项目自配的模型不收费，不在这里出现。',
            )}
      </p>
    </div>
  );
}

function Stat({
  label,
  value,
  sub,
  title,
}: {
  label: string;
  value: ReactNode;
  sub?: ReactNode;
  title?: string;
}) {
  return (
    <div className="min-w-0 rounded-lg border border-line bg-surface p-3" title={title}>
      <div className="truncate text-caption text-fg-subtle">{label}</div>
      <div className="mt-1 truncate text-h2 text-fg tabular-nums">{value}</div>
      {sub && <div className="mt-0.5 truncate text-caption text-fg-subtle tabular-nums">{sub}</div>}
    </div>
  );
}

function StatCards({ u }: { u: ProjectUsage }) {
  const t = u.totals;
  return (
    <div className="grid grid-cols-2 gap-3 @2xl:grid-cols-5">
      <Stat label={tr('线程')} value={formatFull(t.threads)} sub={tr('有用量的项目线程')} />
      <Stat
        label={tr('Tokens 总量')}
        value={formatCompact(t.tokens)}
        title={formatFull(t.tokens)}
        sub={tr('{n} 次调用', { n: formatCompact(t.requests) })}
      />
      <Stat
        label={tr('缓存命中率')}
        value={formatPercent(t.hitRate)}
        sub={tr('命中 {n}', { n: formatCompact(t.cached) })}
      />
      <Stat
        label={tr('协调者占比')}
        value={formatPercent(t.coordinatorShare)}
        sub={tr('占总 tokens')}
      />
      <div className="col-span-2 @2xl:col-span-1">
        <Stat
          label={tr('消耗积分')}
          value={formatCompact(t.credits)}
          title={formatFull(t.credits)}
          sub={tr('团队 {team} · 个人 {personal}', {
            team: formatCompact(t.creditsTeam),
            personal: formatCompact(t.creditsPersonal),
          })}
        />
      </div>
    </div>
  );
}

function StackBar({
  parts,
  label,
  className,
}: {
  parts: { key: string; value: number; color: string; title: string }[];
  label: string;
  className?: string;
}) {
  const total = parts.reduce((n, p) => n + p.value, 0);
  return (
    <div
      role="img"
      aria-label={label}
      className={cn('flex h-2 w-full overflow-hidden rounded-full bg-muted', className)}
    >
      {total > 0 &&
        parts.map((p) =>
          p.value > 0 ? (
            <span
              key={p.key}
              title={p.title}
              className="h-full"
              style={{ ...swatch(p.color), width: `${(p.value / total) * 100}%` }}
            />
          ) : null,
        )}
    </div>
  );
}

function Composition({ u }: { u: ProjectUsage }) {
  const t = u.totals;
  const values = { fresh: Math.max(0, t.input - t.cached), cached: t.cached, output: t.output };
  const parts = SERIES.map((s) => ({
    key: s.key,
    value: values[s.key],
    color: s.color,
    title: `${s.label()} ${formatFull(values[s.key])}`,
  }));
  return (
    <section className="rounded-lg border border-line bg-surface p-4" aria-label={tr('Token 构成')}>
      <h3 className="text-small font-medium text-fg">{tr('Token 构成')}</h3>
      <StackBar
        className="mt-3"
        parts={parts}
        label={parts.map((p) => `${p.title}`).join(tr('，'))}
      />
      <ul className="mt-3 grid grid-cols-1 gap-x-6 gap-y-1 @md:grid-cols-3">
        {parts.map((p) => (
          <li key={p.key} className="flex items-center gap-2 text-small">
            <span className="size-2.5 shrink-0 rounded-xs" style={swatch(p.color)} aria-hidden />
            <span className="min-w-0 flex-1 truncate text-fg-muted">
              {SERIES.find((s) => s.key === p.key)!.label()}
            </span>
            <span className="text-fg tabular-nums" title={formatFull(p.value)}>
              {formatCompact(p.value)}
            </span>
          </li>
        ))}
      </ul>

      <h3 className="mt-5 text-small font-medium text-fg">{tr('按模型')}</h3>
      {u.models.length === 0 ? (
        <p className="mt-2 text-small text-fg-subtle">{tr('这段时间没有计费记录')}</p>
      ) : (
        <>
          <StackBar
            className="mt-3"
            label={u.models
              .map((m) => `${shortModel(m.model)} ${formatPercent(m.share)}`)
              .join(tr('，'))}
            parts={u.models.map((m, i) => ({
              key: m.model,
              value: m.tokens,
              color: modelColor(i),
              title: `${shortModel(m.model)} ${formatFull(m.tokens)}`,
            }))}
          />
          <div className="mt-3 overflow-x-auto">
            <table className="w-full table-fixed text-small tabular-nums">
              <thead>
                <tr className="text-caption text-fg-subtle">
                  <th className="py-1 pr-2 text-left font-medium">{tr('模型')}</th>
                  <th className="hidden w-20 py-1 px-2 text-right font-medium @md:table-cell">
                    {tr('输入')}
                  </th>
                  <th className="hidden w-20 py-1 px-2 text-right font-medium @md:table-cell">
                    {tr('缓存命中')}
                  </th>
                  <th className="hidden w-20 py-1 px-2 text-right font-medium @md:table-cell">
                    {tr('输出')}
                  </th>
                  <th className="w-20 py-1 px-2 text-right font-medium">{tr('积分')}</th>
                  <th className="w-14 py-1 pl-2 text-right font-medium">{tr('占比')}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-line">
                {u.models.map((m, i) => (
                  <tr key={m.model}>
                    <td className="py-1.5 pr-2">
                      <span className="flex min-w-0 items-center gap-2">
                        <span
                          className="size-2.5 shrink-0 rounded-xs"
                          style={swatch(modelColor(i))}
                          aria-hidden
                        />
                        <span className="truncate font-mono text-caption text-fg" title={m.model}>
                          {shortModel(m.model)}
                        </span>
                      </span>
                    </td>
                    <td className="hidden px-2 text-right text-fg-muted @md:table-cell">
                      {formatCompact(m.input)}
                    </td>
                    <td className="hidden px-2 text-right text-fg-muted @md:table-cell">
                      {formatPercent(m.hitRate)}
                    </td>
                    <td className="hidden px-2 text-right text-fg-muted @md:table-cell">
                      {formatCompact(m.output)}
                    </td>
                    <td className="px-2 text-right text-fg" title={formatFull(m.credits)}>
                      {formatCompact(m.credits)}
                    </td>
                    <td className="pl-2 text-right text-fg-muted">{formatPercent(m.share)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}
    </section>
  );
}

function shortDate(date: string) {
  const [, m, d] = date.split('-');
  return tr('{m}月{d}日', { m: Number(m), d: Number(d) });
}

function DailyTrend({ days }: { days: UsageDay[] }) {
  const max = Math.max(0, ...days.map((d) => d.tokens));
  const total = days.reduce((n, d) => n + d.tokens, 0);
  if (!days.length) return null;
  return (
    <section className="rounded-lg border border-line bg-surface p-4" aria-label={tr('每日走势')}>
      <div className="flex items-baseline justify-between gap-3">
        <h3 className="text-small font-medium text-fg">{tr('每日走势')}</h3>
        <span className="text-caption text-fg-subtle tabular-nums">
          {max > 0 ? tr('单日最高 {n}', { n: formatCompact(max) }) : tr('这段时间没有计费记录')}
        </span>
      </div>
      <ol
        className="mt-3 flex h-20 items-end gap-px"
        aria-label={tr('共 {days} 天，合计 {total} tokens', {
          days: days.length,
          total: formatCompact(total),
        })}
      >
        {days.map((d) => (
          <li
            key={d.date}
            className="group relative flex h-full min-w-0 flex-1 items-end"
            title={tr('{date}：{tokens} tokens · {credits} 积分', {
              date: shortDate(d.date),
              tokens: formatFull(d.tokens),
              credits: formatFull(d.credits),
            })}
          >
            <span
              className={cn(
                'w-full rounded-t-xs transition-colors duration-(--dur-fast)',
                d.tokens > 0 ? 'bg-accent/70 group-hover:bg-accent' : 'bg-muted',
              )}
              style={{
                height: d.tokens > 0 && max > 0 ? `${Math.max(4, (d.tokens / max) * 100)}%` : '2px',
              }}
            />
          </li>
        ))}
      </ol>
      <div className="mt-1.5 flex justify-between text-caption text-fg-subtle tabular-nums">
        <span>{shortDate(days[0]!.date)}</span>
        <span>{shortDate(days[days.length - 1]!.date)}</span>
      </div>
    </section>
  );
}

function ShareBar({ share, tone = 'accent' }: { share: number; tone?: 'accent' | 'muted' }) {
  return (
    <span className="block h-1.5 w-full overflow-hidden rounded-full bg-muted" aria-hidden>
      {share > 0 && (
        <span
          className={cn(
            'block h-full rounded-full',
            tone === 'accent' ? 'bg-accent' : 'bg-fg-subtle',
          )}
          style={{ width: `${Math.max(2, share * 100)}%` }}
        />
      )}
    </span>
  );
}

const SORT_OPTIONS: { value: UsageSort; label: string }[] = [
  { value: 'share', label: tr('按占比') },
  { value: 'tokens', label: tr('按 Tokens') },
  { value: 'credits', label: tr('按积分') },
  { value: 'recent', label: tr('按最近使用') },
];

/** 桌面：名称 | Tokens | 命中 | 积分 | 占比 */
const ROW_GRID =
  '@xl:grid @xl:grid-cols-[minmax(0,1fr)_5rem_4.5rem_4.5rem_8rem] @xl:items-center @xl:gap-3';

function RowName({ projectId, row }: { projectId: string; row: UsageThreadRow }) {
  const label = rowLabel(row);
  const meta = [shortModel(row.model)].filter(Boolean);
  const name =
    row.kind === 'thread' && row.threadId ? (
      <Link
        to={projectPath(projectId, `threads/${row.threadId}`)}
        className="truncate text-small text-fg hover:text-accent-text hover:underline"
      >
        {label}
      </Link>
    ) : (
      <span
        className={cn(
          'truncate text-small',
          row.kind === 'coordinator' ? 'font-medium text-fg' : 'text-fg',
        )}
      >
        {label}
      </span>
    );
  return (
    <div className="flex min-w-0 items-center gap-2.5">
      {row.kind === 'coordinator' ? (
        <Avatar kind="coordinator" name={label} size={24} />
      ) : row.kind === 'personal' ? (
        <span className="flex size-6 shrink-0 items-center justify-center rounded-full bg-muted text-fg-subtle">
          <Lock size={13} strokeWidth={1.75} aria-hidden />
        </span>
      ) : (
        <span
          className={cn(
            'size-2 shrink-0 rounded-full mx-2',
            row.kind === 'thread' ? 'bg-accent' : 'bg-fg-subtle',
          )}
          aria-hidden
        />
      )}
      <div className="min-w-0 flex-1">
        <div className="flex min-w-0 items-center gap-2">{name}</div>
        <div className="truncate text-caption text-fg-subtle">
          {meta.length > 0 && <span className="font-mono">{meta.join(' ')}</span>}
          {meta.length > 0 && row.lastActiveAt && ' · '}
          {row.lastActiveAt && <RelativeTime iso={row.lastActiveAt} />}
          {row.kind === 'personal' && ` · ${tr('{n} 个会话，仅你可见', { n: row.sessions || 1 })}`}
        </div>
      </div>
    </div>
  );
}

function ThreadTable({ projectId, rows }: { projectId: string; rows: UsageThreadRow[] }) {
  const [sort, setSort] = useState<UsageSort>('share');
  const sorted = sortRows(rows, sort);
  const empty = rows.every((r) => r.tokens === 0 && r.requests === 0);
  return (
    <section aria-label={tr('按线程')}>
      <div className="mb-2 flex items-center justify-between gap-3">
        <h3 className="text-small font-medium text-fg">{tr('按线程')}</h3>
        <Select
          size="sm"
          aria-label={tr('排序')}
          value={sort}
          onChange={(e) => setSort(e.target.value as UsageSort)}
          options={SORT_OPTIONS}
          wrapperClassName="w-auto"
          className="max-md:h-11"
        />
      </div>
      <div className="overflow-hidden rounded-lg border border-line bg-surface">
        <div
          className={cn(
            'hidden border-b border-line px-4 py-2 text-caption text-fg-subtle',
            ROW_GRID,
          )}
          aria-hidden
        >
          <span>{tr('线程')}</span>
          <span className="text-right">Tokens</span>
          <span className="text-right">{tr('缓存命中')}</span>
          <span className="text-right">{tr('积分')}</span>
          <span className="text-right">{tr('占比')}</span>
        </div>
        <ul className="divide-y divide-line">
          {sorted.map((r) => (
            <li key={r.key} className={cn('flex flex-col gap-2 px-4 py-3', ROW_GRID)}>
              <RowName projectId={projectId} row={r} />
              <span
                className="text-right text-small text-fg tabular-nums @max-xl:hidden"
                title={formatFull(r.tokens)}
              >
                {r.tokens ? formatCompact(r.tokens) : '—'}
              </span>
              <span className="text-right text-small text-fg-muted tabular-nums @max-xl:hidden">
                {formatPercent(r.hitRate)}
              </span>
              <span
                className="text-right text-small text-fg-muted tabular-nums @max-xl:hidden"
                title={formatFull(r.credits)}
              >
                {r.credits ? formatCompact(r.credits) : '—'}
              </span>
              <span className="flex items-center gap-2 @max-xl:hidden">
                <ShareBar share={r.share} tone={r.kind === 'other' ? 'muted' : 'accent'} />
                <span className="w-9 shrink-0 text-right text-caption text-fg-muted tabular-nums">
                  {r.tokens ? formatPercent(r.share) : '—'}
                </span>
              </span>
              {/* 窄容器：数字一行 + 占比条 */}
              <div className="flex flex-col gap-1.5 pl-8.5 @xl:hidden">
                <div className="flex flex-wrap gap-x-3 text-caption text-fg-muted tabular-nums">
                  <span>{tr('{n} tokens', { n: r.tokens ? formatCompact(r.tokens) : '0' })}</span>
                  <span>{tr('命中 {rate}', { rate: formatPercent(r.hitRate) })}</span>
                  <span>{tr('{n} 积分', { n: formatCompact(r.credits) })}</span>
                  <span className="ml-auto text-fg">{r.tokens ? formatPercent(r.share) : '—'}</span>
                </div>
                <ShareBar share={r.share} tone={r.kind === 'other' ? 'muted' : 'accent'} />
              </div>
            </li>
          ))}
        </ul>
        {empty && (
          <p className="border-t border-line px-4 py-3 text-small text-fg-subtle">
            {tr('这段时间还没有用量。在协作台或线程里和智能体对话后，这里会按线程列出消耗。')}
          </p>
        )}
      </div>
    </section>
  );
}

function MemberList({ members, detailed }: { members: UsageMemberRow[]; detailed: boolean }) {
  return (
    <section aria-label={tr('按成员')}>
      <div className="mb-2 flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
        <h3 className="text-small font-medium text-fg">{tr('按成员')}</h3>
        <span className="text-caption text-fg-subtle">
          {detailed
            ? tr('谁发起的请求，积分就记在谁名下')
            : tr('课题负责人和导师可以看到每位成员的明细')}
        </span>
      </div>
      <ul className="divide-y divide-line overflow-hidden rounded-lg border border-line bg-surface">
        {members.map((m) => {
          const name =
            m.userId === null
              ? tr('其他成员（{n} 人）', { n: m.members })
              : (m.name ?? tr('已离开的成员'));
          return (
            <li
              key={m.userId ?? 'others'}
              className="flex flex-col gap-2 px-4 py-3 @xl:flex-row @xl:items-center @xl:gap-4"
            >
              <div className="flex min-w-0 flex-1 items-center gap-2.5">
                {m.userId === null ? (
                  <span className="flex size-6 shrink-0 items-center justify-center rounded-full bg-muted text-caption text-fg-subtle">
                    {m.members}
                  </span>
                ) : (
                  <Avatar name={m.name ?? '?'} color={m.avatarColor} src={m.avatarUrl} size={24} />
                )}
                <div className="min-w-0 flex-1">
                  <div className="flex min-w-0 items-center gap-2">
                    <span className="truncate text-small text-fg">{name}</span>
                    {m.isMe && <Badge tone="accent">{tr('我')}</Badge>}
                  </div>
                  <div className="truncate text-caption text-fg-subtle tabular-nums">
                    {tr('{n} tokens · {r} 次调用', {
                      n: formatCompact(m.tokens),
                      r: formatCompact(m.requests),
                    })}
                  </div>
                </div>
              </div>
              <div className="flex items-center gap-3 pl-8.5 @xl:w-80 @xl:pl-0">
                <div className="min-w-0 flex-1">
                  <ShareBar share={m.share} />
                </div>
                <div className="shrink-0 text-right whitespace-nowrap">
                  <div className="text-small text-fg tabular-nums" title={formatFull(m.credits)}>
                    {tr('{n} 积分', { n: formatCompact(m.credits) })}
                  </div>
                  <div className="text-caption text-fg-subtle tabular-nums">
                    {tr('团队 {team} · 个人 {personal}', {
                      team: formatCompact(m.creditsTeam),
                      personal: formatCompact(m.creditsPersonal),
                    })}
                  </div>
                </div>
              </div>
            </li>
          );
        })}
      </ul>
    </section>
  );
}
