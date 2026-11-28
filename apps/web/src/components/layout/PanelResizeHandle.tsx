import { useEffect, useRef, useState, type KeyboardEvent, type PointerEvent } from 'react';
import { cn } from '@/lib/cn';
import { tr } from '@/lib/i18n';
import {
  clampPanelWidth,
  PANEL_WIDTH_DEFAULT,
  PANEL_WIDTH_STEP,
  type PanelBounds,
} from './panel-width';

export interface PanelResizeHandleProps {
  /** 当前显示宽度 */
  width: number;
  bounds: PanelBounds;
  /** 拖动中逐帧回调：直接改 DOM，避免每一帧都让整个面板重渲染 */
  onPreview: (width: number) => void;
  /** 松手 / 键盘调整后保存 */
  onCommit: (width: number) => void;
  /** 双击或 Enter 恢复默认宽度 */
  onReset: () => void;
  className?: string;
}

/**
 * 辅助面板左边缘的拖动条（role=separator）。
 * 鼠标、触屏、笔都走 pointer events 并捕获指针；拖动时全页禁止选中文字、光标保持 col-resize。
 * 键盘：←/→ 每次 16px（Shift 64px），Home/End 到最小/最大，Enter 恢复默认。
 */
export function PanelResizeHandle({
  width,
  bounds,
  onPreview,
  onCommit,
  onReset,
  className,
}: PanelResizeHandleProps) {
  const drag = useRef<{ startX: number; startWidth: number; width: number; frame: number } | null>(
    null,
  );
  const [dragging, setDragging] = useState(false);

  // 拖动中卸载（例如面板被关掉）时恢复页面状态
  useEffect(
    () => () => {
      if (drag.current) cancelAnimationFrame(drag.current.frame);
      document.documentElement.removeAttribute('data-panel-resizing');
    },
    [],
  );

  const finish = (commit: boolean) => {
    const state = drag.current;
    if (!state) return;
    cancelAnimationFrame(state.frame);
    drag.current = null;
    setDragging(false);
    document.documentElement.removeAttribute('data-panel-resizing');
    if (commit && state.width !== state.startWidth) onCommit(state.width);
    else onPreview(state.startWidth);
  };

  const onPointerDown = (event: PointerEvent<HTMLDivElement>) => {
    if (event.button !== 0 || event.detail > 1) return;
    // 阻止默认：不开始选字、不让鼠标拖动把焦点留在拖动条上（键盘用户 Tab 进来才显示焦点样式）
    event.preventDefault();
    try {
      event.currentTarget.setPointerCapture(event.pointerId);
    } catch {
      // 测试环境 / 老浏览器没有指针捕获
    }
    drag.current = { startX: event.clientX, startWidth: width, width, frame: 0 };
    setDragging(true);
    document.documentElement.setAttribute('data-panel-resizing', '');
  };

  const onPointerMove = (event: PointerEvent<HTMLDivElement>) => {
    const state = drag.current;
    if (!state) return;
    // 面板在右侧：边界往左拖 = 变宽
    const next = clampPanelWidth(state.startWidth + (state.startX - event.clientX), bounds);
    if (next === state.width) return;
    state.width = next;
    cancelAnimationFrame(state.frame);
    state.frame = requestAnimationFrame(() => onPreview(next));
  };

  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    const step = event.shiftKey ? PANEL_WIDTH_STEP * 4 : PANEL_WIDTH_STEP;
    let next: number | null = null;
    if (event.key === 'ArrowLeft') next = width + step;
    else if (event.key === 'ArrowRight') next = width - step;
    else if (event.key === 'Home') next = bounds.min;
    else if (event.key === 'End') next = bounds.max;
    else if (event.key === 'Enter') {
      event.preventDefault();
      onReset();
      return;
    } else if (event.key === 'Escape' && drag.current) {
      event.preventDefault();
      finish(false);
      return;
    }
    if (next === null) return;
    event.preventDefault();
    onCommit(clampPanelWidth(next, bounds));
  };

  return (
    <div
      role="separator"
      aria-orientation="vertical"
      aria-label={tr('调整辅助面板宽度')}
      aria-valuemin={bounds.min}
      aria-valuemax={bounds.max}
      aria-valuenow={width}
      aria-valuetext={tr('{n} 像素', { n: width })}
      tabIndex={0}
      title={tr('拖动调整宽度，双击恢复默认（{n} 像素）', { n: PANEL_WIDTH_DEFAULT })}
      data-dragging={dragging || undefined}
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={() => finish(true)}
      onPointerCancel={() => finish(true)}
      onLostPointerCapture={() => finish(true)}
      onDoubleClick={(event) => {
        event.preventDefault();
        onReset();
      }}
      onKeyDown={onKeyDown}
      className={cn(
        // 12px 宽的命中区跨在面板左边线上，视觉只是一条线
        'group/resize absolute inset-y-0 -left-1.5 z-sticky flex w-3 cursor-col-resize touch-none justify-center outline-none select-none',
        className,
      )}
    >
      <span
        aria-hidden
        className={cn(
          'h-full w-px bg-transparent transition-colors duration-(--dur-fast) ease-(--ease-standard) motion-reduce:transition-none',
          // 悬停稍等一下再亮，鼠标只是路过边界时不闪
          'group-hover/resize:w-0.5 group-hover/resize:bg-accent/45 group-hover/resize:delay-100',
          'group-focus-visible/resize:w-0.5 group-focus-visible/resize:bg-accent',
          'group-data-dragging/resize:w-0.5 group-data-dragging/resize:bg-accent group-data-dragging/resize:delay-0',
        )}
      />
      {/* 中间的握把：悬停、聚焦、拖动时出现，提示“这里能拖” */}
      <span
        aria-hidden
        className={cn(
          'pointer-events-none absolute top-1/2 left-1/2 h-9 w-1.5 -translate-x-1/2 -translate-y-1/2 rounded-full border border-line-strong bg-elevated shadow-sm',
          'opacity-0 transition-[opacity,border-color,background-color] duration-(--dur-fast) ease-(--ease-standard) motion-reduce:transition-none',
          'group-hover/resize:border-accent/60 group-hover/resize:opacity-100 group-hover/resize:delay-100',
          'group-focus-visible/resize:border-accent group-focus-visible/resize:opacity-100',
          'group-data-dragging/resize:border-accent group-data-dragging/resize:bg-accent group-data-dragging/resize:opacity-100',
        )}
      />
    </div>
  );
}
