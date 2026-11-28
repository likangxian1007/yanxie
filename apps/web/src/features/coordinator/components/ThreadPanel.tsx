import { useId, useMemo, useState } from 'react';
import { useMutation } from '@tanstack/react-query';
import { AnimatePresence, motion } from 'motion/react';
import {
  ChevronDown,
  ChevronRight,
  LayoutList,
  ListChecks,
  Rows3,
  Search,
  SearchX,
  Sparkles,
  Split,
  X,
  type LucideIcon,
} from 'lucide-react';
import { Button, IconButton, Input, Menu, MenuItem, Skeleton, Tabs, toast } from '@/components/ui';
import { api } from '@/lib/api';
import { cn } from '@/lib/cn';
import { LabelDot } from '@/lib/label-dot';
import { useLocalPref } from '@/lib/local-pref';
import { useMotionPreset } from '@/lib/motion';
import { useMeUser } from '@/lib/session';
import {
  filterByLabel,
  flatList,
  groupByLabelTree,
  groupByStatus,
  labelChips,
  scopeThreads,
  searchThreads,
  subLabelName,
  type LabelTreeGroup,
  type PanelGroup,
  type PanelThread,
  type StatusGroup,
  type StatusGroupId,
  type ThreadScope,
  waitBreakdown,
} from '../thread-panel';
import type { PanelThreadsState } from '../use-panel-threads';
import { ThreadPanelDetail } from './ThreadPanelDetail';
import { ThreadPanelRow } from './ThreadPanelRow';
import { tr } from '@/lib/i18n';

type Mode = 'status' | 'group' | 'flat';
const MODE_KEY = 'srh.threadPanel.mode';
/** 按状态分组时每组的收起状态 */
const COLLAPSE_KEY = 'srh.threadPanel.collapsed';
/** 按标签分组时顶级标签 / 子标签的收起状态，key 是完整标签路径（未分类为 NONE_KEY） */
const LABEL_COLLAPSE_KEY = 'srh.threadPanel.labelCollapsed';
const NONE_KEY = '__none';

const MODES: readonly { value: Mode; label: () => string; icon: LucideIcon }[] = [
  { value: 'status', label: () => tr('按状态'), icon: ListChecks },
  { value: 'group', label: () => tr('按标签'), icon: Rows3 },
  { value: 'flat', label: () => tr('列表'), icon: LayoutList },
];

/** 默认按状态；以前选过按标签 / 列表的保留原来的选择 */
function readMode(): Mode {
  try {
    const saved = window.localStorage.getItem(MODE_KEY);
    return saved === 'flat' || saved === 'group' ? saved : 'status';
  } catch {
    return 'status';
  }
}

/** 同屏最多 3 个循环动画：只给排在最前的两个在跑线程的状态点加光环 */
function animatedIds(rows: readonly PanelThread[]): Set<string> {
  return new Set(
    rows
      .filter((r) => r.status.kind === 'running')
      .slice(0, 2)
      .map((r) => r.thread.id),
  );
}

export interface ThreadPanelProps {
  projectId: string;
  data: PanelThreadsState;
  /** 在面板里打开的线程；null = 列表 */
  selectedId: string | null;
  onSelect: (threadId: string | null) => void;
  className?: string;
}

/**
 * 协作台右栏：所有项目线程的实时面板。按状态（默认）/ 按标签分组或平铺，可搜索、按标签筛选，一行一个线程；
 * 点一行就在面板里打开它（对话、计划、回复），不离开协作台。
 */
export function ThreadPanel({
  projectId,
  data,
  selectedId,
  onSelect,
  className,
}: ThreadPanelProps) {
  const { variants } = useMotionPreset();
  // 列表 ↔ 线程只做入场淡入、不等离场动画：切换立即生效，后台标签页（动画帧被节流）也不会卡住
  return (
    <div className={cn('relative flex h-full min-h-0 flex-col', className)}>
      <div
        hidden={Boolean(selectedId)}
        className={cn('h-full min-h-0 flex-col', selectedId ? 'hidden' : 'flex')}
      >
        <ThreadList projectId={projectId} data={data} onOpen={(id) => onSelect(id)} />
      </div>
      {selectedId && (
        <motion.div
          key={selectedId}
          variants={variants.fadeIn}
          initial="hidden"
          animate="visible"
          className="flex h-full min-h-0 flex-col"
        >
          <ThreadPanelDetail
            projectId={projectId}
            threadId={selectedId}
            row={data.rows.find((r) => r.thread.id === selectedId)}
            nameOf={data.nameOf}
            onBack={() => onSelect(null)}
          />
        </motion.div>
      )}
    </div>
  );
}

