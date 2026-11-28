import { act, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  clampPanelWidth,
  panelBounds,
  panelWidthKey,
  PANEL_WIDTH_DEFAULT,
  PANEL_WIDTH_MIN,
  readPanelWidth,
  usePanelWidth,
} from './panel-width';

// jsdom 默认 1024 宽；按 1440 桌面算
beforeEach(() => vi.stubGlobal('innerWidth', 1440));
afterEach(() => {
  window.localStorage.clear();
  vi.unstubAllGlobals();
});

describe('辅助面板宽度边界', () => {
  it('最小 320；最大取视口 60% 与「主栏至少 480」中较小的一个', () => {
    // 1440：60% = 864，1440 - 224 - 480 = 736
    expect(panelBounds(1440, 224)).toEqual({ min: PANEL_WIDTH_MIN, max: 736 });
    // 侧栏收起后主栏多出 164px，但仍不超过 60%
    expect(panelBounds(1440, 60)).toEqual({ min: 320, max: 864 });
    // 1280 展开侧栏：1280 - 224 - 480 = 576
    expect(panelBounds(1280, 224).max).toBe(576);
    // 再窄也不会比最小值小
    expect(panelBounds(900, 224).max).toBe(320);
  });

  it('夹紧到边界内并取整，非法值回到默认', () => {
    const b = { min: 320, max: 736 };
    expect(clampPanelWidth(100, b)).toBe(320);
    expect(clampPanelWidth(5000, b)).toBe(736);
    expect(clampPanelWidth(512.6, b)).toBe(513);
    expect(clampPanelWidth(Number.NaN, b)).toBe(PANEL_WIDTH_DEFAULT);
  });
});

describe('usePanelWidth', () => {
  it('按账号保存；重置清掉偏好回到默认', () => {
    const { result, rerender } = renderHook(({ user }) => usePanelWidth(user, true, 224), {
      initialProps: { user: 'usr_a' },
    });
    expect(result.current.width).toBe(PANEL_WIDTH_DEFAULT);
    act(() => result.current.commit(520));
    expect(result.current.width).toBe(520);
    expect(window.localStorage.getItem(panelWidthKey('usr_a'))).toBe('520');
    expect(readPanelWidth('usr_b')).toBeNull();

    // 换个账号：用他自己的偏好（没有就默认）
    rerender({ user: 'usr_b' });
    expect(result.current.width).toBe(PANEL_WIDTH_DEFAULT);
    rerender({ user: 'usr_a' });
    expect(result.current.width).toBe(520);

    act(() => result.current.reset());
    expect(result.current.width).toBe(PANEL_WIDTH_DEFAULT);
    expect(window.localStorage.getItem(panelWidthKey('usr_a'))).toBeNull();
  });

  it('保存的宽度超出当前视口允许范围时只夹紧显示值', () => {
    window.localStorage.setItem(panelWidthKey('usr_a'), '2000');
    const { result } = renderHook(() => usePanelWidth('usr_a', true, 224));
    expect(result.current.width).toBe(result.current.bounds.max);
    expect(window.localStorage.getItem(panelWidthKey('usr_a'))).toBe('2000');
  });
});
