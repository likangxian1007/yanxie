import type { AgentContextUsage } from '@srh/shared';
import { Button, Popover } from '@/components/ui';
import { formatTokens } from '@/features/threads/thread-utils';
import { tr } from '@/lib/i18n';
import { cn } from '@/lib/cn';
import { contextView, type ContextLevel } from '../context-meter';

const RING = 16;
const STROKE = 2.25;
const R = (RING - STROKE) / 2;
const C = 2 * Math.PI * R;

const LEVEL_COLOR: Record<ContextLevel, string> = {
  ok: 'text-fg-muted',
  high: 'text-warning',
  full: 'text-danger',
};

const SEGMENT_COLOR = {
  system: 'bg-accent',
  tools: 'bg-info',
  messages: 'bg-success',
} as const;

const SEGMENT_LABEL = {
  system: () => tr('系统提示（角色、记忆、目标）'),
  tools: () => tr('工具定义'),
  messages: () => tr('对话（历史与本轮）'),
} as const;

function Ring({ ratio, className }: { ratio: number; className?: string }) {
  const filled = Math.min(1, ratio);
  return (
    <svg
      width={RING}
      height={RING}
      viewBox={`0 0 ${RING} ${RING}`}
      aria-hidden
      className={cn('shrink-0 -rotate-90', className)}
    >
      <circle
        cx={RING / 2}
        cy={RING / 2}
        r={R}
        fill="none"
        stroke="currentColor"
        strokeOpacity={0.2}
        strokeWidth={STROKE}
      />
      <circle
        cx={RING / 2}
        cy={RING / 2}
        r={R}
        fill="none"
        stroke="currentColor"
        strokeWidth={STROKE}
        strokeLinecap="round"
        strokeDasharray={C}
        strokeDashoffset={C * (1 - filled)}
        className="transition-[stroke-dashoffset] duration-500 ease-out motion-reduce:transition-none"
      />
    </svg>
  );
}

/**
 * 输入框工具栏上的上下文占用环（对标 DSH 的 ContextMeter）：
 * 圆环显示离自动压缩线用了多少，点开看大头在哪、离压缩还有多远，可以立即压缩。
 */
export function ContextMeter({
  usage,
  name,
  canCompact,
  compactHint,
  onCompact,
  open,
  onOpenChange,
}: {
  usage: AgentContextUsage;
  /** 「协调者」或「研协」 */
  name: string;
  canCompact: boolean;
  /** 不能压缩时的原因（agent 正在工作、访客等） */
  compactHint?: string;
  onCompact: () => void;
  open?: boolean;
  onOpenChange?: (open: boolean) => void;
}) {
  const view = contextView(usage);
  // 刚压缩 / 清空过：旧读数不准，圆环变灰，不再提示「快满了」
  const color = usage.stale ? 'text-fg-subtle' : LEVEL_COLOR[view.level];
  const label = tr('上下文占用 {percent}%', { percent: view.percent });
  return (
    <Popover
      label={tr('上下文占用')}
      className="w-80 max-w-[calc(100vw-2rem)]"
      side="top"
      align="start"
      open={open}
      onOpenChange={onOpenChange}
      trigger={
        <button
          type="button"
          aria-label={label}
          title={label}
          className={cn(
            'press inline-flex h-8 shrink-0 items-center gap-1.5 rounded-md px-1.5 text-small tabular-nums hover:bg-subtle focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none max-md:min-h-11 max-md:min-w-11 max-md:justify-center',
            color,
          )}
        >
          <Ring ratio={view.ratio} />
          <span className="max-md:hidden @max-3xs/composer:hidden">{view.percent}%</span>
        </button>
      }
    >
      {(close) => (
        <div className="flex flex-col gap-3 p-3 text-small">
          <div className="flex items-start gap-2.5">
            <Ring ratio={view.ratio} className={cn('mt-0.5 size-5', color)} />
            <div className="min-w-0 flex-1">
              <p className="font-medium text-fg">
                {tr('{name}的上下文用了 {percent}%', { name, percent: view.percent })}
              </p>
              <p className="mt-0.5 text-fg-muted tabular-nums">
                {tr('{used} / {limit} tokens', {
                  used: formatTokens(usage.used),
                  limit: formatTokens(usage.limit),
                })}
              </p>
            </div>
          </div>

          <div
            className="flex h-2 w-full overflow-hidden rounded-full bg-muted"
            role="img"
            aria-label={tr('占用拆分')}
          >
            {view.segments.map((s) => (
              <span
                key={s.key}
                className={cn('h-full', SEGMENT_COLOR[s.key])}
                style={{ width: `${(s.share * 100).toFixed(2)}%` }}
              />
            ))}
          </div>
          <ul className="flex flex-col gap-1.5">
            {view.segments.map((s) => (
              <li key={s.key} className="flex items-center gap-2 text-fg-muted">
                <span className={cn('size-2 shrink-0 rounded-full', SEGMENT_COLOR[s.key])} />
                <span className="min-w-0 flex-1 truncate">{SEGMENT_LABEL[s.key]()}</span>
                <span className="text-fg tabular-nums">
                  {tr('约 {n}', { n: formatTokens(s.tokens) })}
                </span>
              </li>
            ))}
          </ul>

          <p className="text-pretty text-fg-muted">
            {view.level === 'full' && !usage.stale
              ? tr('快满了：下一轮开始前会自动把较早的对话压缩成摘要。')
              : tr('还剩约 {left}，用到 {limit} 时会在下一轮开始前自动压缩。', {
                  left: formatTokens(view.left),
                  limit: formatTokens(usage.limit),
                })}
            {usage.summarized && ` ${tr('较早的对话已经压缩成摘要。')}`}
          </p>
          {usage.stale && (
            <p className="rounded-md bg-info-soft px-2.5 py-1.5 text-fg">
              {tr('刚压缩或清空过，下一次回复后这里会更新。')}
            </p>
          )}

          <div className="flex items-center justify-between gap-2 border-t border-line pt-3">
            <span className="min-w-0 text-caption text-fg-subtle">
              {canCompact ? tr('也可以输入 /compact') : compactHint}
            </span>
            <Button
              size="sm"
              variant="secondary"
              disabled={!canCompact}
              onClick={() => {
                close();
                onCompact();
              }}
            >
              {tr('立即压缩')}
            </Button>
          </div>
        </div>
      )}
    </Popover>
  );
}