function ThreadList({
  projectId,
  data,
  onOpen,
}: {
  projectId: string;
  data: PanelThreadsState;
  onOpen: (id: string) => void;
}) {
  const me = useMeUser();
  const [label, setLabel] = useState<string | null>(null);
  const [query, setQuery] = useState('');
  const [scope, setScope] = useState<ThreadScope>('all');
  const [collapsed, setCollapsed] = useLocalPref<Partial<Record<StatusGroupId, boolean>>>(
    COLLAPSE_KEY,
    {},
  );
  const [labelCollapsed, setLabelCollapsed] = useLocalPref<Record<string, boolean>>(
    LABEL_COLLAPSE_KEY,
    {},
  );
  const [mode, setModeState] = useState<Mode>(readMode);
  const setMode = (m: Mode) => {
    setModeState(m);
    try {
      window.localStorage.setItem(MODE_KEY, m);
    } catch {
      // 隐私模式下存不了，只在本页生效
    }
  };

  const chips = useMemo(() => labelChips(data.rows), [data.rows]);
  // 筛选的标签已不存在（改名或删了线程）时回到全部
  const activeLabel = label !== null && chips.some((c) => c.label === label) ? label : null;
  const visible = useMemo(
    () =>
      searchThreads(
        scopeThreads(filterByLabel(data.rows, activeLabel), scope, me?.id ?? null),
        query,
      ),
    [data.rows, activeLabel, scope, me?.id, query],
  );
  const statusGroups = useMemo(() => groupByStatus(visible), [visible]);
  const tree = useMemo(() => groupByLabelTree(visible), [visible]);
  const flat = useMemo(() => flatList(visible), [visible]);
  const animated = useMemo(() => animatedIds(flat.active), [flat.active]);
  const activeTotal = data.rows.filter((r) => !r.thread.resolved).length;
  const filtered = query.trim() !== '' || scope !== 'all' || activeLabel !== null;

  const rowProps: RowProps = {
    projectId,
    onOpen,
    nameOf: data.nameOf,
    colorOf: data.colorOf,
    // 按标签分组时组头已经写了标签，行里不重复
    showLabel: mode !== 'group',
  };

  const breakdown = waitBreakdown(data.rows);
  return (
    <div className="flex h-full min-h-0 flex-col">
      <div className="flex shrink-0 flex-col gap-2.5 px-4 pt-4 pb-3">
        <p className="text-small text-fg-muted">
          {data.waitingOnMe > 0 ? (
            <span className="text-warning">
              {me?.name
                ? tr('{name}，{n} 个线程在等你', { name: me.name, n: data.waitingOnMe })
                : tr('{n} 个线程在等你', { n: data.waitingOnMe })}
              {breakdown && (
                <span className="text-fg-muted">{tr('：{detail}', { detail: breakdown })}</span>
              )}
            </span>
          ) : activeTotal > 0 ? (
            tr('一切顺利，{n} 个线程在进行', { n: activeTotal })
          ) : (
            tr('一切顺利，有事随时叫我')
          )}
        </p>
        {data.rows.length > 0 && (
          <>
            <Input
              type="search"
              size="sm"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder={tr('搜索线程，#标签 只看该标签…')}
              aria-label={tr('搜索线程')}
              leading={<Search strokeWidth={1.75} aria-hidden />}
              trailing={
                query ? (
                  <IconButton
                    label={tr('清空搜索')}
                    size="sm"
                    className="size-6"
                    onClick={() => setQuery('')}
                  >
                    <X strokeWidth={1.75} aria-hidden />
                  </IconButton>
                ) : undefined
              }
              className="[&::-webkit-search-cancel-button]:hidden"
            />
            <div className="flex min-w-0 items-center gap-2">
              <Tabs<ThreadScope>
                variant="segmented"
                size="sm"
                aria-label={tr('筛选线程')}
                layoutId="thread-panel-scope"
                value={scope}
                onValueChange={setScope}
                items={[
                  { value: 'all', label: tr('全部') },
                  { value: 'active', label: tr('进行中') },
                  { value: 'mine', label: tr('我的') },
                ]}
              />
            </div>
          </>
        )}
      </div>

      {data.rows.length > 0 && (
        <div className="flex shrink-0 flex-wrap items-center gap-1.5 border-b border-line px-4 pb-3">
          <ModeMenu mode={mode} onChange={setMode} />
          {chips.length > 0 && (
            <>
              <span aria-hidden className="mx-0.5 h-4 w-px shrink-0 bg-line" />
              <div role="group" aria-label={tr('按标签筛选')} className="contents">
                <Chip pressed={activeLabel === null} onClick={() => setLabel(null)}>
                  {tr('全部')}
                  <span className="text-fg-subtle tabular-nums">{activeTotal}</span>
                </Chip>
                {chips.map((c) => (
                  <Chip
                    key={c.label || '__none'}
                    pressed={activeLabel === c.label}
                    onClick={() => setLabel(activeLabel === c.label ? null : c.label)}
                  >
                    <LabelDot label={c.label} size="sm" />
                    {c.label || tr('未分类')}
                    <span className="text-fg-subtle tabular-nums">{c.count}</span>
                    {c.waitingOnMe > 0 && (
                      <span
                        className="size-1.5 rounded-full bg-warning"
                        aria-label={tr('{waitingOnMe} 个在等你', { waitingOnMe: c.waitingOnMe })}
                        role="img"
                      />
                    )}
                  </Chip>
                ))}
              </div>
            </>
          )}
          <TidyButton projectId={projectId} />
        </div>
      )}

      <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-3 py-3">
        {data.isPending ? (
          <div className="flex flex-col gap-3" aria-label={tr('加载中')}>
            {[0, 1, 2].map((i) => (
              <Skeleton key={i} className="h-20 rounded-lg" />
            ))}
          </div>
        ) : data.error ? (
          <div className="flex flex-col items-center gap-3 py-10 text-center">
            <p className="text-small text-fg-muted">
              {tr('线程没加载出来：{message}', { message: data.error.message })}
            </p>
            <Button size="sm" variant="secondary" onClick={data.refetch}>
              {tr('重试')}
            </Button>
          </div>
        ) : data.rows.length === 0 ? (
          <div className="flex flex-col items-center gap-2 px-4 py-12 text-center">
            <Split size={20} strokeWidth={1.75} aria-hidden className="text-fg-subtle" />
            <p className="text-body text-fg">{tr('还没有线程')}</p>
          </div>
        ) : visible.length === 0 ? (
          <div className="flex flex-col items-center gap-2 py-10 text-center text-small text-fg-muted">
            <SearchX size={20} strokeWidth={1.75} aria-hidden className="text-fg-subtle" />
            {filtered && query.trim()
              ? tr('没有匹配的线程')
              : activeLabel !== null
                ? tr('这个标签下没有线程')
                : tr('没有符合筛选的线程')}
          </div>
        ) : mode === 'status' ? (
          <div className="flex flex-col gap-1">
            {statusGroups.map((g) => (
              <StatusGroupSection
                key={g.id}
                group={g}
                animated={animated}
                rowProps={rowProps}
                hideEmpty={filtered}
                collapsed={collapsed}
                onToggle={(id, v) => setCollapsed({ ...collapsed, [id]: v })}
              />
            ))}
          </div>
        ) : mode === 'group' ? (
          <div className="flex flex-col gap-3">
            {tree.map((g) => (
              <LabelTreeSection
                key={g.label || NONE_KEY}
                group={g}
                animated={animated}
                rowProps={rowProps}
                collapsed={labelCollapsed}
                onToggle={(key, v) => setLabelCollapsed({ ...labelCollapsed, [key]: v })}
              />
            ))}
          </div>
        ) : (
          <div className="bg-surface">
            <ul aria-label={tr('线程')} className="flex flex-col">
              {flat.active.map((r) => (
                <ThreadPanelRow
                  key={r.thread.id}
                  row={r}
                  animateDot={animated.has(r.thread.id)}
                  {...rowProps}
                />
              ))}
            </ul>
            <ResolvedRows rows={flat.resolved} rowProps={rowProps} />
          </div>
        )}
      </div>
    </div>
  );
}

