import {
  memo,
  useCallback,
  useEffect,
  useId,
  useMemo,
  type KeyboardEvent,
  type ReactNode,
} from 'react';
import { Link } from 'react-router';
import { AnimatePresence, motion } from 'motion/react';
import {
  ArrowUpRight,
  BadgeCheck,
  Brain,
  ChevronRight,
  CircleCheck,
  FileText,
  FlaskConical,
  Forward,
  LayoutDashboard,
  Lock,
  MessageCircle,
  MessageSquarePlus,
  MessagesSquare,
  NotebookPen,
  Paperclip,
  Presentation,
  Reply,
  Scale,
  TriangleAlert,
  UserPlus,
  Users,
  type LucideIcon,
} from 'lucide-react';
import type { ActorRef, WorkClaim } from '@srh/shared';
import { Avatar, RelativeTime, Skeleton } from '@/components/ui';
import { cn } from '@/lib/cn';
import type { ActivityKind, ActivitySubjectKind } from '@/lib/activity';
import { useMotionPreset } from '@/lib/motion';
import type { ActivityEntry } from '@/lib/realtime-store';
import { formatFullTimeZh } from '@/lib/time';
import { tr, trServer } from '@/lib/i18n';
import { GROUP_PAGE, useActivityTreeUi } from './activity-tree-ui';
import {
  activityDayLabel,
  buildActivityTree,
  clockSpan,
  takeGroups,
  tallyLabel,
  type ActivityGroup,
  type ActivityRun,
} from './activity-tree';
import {
  actorLabel,
  describeActivityText,
  guessResourceKind,
  resolveResource,
  type PanelLookup,
} from './panel-labels';

/** 展开的分支里最多先显示的行数 */
const RUN_LIMIT = 24;
/** 展开的合并行里最多先显示的条数 */
const ITEM_LIMIT = 30;

// ---------------------------------------------------------------- 图标与色调

type Tone = 'accent' | 'agent' | 'success' | 'warning' | 'danger' | 'neutral';

const TONE: Record<Tone, string> = {
  accent: 'bg-accent-soft text-accent-text',
  agent: 'bg-agent-soft text-agent',
  success: 'bg-success-soft text-success',
  warning: 'bg-warning-soft text-warning',
  danger: 'bg-danger-soft text-danger',
  neutral: 'bg-subtle text-fg-muted',
};

const KIND: Record<ActivityKind, { icon: LucideIcon; tone: Tone }> = {
  thread_open: { icon: MessageSquarePlus, tone: 'accent' },
  thread_done: { icon: CircleCheck, tone: 'success' },
  reply: { icon: Reply, tone: 'neutral' },
  chat: { icon: MessageCircle, tone: 'neutral' },
  discussion: { icon: Users, tone: 'neutral' },
  forward: { icon: Forward, tone: 'accent' },
  decision_ask: { icon: Scale, tone: 'warning' },
  decision_answer: { icon: BadgeCheck, tone: 'success' },
  memory: { icon: Brain, tone: 'agent' },
  claim: { icon: Lock, tone: 'agent' },
  conflict: { icon: TriangleAlert, tone: 'danger' },
  member_join: { icon: UserPlus, tone: 'accent' },
  doc: { icon: FileText, tone: 'success' },
  experiment: { icon: FlaskConical, tone: 'success' },
  experiment_log: { icon: NotebookPen, tone: 'neutral' },
  report: { icon: Presentation, tone: 'success' },
  file: { icon: Paperclip, tone: 'neutral' },
};

const SUBJECT: Record<ActivitySubjectKind, { icon: LucideIcon; tone: Tone }> = {
  thread: { icon: MessagesSquare, tone: 'accent' },
  timeline: { icon: LayoutDashboard, tone: 'neutral' },
  doc: { icon: FileText, tone: 'success' },
  experiment: { icon: FlaskConical, tone: 'success' },
  report: { icon: Presentation, tone: 'success' },
  memory: { icon: Brain, tone: 'agent' },
  members: { icon: Users, tone: 'accent' },
  files: { icon: Paperclip, tone: 'neutral' },
  claim: { icon: Lock, tone: 'agent' },
};

