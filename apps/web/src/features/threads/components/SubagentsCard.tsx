import { useEffect, useId, useMemo, useState } from 'react';
import { motion } from 'motion/react';
import { ChevronRight, GitBranch, Loader2, Square } from 'lucide-react';
import type { AgentSession, Subagent } from '@srh/shared';
import { Button, IconButton, toast } from '@/components/ui';
import { cn } from '@/lib/cn';
import { tr } from '@/lib/i18n';
import { useThread } from '@/lib/project';
import { useMotionPreset } from '@/lib/motion';
import { fmtSeconds } from '../live-activity';
import { useStopSubagent, useSubagents } from '../subagent-api';
import {
  cardHeadline,
  cardSubagents,
  countSubagents,
  currentLine,
  mainAgentInfo,
  subagentElapsedMs,
  TONE_TEXT,
  type MainAgentInfo,
} from '../subagents';
import { SubagentGraphDialog } from './SubagentGraph';
import { SubagentInlineDetail, SubagentStatusIcon } from './SubagentParts';

/*
 * 主 agent 工作卡片下方的「N 个子 agent 在后台工作」：
 * 在跑时默认展开，每行一个子 agent + 它正在做什么；点一行看任务、最近步骤和结论；
 * 全部结束后收成一行「N 个子 agent 已完成」（出错 / 停下用 danger / warning 色），
 * 最近一批结束 30 分钟后不再显示。右上角「关系图」打开完整的派发关系。
 */

function Row({
  sub,
  now,
  open,
  onToggle,
  onStop,
  stopping,
}: {
  sub: Subagent;
  now: number;
  open: boolean;
  onToggle: () => void;
  onStop?: ((s: Subagent) => void) | undefined;
  stopping: boolean;
}) {
  const detailId = useId();
  const line = currentLine(sub);
  const running = sub.status === 'running';
  return (
    <li data-subagent={sub.id} data-status={sub.status} className="min-w-0">
      <div className="flex min-w-0 items-center gap-1">
        <button
          type="button"
          aria-expanded={open}
          aria-controls={detailId}
          onClick={onToggle}
          className="flex min-h-8 min-w-0 flex-1 cursor-pointer items-center gap-2 rounded-sm px-1 py-1 text-left text-caption font-normal hover:bg-subtle focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring pointer-coarse:min-h-11"
        >
          <SubagentStatusIcon status={sub.status} />
          <span
            className="max-w-[40%] shrink-0 truncate font-mono font-medium text-fg"
            title={sub.name}
          >
            {sub.name}
          </span>
          <span
            className={cn(
              'min-w-0 flex-1 truncate',
              running
                ? 'text-fg-muted'
                : sub.status === 'done'
                  ? 'text-fg-subtle'
                  : TONE_TEXT[sub.status === 'failed' ? 'danger' : 'warning'],
            )}
            title={line ?? sub.description}
          >
            {running
              ? (line ?? tr('准备中…'))
              : sub.status === 'done'
                ? sub.description
                : (sub.error ?? sub.description)}
          </span>
          <span className="shrink-0 tabular-nums text-fg-subtle">
            {fmtSeconds(subagentElapsedMs(sub, now))}
          </span>
        </button>
        {running && onStop && (
          <IconButton
            size="sm"
            label={tr('停下 {name}', { name: sub.name })}
            onClick={() => onStop(sub)}
            disabled={stopping}
          >
            {stopping ? (
              <Loader2
                strokeWidth={1.75}
                className="animate-spin motion-reduce:animate-none"
                aria-hidden
              />
            ) : (
              <Square strokeWidth={1.75} aria-hidden />
            )}
          </IconButton>
        )}
      </div>
      {open && (
        <div id={detailId} className="mt-1 mb-2 ml-6 min-w-0 border-l border-line pl-3">
          <SubagentInlineDetail sub={sub} />
        </div>
      )}
    </li>
  );
}

export interface SubagentsCardViewProps {
  /** 这个会话派过的全部子 agent（新→旧，接口原样） */
  subagents: Subagent[];
  main: MainAgentInfo;
  now: number;
  /** 有写权限时传：运行中的子 agent 可以停下 */
  onStop?: ((s: Subagent) => void) | undefined;
  stoppingId?: string | null;
  className?: string;
}