const STATUS_GROUP_TITLE: Record<StatusGroupId, () => string> = {
  attention: () => tr('等你处理'),
  active: () => tr('进行中'),
  idle: () => tr('空闲'),
  resolved: () => tr('已解决'),
};
const STATUS_GROUP_EMPTY: Record<StatusGroupId, () => string> = {
  attention: () => tr('决策、审阅和停下的线程会出现在这里。'),
  active: () => tr('目前没有正在进行的线程。'),
  idle: () => tr('没有空闲的线程。'),
  resolved: () => tr('还没有已解决的线程。'),
};

/** 按状态的一组：可以收起，收起状态记在本机；已解决默认收起 */
function StatusGroupSection({
  group,
  animated,
  rowProps,
  hideEmpty,
  collapsed,
  onToggle,
}: {
  group: StatusGroup;
  animated: Set<string>;
  rowProps: RowProps;
  hideEmpty: boolean;
  collapsed: Partial<Record<StatusGroupId, boolean>>;
  onToggle: (id: StatusGroupId, collapsed: boolean) => void;
}) {
  const isCollapsed = collapsed[group.id] ?? group.id === 'resolved';
  const listId = useId();
  const { variants } = useMotionPreset();
  if (hideEmpty && group.rows.length === 0) return null;
  return (
    <section aria-label={STATUS_GROUP_TITLE[group.id]()}>
      <h3>
        <button
          type="button"
          aria-expanded={!isCollapsed}
          aria-controls={listId}
          onClick={() => onToggle(group.id, !isCollapsed)}
          className="flex w-full cursor-pointer items-center gap-1.5 rounded-md px-2 py-1.5 text-left text-small font-semibold text-fg hover:bg-subtle focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none max-md:min-h-11"
        >
          <ChevronRight
            size={14}
            strokeWidth={1.75}
            aria-hidden
            className={cn(
              'shrink-0 text-fg-subtle transition-transform duration-(--dur-fast)',
              !isCollapsed && 'rotate-90',
            )}
          />
          <span className={cn(group.id === 'attention' && group.rows.length > 0 && 'text-warning')}>
            {STATUS_GROUP_TITLE[group.id]()}
          </span>
          <span className="text-caption font-normal text-fg-subtle tabular-nums">
            {group.rows.length}
          </span>
        </button>
      </h3>
      <AnimatePresence initial={false}>
        {!isCollapsed && (
          <motion.div
            id={listId}
            variants={variants.fadeIn}
            initial="hidden"
            animate="visible"
            exit="exit"
            className="pb-2"
          >
            {group.rows.length === 0 ? (
              <p className="px-7 pb-1 text-caption text-fg-subtle">
                {STATUS_GROUP_EMPTY[group.id]()}
              </p>
            ) : (
              <ul aria-label={STATUS_GROUP_TITLE[group.id]()} className="flex flex-col">
                {group.rows.map((r) => (
                  <ThreadPanelRow
                    key={r.thread.id}
                    row={r}
                    animateDot={animated.has(r.thread.id)}
                    {...rowProps}
                  />
                ))}
              </ul>
            )}
          </motion.div>
        )}
      </AnimatePresence>
    </section>
  );
}

