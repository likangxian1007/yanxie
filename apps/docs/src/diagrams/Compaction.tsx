import { AnimatePresence, MotionConfig, motion } from 'motion/react';
import { DiagramFrame } from './frame';
import { stack, useBi } from './hooks';
import type { Bi } from './types';

/**
 * 上下文压缩（agents/runtime/budget.ts、turn.ts compact / truncateHistory / shrinkToolResults）。
 * 窗口 128K，prompt 预算 = 128K − 16K = 112K；摘要 ≤ 3000；保留最近 0–2 个 turn（合计 ≤ 历史预算 50%）；
 * 轮内较早的工具输出换成一行占位，最近 4 条保留。块的大小是示意数字（K token）。
 */
type Kind = 'system' | 'turn' | 'summary' | 'wake';
interface Block {
  id: string;
  k: number;
  kind: Kind;
  label: Bi;
}

const WINDOW = 128;
const PROMPT = 112;

const SYS: Block = { id: 'sys', k: 16, kind: 'system', label: { zh: 'system', en: 'system' } };
const WAKE: Block = { id: 'wake', k: 8, kind: 'wake', label: { zh: '唤醒', en: 'wake' } };
const SUM: Block = {
  id: 'sum',
  k: 3,
  kind: 'summary',
  label: { zh: '摘要', en: 'summary' },
};
const SIZES = [10, 12, 24, 12, 11, 12, 10, 9];
const T = SIZES.map((k, i): Block => ({
  id: `t${i + 1}`,
  k,
  kind: 'turn',
  label: { zh: `T${i + 1}`, en: `T${i + 1}` },
}));

/** 每一步条上的块 */
const LAYOUTS: Block[][] = [
  [SYS, ...T.slice(0, 5), WAKE],
  [SYS, ...T, WAKE],
  [SYS, SUM, T[6]!, T[7]!, WAKE],
  [SYS, SUM, T[6]!, T[7]!, WAKE],
  [SYS, SUM, T[6]!, T[7]!, WAKE],
  [SYS, ...T.slice(2), WAKE],
];

const STEPS: { caption: Bi; ms?: number }[] = [
  {
    caption: {
      zh: '每轮把历史 turn 依次放进 prompt：system 在最前，本轮唤醒在最后。现在还放得下。',
      en: 'Each turn, past turns are laid into the prompt in order: system first, this turn’s wake last. Everything still fits.',
    },
  },
  {
    caption: {
      zh: 'turn 越积越多，越过了红线：prompt 预算 = 窗口 128K − 预留输出 16K = 112K。这一轮开始前必须压缩。',
      en: 'Turns pile up and cross the red line: prompt budget = 128K window − 16K output reserve = 112K. The history must be compacted before this turn runs.',
    },
    ms: 3200,
  },
  {
    caption: {
      zh: '较早的 turn 交给模型合成一段摘要，最多 3000 字；对话太长就分块逐段并入。能用本机模型时优先在本机做。',
      en: 'Older turns are condensed by a model into one summary of at most 3000 characters, chunk by chunk if the transcript is long; the local model is preferred when available.',
    },
    ms: 3400,
  },
  {
    caption: {
      zh: '保留最近 0–2 个 turn 原文，合计不超过历史预算的 50%；最近一个 turn 本身就很大时，一个也不留，全部并入摘要。',
      en: 'The latest 0–2 turns are kept verbatim, together at most 50% of the history budget; if the latest turn alone is huge, none are kept and everything goes into the summary.',
    },
    ms: 3400,
  },
  {
    caption: {
      zh: '一轮之内工具往返也会膨胀：较早的工具输出被换成一行占位「[已省略较早的工具输出 N 字…]」，最近 4 条原样保留。',
      en: 'Within a turn, tool round-trips grow too: older tool outputs are replaced by a one-line placeholder “[earlier tool output omitted, N chars…]”, and the latest 4 stay intact.',
    },
    ms: 3600,
  },
  {
    caption: {
      zh: '如果压缩失败（比如模型调用出错），这一轮只带放得下的最近几个 turn：不会超窗口，也不会中断。',
      en: 'If compaction fails (say the model call errors), this turn simply carries the most recent turns that fit: it never overflows the window and never stops.',
    },
  },
];

function blockBg(b: Block, over: boolean, kept: boolean): string {
  if (over) return 'color-mix(in srgb, var(--color-danger) 30%, var(--color-canvas))';
  switch (b.kind) {
    case 'system':
      return 'color-mix(in srgb, var(--color-accent) 70%, var(--color-canvas))';
    case 'summary':
      return 'color-mix(in srgb, var(--color-accent) 35%, var(--color-canvas))';
    case 'wake':
      return 'rgb(var(--c-ink) / 0.2)';
    default:
      return kept
        ? 'color-mix(in srgb, var(--color-accent) 16%, var(--color-canvas))'
        : 'rgb(var(--c-ink) / 0.08)';
  }
}

