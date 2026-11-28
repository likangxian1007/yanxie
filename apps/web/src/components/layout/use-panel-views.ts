import { useCallback, useMemo } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { PanelViewPref, UiPrefs } from '@srh/shared';
import { api } from '@/lib/api';
import { normalizePanelViews } from './panel-views';

/**
 * 辅助面板标签的顺序与显隐：跟账号走（GET / PUT /auth/me/ui-prefs），本机 localStorage 留一份，
 * 服务端还没回来或请求失败时先用本机这份，不闪、不丢。
 */
export const UI_PREFS_QUERY_KEY = ['me', 'ui-prefs'] as const;
export const PANEL_VIEWS_STORAGE_KEY = 'srh.panelViews';

function readLocal(): PanelViewPref[] | null {
  try {
    const raw = window.localStorage.getItem(PANEL_VIEWS_STORAGE_KEY);
    return raw === null ? null : normalizePanelViews(JSON.parse(raw));
  } catch {
    return null;
  }
}

function writeLocal(views: PanelViewPref[]) {
  try {
    window.localStorage.setItem(PANEL_VIEWS_STORAGE_KEY, JSON.stringify(views));
  } catch {
    // 忽略（隐私模式等）
  }
}

export function usePanelViews(enabled = true): {
  views: PanelViewPref[];
  setViews: (views: PanelViewPref[]) => void;
} {
  const qc = useQueryClient();
  const { data } = useQuery<UiPrefs>({
    queryKey: UI_PREFS_QUERY_KEY,
    queryFn: ({ signal }) => api.get<UiPrefs>('/auth/me/ui-prefs', { signal }),
    staleTime: 60_000,
    enabled,
    retry: false,
  });
  const { mutate } = useMutation({
    mutationFn: (panelViews: PanelViewPref[]) =>
      api.put<UiPrefs>('/auth/me/ui-prefs', { panelViews }),
  });
  const views = useMemo(
    () =>
      normalizePanelViews(data?.panelViews ?? (typeof window === 'undefined' ? null : readLocal())),
    [data],
  );
  const setViews = useCallback(
    (next: PanelViewPref[]) => {
      const clean = normalizePanelViews(next);
      writeLocal(clean);
      qc.setQueryData<UiPrefs>(UI_PREFS_QUERY_KEY, (d) => ({ ...d, panelViews: clean }));
      mutate(clean);
    },
    [qc, mutate],
  );
  return { views, setViews };
}