/** 纯展示：传入子 agent 列表 */
export function SubagentsCardView({
  subagents,
  main,
  now,
  onStop,
  stoppingId = null,
  className,
}: SubagentsCardViewProps) {
  const { variants } = useMotionPreset();
  const listId = useId();
  const shown = useMemo(() => cardSubagents(subagents, now), [subagents, now]);
  const counts = countSubagents(shown);
  const live = counts.running > 0;
  // 在跑时默认展开、结束后默认收起；人点过就按人的来，直到「在跑 / 结束」再变
  const [override, setOverride] = useState<{ live: boolean; open: boolean } | null>(null);
  const [openRow, setOpenRow] = useState<string | null>(null);
  const [graphOpen, setGraphOpen] = useState(false);
  // 每次打开关系图换 key：重新挂载，从卡片里展开的那一个开始
  const [graphKey, setGraphKey] = useState(0);

  if (shown.length === 0) return null;

  const open = override && override.live === live ? override.open : live;
  const head = cardHeadline(counts);

  return (
    <motion.section
      variants={variants.fadeUp}
      initial="hidden"
      animate="visible"
      aria-label={tr('子 agent')}
      data-state={live ? 'live' : 'done'}
      className={cn('my-3 flex min-w-0 max-w-full flex-col', className)}
    >
      <div
        className={cn(
          'min-w-0 rounded-lg border px-3 py-2',
          live
            ? 'border-agent/30 bg-agent-soft/40'
            : head.tone === 'danger'
              ? 'border-danger/30 bg-danger-soft/30'
              : head.tone === 'warning'
                ? 'border-warning/30 bg-warning-soft/30'
                : 'border-line bg-subtle/60',
        )}
      >
        <div className="flex min-w-0 items-center gap-1">
          <button
            type="button"
            aria-expanded={open}
            aria-controls={listId}
            onClick={() => setOverride({ live, open: !open })}
            className="flex min-h-7 w-full min-w-0 flex-1 cursor-pointer items-center gap-2 rounded-xs text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            <ChevronRight
              size={14}
              strokeWidth={1.75}
              aria-hidden
              className={cn(
                'shrink-0 text-fg-subtle transition-transform duration-(--dur-fast) ease-(--ease-standard)',
                open && 'rotate-90',
              )}
            />
            {live ? (
              <Loader2
                size={14}
                strokeWidth={1.75}
                aria-hidden
                className="shrink-0 animate-spin text-agent-text motion-reduce:animate-none"
              />
            ) : (
              <SubagentStatusIcon
                status={
                  head.tone === 'danger' ? 'failed' : head.tone === 'warning' ? 'stopped' : 'done'
                }
                size={14}
              />
            )}
            <span className="min-w-0 flex-1 truncate text-caption font-normal text-fg-muted">
              <span
                className={cn(
                  'font-medium',
                  live ? 'text-fg' : head.tone === 'success' ? 'text-fg' : TONE_TEXT[head.tone],
                )}
              >
                {head.text}
              </span>
              {head.detail && <span>{` · ${head.detail}`}</span>}
            </span>
          </button>
          <Button
            size="sm"
            variant="ghost"
            leftIcon={<GitBranch size={14} strokeWidth={1.75} />}
            onClick={() => {
              setGraphKey((k) => k + 1);
              setGraphOpen(true);
            }}
            className="-mr-1.5 shrink-0 px-2 text-fg-muted"
            aria-label={tr('打开子 agent 关系图')}
          >
            <span className="hidden min-[400px]:inline">{tr('关系图')}</span>
          </Button>
        </div>
        {open && (
          <motion.ol
            id={listId}
            variants={variants.fadeIn}
            initial="hidden"
            animate="visible"
            aria-label={tr('子 agent 列表')}
            className="mt-2 flex max-h-80 min-w-0 flex-col gap-0.5 overflow-y-auto overscroll-contain border-t border-line pt-2"
          >
            {shown.map((s) => (
              <Row
                key={s.id}
                sub={s}
                now={now}
                open={openRow === s.id}
                onToggle={() => setOpenRow((v) => (v === s.id ? null : s.id))}
                onStop={onStop}
                stopping={stoppingId === s.id}
              />
            ))}
          </motion.ol>
        )}
      </div>
      <SubagentGraphDialog
        key={graphKey}
        open={graphOpen}
        onOpenChange={setGraphOpen}
        subagents={subagents}
        main={main}
        now={now}
        onStop={onStop}
        stoppingId={stoppingId}
        initialSelectedId={openRow}
      />
    </motion.section>
  );
}

export interface SubagentsCardProps {
  projectId: string;
  threadId: string | null;
  /** 主 agent 会话 */
  agent: AgentSession | null | undefined;
  writable: boolean;
  className?: string;
}

/** 接好数据的版本：放在 AgentLiveActivity 下方 */
export function SubagentsCard({
  projectId,
  threadId,
  agent,
  writable,
  className,
}: SubagentsCardProps) {
  const query = useSubagents(projectId, agent?.id);
  const thread = useThread(projectId, threadId ?? undefined);
  const stop = useStopSubagent(projectId);
  const list = useMemo(() => (Array.isArray(query.data) ? query.data : []), [query.data]);
  const running = list.some((s) => s.status === 'running');
  const [now, setNow] = useState(() => Date.now());

  // 在跑时每秒走一次（用时）；都结束后半分钟一次（到点收起最近一批）
  useEffect(() => {
    if (list.length === 0) return;
    const t = setInterval(() => setNow(Date.now()), running ? 1000 : 30_000);
    return () => clearInterval(t);
  }, [running, list.length]);

  const main = mainAgentInfo(agent, threadId ? thread.data?.title : null, running);
  const stopping = stop.isPending ? (stop.variables?.id ?? null) : null;

  const onStop =
    writable && agent
      ? (s: Subagent) =>
          stop.mutate(
            { sessionId: agent.id, id: s.id },
            {
              onSuccess: () =>
                toast({ title: tr('已停下子 agent {name}', { name: s.name }), tone: 'success' }),
              onError: (e) => toast.error(tr('没能停下子 agent'), e.message),
            },
          )
      : undefined;

  if (!agent || list.length === 0) return null;

  return (
    <SubagentsCardView
      subagents={list}
      main={main}
      now={now}
      onStop={onStop}
      stoppingId={stopping}
      className={className}
    />
  );
}
