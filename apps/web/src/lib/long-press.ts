import { useEffect, useRef, type PointerEvent } from 'react';

/** 长按判定时长：比系统的选字 / 菜单（约 500ms）略早，手指还没抬就能看到操作。 */
export const LONG_PRESS_MS = 450;
/** 手指移动超过这个距离（px）算滑动 / 滚动，不算长按 */
const SLOP = 8;

export interface LongPressHandlers<T extends Element> {
  onPointerDown: (e: PointerEvent<T>) => void;
  onPointerMove: (e: PointerEvent<T>) => void;
  onPointerUp: () => void;
  onPointerCancel: () => void;
}

/**
 * 触屏长按（只认 pointerType === 'touch'，鼠标 / 触控笔不触发）。
 * 不拦默认行为：长按选字照常进行（「引用选段问 AI」要用到选区）；开始滚动时浏览器会发 pointercancel，自动作废。
 * `ignore` 返回 true 的目标（例如操作条自己）不触发。
 */
export function useLongPress<T extends Element>(
  onLongPress: () => void,
  ignore?: (target: EventTarget | null) => boolean,
): LongPressHandlers<T> {
  const timer = useRef<number | null>(null);
  const origin = useRef<{ x: number; y: number } | null>(null);
  const callback = useRef(onLongPress);
  const skip = useRef(ignore);
  useEffect(() => {
    callback.current = onLongPress;
    skip.current = ignore;
  });

  const clear = () => {
    if (timer.current !== null) window.clearTimeout(timer.current);
    timer.current = null;
    origin.current = null;
  };
  useEffect(() => clear, []);

  return {
    onPointerDown: (e) => {
      clear();
      if (e.pointerType !== 'touch' || !e.isPrimary || skip.current?.(e.target)) return;
      origin.current = { x: e.clientX, y: e.clientY };
      timer.current = window.setTimeout(() => {
        timer.current = null;
        origin.current = null;
        callback.current();
      }, LONG_PRESS_MS);
    },
    onPointerMove: (e) => {
      const start = origin.current;
      if (!start) return;
      if (Math.hypot(e.clientX - start.x, e.clientY - start.y) > SLOP) clear();
    },
    onPointerUp: clear,
    onPointerCancel: clear,
  };
}
