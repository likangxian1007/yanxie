import {
  PANEL_VIEW_HIDDEN_BY_DEFAULT,
  PANEL_VIEW_IDS,
  type PanelViewId,
  type PanelViewPref,
} from '@srh/shared';
import { tr } from '@/lib/i18n';

/**
 * 辅助面板的标签（对标 DSH Projects 的 Overview 视图）：线程固定在最前、总是显示，
 * 其余可以隐藏和排序。顺序存成 [{ id, shown }]，跟账号走（/auth/me/ui-prefs），本机留一份兜底。
 */
export type PanelTab = PanelViewId;

export const PANEL_VIEW_LABEL: Record<PanelTab, () => string> = {
  threads: () => tr('线程'),
  todos: () => tr('待办'),
  activity: () => tr('动态'),
  usage: () => tr('用量'),
  outputs: () => tr('产出'),
};

const shownByDefault = (id: PanelTab) => !PANEL_VIEW_HIDDEN_BY_DEFAULT.includes(id);

export const DEFAULT_PANEL_VIEWS: readonly PanelViewPref[] = PANEL_VIEW_IDS.map((id) => ({
  id,
  shown: shownByDefault(id),
}));

export function isPanelTab(value: unknown): value is PanelTab {
  return typeof value === 'string' && (PANEL_VIEW_IDS as readonly string[]).includes(value);
}

/**
 * 整理保存的顺序：去掉不认识的和重复的；后来新增的标签插在它在默认顺序里的前一个后面
 * （产出这类「默认不显示」的标签补进来时是隐藏的，要从「+」里添加）；线程永远在最前并且显示。
 */
export function normalizePanelViews(saved: unknown): PanelViewPref[] {
  const list: PanelViewPref[] = [];
  if (Array.isArray(saved)) {
    for (const raw of saved) {
      if (!raw || typeof raw !== 'object') continue;
      const { id, shown } = raw as { id?: unknown; shown?: unknown };
      if (!isPanelTab(id) || list.some((v) => v.id === id)) continue;
      list.push({ id, shown: shown !== false });
    }
  }
  PANEL_VIEW_IDS.forEach((id, i) => {
    if (list.some((v) => v.id === id)) return;
    const prev = i > 0 ? list.findIndex((v) => v.id === PANEL_VIEW_IDS[i - 1]) : -1;
    list.splice(prev + 1, 0, { id, shown: shownByDefault(id) });
  });
  const rest = list.filter((v) => v.id !== 'threads');
  return [{ id: 'threads', shown: true }, ...rest];
}

/** 显示中的标签，按顺序 */
export function visiblePanelTabs(views: readonly PanelViewPref[]): PanelTab[] {
  return views.filter((v) => v.shown).map((v) => v.id);
}

/** 切换某个标签的显示（线程不能隐藏） */
export function togglePanelView(views: readonly PanelViewPref[], id: PanelTab): PanelViewPref[] {
  if (id === 'threads') return [...views];
  return views.map((v) => (v.id === id ? { ...v, shown: !v.shown } : v));
}

/** 上下移动一格；线程固定在最前，其他标签也不能移到它前面 */
export function movePanelView(
  views: readonly PanelViewPref[],
  id: PanelTab,
  delta: -1 | 1,
): PanelViewPref[] {
  const list = [...views];
  const i = list.findIndex((v) => v.id === id);
  const j = i + delta;
  if (id === 'threads' || i < 0 || j < 1 || j >= list.length) return list;
  [list[i], list[j]] = [list[j]!, list[i]!];
  return list;
}

/** 拖到另一个标签的位置上（放在它前面；从上往下拖时放在它后面） */
export function dropPanelView(
  views: readonly PanelViewPref[],
  dragId: PanelTab,
  overId: PanelTab,
): PanelViewPref[] {
  if (dragId === overId || dragId === 'threads') return [...views];
  const from = views.findIndex((v) => v.id === dragId);
  const to = views.findIndex((v) => v.id === overId);
  if (from < 0 || to < 0) return [...views];
  const list = views.filter((v) => v.id !== dragId);
  // 去掉被拖的那项后，下标 to 正好是「往下拖放在目标后面、往上拖放在目标前面」
  list.splice(Math.max(1, to), 0, views[from]!);
  return normalizePanelViews(list);
}

/** 当前要显示的标签：想要的被隐藏了就回到线程 */
export function effectivePanelTab(preferred: PanelTab, views: readonly PanelViewPref[]): PanelTab {
  return visiblePanelTabs(views).includes(preferred) ? preferred : 'threads';
}

/** 方向键、Home、End 在显示的标签之间移动（循环） */
export function neighborPanelTab(
  tabs: readonly PanelTab[],
  current: PanelTab,
  key: string,
): PanelTab | null {
  if (!tabs.length) return null;
  if (key === 'Home') return tabs[0]!;
  if (key === 'End') return tabs[tabs.length - 1]!;
  const i = Math.max(0, tabs.indexOf(current));
  if (key === 'ArrowRight') return tabs[(i + 1) % tabs.length]!;
  if (key === 'ArrowLeft') return tabs[(i - 1 + tabs.length) % tabs.length]!;
  return null;
}

export function samePanelViews(a: readonly PanelViewPref[], b: readonly PanelViewPref[]): boolean {
  return a.length === b.length && a.every((v, i) => v.id === b[i]?.id && v.shown === b[i]?.shown);
}