export function Compaction() {
  return (
    <DiagramFrame title={{ zh: '上下文压缩', en: 'Context compaction' }} steps={STEPS}>
      {(s) => (
        <MotionConfig reducedMotion={s.reduced ? 'always' : 'never'}>
          <Body step={s.step} narrow={s.narrow} />
        </MotionConfig>
      )}
    </DiagramFrame>
  );
}

function Body({ step, narrow }: { step: number; narrow: boolean }) {
  const tr = useBi();
  const blocks = LAYOUTS[step] ?? LAYOUTS[0]!;
  const placed = stack(blocks).map(({ item, start, end }) => ({ b: item, start, end }));
  const acc = placed.at(-1)?.end ?? 0;
  const keptIds = step === 3 ? new Set(['t7', 't8']) : new Set<string>();
  const pct = (k: number) => `${(k / WINDOW) * 100}%`;
  const showLabel = (k: number) => (narrow ? k >= 9 : k >= 3);

  return (
    <div className={narrow ? 'px-4 pb-4 pt-3' : 'px-5 pb-5 pt-4'}>
      {/* 刻度 */}
      <div className="relative mb-1.5 h-4 font-mono text-[11px] text-faint">
        <span className="absolute left-0">0</span>
        <span
          className={`absolute text-danger ${narrow ? '-translate-x-full pr-1' : '-translate-x-1/2'}`}
          style={{ left: pct(PROMPT) }}
        >
          112K
        </span>
        <span className="absolute right-0">128K</span>
      </div>

      {/* token 条 */}
      <div className="relative h-14 rounded-lg border border-line-strong bg-canvas">
        <div
          aria-hidden
          className="absolute inset-y-0 right-0 rounded-r-lg"
          style={{
            left: pct(PROMPT),
            background:
              'repeating-linear-gradient(135deg, rgb(var(--c-ink) / 0.08) 0 4px, transparent 4px 8px)',
          }}
        />
        <div className="absolute inset-0 flex overflow-hidden rounded-lg p-1">
          <AnimatePresence initial={false} mode="popLayout">
            {placed.map(({ b, end }) => {
              const over = step === 1 && end > PROMPT;
              const kept = keptIds.has(b.id);
              return (
                <motion.div
                  key={b.id}
                  layout
                  initial={{ opacity: 0, scale: 0.6 }}
                  animate={{ opacity: 1, scale: 1 }}
                  exit={{ opacity: 0, scale: 0.4 }}
                  transition={{ type: 'spring', stiffness: 260, damping: 30 }}
                  className="relative mr-[2px] grid shrink-0 place-items-center overflow-hidden rounded-md"
                  style={{
                    width: `calc(${(b.k / WINDOW) * 100}% - 2px)`,
                    background: blockBg(b, over, kept),
                    boxShadow:
                      kept || b.kind === 'summary'
                        ? 'inset 0 0 0 1.5px var(--color-accent)'
                        : undefined,
                  }}
                >
                  {showLabel(b.k) && (
                    <motion.span
                      layout="position"
                      className={`truncate px-0.5 font-mono text-[11px] ${
                        b.kind === 'system' ? 'text-canvas' : over ? 'text-danger' : 'text-fg'
                      }`}
                    >
                      {narrow && b.kind === 'system' ? 'sys' : tr(b.label)}
                    </motion.span>
                  )}
                </motion.div>
              );
            })}
          </AnimatePresence>
        </div>
        {/* 红线 */}
        <div
          aria-hidden
          className="absolute -inset-y-1.5 border-l-2 border-dashed border-danger"
          style={{ left: pct(PROMPT) }}
        />
      </div>

      {/* 条下的说明 */}
      <div className="relative mt-2 h-6 text-[11.5px]">
        <Note show={step === 1} className="right-0 text-danger">
          {tr({ zh: `已用 ${acc}K > 预算 112K`, en: `${acc}K used > 112K budget` })}
        </Note>
        <Note show={step === 2} className="left-0 text-agent">
          {tr({ zh: 'T1–T6 → 一段摘要（≤ 3000 字）', en: 'T1–T6 → one summary (≤ 3000 chars)' })}
        </Note>
        <Note show={step === 3} className="left-0 text-agent">
          {tr({
            zh: '保留 T7、T8：19K ≤ 历史预算 88K 的 50%',
            en: 'Keep T7, T8: 19K ≤ 50% of the 88K history budget',
          })}
        </Note>
        <Note show={step === 5} className="left-0 text-muted">
          {tr({ zh: '没有摘要：只带放得下的 T3–T8', en: 'No summary: only T3–T8, which fit' })}
        </Note>
      </div>

      {/* 轮内：工具输出 */}
      <ToolRow active={step === 4} narrow={narrow} />

      <div className="mt-3 flex flex-wrap gap-x-4 gap-y-1.5 text-[11.5px] text-muted">
        <Legend bg={blockBg(SYS, false, false)} label={tr({ zh: 'system', en: 'system' })} />
        <Legend
          bg={blockBg(T[0]!, false, false)}
          label={tr({ zh: '历史 turn', en: 'past turn' })}
        />
        <Legend bg={blockBg(SUM, false, false)} label={tr({ zh: '摘要', en: 'summary' })} />
        <Legend bg={blockBg(WAKE, false, false)} label={tr({ zh: '本轮唤醒', en: 'this wake' })} />
        <Legend
          bg="repeating-linear-gradient(135deg, rgb(var(--c-ink) / 0.14) 0 3px, transparent 3px 6px)"
          label={tr({ zh: '预留输出 16K', en: 'output reserve 16K' })}
        />
      </div>
    </div>
  );
}

