import {
  useCallback,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent,
  type ReactNode,
} from 'react';
import { motion } from 'motion/react';
import { ArrowLeft, GitBranch } from 'lucide-react';
import type { Subagent } from '@srh/shared';
import { AgentThinking, Avatar, Badge, Button, Dialog } from '@/components/ui';
import { cn } from '@/lib/cn';
import { locale, tr } from '@/lib/i18n';
import { useIsMobile } from '@/lib/use-media-query';
import { useMotionPreset } from '@/lib/motion';
import {
  batchStatus,
  countSubagents,
  currentLine,
  groupByTurn,
  subagentMeta,
  TONE_TEXT,
  type MainAgentInfo,
  type SubagentBatch,
  type SubagentTone,
} from '../subagents';
import { SubagentFullDetail, SubagentStatusBadge, SubagentStatusIcon } from './SubagentParts';

/*
 * 子 agent 关系图：顶部主 agent，下面每一轮派出的子 agent 为一批（批次节点带进度），
 * 批次下面挂这一批的子 agent。连线是一层 SVG，按节点的实际位置画贝塞尔曲线；
 * 运行中的连线有流动的虚线（减少动态效果时静止）。
 * 桌面：批次横向排开、批内纵向；手机：整棵树纵向缩进，详情替换图本身（带返回）。
 */

interface Box {
  x: number;
  y: number;
  w: number;
  h: number;
}

interface Edge {
  id: string;
  from: string;
  to: string;
  /** fan：主 agent → 批次的展开曲线；elbow：父节点左侧竖线 → 圆角拐进子节点 */
  shape: 'fan' | 'elbow';
  live: boolean;
  tone: SubagentTone | 'neutral';
}

const MAIN_ID = 'main';
const batchId = (b: SubagentBatch) => `batch:${b.turnId}`;

/** 父节点左侧竖线距左边、子节点卡片标题行的高度（与下面的 ml-6 / pt 对应） */
const RAIL_X = 12;
const RAIL_R = 8;
const ELBOW_Y = 20;

function edgePath(e: Edge, a: Box, b: Box): string {
  if (e.shape === 'fan') {
    const x1 = a.x + a.w / 2;
    const y1 = a.y + a.h;
    const x2 = b.x + b.w / 2;
    const y2 = b.y;
    const mid = (y1 + y2) / 2;
    return `M ${x1} ${y1} C ${x1} ${mid}, ${x2} ${mid}, ${x2} ${y2}`;
  }
  const x1 = a.x + RAIL_X;
  const y1 = a.y + a.h;
  const x2 = b.x;
  const y2 = b.y + Math.min(ELBOW_Y, b.h / 2);
  const r = Math.max(0, Math.min(RAIL_R, x2 - x1, y2 - y1));
  return `M ${x1} ${y1} L ${x1} ${y2 - r} Q ${x1} ${y2}, ${x1 + r} ${y2} L ${x2} ${y2}`;
}