type RowProps = Omit<Parameters<typeof ThreadPanelRow>[0], 'row' | 'animateDot'>;

/** 收起 / 展开的小三角 */
function Caret({ open }: { open: boolean }) {
  return (
    <ChevronRight
      size={14}
      strokeWidth={1.75}
      aria-hidden
      className={cn(
        'shrink-0 text-fg-subtle transition-transform duration-(--dur-fast)',
        open && 'rotate-90',
      )}
    />
  );
}

/** 一组线程行（未解决的）；空时不渲染 */
function Rows({
  rows,
  label,
  animated,
  rowProps,
}: {
  rows: PanelThread[];
  label: string;
  animated: Set<string>;
  rowProps: RowProps;
}) {
  if (rows.length === 0) return null;
  return (
    <ul aria-label={label} className="flex flex-col">
      {rows.map((r) => (
        <ThreadPanelRow
          key={r.thread.id}
          row={r}
          animateDot={animated.has(r.thread.id)}
          {...rowProps}
        />
      ))}
    </ul>
  );
}

/**
 * 按标签的一个顶级标签：组头可收起（记在本机），组内先放直接打在顶级上的线程，
 * 再按子标签分二级小标题（缩进、可收起）；已解决的在最后单独收起。
 */
function LabelTreeSection({
  group,
  animated,
  rowProps,
  collapsed,
  onToggle,
}: {
  group: LabelTreeGroup;
  animated: Set<string>;
  rowProps: RowProps;
  collapsed: Record<string, boolean>;
  onToggle: (key: string, collapsed: boolean) => void;
}) {
  const key = group.label || NONE_KEY;
  const isCollapsed = collapsed[key] ?? false;
  const name = group.label || tr('未分类');
  const listId = useId();
  const { variants } = useMotionPreset();
  return (
    <section
      aria-label={name}
      className="@container/label-tree border-b border-line bg-surface pb-1"
    >
      <h3>
        <button
          type="button"
          aria-expanded={!isCollapsed}
          aria-controls={listId}
          onClick={() => onToggle(key, !isCollapsed)}
          className="flex w-full min-w-0 cursor-pointer items-center gap-2 rounded-md px-2 py-1.5 text-left hover:bg-subtle focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none max-md:min-h-11"
        >
          <Caret open={!isCollapsed} />
          <LabelDot label={group.label} />
          <span className="min-w-0 truncate text-small font-semibold text-fg">{name}</span>
          <span className="shrink-0 text-caption font-normal text-fg-subtle tabular-nums">
            {group.active.length}
          </span>
          <span className="ml-auto flex min-w-0 items-center gap-2 overflow-hidden text-caption font-normal whitespace-nowrap text-fg-subtle tabular-nums @max-2xs/label-tree:hidden">
            {group.tally.map((t) => (
              <span key={t.kind}>
                {t.count} {t.label}
              </span>
            ))}
          </span>
        </button>
      </h3>
      <AnimatePresence initial={false}>
        {!isCollapsed && (
          <motion.div
            id={listId}
            variants={variants.fadeIn}
            initial="hidden"
            animate="visible"
            exit="exit"
            className="flex flex-col px-1"
          >
            <Rows
              rows={group.direct.active}
              label={tr('{value}的线程', { value: name })}
              animated={animated}
              rowProps={rowProps}
            />
            {group.children.map((child) => (
              <SubLabelSection
                key={child.label}
                group={child}
                root={group.label}
                animated={animated}
                rowProps={rowProps}
                collapsed={collapsed[child.label] ?? false}
                onToggle={(v) => onToggle(child.label, v)}
              />
            ))}
            <ResolvedRows rows={group.direct.resolved} rowProps={rowProps} />
          </motion.div>
        )}
      </AnimatePresence>
    </section>
  );
}