function Note({
  show,
  className,
  children,
}: {
  show: boolean;
  className: string;
  children: React.ReactNode;
}) {
  return (
    <span
      className={`absolute top-0 whitespace-nowrap transition-[opacity,transform] duration-500 ${className}`}
      style={{ opacity: show ? 1 : 0, transform: show ? 'none' : 'translateY(-3px)' }}
      aria-hidden={!show}
    >
      {children}
    </span>
  );
}

function Legend({ bg, label }: { bg: string; label: string }) {
  return (
    <span className="inline-flex items-center gap-1.5">
      <span
        aria-hidden
        className="size-2.5 rounded-[3px] border border-line-strong"
        style={{ background: bg }}
      />
      {label}
    </span>
  );
}

const TOOL_CHARS = [9812, 12000, 6420, 11288, 3204, 870, 5120, 2316];

function ToolRow({ active, narrow }: { active: boolean; narrow: boolean }) {
  const tr = useBi();
  return (
    <div
      className="mt-2 rounded-xl border border-line bg-canvas p-3 transition-opacity duration-500"
      style={{ opacity: active ? 1 : 0.45 }}
    >
      <div className="mb-2 flex flex-wrap items-baseline justify-between gap-x-3 text-[12px]">
        <span className="font-medium">
          {tr({ zh: '轮内的工具往返（T8）', en: 'Tool round-trips inside T8' })}
        </span>
        <span className="text-[11px] text-faint">
          {tr({ zh: '每条结果最多 12000 字', en: 'each result ≤ 12,000 chars' })}
        </span>
      </div>
      <div className={`grid gap-1.5 ${narrow ? 'grid-cols-2' : 'grid-cols-4'}`}>
        {TOOL_CHARS.map((n, i) => {
          const old = i < 4;
          const omitted = old && active;
          return (
            <div
              key={i}
              className={`flex h-9 items-center gap-1.5 rounded-lg border px-2 text-[11px] transition-colors duration-500 ${
                omitted
                  ? 'border-dashed border-line-strong text-faint'
                  : !old && active
                    ? 'border-accent text-fg'
                    : 'border-line text-muted'
              }`}
            >
              <span className="font-mono text-faint">#{i + 1}</span>
              <span className="truncate">
                {omitted
                  ? narrow
                    ? tr({ zh: '[已省略…]', en: '[omitted…]' })
                    : tr({ zh: `[已省略较早的工具输出 ${n} 字…]`, en: `[omitted ${n} chars…]` })
                  : narrow
                    ? tr({ zh: `${n.toLocaleString()} 字`, en: `${n.toLocaleString()} chars` })
                    : tr({
                        zh: `工具输出 · ${n.toLocaleString()} 字`,
                        en: `output · ${n.toLocaleString()} chars`,
                      })}
              </span>
            </div>
          );
        })}
      </div>
      <div
        className="mt-2 text-[11px] text-agent transition-opacity duration-500"
        style={{ opacity: active ? 1 : 0 }}
      >
        {tr({
          zh: '↑ 最近 4 条原样保留，前缀缓存在被换掉的位置之后才失效',
          en: '↑ the latest 4 stay; the prefix cache only breaks after the first replaced one',
        })}
      </div>
    </div>
  );
}
