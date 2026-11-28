import { create } from 'zustand';
import { isNavItemActive, NAV_SECTIONS, type NavSection } from './nav-items';

/**
 * 侧栏分区 / 小组的折叠状态：记住被收起的 id（localStorage['srh.sidebar.collapsed']，JSON 数组），
 * 默认全部展开。桌面侧栏和手机抽屉共用一份。
 */
export const SECTIONS_STORAGE_KEY = 'srh.sidebar.collapsed';

function read(): string[] {
  try {
    const raw: unknown = JSON.parse(window.localStorage.getItem(SECTIONS_STORAGE_KEY) ?? '[]');
    return Array.isArray(raw) ? raw.filter((x): x is string => typeof x === 'string') : [];
  } catch {
    return [];
  }
}

function write(ids: string[]): void {
  try {
    window.localStorage.setItem(SECTIONS_STORAGE_KEY, JSON.stringify(ids));
  } catch {
    // 忽略
  }
}

interface SectionsState {
  collapsed: string[];
  toggle: (id: string) => void;
  /** 展开这些 id（当前页面所在的分区和小组） */
  expand: (ids: string[]) => void;
}

export const useSidebarSections = create<SectionsState>()((set, get) => ({
  collapsed: typeof window === 'undefined' ? [] : read(),
  toggle: (id) => {
    const cur = get().collapsed;
    const next = cur.includes(id) ? cur.filter((x) => x !== id) : [...cur, id];
    write(next);
    set({ collapsed: next });
  },
  expand: (ids) => {
    const cur = get().collapsed;
    const next = cur.filter((x) => !ids.includes(x));
    if (next.length === cur.length) return;
    write(next);
    set({ collapsed: next });
  },
}));

/** 当前页面所在的分区和小组 id（用来自动展开，保证当前项看得见）。 */
export function activeSectionIds(
  pathname: string,
  projectId: string,
  sections: NavSection[] = NAV_SECTIONS,
): string[] {
  const hit = (items: NavSection['items']) =>
    (items ?? []).some((item) => isNavItemActive(pathname, projectId, item));
  for (const section of sections) {
    if (hit(section.items)) return [section.id];
    const group = section.groups?.find((g) => hit(g.items));
    if (group) return [section.id, group.id];
  }
  return [];
}