function Tile({ icon: Icon, tone, size }: { icon: LucideIcon; tone: Tone; size: 'lg' | 'sm' }) {
  return (
    <span
      aria-hidden
      className={cn(
        'relative inline-flex shrink-0 items-center justify-center',
        size === 'lg' ? 'size-7 rounded-md' : 'size-5 rounded-full ring-4 ring-surface',
        TONE[tone],
      )}
    >
      <Icon size={size === 'lg' ? 15 : 11} strokeWidth={size === 'lg' ? 1.75 : 2} />
    </span>
  );
}

// ---------------------------------------------------------------- 文案

interface Ctx {
  pid: string;
  lookup: PanelLookup;
  claims: readonly WorkClaim[];
}

function subjectTitle(group: ActivityGroup, ctx: Ctx): string {
  const s = group.subject;
  const lk = ctx.lookup;
  switch (s.kind) {
    case 'thread':
      return (s.id && lk.threadTitle(s.id)?.trim()) || s.title || tr('未命名线程');
    case 'timeline':
      return tr('协作台');
    case 'doc':
      return tr('《{title}》', {
        title: (s.id && lk.docTitle(s.id)) || s.title || tr('未命名文档'),
      });
    case 'experiment':
      return tr('实验「{title}」', {
        title: (s.id && lk.experimentTitle(s.id)) || s.title || tr('未命名实验'),
      });
    case 'report':
      return tr('组会汇报「{title}」', { title: s.title || tr('未命名汇报') });
    case 'memory':
      return tr('项目记忆');
    case 'members':
      return tr('成员');
    case 'files':
      return tr('文件');
    case 'claim':
      return s.id ? resolveResource(guessResourceKind(s.id), s.id, lk).label : tr('认领');
  }
}

/** 操作者名字；在线程自己的分支里，“<线程> 的 agent”简称“线程 agent” */
function actorName(e: ActivityEntry, group: ActivityGroup, ctx: Ctx): string {
  const name = trServer(actorLabel(e.actor, ctx.lookup, e.threadId).name);
  if (group.subject.kind === 'thread' && group.subject.id) {
    const title = ctx.lookup.threadTitle(group.subject.id)?.trim();
    if (title && name === tr('{title} 的 agent', { title })) return tr('线程 agent');
  }
  return name;
}

/** 合并行的操作者：一位写名字，两位用顿号连起来，更多写“甲 等 N 位” */
function runActors(run: ActivityRun, group: ActivityGroup, ctx: Ctx): string {
  const names = [
    ...new Set(
      run.actors.map((a) =>
        actorName(run.entries.find((e) => e.actor === a) ?? run.entries[0]!, group, ctx),
      ),
    ),
  ];
  if (names.length <= 2) return names.join(tr('、'));
  return tr('{name} 等 {count} 位', { name: names[0]!, count: names.length });
}

/** 行内说法：在分支里去掉重复的线程标题；认领里的原始 id 换成可读名字 */
function entryText(
  e: ActivityEntry,
  inGroup: boolean,
  ctx: Ctx,
): { text: string; href: string | null } {
  if (e.kind === 'claim' || e.kind === 'conflict') {
    const r = describeActivityText(e, ctx.claims, ctx.lookup);
    return { text: r.label, href: r.href };
  }
  if (!inGroup && e.subject.kind === 'thread' && e.subject.id && e.short) {
    // 单条时也用线程缓存里的最新标题
    const title = ctx.lookup.threadTitle(e.subject.id)?.trim();
    if (title && e.kind === 'reply')
      return {
        text: tr('回复了线程{value}', { value: tr('「{title}」', { title }) }),
        href: e.href,
      };
  }
  return { text: inGroup ? (e.short ?? e.text) : e.text, href: e.href };
}

