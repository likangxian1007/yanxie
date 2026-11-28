import { keepPreviousData, useQuery } from '@tanstack/react-query';
import type { ProjectUsage, UsageRange } from '@srh/shared';
import { api } from '@/lib/api';

/** 课题用量（API.md §2.24.2） */
export const usageKeys = {
  project: (projectId: string, range: UsageRange) => ['usage', projectId, range] as const,
};

/** 浏览器时区相对 UTC 的分钟数（东八区 480） */
export function localTzOffset(): number {
  return -new Date().getTimezoneOffset();
}

export function useProjectUsage(projectId: string, range: UsageRange) {
  return useQuery({
    queryKey: usageKeys.project(projectId, range),
    queryFn: ({ signal }) =>
      api.get<ProjectUsage>(
        `/projects/${encodeURIComponent(projectId)}/usage?range=${range}&tz=${localTzOffset()}`,
        { signal },
      ),
    staleTime: 30_000,
    // 切换范围时保留上一份数据，不闪骨架屏
    placeholderData: keepPreviousData,
    enabled: !!projectId,
  });
}
