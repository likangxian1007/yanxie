import { useCallback, useEffect, useState, type RefObject } from 'react';
import { useLang } from '../i18n';
import type { Accent, Bi } from './types';

/** 取当前语言的文字 */
export function useBi() {
  const { lang } = useLang();
  return useCallback((b: Bi) => b[lang], [lang]);
}

const REDUCE = '(prefers-reduced-motion: reduce)';

export function useReducedMotion(): boolean {
  const [reduced, setReduced] = useState(() => {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return false;
    return window.matchMedia(REDUCE).matches;
  });
  useEffect(() => {
    if (typeof window.matchMedia !== 'function') return;
    const mq = window.matchMedia(REDUCE);
    const on = () => setReduced(mq.matches);
    mq.addEventListener?.('change', on);
    return () => mq.removeEventListener?.('change', on);
  }, []);
  return reduced;
}

/** 元素是否在视口里（threshold 0.35）；没有 IntersectionObserver 时当作在视口里 */
export function useInView(ref: RefObject<Element | null>, threshold = 0.35): boolean {
  const [inView, setInView] = useState(() => typeof IntersectionObserver === 'undefined');
  useEffect(() => {
    const el = ref.current;
    if (!el || typeof IntersectionObserver === 'undefined') return;
    const io = new IntersectionObserver(
      (entries) => {
        for (const e of entries) setInView(e.isIntersecting && e.intersectionRatio >= threshold);
      },
      { threshold: [0, threshold, 1] },
    );
    io.observe(el);
    return () => io.disconnect();
  }, [ref, threshold]);
  return inView;
}

/** 容器宽度（ResizeObserver）；量不到时返回 fallback */
export function useWidth(ref: RefObject<Element | null>, fallback = 640): number {
  const [width, setWidth] = useState(fallback);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const read = () => {
      const w = el.getBoundingClientRect().width;
      if (w > 0) setWidth(Math.round(w));
    };
    read();
    if (typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(read);
    ro.observe(el);
    return () => ro.disconnect();
  }, [ref]);
  return width;
}

export const DEFAULT_STEP_MS = 2900;
/** 最后一步多停这么久再从头循环 */
export const LAST_STEP_EXTRA_MS = 1800;

export interface Stepper {
  step: number;
  playing: boolean;
  /** 正在自动前进（播放中 + 在视口里） */
  auto: boolean;
  /** 当前这一步自动停留的毫秒数 */
  dwell: number;
  go: (i: number) => void;
  next: () => void;
  prev: () => void;
  toggle: () => void;
  replay: () => void;
}

/**
 * 步骤状态机：进入视口自动播放，每步停留 durations[i]，最后一步多停一会儿后从头循环；
 * 离开视口暂停；减少动态效果时不自动播放。手动跳步会暂停自动播放。
 */
export function useStepper(
  count: number,
  durations: readonly (number | undefined)[],
  inView: boolean,
  reduced: boolean,
): Stepper {
  const [step, setStep] = useState(0);
  const [playing, setPlaying] = useState(!reduced);
  const [prevReduced, setPrevReduced] = useState(reduced);
  if (prevReduced !== reduced) {
    setPrevReduced(reduced);
    if (reduced) setPlaying(false);
  }
  // 减少动态效果时默认不播放；用户主动点「播放」仍然按步前进（没有移动动画）
  const auto = playing && inView && count > 1;
  const last = step >= count - 1;
  const dwell = (durations[step] ?? DEFAULT_STEP_MS) + (last ? LAST_STEP_EXTRA_MS : 0);

  useEffect(() => {
    if (!auto) return;
    const id = window.setTimeout(() => setStep((s) => (s + 1) % count), dwell);
    return () => window.clearTimeout(id);
  }, [auto, dwell, step, count]);

  const go = useCallback(
    (i: number) => {
      setPlaying(false);
      setStep(Math.max(0, Math.min(count - 1, i)));
    },
    [count],
  );
  const next = useCallback(() => {
    setPlaying(false);
    setStep((s) => Math.min(count - 1, s + 1));
  }, [count]);
  const prev = useCallback(() => {
    setPlaying(false);
    setStep((s) => Math.max(0, s - 1));
  }, []);
  const toggle = useCallback(() => {
    setPlaying((p) => {
      if (!p) setStep((s) => (s >= count - 1 ? 0 : s));
      return !p;
    });
  }, [count]);
  const replay = useCallback(() => {
    setStep(0);
    setPlaying(true);
  }, []);
  return { step, playing, auto, dwell, go, next, prev, toggle, replay };
}

/** 像代码的标签（路径、表名、工具名）用等宽字体 */
export function isCode(s: string): boolean {
  return /^[/<]|[_{]/u.test(s) && !/[\u4e00-\u9fff]/u.test(s);
}

/** 粗略估算文字宽度（中日韩按 1em，其余按 0.56em），用来给标签底色定宽 */
export function textWidth(s: string, size: number): number {
  let w = 0;
  for (const ch of s) {
    const c = ch.codePointAt(0) ?? 0;
    if (c >= 0x2e80) w += size;
    else if (ch === ' ') w += size * 0.3;
    else if (/[A-Z0-9_/]/u.test(ch)) w += size * 0.62;
    else w += size * 0.54;
  }
  return w;
}

/** 标签宽度：像代码的按等宽字体估算 */
export function labelWidth(s: string, size: number): number {
  return isCode(s) ? s.length * size * 0.6 : textWidth(s, size);
}

/** 按 k 依次累加，给每一项算出起止位置 */
export function stack<T extends { k: number }>(items: readonly T[]) {
  return items.reduce<{ item: T; start: number; end: number }[]>((out, item) => {
    const start = out.at(-1)?.end ?? 0;
    out.push({ item, start, end: start + item.k });
    return out;
  }, []);
}

export const ACCENT_VAR: Record<Accent, string> = {
  accent: 'var(--color-accent)',
  success: 'var(--color-success)',
  warning: 'var(--color-warning)',
  danger: 'var(--color-danger)',
  muted: 'var(--color-faint)',
};