function groupSummary(group: ActivityGroup, ctx: Ctx): string {
  const parts: string[] = [];
  const root = group.root;
  if (root?.kind === 'thread_open') {
    parts.push(tr('{name} 开启', { name: actorName(root, group, ctx) }));
  } else {
    const first = group.first;
    const name = actorName(first, group, ctx);
    parts.push(
      group.actors.length > 1
        ? tr('{name} 等 {count} 位', { name, count: group.actors.length })
        : name,
    );
  }
  for (const t of group.tally.filter((x) => x.kind !== 'thread_open').slice(0, 2)) {
    parts.push(tallyLabel(t.kind, t.count));
  }
  return parts.join(' · ');
}

/** 分支头像：协调者与线程 agent 都是研协圆印，只放一个；成员各一个，最多 3 个 */
function faces(group: ActivityGroup): ActorRef[] {
  const out: ActorRef[] = [];
  let agent = false;
  for (const a of group.actors) {
    if (a.kind === 'agent') {
      if (agent) continue;
      agent = true;
    }
    out.push(a);
    if (out.length === 3) break;
  }
  return out;
}

// ---------------------------------------------------------------- 行

const ROW_ATTR = { 'data-activity-row': '' } as const;

function TimeLabel({ run }: { run: ActivityEntry[] }) {
  const first = run[0]!;
  const last = run[run.length - 1]!;
  if (run.length === 1)
    return (
      <RelativeTime iso={last.createdAt} className="text-caption font-normal text-fg-subtle" />
    );
  return (
    <time
      dateTime={last.createdAt}
      title={`${formatFullTimeZh(first.createdAt)} – ${formatFullTimeZh(last.createdAt)}`}
      className="text-caption font-normal tabular-nums text-fg-subtle"
    >
      {clockSpan(first.createdAt, last.createdAt)}
    </time>
  );
}

/** 子树竖线：每行画自己那一段，最后一行只画到节点中心 */
function Rail({ last }: { last: boolean }) {
  return (
    <span
      aria-hidden
      className={cn(
        'pointer-events-none absolute left-[2.625rem] w-px -translate-x-1/2 bg-line',
        last ? 'top-0 h-3.5' : 'inset-y-0',
      )}
    />
  );
}

function CountPill({ count }: { count: number }) {
  return (
    <span className="ml-1.5 inline-flex h-4 items-center rounded-full bg-muted px-1.5 align-[1px] text-[0.6875rem] font-medium tabular-nums leading-none text-fg-muted">
      ×{count}
    </span>
  );
}

interface RunRowProps {
  run: ActivityRun;
  group: ActivityGroup;
  showActor: boolean;
  last: boolean;
  ctx: Ctx;
  parentId: string;
}

