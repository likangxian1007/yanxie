import { type ReactNode } from 'react';
import {
  AlertCircle,
  Ban,
  Check,
  CircleAlert,
  Loader2,
  MessageSquareText,
  Square,
  Wrench,
} from 'lucide-react';
import type { Subagent, SubagentLogEntry, SubagentStatus } from '@srh/shared';
import { Badge, Button, Markdown } from '@/components/ui';
import { cn } from '@/lib/cn';
import { locale, tr } from '@/lib/i18n';
import { TONE_TEXT, logLine, subagentMeta, subagentStatusLabel, subagentTone } from '../subagents';

/*
 * 子 agent 卡片与关系图共用的小件：状态图标、状态标签、完整详情（结论 → 任务 → 步骤）。
 */

export function SubagentStatusIcon({
  status,
  size = 13,
  className,
}: {
  status: SubagentStatus;
  size?: number;
  className?: string;
}) {
  const cls = cn('shrink-0', TONE_TEXT[subagentTone(status)], className);
  switch (status) {
    case 'running':
      return (
        <Loader2
          size={size}
          strokeWidth={1.75}
          aria-hidden
          className={cn(cls, 'animate-spin motion-reduce:animate-none')}
        />
      );
    case 'done':
      return <Check size={size} strokeWidth={1.75} aria-hidden className={cls} />;
    case 'stopped':
      return <Ban size={size} strokeWidth={1.75} aria-hidden className={cls} />;
    case 'failed':
      return <CircleAlert size={size} strokeWidth={1.75} aria-hidden className={cls} />;
  }
}

export function SubagentStatusBadge({ status }: { status: SubagentStatus }) {
  return (
    <Badge tone={subagentTone(status)} dot>
      {subagentStatusLabel(status)}
    </Badge>
  );
}

function clock(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  return d.toLocaleTimeString(locale(), { hour: '2-digit', minute: '2-digit', second: '2-digit' });
}

function LogIcon({ entry, pending }: { entry: SubagentLogEntry; pending: boolean }) {
  if (entry.kind === 'tool') {
    if (pending || entry.ok === null)
      return pending ? (
        <Loader2 size={13} strokeWidth={1.75} className="animate-spin motion-reduce:animate-none" />
      ) : (
        <Wrench size={13} strokeWidth={1.75} />
      );
    return entry.ok ? (
      <Check size={13} strokeWidth={1.75} />
    ) : (
      <AlertCircle size={13} strokeWidth={1.75} />
    );
  }
  if (entry.kind === 'note') return <CircleAlert size={13} strokeWidth={1.75} />;
  return <MessageSquareText size={13} strokeWidth={1.75} />;
}

/** 步骤时间线；`limit` 只留最后几步 */
export function SubagentLog({
  sub,
  limit,
  timeline = false,
}: {
  sub: Subagent;
  limit?: number;
  /** 关系图详情：左侧竖线 + 时间 */
  timeline?: boolean;
}) {
  const entries = limit ? sub.log.slice(-limit) : sub.log;
  if (entries.length === 0)
    return (
      <p className="text-caption font-normal text-fg-subtle">
        {sub.status === 'running' ? tr('还没有步骤，马上开始…') : tr('没有记录到步骤')}
      </p>
    );
  const hidden = sub.log.length - entries.length;
  return (
    <div className="min-w-0">
      {hidden > 0 && (
        <p className="mb-1.5 text-caption font-normal text-fg-subtle">
          {tr('前面还有 {count} 步', { count: hidden })}
        </p>
      )}
      <ol
        aria-label={tr('步骤')}
        className={cn('flex min-w-0 flex-col', timeline ? 'gap-0' : 'gap-1.5')}
      >
        {entries.map((e, i) => {
          const last = i === entries.length - 1;
          const pending = last && sub.status === 'running' && e.kind === 'tool' && e.ok === null;
          const failed = e.kind === 'tool' && e.ok === false;
          const { label, text } = logLine(e);
          return (
            <li
              key={`${e.at}-${i}`}
              className={cn(
                'relative flex min-w-0 items-start gap-2 text-caption font-normal',
                failed || e.kind === 'note' ? 'text-danger' : 'text-fg-muted',
                timeline && 'pb-3 last:pb-0',
              )}
            >
              {timeline && !last && (
                <span aria-hidden className="absolute top-5 bottom-0 left-[6px] w-px bg-line" />
              )}
              <span
                aria-hidden
                className={cn(
                  'mt-0.5 shrink-0',
                  pending && 'text-agent-text',
                  e.kind === 'tool' && e.ok === true && 'text-success',
                )}
              >
                <LogIcon entry={e} pending={pending} />
              </span>
              <span className="min-w-0 flex-1 break-words [overflow-wrap:anywhere]">
                {label && <span className="mr-1.5 font-medium text-fg">{label}</span>}
                {text}
              </span>
              {timeline && (
                <span className="shrink-0 tabular-nums text-fg-subtle">{clock(e.at)}</span>
              )}
            </li>
          );
        })}
      </ol>
    </div>
  );
}

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="min-w-0">
      <h4 className="mb-1.5 text-caption text-fg-subtle">{title}</h4>
      {children}
    </section>
  );
}