/** 顶级标签下的一个子标签：缩进的二级小标题，可收起 */
function SubLabelSection({
  group,
  root,
  animated,
  rowProps,
  collapsed,
  onToggle,
}: {
  group: PanelGroup;
  root: string;
  animated: Set<string>;
  rowProps: RowProps;
  collapsed: boolean;
  onToggle: (collapsed: boolean) => void;
}) {
  const listId = useId();
  const { variants } = useMotionPreset();
  const name = subLabelName(group.label, root);
  return (
    <div className="pl-2">
      <h4>
        <button
          type="button"
          aria-expanded={!collapsed}
          aria-controls={listId}
          onClick={() => onToggle(!collapsed)}
          title={group.label}
          className="flex w-full min-w-0 cursor-pointer items-center gap-1.5 rounded-md px-2 py-1 text-left text-small text-fg-muted hover:bg-subtle hover:text-fg focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none max-md:min-h-11"
        >
          <Caret open={!collapsed} />
          <span className="min-w-0 truncate font-medium">{name}</span>
          <span className="shrink-0 text-caption font-normal text-fg-subtle tabular-nums">
            {group.active.length}
          </span>
        </button>
      </h4>
      <AnimatePresence initial={false}>
        {!collapsed && (
          <motion.div
            id={listId}
            variants={variants.fadeIn}
            initial="hidden"
            animate="visible"
            exit="exit"
            className="ml-3.5 border-l border-line"
          >
            <Rows
              rows={group.active}
              label={tr('{value}的线程', { value: group.label })}
              animated={animated}
              rowProps={rowProps}
            />
            <ResolvedRows rows={group.resolved} rowProps={rowProps} />
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}

function ResolvedRows({ rows, rowProps }: { rows: PanelThread[]; rowProps: RowProps }) {
  const [open, setOpen] = useState(false);
  const { variants } = useMotionPreset();
  const listId = useId();
  if (rows.length === 0) return null;
  return (
    <div className="px-1 pb-1">
      <button
        type="button"
        aria-expanded={open}
        aria-controls={listId}
        onClick={() => setOpen((v) => !v)}
        className="flex w-full cursor-pointer items-center gap-1.5 rounded-md bg-subtle px-2.5 py-1.5 text-left text-small text-fg-muted hover:text-fg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
      >
        <ChevronRight
          size={14}
          strokeWidth={1.75}
          aria-hidden
          className={cn('transition-transform duration-(--dur-fast)', open && 'rotate-90')}
        />
        {tr('已解决')}
        <span className="text-fg-subtle tabular-nums">{rows.length}</span>
      </button>
      <AnimatePresence initial={false}>
        {open && (
          <motion.ul
            id={listId}
            aria-label={tr('已解决的线程')}
            variants={variants.fadeIn}
            initial="hidden"
            animate="visible"
            exit="exit"
            className="mt-1 flex flex-col"
          >
            {rows.map((r) => (
              <ThreadPanelRow key={r.thread.id} row={r} animateDot={false} {...rowProps} />
            ))}
          </motion.ul>
        )}
      </AnimatePresence>
    </div>
  );
}

function Chip({
  pressed,
  onClick,
  children,
}: {
  pressed: boolean;
  onClick: () => void;
  children: React.ReactNode;
}) {
  return (
    <button
      type="button"
      aria-pressed={pressed}
      onClick={onClick}
      className={cn(
        'press inline-flex h-7 cursor-pointer items-center gap-1.5 rounded-full border px-2.5 text-small transition-colors duration-(--dur-fast)',
        'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
        pressed
          ? 'border-accent/40 bg-accent-soft text-accent-text'
          : 'border-line bg-surface text-fg-muted hover:border-line-strong hover:text-fg',
      )}
    >
      {children}
    </button>
  );
}

/** 显示方式下拉：放在标签小圆片那一行最前面，图标 + 当前方式 + ⌄ */
function ModeMenu({ mode, onChange }: { mode: Mode; onChange: (m: Mode) => void }) {
  const current = MODES.find((m) => m.value === mode) ?? MODES[0]!;
  const Icon = current.icon;
  const label = tr('显示方式：{mode}', { mode: current.label() });
  return (
    <Menu
      label={tr('显示方式')}
      align="start"
      trigger={
        <button
          type="button"
          aria-label={label}
          title={label}
          className={cn(
            'press inline-flex h-7 shrink-0 cursor-pointer items-center gap-1 rounded-md border border-line bg-surface pr-1.5 pl-2 text-small font-medium text-fg',
            'transition-colors duration-(--dur-fast) hover:border-line-strong hover:bg-subtle',
            'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
          )}
        >
          <Icon size={14} strokeWidth={1.75} aria-hidden className="text-fg-muted" />
          {current.label()}
          <ChevronDown size={14} strokeWidth={1.75} aria-hidden className="text-fg-subtle" />
        </button>
      }
    >
      {MODES.map((m) => (
        <MenuItem
          key={m.value}
          checked={mode === m.value}
          icon={<m.icon strokeWidth={1.75} aria-hidden />}
          onSelect={() => onChange(m.value)}
        >
          {m.label()}
        </MenuItem>
      ))}
    </Menu>
  );
}

/** 「整理」：请协调者看一遍线程，发一张整理卡（补标签、合并近似标签、收起已完成的），成员确认后才生效 */
function TidyButton({ projectId }: { projectId: string }) {
  const tidy = useMutation({
    mutationFn: () => api.post<{ ok: boolean }>(`/projects/${projectId}/threads/tidy`, {}),
    onSuccess: () => toast.success(tr('已请协调者整理线程，整理卡会发在协作台，确认后才生效。')),
    onError: (e) => toast.error(e instanceof Error ? e.message : tr('没能发起整理')),
  });
  const hint = tr('请协调者补标签、合并近似标签、收起已完成的线程');
  return (
    <button
      type="button"
      onClick={() => tidy.mutate()}
      disabled={tidy.isPending}
      title={hint}
      aria-label={tr('整理线程：{hint}', { hint })}
      className={cn(
        'press ml-auto inline-flex h-7 shrink-0 cursor-pointer items-center gap-1 rounded-md px-2 text-small font-medium text-fg-muted',
        'transition-colors duration-(--dur-fast) hover:bg-subtle hover:text-fg disabled:cursor-default disabled:opacity-60',
        'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
      )}
    >
      <Sparkles size={14} strokeWidth={1.75} aria-hidden />
      {tr('整理标签')}
    </button>
  );
}