const RunRow = memo(function RunRow({ run, group, showActor, last, ctx, parentId }: RunRowProps) {
  const key = `${ctx.pid}|${run.id}`;
  const open = useActivityTreeUi((s) => Boolean(s.open[key]));
  const toggle = useActivityTreeUi((s) => s.toggle);
  const showAll = useActivityTreeUi((s) => Boolean(s.more[key]));
  const expandAll = useActivityTreeUi((s) => s.expandAll);
  const { variants } = useMotionPreset();
  const listId = useId();
  const head = run.entries[0]!;
  const meta = KIND[run.kind];
  const { text, href } = entryText(head, true, ctx);
  const many = run.entries.length > 1;

  const body = (
    <>
      <Tile icon={meta.icon} tone={meta.tone} size="sm" />
      <span className="flex min-w-0 flex-1 items-start justify-between gap-2 rounded-md px-1.5 py-0.5 transition-colors duration-[var(--dur-fast)] group-hover/row:bg-subtle">
        <span className="min-w-0 text-small break-words text-fg-muted">
          {showActor && (
            <>
              <span className="font-medium text-fg">{runActors(run, group, ctx)}</span>{' '}
            </>
          )}
          {text}
          {many && <CountPill count={run.entries.length} />}
        </span>
        <span className="mt-0.5 flex shrink-0 items-center gap-1">
          <TimeLabel run={run.entries} />
          {many && (
            <ChevronRight
              size={12}
              strokeWidth={2}
              aria-hidden
              className={cn(
                'text-fg-subtle transition-transform duration-[var(--dur-fast)]',
                open && 'rotate-90',
              )}
            />
          )}
        </span>
      </span>
    </>
  );

  const rowClass =
    'group/row relative flex w-full items-start gap-2 rounded-md py-1 pl-8 text-left pointer-coarse:py-2 outline-none focus-visible:ring-2 focus-visible:ring-accent';
  // 长的合并行先显示最近的 ITEM_LIMIT 条，更早的按需展开
  const items = showAll ? run.entries : run.entries.slice(-ITEM_LIMIT);

  return (
    <li className="relative">
      <Rail last={last} />
      {many ? (
        <button
          type="button"
          {...ROW_ATTR}
          data-parent={parentId}
          data-group={key}
          aria-expanded={open}
          aria-controls={listId}
          onClick={() => toggle(key)}
          className={rowClass}
        >
          {body}
        </button>
      ) : href ? (
        <Link to={href} {...ROW_ATTR} data-parent={parentId} className={rowClass}>
          {body}
        </Link>
      ) : (
        <div className={cn(rowClass, 'cursor-default')}>{body}</div>
      )}
      <AnimatePresence initial={false}>
        {many && open && (
          <motion.ul
            id={listId}
            key="items"
            variants={variants.fadeIn}
            initial="hidden"
            animate="visible"
            exit="exit"
            className="relative mb-1 ml-[3.75rem] flex flex-col border-l border-line"
          >
            {!showAll && run.entries.length > ITEM_LIMIT && (
              <li className="pl-2">
                <button
                  type="button"
                  {...ROW_ATTR}
                  data-parent={key}
                  onClick={() => expandAll(key)}
                  className="rounded-md px-1.5 py-1 text-caption text-accent-text hover:bg-subtle"
                >
                  {tr('显示更早的 {count} 条', { count: run.entries.length - ITEM_LIMIT })}
                </button>
              </li>
            )}
            {items.map((e) => {
              const label = e.snippet || entryText(e, true, ctx).text;
              const content = (
                <span className="flex min-w-0 flex-1 items-start justify-between gap-2 rounded-md px-1.5 py-1 transition-colors duration-[var(--dur-fast)] group-hover/item:bg-subtle">
                  <span className="line-clamp-2 min-w-0 text-small text-fg-muted">
                    {run.actors.length > 1 && (
                      <span className="text-fg">{actorName(e, group, ctx)}：</span>
                    )}
                    {label}
                  </span>
                  <RelativeTime
                    iso={e.createdAt}
                    className="mt-0.5 shrink-0 text-caption font-normal text-fg-subtle"
                  />
                </span>
              );
              return (
                <li key={e.seq} className="pl-2">
                  {e.href ? (
                    <Link
                      to={e.href}
                      {...ROW_ATTR}
                      data-parent={key}
                      className="group/item flex items-center rounded-md outline-none focus-visible:ring-2 focus-visible:ring-accent"
                    >
                      {content}
                    </Link>
                  ) : (
                    <div className="group/item flex">{content}</div>
                  )}
                </li>
              );
            })}
          </motion.ul>
        )}
      </AnimatePresence>
    </li>
  );
});

/** 只有一条动态的分支：直接一行，不必展开 */
function LeafRow({ group, ctx }: { group: ActivityGroup; ctx: Ctx }) {
  const e = group.latest;
  const meta = KIND[e.kind];
  const { text, href } = entryText(e, false, ctx);
  const body = (
    <>
      <span aria-hidden className="w-4 shrink-0" />
      <Tile icon={meta.icon} tone={meta.tone} size="lg" />
      <span className="flex min-w-0 flex-1 items-start justify-between gap-2 pt-1">
        <span className="min-w-0 text-small break-words text-fg-muted">
          <span className="font-medium text-fg">{actorName(e, group, ctx)}</span> {text}
        </span>
        <RelativeTime
          iso={e.createdAt}
          className="mt-0.5 shrink-0 text-caption font-normal text-fg-subtle"
        />
      </span>
    </>
  );
  const cls =
    'flex w-full items-start gap-1.5 rounded-lg px-1.5 py-1.5 outline-none focus-visible:ring-2 focus-visible:ring-accent';
  return href ? (
    <Link to={href} {...ROW_ATTR} className={cn(cls, 'hover:bg-subtle')}>
      {body}
    </Link>
  ) : (
    <div className={cls}>{body}</div>
  );
}