/** 结论或出错原因（结果先于过程） */
export function SubagentOutcome({ sub, compact = false }: { sub: Subagent; compact?: boolean }) {
  if (sub.result?.trim())
    return (
      <Section title={tr('结论')}>
        <div
          className={cn(
            'min-w-0 rounded-md border border-line bg-surface px-3 py-2',
            compact && 'max-h-56 overflow-y-auto overscroll-contain',
          )}
        >
          <Markdown size="compact">{sub.result}</Markdown>
        </div>
      </Section>
    );
  if (sub.error?.trim())
    return (
      <div
        role="alert"
        className={cn(
          'flex min-w-0 items-start gap-2 rounded-md border px-3 py-2 text-small',
          sub.status === 'stopped'
            ? 'border-warning/30 bg-warning-soft/60 text-warning'
            : 'border-danger/30 bg-danger-soft/60 text-danger',
        )}
      >
        <CircleAlert size={14} strokeWidth={1.75} aria-hidden className="mt-0.5 shrink-0" />
        <span className="min-w-0 flex-1 break-words [overflow-wrap:anywhere]">
          <span className="font-medium">
            {sub.status === 'stopped' ? tr('被停下了') : tr('出错了')}
          </span>
          <span className="ml-1.5 text-fg-muted">{sub.error}</span>
        </span>
      </div>
    );
  if (sub.status === 'running') return null;
  return <p className="text-caption font-normal text-fg-subtle">{tr('没有交回结论')}</p>;
}

/** 卡片里展开的一行：结论、任务（截短）、最近几步 */
export function SubagentInlineDetail({ sub }: { sub: Subagent }) {
  return (
    <div className="flex min-w-0 flex-col gap-3">
      <SubagentOutcome sub={sub} compact />
      <Section title={tr('任务')}>
        <p className="line-clamp-4 text-caption font-normal break-words whitespace-pre-wrap text-fg-muted [overflow-wrap:anywhere]">
          {sub.prompt}
        </p>
      </Section>
      <Section title={tr('最近步骤')}>
        <SubagentLog sub={sub} limit={6} />
      </Section>
    </div>
  );
}

/** 关系图里点开节点：完整任务、步骤时间线、结论 */
export function SubagentFullDetail({
  sub,
  now,
  onStop,
  stopping = false,
}: {
  sub: Subagent;
  now: number;
  onStop?: ((s: Subagent) => void) | undefined;
  stopping?: boolean;
}) {
  const tokens = sub.tokenUsage.input + sub.tokenUsage.output;
  return (
    <div className="flex min-w-0 flex-col gap-4">
      <header className="flex min-w-0 flex-col gap-2">
        <div className="flex min-w-0 items-center gap-2">
          <SubagentStatusIcon status={sub.status} size={16} />
          <h3 className="min-w-0 flex-1 truncate font-mono text-h3 text-fg" title={sub.name}>
            {sub.name}
          </h3>
          <SubagentStatusBadge status={sub.status} />
        </div>
        {sub.description && (
          <p className="text-small text-pretty text-fg-muted">{sub.description}</p>
        )}
        <p className="flex flex-wrap gap-x-3 gap-y-1 text-caption font-normal tabular-nums text-fg-subtle">
          <span>{subagentMeta(sub, now)}</span>
          <span>{tr('{count} 轮', { count: sub.rounds })}</span>
          {tokens > 0 && (
            <span>
              {tr('输入 {input} · 输出 {output} tokens', {
                input: sub.tokenUsage.input.toLocaleString(locale()),
                output: sub.tokenUsage.output.toLocaleString(locale()),
              })}
            </span>
          )}
          {sub.model && <span className="font-mono">{sub.model}</span>}
        </p>
        {sub.status === 'running' && onStop && (
          <div>
            <Button
              size="sm"
              variant="secondary"
              loading={stopping}
              leftIcon={<Square size={14} strokeWidth={1.75} />}
              onClick={() => onStop(sub)}
            >
              {tr('停下')}
            </Button>
          </div>
        )}
      </header>
      <SubagentOutcome sub={sub} />
      <Section title={tr('任务')}>
        <div className="min-w-0 rounded-md bg-subtle/70 px-3 py-2">
          <Markdown size="compact">{sub.prompt}</Markdown>
        </div>
      </Section>
      <Section title={tr('步骤')}>
        <SubagentLog sub={sub} timeline />
      </Section>
    </div>
  );
}
