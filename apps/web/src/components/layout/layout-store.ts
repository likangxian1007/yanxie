import { create } from 'zustand';
import type { PanelTab } from './panel-views';
import { addOpenedKey, removeOpenedKey } from './panel-tabs';

/**
 * 外壳布局状态：侧栏收起（持久化 localStorage['srh-sidebar']）、移动端抽屉、右侧面板。
 */

export const SIDEBAR_STORAGE_KEY = 'srh-sidebar';

function readCollapsed(): boolean {
  try {
    return window.localStorage.getItem(SIDEBAR_STORAGE_KEY) === 'collapsed';
  } catch {
    return false;
  }
}

function writeCollapsed(collapsed: boolean): void {
  try {
    window.localStorage.setItem(SIDEBAR_STORAGE_KEY, collapsed ? 'collapsed' : 'expanded');
  } catch {
    // 忽略
  }
}

const OPENED_TABS_KEY = 'srh.panelOpenedTabs';

function readOpenedTabs(): Record<string, string[]> {
  try {
    const raw = window.sessionStorage.getItem(OPENED_TABS_KEY);
    const parsed: unknown = raw ? JSON.parse(raw) : null;
    if (!parsed || typeof parsed !== 'object') return {};
    const out: Record<string, string[]> = {};
    for (const [pid, list] of Object.entries(parsed as Record<string, unknown>)) {
      if (Array.isArray(list)) out[pid] = list.filter((k): k is string => typeof k === 'string');
    }
    return out;
  } catch {
    return {};
  }
}

function writeOpenedTabs(value: Record<string, string[]>): void {
  try {
    window.sessionStorage.setItem(OPENED_TABS_KEY, JSON.stringify(value));
  } catch {
    // 忽略
  }
}

/** 专业工作区拥有自己的面板；全局面板在这些路由上始终互斥。 */
export function isProfessionalWorkspace(pathname: string): boolean {
  return /\/p\/[^/]+\/(?:docs|library|notebooks|proposals|reports|research)\/[^/]+/.test(pathname);
}

interface LayoutState {
  sidebarCollapsed: boolean;
  mobileNavOpen: boolean;
  rightPanelOpen: boolean;
  paletteOpen: boolean;
  /** 辅助面板想看的标签（被隐藏时显示线程） */
  panelTab: PanelTab;
  setPanelTab: (tab: PanelTab) => void;
  /** 辅助面板里打开的标签（团队讨论、预览），按课题分开；见 panel-tabs.ts */
  openedTabs: Record<string, string[]>;
  openPanelTab: (projectId: string, key: string) => void;
  closePanelTab: (projectId: string, key: string) => void;
  setPaletteOpen: (open: boolean) => void;
  toggleSidebar: () => void;
  setMobileNavOpen: (open: boolean) => void;
  toggleRightPanel: () => void;
  setRightPanelOpen: (open: boolean) => void;
}

export const useLayoutStore = create<LayoutState>()((set, get) => ({
  sidebarCollapsed: typeof window === 'undefined' ? false : readCollapsed(),
  mobileNavOpen: false,
  rightPanelOpen: false,
  panelTab: 'threads',
  setPanelTab: (panelTab) => set({ panelTab }),
  openedTabs: typeof window === 'undefined' ? {} : readOpenedTabs(),
  openPanelTab: (projectId, key) => {
    const list = get().openedTabs[projectId] ?? [];
    if (list.includes(key)) return;
    const openedTabs = { ...get().openedTabs, [projectId]: addOpenedKey(list, key) };
    writeOpenedTabs(openedTabs);
    set({ openedTabs });
  },
  closePanelTab: (projectId, key) => {
    const list = get().openedTabs[projectId] ?? [];
    if (!list.includes(key)) return;
    const openedTabs = { ...get().openedTabs, [projectId]: removeOpenedKey(list, key) };
    writeOpenedTabs(openedTabs);
    set({ openedTabs });
  },
  paletteOpen: false,
  setPaletteOpen: (paletteOpen) => set({ paletteOpen }),
  toggleSidebar: () => {
    const next = !get().sidebarCollapsed;
    writeCollapsed(next);
    set({ sidebarCollapsed: next });
  },
  setMobileNavOpen: (mobileNavOpen) => set({ mobileNavOpen }),
  toggleRightPanel: () => set({ rightPanelOpen: !get().rightPanelOpen }),
  setRightPanelOpen: (rightPanelOpen) => set({ rightPanelOpen }),
}));