function GroupRow({ group, ctx }: { group: ActivityGroup; ctx: Ctx }) {
  const key = `${ctx.pid}|${group.id}`;
  const open = useActivityTreeUi((s) => Boolean(s.open[key]));
  const toggle = useActivityTreeUi((s) => s.toggle);
  const showAll = useActivityTreeUi((s) => Boolean(s.more[key]));
  const expandAll = useActivityTreeUi((s) => s.expandAll);
  const { variants } = useMotionPreset();
  const listId = useId();
  const meta = SUBJECT[group.subject.kind];
  const title = subjectTitle(group, ctx);
  const summary = groupSummary(group, ctx);
  const runs = showAll ? group.runs : group.runs.slice(0, RUN_LIMIT);
  const href = group.subject.href;

  return (
    <div>
      <div className="group/head relative flex items-start gap-1.5 rounded-lg px-1.5 py-1.5 hover:bg-subtle">
        {open && (
          <span
            aria-hidden
            className="pointer-events-none absolute top-[2.125rem] bottom-0 left-[2.625rem] w-px -translate-x-1/2 bg-line"
          />
        )}
        <button
          type="button"
          {...ROW_ATTR}
          data-group={key}
          aria-expanded={open}
          aria-controls={listId}
          aria-label={tr('{title}，{summary}，共 {count} 条动态', {
            title,
            summary,
            count: group.count,
          })}
          onClick={() => toggle(key)}
          className="absolute inset-0 rounded-lg outline-none focus-visible:ring-2 focus-visible:ring-accent"
        />
        <ChevronRight
          size={14}
          strokeWidth={2}
          aria-hidden
          className={cn(
            'pointer-events-none mt-[7px] w-4 shrink-0 text-fg-subtle transition-transform duration-[var(--dur-base)] ease-[var(--ease-out)]',
            open && 'rotate-90 text-fg-muted',
          )}
        />
        <span className="pointer-events-none">
          <Tile icon={meta.icon} tone={meta.tone} size="lg" />
        </span>
        <span className="pointer-events-none flex min-w-0 flex-1 flex-col">
          <span className="flex items-baseline justify-between gap-2">
            <span className="truncate text-body font-medium text-fg">{title}</span>
            <RelativeTime
              iso={group.latest.createdAt}
              className="shrink-0 text-caption font-normal text-fg-subtle"
            />
          </span>
          <span className="flex min-w-0 items-center gap-1.5">
            <span className="inline-flex shrink-0 items-center" aria-hidden>
              {faces(group).map((a, i) => {
                const label = actorLabel(a, ctx.lookup, group.latest.threadId);
                return (
                  <span key={`${a.kind}:${a.id ?? a.name}`} className={cn(i > 0 && '-ml-1')}>
                    <Avatar
                      name={trServer(label.name)}
                      kind={label.kind}
                      color={label.color}
                      userId={a.kind === 'user' ? (a.id ?? undefined) : undefined}
                      size={20}
                      ring
                    />
                  </span>
                );
              })}
            </span>
            <span className="min-w-0 truncate text-caption font-normal text-fg-muted">
              {summary}
            </span>
          </span>
        </span>
        {href && (
          <Link
            to={href}
            {...ROW_ATTR}
            data-parent={key}
            aria-label={tr('打开 {title}', { title })}
            title={tr('打开')}
            className="relative mt-0.5 inline-flex size-6 shrink-0 items-center justify-center rounded-md text-fg-subtle opacity-0 outline-none group-hover/head:opacity-100 hover:bg-muted hover:text-fg focus-visible:opacity-100 focus-visible:ring-2 focus-visible:ring-accent pointer-coarse:opacity-100 pointer-coarse:after:absolute pointer-coarse:after:-inset-2 pointer-coarse:after:content-['']"
          >
            <ArrowUpRight size={14} strokeWidth={1.75} aria-hidden />
          </Link>
        )}
      </div>
      <AnimatePresence initial={false}>
        {open && (
          <motion.ul
            id={listId}
            key="runs"
            variants={variants.fadeUp}
            initial="hidden"
            animate="visible"
            exit="exit"
            className="relative pb-1"
          >
            {runs.map((run, i) => {
              const prev = runs[i - 1];
              return (
                <RunRow
                  key={run.id}
                  run={run}
                  group={group}
                  showActor={!prev || prev.actorKeys.join() !== run.actorKeys.join()}
                  last={i === runs.length - 1 && (showAll || group.runs.length <= RUN_LIMIT)}
                  ctx={ctx}
                  parentId={key}
                />
              );
            })}
            {!showAll && group.runs.length > RUN_LIMIT && (
              <li className="relative pl-8">
                <Rail last />
                <button
                  type="button"
                  {...ROW_ATTR}
                  data-parent={key}
                  onClick={() => expandAll(key)}
                  className="ml-7 rounded-md px-1.5 py-1 text-caption text-accent-text hover:bg-subtle"
                >
                  {tr('显示其余 {count} 行', { count: group.runs.length - RUN_LIMIT })}
                </button>
              </li>
            )}
          </motion.ul>
        )}
      </AnimatePresence>
    </div>
  );
}

