import { useCallback, useMemo } from 'react';
import { useInfiniteQuery, useQueryClient } from '@tanstack/react-query';
import type { AnyProjectEvent } from '@srh/shared';
import { ApiRequestError, resolveApiUrl } from '@/lib/api';
import { ACTIVITY_EVENT_TYPES } from '@/lib/activity';
import { activityEntryOf } from '@/lib/apply-event';
import { useThreads } from '@/lib/project';
import { useActivity, type ActivityEntry } from '@/lib/realtime-store';
import { mergeActivity } from './activity-tree';
import { tr } from '@/lib/i18n';

/** 每次向服务端补拉的原始事件数（只含会进面板的类型） */
export const ACTIVITY_PAGE_SIZE = 120;
/** 第一页的上界：比任何 seq 都大，表示“从最新开始” */
const NEWEST = 2_147_483_647;

interface HistoryPage {
  events: AnyProjectEvent[];
  /** 下一页的 beforeSeq；0 = 已到最早 */
  prev: number;
}

export async function fetchActivityPage(
  projectId: string,
  beforeSeq: number,
  signal?: AbortSignal,
): Promise<HistoryPage> {
  const url = resolveApiUrl(`/projects/${projectId}/events`, {
    beforeSeq,
    limit: ACTIVITY_PAGE_SIZE,
    types: ACTIVITY_EVENT_TYPES.join(','),
  });
  const res = await fetch(url, {
    credentials: 'include',
    headers: { Accept: 'application/json' },
    ...(signal ? { signal } : {}),
  });
  if (!res.ok) {
    throw new ApiRequestError({
      status: res.status,
      code: 'activity_failed',
      message: tr('动态加载失败，请稍后重试。'),
    });
  }
  const events = (await res.json()) as AnyProjectEvent[];
  const header = Number(res.headers.get('X-Prev-Event-Seq'));
  // 老服务端不认 beforeSeq：没有这个响应头，就当只有一页
  const prev = Number.isFinite(header) && res.headers.has('X-Prev-Event-Seq') ? header : 0;
  return { events: Array.isArray(events) ? events : [], prev };
}

export interface ActivityFeed {
  entries: ActivityEntry[];
  /** 首屏历史还在加载 */
  loading: boolean;
  error: boolean;
  hasMore: boolean;
  loadingMore: boolean;
  loadMore: () => void;
  retry: () => void;
}

/**
 * 动态面板的数据：本次会话实时收到的动态 + 服务端历史（按需向前翻页），按 seq 去重。
 * 历史事件在渲染时才描述，这样线程列表加载后标题、个人线程过滤都能跟上。
 */
export function useActivityFeed(projectId: string): ActivityFeed {
  const qc = useQueryClient();
  const live = useActivity(projectId);
  // 线程列表到了以后重新描述历史（标题、个人线程）
  const threads = useThreads(projectId, { kind: 'project' });
  const history = useInfiniteQuery({
    queryKey: ['p', projectId, 'activity-history'] as const,
    queryFn: ({ pageParam, signal }) => fetchActivityPage(projectId, pageParam, signal),
    initialPageParam: NEWEST,
    getNextPageParam: (last) => (last.prev > 0 ? last.prev : undefined),
    staleTime: Infinity,
    gcTime: 10 * 60_000,
    refetchOnWindowFocus: false,
    retry: 1,
  });

  const pages = history.data?.pages;
  const threadList = threads.data;
  const entries = useMemo(() => {
    const known = new Map((threadList ?? []).map((t) => [t.id, t]));
    const past: ActivityEntry[] = [];
    for (const page of pages ?? []) {
      for (const event of page.events) {
        const entry = activityEntryOf(qc, event, known);
        if (entry) past.push(entry);
      }
    }
    return mergeActivity(live, past);
  }, [qc, live, pages, threadList]);

  const { hasNextPage, isFetchingNextPage, fetchNextPage, refetch } = history;
  const loadMore = useCallback(() => {
    if (hasNextPage && !isFetchingNextPage) void fetchNextPage();
  }, [hasNextPage, isFetchingNextPage, fetchNextPage]);
  const retry = useCallback(() => void refetch(), [refetch]);

  return {
    entries,
    loading: history.isPending,
    error: history.isError,
    hasMore: history.hasNextPage,
    loadingMore: history.isFetchingNextPage,
    loadMore,
    retry,
  };
}
