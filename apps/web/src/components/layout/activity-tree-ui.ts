import { create } from 'zustand';

/** 一次多显示的分支数（“显示更早的动态”） */
export const GROUP_PAGE = 15;

// ---------------------------------------------------------------- 展开状态

interface TreeUiState {
  /** `${pid}|${groupId}` / `${pid}|${runId}` → 展开 */
  open: Record<string, true>;
  /** 每个项目显示的分支数 */
  shown: Record<string, number>;
  /** 分支 / 合并行“显示其余”后的上限 */
  more: Record<string, true>;
  toggle: (key: string) => void;
  setOpen: (key: string, open: boolean) => void;
  showMore: (pid: string) => void;
  expandAll: (key: string) => void;
}

/** 面板开合、标签切换时保留展开状态（会话内，不落盘） */
export const useActivityTreeUi = create<TreeUiState>()((set) => ({
  open: {},
  shown: {},
  more: {},
  toggle: (key) =>
    set((s) => {
      const open = { ...s.open };
      if (open[key]) delete open[key];
      else open[key] = true;
      return { open };
    }),
  setOpen: (key, value) =>
    set((s) => {
      if (Boolean(s.open[key]) === value) return s;
      const open = { ...s.open };
      if (value) open[key] = true;
      else delete open[key];
      return { open };
    }),
  showMore: (pid) =>
    set((s) => ({ shown: { ...s.shown, [pid]: (s.shown[pid] ?? GROUP_PAGE) + GROUP_PAGE } })),
  expandAll: (key) => set((s) => ({ more: { ...s.more, [key]: true } })),
}));