// ---------------------------------------------------------------- 键盘

/** ↑↓ 在可见行之间移动，→ 展开 / ← 收起或回到上一级，Home/End 到首尾 */
function onTreeKeyDown(ev: KeyboardEvent<HTMLElement>) {
  const root = ev.currentTarget;
  const target = ev.target as HTMLElement;
  if (!target.matches('[data-activity-row]')) return;
  const rows = [...root.querySelectorAll<HTMLElement>('[data-activity-row]')];
  const i = rows.indexOf(target);
  if (i < 0) return;
  const focus = (el: HTMLElement | undefined) => {
    if (!el) return;
    ev.preventDefault();
    el.focus();
  };
  switch (ev.key) {
    case 'ArrowDown':
      focus(rows[i + 1]);
      break;
    case 'ArrowUp':
      focus(rows[i - 1]);
      break;
    case 'Home':
      focus(rows[0]);
      break;
    case 'End':
      focus(rows[rows.length - 1]);
      break;
    case 'ArrowRight':
      if (target.getAttribute('aria-expanded') === 'false') {
        ev.preventDefault();
        target.click();
      } else if (target.getAttribute('aria-expanded') === 'true') focus(rows[i + 1]);
      break;
    case 'ArrowLeft': {
      if (target.getAttribute('aria-expanded') === 'true') {
        ev.preventDefault();
        target.click();
        break;
      }
      const parent = target.dataset.parent;
      if (!parent) break;
      const head = root.querySelector<HTMLElement>(`[data-group="${CSS.escape(parent)}"]`);
      if (head && head !== target) focus(head);
      break;
    }
    default:
      break;
  }
}

// ---------------------------------------------------------------- 整棵树

export interface ActivityTreeProps {
  projectId: string;
  entries: readonly ActivityEntry[];
  lookup: PanelLookup;
  claims: readonly WorkClaim[];
  loading?: boolean;
  error?: boolean;
  hasMore?: boolean;
  loadingMore?: boolean;
  onLoadMore?: () => void;
  onRetry?: () => void;
  /** 空状态文案 */
  empty?: ReactNode;
}

