import { ChevronLeft, ChevronRight, Pause, Play, RotateCcw } from 'lucide-react';
import { motion } from 'motion/react';
import { useRef, type CSSProperties, type KeyboardEvent, type ReactNode } from 'react';
import { useLang } from '../i18n';
import { useInView, useReducedMotion, useStepper, useWidth } from './hooks';
import type { Bi } from './types';

/** 宽度小于这个值时示意图改用纵向（转置）布局 */
export const NARROW_BELOW = 520;

/** 说明文字：旧的一句先快速淡出，新的一句稍后淡入，不会叠在一起 */
const CAPTION_IN: CSSProperties = {
  opacity: 1,
  transform: 'none',
  visibility: 'visible',
  transition: 'opacity .4s ease .14s, transform .5s cubic-bezier(.16,1,.3,1) .14s, visibility 0s',
};
const CAPTION_OUT: CSSProperties = {
  opacity: 0,
  transform: 'translateY(4px)',
  visibility: 'hidden',
  transition: 'opacity .14s ease, transform .14s ease, visibility 0s linear .14s',
};

export interface FrameState {
  step: number;
  /** 示意图区域的实际宽度（px） */
  width: number;
  narrow: boolean;
  reduced: boolean;
  /** 在视口里（离开视口时可暂停循环动画） */
  inView: boolean;
}

export interface FrameProps {
  title: Bi;
  steps: { caption: Bi; ms?: number }[];
  children: (s: FrameState) => ReactNode;
}

function IconButton({
  label,
  onClick,
  children,
  disabled,
}: {
  label: string;
  onClick: () => void;
  children: ReactNode;
  disabled?: boolean;
}) {
  return (
    <button
      type="button"
      aria-label={label}
      title={label}
      onClick={onClick}
      disabled={disabled}
      className="grid size-8 shrink-0 place-items-center rounded-lg text-muted transition-colors hover:bg-raised hover:text-fg disabled:pointer-events-none disabled:opacity-35"
    >
      {children}
    </button>
  );
}

/**
 * 示意图外框：标题行（小标题 + 步骤计数）、图、说明 + 控制条。
 * 图本身用 children(state) 按当前步骤渲染。
 */
export function DiagramFrame({ title, steps, children }: FrameProps) {
  const { lang, t } = useLang();
  const root = useRef<HTMLElement>(null);
  const body = useRef<HTMLDivElement>(null);
  const reduced = useReducedMotion();
  const inView = useInView(root);
  const width = useWidth(body);
  const n = steps.length;
  const s = useStepper(
    n,
    steps.map((x) => x.ms),
    inView,
    reduced,
  );
  const narrow = width < NARROW_BELOW;

  const onKey = (e: KeyboardEvent) => {
    if (e.key === 'ArrowRight') {
      e.preventDefault();
      s.next();
    } else if (e.key === 'ArrowLeft') {
      e.preventDefault();
      s.prev();
    }
  };

  return (
    <figure
      ref={root}
      role="group"
      aria-roledescription={lang === 'zh' ? '示意图' : 'diagram'}
      aria-label={title[lang]}
      onKeyDown={onKey}
      className="not-prose my-8 overflow-hidden rounded-2xl border border-line bg-surface text-fg"
      style={{ lineHeight: 1.5 }}
    >
      <div className="flex items-center justify-between gap-3 border-b border-line px-4 py-2.5">
        <figcaption className="flex min-w-0 items-center gap-2 text-[13px] font-medium">
          <span aria-hidden className="size-1.5 shrink-0 rounded-full bg-accent" />
          <span className="truncate">{title[lang]}</span>
        </figcaption>
        <span className="shrink-0 font-mono text-[11.5px] tabular-nums text-faint">
          {String(s.step + 1).padStart(2, '0')} / {String(n).padStart(2, '0')}
        </span>
      </div>

      <div ref={body} className="relative">
        {children({ step: s.step, width, narrow, reduced, inView })}
      </div>

      <div className="border-t border-line px-4 pb-2.5 pt-3">
        {/* 所有说明叠在同一格里：高度取最长的一句，切换时不跳动 */}
        <div className="grid">
          {steps.map((st, i) => (
            <div
              key={i}
              aria-hidden={i !== s.step}
              aria-live={i === s.step ? 'polite' : undefined}
              className="text-[14px] leading-[1.7] text-fg [grid-area:1/1]"
              style={i === s.step ? CAPTION_IN : CAPTION_OUT}
            >
              <span className="mr-2 font-mono text-[12px] text-agent">{i + 1}.</span>
              {st.caption[lang]}
            </div>
          ))}
        </div>

        <div className="mt-2.5 flex items-center gap-1">
          <IconButton label={t.diagram.prev} onClick={s.prev} disabled={s.step === 0}>
            <ChevronLeft className="size-4" />
          </IconButton>
          <IconButton label={s.playing ? t.diagram.pause : t.diagram.play} onClick={s.toggle}>
            {s.playing ? <Pause className="size-3.5" /> : <Play className="size-3.5" />}
          </IconButton>
          <IconButton label={t.diagram.next} onClick={s.next} disabled={s.step === n - 1}>
            <ChevronRight className="size-4" />
          </IconButton>

          <div className="mx-1 flex min-w-0 flex-1 items-center gap-1">
            {steps.map((_, i) => (
              <button
                key={i}
                type="button"
                aria-label={t.diagram.step(i + 1, n)}
                aria-current={i === s.step ? 'step' : undefined}
                onClick={() => s.go(i)}
                className="group relative flex h-8 min-w-0 flex-1 items-center"
              >
                <span
                  className={`relative block h-[3px] w-full overflow-hidden rounded-full transition-colors ${
                    i < s.step ? 'bg-agent/60' : 'bg-line-strong group-hover:bg-faint'
                  }`}
                >
                  {i === s.step &&
                    (s.auto ? (
                      <motion.span
                        key={`${s.step}-${s.dwell}`}
                        className="absolute inset-0 origin-left rounded-full bg-accent"
                        initial={{ scaleX: 0 }}
                        animate={{ scaleX: 1 }}
                        transition={{ duration: s.dwell / 1000, ease: 'linear' }}
                      />
                    ) : (
                      <span className="absolute inset-0 rounded-full bg-accent" />
                    ))}
                </span>
              </button>
            ))}
          </div>

          <IconButton label={t.diagram.replay} onClick={s.replay}>
            <RotateCcw className="size-3.5" />
          </IconButton>
        </div>
      </div>
    </figure>
  );
}