/** 量出每个节点相对画布的位置；节点或画布尺寸变化时重量（对话框缩放入场时按比例还原） */
function useNodeBoxes(layoutKey: string) {
  const rootRef = useRef<HTMLDivElement>(null);
  const els = useRef(new Map<string, HTMLElement>());
  const refCache = useRef(new Map<string, (el: HTMLElement | null) => void>());
  const sigRef = useRef('');
  const [boxes, setBoxes] = useState<Map<string, Box>>(() => new Map());

  const register = useCallback((id: string) => {
    let fn = refCache.current.get(id);
    if (!fn) {
      fn = (el: HTMLElement | null) => {
        if (el) els.current.set(id, el);
        else els.current.delete(id);
      };
      refCache.current.set(id, fn);
    }
    return fn;
  }, []);

  useLayoutEffect(() => {
    const root = rootRef.current;
    if (!root) return;
    const measure = () => {
      const base = root.getBoundingClientRect();
      const scale = root.offsetWidth > 0 ? base.width / root.offsetWidth || 1 : 1;
      const next = new Map<string, Box>();
      let sig = '';
      for (const [id, el] of els.current) {
        const r = el.getBoundingClientRect();
        const b = {
          x: (r.left - base.left) / scale,
          y: (r.top - base.top) / scale,
          w: r.width / scale,
          h: r.height / scale,
        };
        next.set(id, b);
        sig += `${id}:${Math.round(b.x)},${Math.round(b.y)},${Math.round(b.w)},${Math.round(b.h)};`;
      }
      if (sig === sigRef.current) return;
      sigRef.current = sig;
      setBoxes(next);
    };
    measure();
    if (typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(measure);
    ro.observe(root);
    for (const el of els.current.values()) ro.observe(el);
    // 对话框 scaleIn 结束后尺寸不变、不会触发 ResizeObserver：入场动画后再量一次
    const t = window.setTimeout(measure, 260);
    return () => {
      ro.disconnect();
      window.clearTimeout(t);
    };
  }, [layoutKey]);

  return { rootRef, register, boxes };
}

function Edges({
  edges,
  boxes,
  reduced,
}: {
  edges: Edge[];
  boxes: Map<string, Box>;
  reduced: boolean;
}) {
  return (
    <svg
      aria-hidden
      className="pointer-events-none absolute inset-0 z-0 h-full w-full overflow-visible"
    >
      {edges.map((e) => {
        const a = boxes.get(e.from);
        const b = boxes.get(e.to);
        if (!a || !b) return null;
        const d = edgePath(e, a, b);
        const stroke =
          e.tone === 'danger'
            ? 'stroke-danger/50'
            : e.tone === 'warning'
              ? 'stroke-warning/60'
              : e.live
                ? 'stroke-agent/35'
                : 'stroke-line-strong';
        return (
          <g key={e.id} data-edge={e.live ? 'live' : 'idle'}>
            <path d={d} fill="none" strokeWidth={1.5} strokeLinecap="round" className={stroke} />
            {e.live && (
              <path
                d={d}
                fill="none"
                strokeWidth={1.5}
                strokeLinecap="round"
                strokeDasharray="4 6"
                className={cn('stroke-agent', !reduced && 'animate-flow-dash')}
              />
            )}
          </g>
        );
      })}
    </svg>
  );
}

// ---------------------------------------------------------------- 节点

const nodeBase =
  'relative z-[1] min-w-0 rounded-lg border bg-surface text-left shadow-xs transition-[border-color,box-shadow] duration-(--dur-fast) ease-(--ease-standard)';

function MainNode({
  main,
  counts,
  toolCalls,
  nodeRef,
  className,
}: {
  main: MainAgentInfo;
  counts: ReturnType<typeof countSubagents>;
  toolCalls: number;
  nodeRef: (el: HTMLElement | null) => void;
  className?: string;
}) {
  return (
    <div
      ref={nodeRef}
      data-node="main"
      className={cn(
        nodeBase,
        'px-4 py-3',
        main.live ? 'border-agent/40 shadow-glow' : 'border-line-strong',
        className,
      )}
    >
      <div className="flex min-w-0 items-center gap-2.5">
        <Avatar name={main.title} kind="agent" size={32} />
        <div className="min-w-0 flex-1">
          <p className="text-caption text-fg-subtle">{tr('主 agent')}</p>
          <p className="truncate text-h3 text-fg" title={main.title}>
            {main.title}
          </p>
        </div>
      </div>
      <div className="mt-2 min-w-0 text-small">
        {main.live ? (
          <AgentThinking label={main.status} className="max-w-full" />
        ) : (
          <span
            className={cn(
              'block truncate',
              main.tone === 'danger'
                ? 'text-danger'
                : main.tone === 'warning'
                  ? 'text-warning'
                  : 'text-fg-muted',
            )}
          >
            {main.status}
          </span>
        )}
      </div>
      <p className="mt-2 border-t border-line pt-2 text-caption font-normal tabular-nums text-fg-subtle">
        {tr('已派出 {count} 个子 agent', { count: counts.total })}
        {counts.running > 0 && ` · ${tr('{count} 个在跑', { count: counts.running })}`}
        {` · ${tr('子 agent 共调用工具 {count} 次', { count: toolCalls })}`}
      </p>
    </div>
  );
}

function BatchNode({
  batch,
  nodeRef,
  reduced,
}: {
  batch: SubagentBatch;
  nodeRef: (el: HTMLElement | null) => void;
  reduced: boolean;
}) {
  const st = batchStatus(batch);
  const ended = batch.counts.total - batch.counts.running;
  const ratio = batch.counts.total ? ended / batch.counts.total : 0;
  const time = new Date(batch.startedAt).toLocaleTimeString(locale(), {
    hour: '2-digit',
    minute: '2-digit',
  });
  return (
    <div
      ref={nodeRef}
      data-node="batch"
      className={cn(
        nodeBase,
        'px-3 py-2.5',
        batch.counts.running > 0 ? 'border-agent/30' : 'border-line',
      )}
    >
      <div className="flex min-w-0 items-center gap-2">
        <Badge tone="neutral">{tr('第 {index} 轮', { index: batch.index })}</Badge>
        <span className="min-w-0 flex-1 truncate text-caption font-normal tabular-nums text-fg-subtle">
          {tr('{time} 派出', { time })}
        </span>
      </div>
      <p className={cn('mt-1.5 text-small font-medium tabular-nums', TONE_TEXT[st.tone])}>
        {st.label}
      </p>
      <div
        className="mt-2 h-1 overflow-hidden rounded-full bg-muted"
        role="progressbar"
        aria-valuemin={0}
        aria-valuemax={batch.counts.total}
        aria-valuenow={ended}
        aria-label={tr('这一轮的进度')}
      >
        <div
          className={cn(
            'h-full w-full origin-left rounded-full',
            st.tone === 'danger'
              ? 'bg-danger'
              : st.tone === 'warning'
                ? 'bg-warning'
                : st.tone === 'success'
                  ? 'bg-success'
                  : 'bg-agent',
            !reduced && 'transition-transform duration-(--dur-slow) ease-(--ease-out)',
          )}
          style={{ transform: `scaleX(${ratio})` }}
        />
      </div>
    </div>
  );
}

function SubNode({
  sub,
  now,
  selected,
  onSelect,
  nodeRef,
}: {
  sub: Subagent;
  now: number;
  selected: boolean;
  onSelect: (id: string) => void;
  nodeRef: (el: HTMLElement | null) => void;
}) {
  const line = currentLine(sub);
  return (
    <button
      ref={nodeRef}
      type="button"
      data-node="subagent"
      aria-pressed={selected}
      onClick={() => onSelect(sub.id)}
      className={cn(
        nodeBase,
        'block w-full cursor-pointer px-3 py-2.5 hover:border-line-strong hover:shadow-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
        sub.status === 'running' && 'border-agent/40 bg-agent-soft/30',
        sub.status === 'failed' && 'border-danger/30',
        sub.status === 'stopped' && 'border-warning/40',
        sub.status === 'done' && 'border-line',
        selected && 'border-accent ring-2 ring-accent/30 hover:border-accent',
      )}
    >
      <span className="flex min-w-0 items-center gap-2">
        <SubagentStatusIcon status={sub.status} />
        <span className="min-w-0 flex-1 truncate font-mono text-small font-medium text-fg">
          {sub.name}
        </span>
        <SubagentStatusBadge status={sub.status} />
      </span>
      {sub.description && (
        <span className="mt-1 line-clamp-2 text-caption font-normal text-fg-muted">
          {sub.description}
        </span>
      )}
      {sub.status === 'running' && line && (
        <span className="mt-1.5 block truncate text-caption font-normal text-agent-text">
          {line}
        </span>
      )}
      <span className="mt-1.5 block text-caption font-normal tabular-nums text-fg-subtle">
        {subagentMeta(sub, now)}
      </span>
    </button>
  );
}

// ---------------------------------------------------------------- 图

export interface SubagentGraphProps {
  subagents: Subagent[];
  main: MainAgentInfo;
  now: number;
  selectedId: string | null;
  onSelect: (id: string | null) => void;
  /** 手机竖向树（不传时按视口判断） */
  vertical?: boolean;
}

export function SubagentGraph({
  subagents,
  main,
  now,
  selectedId,
  onSelect,
  vertical = false,
}: SubagentGraphProps) {
  const { reduced } = useMotionPreset();
  const batches = useMemo(() => groupByTurn(subagents), [subagents]);
  const counts = useMemo(() => countSubagents(subagents), [subagents]);
  const toolCalls = useMemo(() => subagents.reduce((n, s) => n + s.toolCalls, 0), [subagents]);
  const layoutKey = `${vertical ? 'v' : 'h'}|${subagents
    .map((s) => `${s.id}:${s.status}:${s.log.length}:${s.current ?? ''}`)
    .join(',')}`;
  const { rootRef, register, boxes } = useNodeBoxes(layoutKey);

  const edges = useMemo(() => {
    const out: Edge[] = [];
    for (const b of batches) {
      const tone = batchStatus(b).tone;
      out.push({
        id: `${MAIN_ID}->${b.turnId}`,
        from: MAIN_ID,
        to: batchId(b),
        shape: vertical ? 'elbow' : 'fan',
        live: b.counts.running > 0,
        tone: tone === 'success' || tone === 'agent' ? 'neutral' : tone,
      });
      for (const s of b.items) {
        out.push({
          id: `${b.turnId}->${s.id}`,
          from: batchId(b),
          to: s.id,
          shape: 'elbow',
          live: s.status === 'running',
          tone: s.status === 'failed' ? 'danger' : s.status === 'stopped' ? 'warning' : 'neutral',
        });
      }
    }
    // 运行中的画在最上面
    return out.sort((x, y) => Number(x.live) - Number(y.live));
  }, [batches, vertical]);

  // 方向键在子 agent 节点间移动
  const onKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    if (!['ArrowDown', 'ArrowUp', 'ArrowLeft', 'ArrowRight'].includes(e.key)) return;
    const nodes = Array.from(
      e.currentTarget.querySelectorAll<HTMLButtonElement>('[data-node="subagent"]'),
    );
    const i = nodes.indexOf(document.activeElement as HTMLButtonElement);
    if (i === -1) return;
    e.preventDefault();
    const step = e.key === 'ArrowDown' || e.key === 'ArrowRight' ? 1 : -1;
    nodes[(i + step + nodes.length) % nodes.length]?.focus();
  };

  const column = (b: SubagentBatch): ReactNode => (
    <div
      key={b.turnId}
      data-batch={b.turnId}
      className={cn('min-w-0', vertical ? 'ml-6' : 'w-64 shrink-0')}
    >
      <BatchNode batch={b} nodeRef={register(batchId(b))} reduced={reduced} />
      <ul
        className="mt-3 ml-6 flex min-w-0 flex-col gap-3"
        aria-label={tr('第 {index} 轮', { index: b.index })}
      >
        {b.items.map((s) => (
          <li key={s.id} className="min-w-0">
            <SubNode
              sub={s}
              now={now}
              selected={s.id === selectedId}
              onSelect={(id) => onSelect(id === selectedId ? null : id)}
              nodeRef={register(s.id)}
            />
          </li>
        ))}
      </ul>
    </div>
  );

  return (
    <div
      ref={rootRef}
      onKeyDown={onKeyDown}
      role="group"
      aria-label={tr('子 agent 关系图')}
      className={cn(
        'relative min-w-0',
        vertical ? 'flex flex-col gap-3' : 'inline-flex min-w-full flex-col items-center p-6',
      )}
    >
      <Edges edges={edges} boxes={boxes} reduced={reduced} />
      <MainNode
        main={main}
        counts={counts}
        toolCalls={toolCalls}
        nodeRef={register(MAIN_ID)}
        className={vertical ? 'w-full' : 'w-72'}
      />
      {vertical ? (
        batches.map(column)
      ) : (
        <div className="mt-12 flex items-start gap-10">{batches.map(column)}</div>
      )}
    </div>
  );
}