export function ActivityTree({
  projectId,
  entries,
  lookup,
  claims,
  loading = false,
  error = false,
  hasMore = false,
  loadingMore = false,
  onLoadMore,
  onRetry,
  empty,
}: ActivityTreeProps) {
  const { spring, variants } = useMotionPreset();
  const limit = useActivityTreeUi((s) => s.shown[projectId] ?? GROUP_PAGE);
  const showMore = useActivityTreeUi((s) => s.showMore);
  const tree = useMemo(() => buildActivityTree(entries), [entries]);
  const page = useMemo(() => takeGroups(tree, limit), [tree, limit]);
  const ctx = useMemo<Ctx>(() => ({ pid: projectId, lookup, claims }), [projectId, lookup, claims]);
  const now = new Date();

  const more = useCallback(() => {
    showMore(projectId);
    // 本地剩得不多了，顺手向服务端要更早的一页
    if (page.total - page.shown <= GROUP_PAGE * 2) onLoadMore?.();
  }, [showMore, projectId, page.total, page.shown, onLoadMore]);

  // 已加载的动态凑不满当前页的分支（最新一页全是同一个线程的回复）时，继续向服务端要更早的
  const underfilled = page.total < limit && hasMore && !loadingMore && !loading && !error;
  useEffect(() => {
    if (underfilled) onLoadMore?.();
  }, [underfilled, onLoadMore, entries.length]);

  if (entries.length === 0) {
    if (loading)
      return (
        <div className="flex flex-col gap-3 py-1" aria-label={tr('加载中')}>
          {[0, 1, 2].map((i) => (
            <div key={i} className="flex items-center gap-2 pl-5">
              <Skeleton className="size-7 shrink-0 rounded-md" />
              <div className="flex flex-1 flex-col gap-1.5">
                <Skeleton className="h-3.5 w-2/3" />
                <Skeleton className="h-3 w-1/2" />
              </div>
            </div>
          ))}
        </div>
      );
    if (error)
      return (
        <p className="py-1 text-small text-fg-subtle">
          {tr('动态加载失败。')}
          <button type="button" onClick={onRetry} className="ml-1 text-accent-text hover:underline">
            {tr('重试')}
          </button>
        </p>
      );
    return <>{empty}</>;
  }

  const canShowMore = page.shown < page.total || hasMore;

  return (
    <div onKeyDown={onTreeKeyDown}>
      {page.days.map((day) => (
        <section key={day.key} aria-label={activityDayLabel(day.key, now)}>
          <div className="sticky top-0 z-sticky -mx-4 flex items-center gap-2 bg-surface/95 px-4 pt-2 pb-1.5 backdrop-blur-sm">
            <span className="text-caption text-fg-muted">{activityDayLabel(day.key, now)}</span>
            <span aria-hidden className="h-px flex-1 bg-line" />
            <span className="text-caption font-normal tabular-nums text-fg-subtle">
              {tr('{count} 条', { count: day.groups.reduce((n, g) => n + g.count, 0) })}
            </span>
          </div>
          <ul className="flex flex-col gap-0.5 pb-2">
            <AnimatePresence initial={false}>
              {day.groups.map((g) => (
                <motion.li
                  key={g.id}
                  layout="position"
                  transition={spring.gentle}
                  variants={variants.fadeUp}
                  initial="hidden"
                  animate="visible"
                  exit="exit"
                >
                  {g.count === 1 ? (
                    <LeafRow group={g} ctx={ctx} />
                  ) : (
                    <GroupRow group={g} ctx={ctx} />
                  )}
                </motion.li>
              ))}
            </AnimatePresence>
          </ul>
        </section>
      ))}
      {canShowMore && (
        <button
          type="button"
          {...ROW_ATTR}
          onClick={more}
          disabled={loadingMore && page.shown >= page.total}
          className="mt-1 flex w-full items-center justify-center gap-1.5 rounded-md border border-dashed border-line-strong py-1.5 text-caption text-fg-muted hover:bg-subtle hover:text-fg disabled:opacity-60"
        >
          {loadingMore && page.shown >= page.total
            ? tr('正在加载更早的动态…')
            : tr('显示更早的动态')}
        </button>
      )}
      {!canShowMore && page.total > GROUP_PAGE && (
        <p className="pt-1 text-center text-caption font-normal text-fg-subtle">
          {tr('已显示全部动态')}
        </p>
      )}
    </div>
  );
}
