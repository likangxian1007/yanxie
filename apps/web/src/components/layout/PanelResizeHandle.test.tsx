import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { PanelResizeHandle } from './PanelResizeHandle';

const BOUNDS = { min: 320, max: 736 };

function setup(width = 400) {
  const onPreview = vi.fn();
  const onCommit = vi.fn();
  const onReset = vi.fn();
  render(
    <PanelResizeHandle
      width={width}
      bounds={BOUNDS}
      onPreview={onPreview}
      onCommit={onCommit}
      onReset={onReset}
    />,
  );
  const handle = screen.getByRole('separator', { name: '调整辅助面板宽度' });
  return { handle, onPreview, onCommit, onReset };
}

describe('辅助面板拖动条', () => {
  it('是可聚焦的竖向分隔条，读屏能听到当前宽度与范围', () => {
    const { handle } = setup();
    expect(handle).toHaveAttribute('aria-orientation', 'vertical');
    expect(handle).toHaveAttribute('aria-valuenow', '400');
    expect(handle).toHaveAttribute('aria-valuemin', '320');
    expect(handle).toHaveAttribute('aria-valuemax', '736');
    expect(handle).toHaveAttribute('tabindex', '0');
  });

  it('方向键调整（←变宽、→变窄，Shift 加大步长），Home/End 到边界，Enter 恢复默认', () => {
    const { handle, onCommit, onReset } = setup();
    fireEvent.keyDown(handle, { key: 'ArrowLeft' });
    expect(onCommit).toHaveBeenLastCalledWith(416);
    fireEvent.keyDown(handle, { key: 'ArrowRight', shiftKey: true });
    expect(onCommit).toHaveBeenLastCalledWith(336);
    fireEvent.keyDown(handle, { key: 'Home' });
    expect(onCommit).toHaveBeenLastCalledWith(320);
    fireEvent.keyDown(handle, { key: 'End' });
    expect(onCommit).toHaveBeenLastCalledWith(736);
    fireEvent.keyDown(handle, { key: 'Enter' });
    expect(onReset).toHaveBeenCalledTimes(1);
  });

  it('双击恢复默认宽度', () => {
    const { handle, onReset } = setup(600);
    fireEvent.doubleClick(handle);
    expect(onReset).toHaveBeenCalledTimes(1);
  });

  it('拖动：往左拖变宽，拖动中全页禁止选字，松手后按边界保存一次', async () => {
    const { handle, onPreview, onCommit } = setup();
    fireEvent.pointerDown(handle, { button: 0, clientX: 1000, pointerId: 1 });
    expect(document.documentElement).toHaveAttribute('data-panel-resizing');
    expect(handle).toHaveAttribute('data-dragging');
    fireEvent.pointerMove(handle, { clientX: 880, pointerId: 1 });
    await new Promise((r) => requestAnimationFrame(r));
    expect(onPreview).toHaveBeenLastCalledWith(520);
    // 拖过头：夹在最大值
    fireEvent.pointerMove(handle, { clientX: 0, pointerId: 1 });
    fireEvent.pointerUp(handle, { clientX: 0, pointerId: 1 });
    expect(onCommit).toHaveBeenCalledTimes(1);
    expect(onCommit).toHaveBeenLastCalledWith(736);
    expect(document.documentElement).not.toHaveAttribute('data-panel-resizing');
  });

  it('只是点一下不保存', () => {
    const { handle, onCommit } = setup();
    fireEvent.pointerDown(handle, { button: 0, clientX: 1000, pointerId: 1 });
    fireEvent.pointerUp(handle, { clientX: 1000, pointerId: 1 });
    expect(onCommit).not.toHaveBeenCalled();
  });
});