// ---------------------------------------------------------------- 对话框

export interface SubagentGraphDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  subagents: Subagent[];
  main: MainAgentInfo;
  now: number;
  onStop?: ((s: Subagent) => void) | undefined;
  stoppingId?: string | null;
  initialSelectedId?: string | null;
}

export function SubagentGraphDialog({
  open,
  onOpenChange,
  subagents,
  main,
  now,
  onStop,
  stoppingId = null,
  initialSelectedId = null,
}: SubagentGraphDialogProps) {
  const mobile = useIsMobile();
  const { variants } = useMotionPreset();
  // 初始选中卡片里展开的那一个；调用方每次打开时换 key 重新挂载
  const [selectedId, setSelectedId] = useState<string | null>(initialSelectedId);
  const selected = subagents.find((s) => s.id === selectedId) ?? null;

  const detail = selected ? (
    <SubagentFullDetail
      sub={selected}
      now={now}
      onStop={onStop}
      stopping={stoppingId === selected.id}
    />
  ) : (
    <div className="flex h-full min-h-40 flex-col items-center justify-center gap-3 px-4 text-center">
      <span className="flex size-10 items-center justify-center rounded-lg bg-surface text-fg-muted ring-1 ring-line">
        <GitBranch size={20} strokeWidth={1.75} aria-hidden />
      </span>
      <p className="text-h3 text-fg">{tr('选一个子 agent')}</p>
      <p className="max-w-60 text-small text-fg-muted">
        {tr('点图里的子 agent，在这里看它的完整任务、每一步和交回的结论。')}
      </p>
    </div>
  );

  return (
    <Dialog
      open={open}
      onOpenChange={onOpenChange}
      size="lg"
      className="lg:max-w-[1120px]"
      title={tr('子 agent 关系图')}
      description={tr('{title}派出的子 agent：谁在做什么、做到哪了、交回了什么。', {
        title: main.title,
      })}
    >
      {subagents.length === 0 ? (
        <p className="py-10 text-center text-small text-fg-muted">
          {tr('这个会话还没有派出过子 agent。')}
        </p>
      ) : mobile ? (
        selected ? (
          <motion.div
            variants={variants.fadeIn}
            initial="hidden"
            animate="visible"
            className="min-w-0"
          >
            <Button
              size="sm"
              variant="ghost"
              leftIcon={<ArrowLeft size={14} strokeWidth={1.75} />}
              onClick={() => setSelectedId(null)}
              className="mb-3 -ml-2"
            >
              {tr('返回关系图')}
            </Button>
            {detail}
          </motion.div>
        ) : (
          <SubagentGraph
            subagents={subagents}
            main={main}
            now={now}
            selectedId={selectedId}
            onSelect={setSelectedId}
            vertical
          />
        )
      ) : (
        <div className="grid h-[min(68dvh,640px)] min-h-0 grid-cols-[minmax(0,1fr)_320px] overflow-hidden rounded-lg border border-line xl:grid-cols-[minmax(0,1fr)_360px]">
          <div className="min-h-0 min-w-0 overflow-auto overscroll-contain bg-subtle/50">
            <SubagentGraph
              subagents={subagents}
              main={main}
              now={now}
              selectedId={selectedId}
              onSelect={setSelectedId}
            />
          </div>
          <aside
            aria-label={tr('子 agent 详情')}
            className="min-h-0 min-w-0 overflow-y-auto overscroll-contain border-l border-line bg-surface p-4"
          >
            {selected ? (
              <motion.div
                key={selected.id}
                variants={variants.fadeIn}
                initial="hidden"
                animate="visible"
              >
                {detail}
              </motion.div>
            ) : (
              detail
            )}
          </aside>
        </div>
      )}
    </Dialog>
  );
}
