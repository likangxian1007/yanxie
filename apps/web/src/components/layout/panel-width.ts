import { useCallback, useEffect, useState } from 'react';
import { useLayoutStore } from './layout-store';

/**
 * 辅助面板宽度（只在 ≥1280px 的 inline 面板生效；抽屉与手机保持原样）。
 * 用户拖出来的宽度按账号存 localStorage；视口或侧栏变化时只夹紧显示值，不改存下的偏好。
 */

export const PANEL_WIDTH_DEFAULT = 400;
export const PANEL_WIDTH_MIN = 320;
/** 主栏至少留这么宽，聊天流和 Composer 才不挤 */
export const MAIN_COLUMN_MIN = 480;
/** 面板最多占视口的比例 */
export const PANEL_WIDTH_MAX_RATIO = 0.6;
/** 方向键一次调整的宽度；按住 Shift 为 4 倍 */
export const PANEL_WIDTH_STEP = 16;

const STORAGE_PREFIX = 'srh-right-panel-width';

export function panelWidthKey(userId: string | null | undefined): string {
  return userId ? `${STORAGE_PREFIX}:${userId}` : STORAGE_PREFIX;
}

export interface PanelBounds {
  min: number;
  max: number;
}

/** viewport = 窗口宽度，sidebar = 左侧栏当前宽度（收起 60 / 展开 224） */
export function panelBounds(viewport: number, sidebar: number): PanelBounds {
  const byRatio = Math.floor(viewport * PANEL_WIDTH_MAX_RATIO);
  const byMain = viewport - sidebar - MAIN_COLUMN_MIN;
  return { min: PANEL_WIDTH_MIN, max: Math.max(PANEL_WIDTH_MIN, Math.min(byRatio, byMain)) };
}

export function clampPanelWidth(width: number, bounds: PanelBounds): number {
  if (!Number.isFinite(width))
    return Math.min(Math.max(PANEL_WIDTH_DEFAULT, bounds.min), bounds.max);
  return Math.round(Math.min(Math.max(width, bounds.min), bounds.max));
}

export function readPanelWidth(userId: string | null | undefined): number | null {
  try {
    const raw = window.localStorage.getItem(panelWidthKey(userId));
    if (raw === null) return null;
    const value = Number(raw);
    return Number.isFinite(value) && value > 0 ? value : null;
  } catch {
    return null;
  }
}

export function writePanelWidth(userId: string | null | undefined, width: number | null): void {
  try {
    if (width === null) window.localStorage.removeItem(panelWidthKey(userId));
    else window.localStorage.setItem(panelWidthKey(userId), String(Math.round(width)));
  } catch {
    // 存储不可用时只在内存里生效
  }
}

function cssPx(name: string, fallback: number): number {
  if (typeof document === 'undefined') return fallback;
  const value = parseFloat(getComputedStyle(document.documentElement).getPropertyValue(name));
  return Number.isFinite(value) && value > 0 ? value : fallback;
}

function useViewportWidth(enabled: boolean): number {
  const [width, setWidth] = useState(() =>
    typeof window === 'undefined' ? 1440 : window.innerWidth,
  );
  useEffect(() => {
    if (!enabled) return;
    let frame = 0;
    const onResize = () => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => setWidth(window.innerWidth));
    };
    onResize();
    window.addEventListener('resize', onResize);
    return () => {
      cancelAnimationFrame(frame);
      window.removeEventListener('resize', onResize);
    };
  }, [enabled]);
  return width;
}

export interface PanelWidthState {
  /** 实际显示宽度（已按当前视口夹紧） */
  width: number;
  bounds: PanelBounds;
  /** 拖动结束 / 键盘调整后保存 */
  commit: (width: number) => void;
  /** 双击或 Enter：回到默认宽度并清掉保存的偏好 */
  reset: () => void;
}

export function usePanelWidth(
  userId: string | null | undefined,
  enabled: boolean,
  /** 设置页的目录替换了侧栏，按展开宽度算 */
  sidebarOverride?: number,
): PanelWidthState {
  const collapsed = useLayoutStore((s) => s.sidebarCollapsed);
  const viewport = useViewportWidth(enabled);
  const [stored, setStored] = useState<{ userId: string | null | undefined; width: number | null }>(
    () => ({ userId, width: readPanelWidth(userId) }),
  );
  // 换账号时重新读取（同一标签页里切换登录）
  let preferred = stored.width;
  if (stored.userId !== userId) {
    preferred = readPanelWidth(userId);
    setStored({ userId, width: preferred });
  }
  const sidebar =
    sidebarOverride ?? (collapsed ? cssPx('--sidebar-w-collapsed', 60) : cssPx('--sidebar-w', 224));
  const bounds = panelBounds(viewport, sidebar);
  const width = clampPanelWidth(preferred ?? PANEL_WIDTH_DEFAULT, bounds);

  const commit = useCallback(
    (next: number) => {
      const value = clampPanelWidth(next, bounds);
      writePanelWidth(userId, value);
      setStored({ userId, width: value });
    },
    // bounds 是每次渲染新建的对象，按数值比较
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [userId, bounds.min, bounds.max],
  );
  const reset = useCallback(() => {
    writePanelWidth(userId, null);
    setStored({ userId, width: null });
  }, [userId]);

  // 其他标签页改了宽度：跟着更新
  useEffect(() => {
    if (!enabled) return;
    const key = panelWidthKey(userId);
    const onStorage = (event: StorageEvent) => {
      if (event.key !== key) return;
      setStored({ userId, width: readPanelWidth(userId) });
    };
    window.addEventListener('storage', onStorage);
    return () => window.removeEventListener('storage', onStorage);
  }, [enabled, userId]);

  return { width, bounds, commit, reset };
}
