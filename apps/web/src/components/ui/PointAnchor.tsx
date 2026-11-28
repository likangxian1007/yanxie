import { useLayoutEffect, useRef } from 'react';
import { cn } from '@/lib/cn';

export interface PointAnchorProps {
  /** 视口坐标（clientX / clientY）；null 时挪到屏幕外。 */
  at: { x: number; y: number } | null;
  className?: string;
}

/**
 * 右键菜单用的定位锚点：一个 position: fixed、不可交互的小元素，放在指针所在的视口坐标上，
 * 交给 Menu / Popover 当触发元素去量位置。
 *
 * fixed 只有在没有祖先充当包含块时才按视口定位。列表行的 content-visibility: auto、contain、
 * transform、filter、will-change 等都会让那个祖先变成包含块，left/top 就按祖先算，菜单整体偏到
 * 右下方。所以这里先按视口坐标摆上去，量出实际落点，再把差值补回去，不管嵌在什么里面都落在指针上。
 */
export function PointAnchor({ at, className }: PointAnchorProps) {
  const ref = useRef<HTMLSpanElement>(null);

  // 在 Popover 量锚点之前（同一次提交的 layout 阶段、面板挂上之前）就摆好
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    if (!at) {
      el.style.left = '-9999px';
      el.style.top = '-9999px';
      return;
    }
    let left = at.x;
    let top = at.y;
    // 祖先若带缩放，一次补偿不够准：最多再校一次
    for (let i = 0; i < 3; i += 1) {
      el.style.left = `${left}px`;
      el.style.top = `${top}px`;
      const r = el.getBoundingClientRect();
      const dx = at.x - r.left;
      const dy = at.y - r.top;
      if (Math.abs(dx) < 0.5 && Math.abs(dy) < 0.5) break;
      left += dx;
      top += dy;
    }
  }, [at]);

  return (
    <span
      ref={ref}
      aria-hidden
      data-context-anchor=""
      className={cn('pointer-events-none fixed size-0', className)}
      style={{ left: -9999, top: -9999 }}
    />
  );
}
