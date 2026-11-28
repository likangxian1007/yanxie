import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type {
  FileObject,
  Page,
  PublicResult,
  ResearchResult,
  ResultCreateInput,
  ResultUpdateInput,
  ResultVisibility,
} from '@srh/shared';
import { api, resolveApiUrl } from '@/lib/api';
import { useProjectEvent } from '@/lib/realtime';

/**
 * 研究成果卡的数据层（API.md §2.29）。卡片版式参考 tsingyuai/scientify（MIT）。
 */
export const resultsKey = (pid: string) => ['p', pid, 'results'] as const;
export const resultKey = (pid: string, id: string) => ['p', pid, 'results', id] as const;

const base = (pid: string) => `/projects/${pid}/results`;

export function useResults(pid: string) {
  return useQuery({
    queryKey: resultsKey(pid),
    enabled: Boolean(pid),
    queryFn: async ({ signal }) => {
      // 一个课题的成果不会很多：拉完所有页（每页 100）
      const all: ResearchResult[] = [];
      let cursor: string | null = null;
      do {
        const page: Page<ResearchResult> = await api.get<Page<ResearchResult>>(base(pid), {
          query: { limit: 100, cursor: cursor ?? undefined },
          signal,
        });
        all.push(...page.items);
        cursor = page.nextCursor;
      } while (cursor && all.length < 1000);
      return all;
    },
  });
}

export function useResult(pid: string, id: string | undefined) {
  const qc = useQueryClient();
  return useQuery({
    queryKey: resultKey(pid, id ?? ''),
    enabled: Boolean(pid && id),
    queryFn: ({ signal }) => api.get<ResearchResult>(`${base(pid)}/${id}`, { signal }),
    initialData: () => qc.getQueryData<ResearchResult[]>(resultsKey(pid))?.find((r) => r.id === id),
  });
}

/** result.* 事件：列表与详情直接替换 */
export function useResultsRealtime(pid: string) {
  const qc = useQueryClient();
  useProjectEvent(pid, (event) => {
    if (event.type === 'result.created' || event.type === 'result.updated') {
      const r = event.payload;
      qc.setQueryData(resultKey(pid, r.id), r);
      qc.setQueryData<ResearchResult[]>(resultsKey(pid), (list) => {
        if (!list) return list;
        const i = list.findIndex((x) => x.id === r.id);
        if (i === -1) return [r, ...list];
        const next = list.slice();
        next[i] = r;
        return next;
      });
    } else if (event.type === 'result.deleted') {
      qc.setQueryData<ResearchResult[]>(resultsKey(pid), (list) =>
        list?.filter((x) => x.id !== event.payload.id),
      );
      qc.removeQueries({ queryKey: resultKey(pid, event.payload.id) });
    }
  });
}

function useWrite<TVars>(pid: string, fn: (vars: TVars) => Promise<ResearchResult>) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: fn,
    onSuccess: (r) => {
      qc.setQueryData(resultKey(pid, r.id), r);
      void qc.invalidateQueries({ queryKey: resultsKey(pid), exact: true });
    },
  });
}

export function useCreateResult(pid: string) {
  return useWrite(pid, (input: ResultCreateInput) => api.post<ResearchResult>(base(pid), input));
}

export function useUpdateResult(pid: string, id: string) {
  return useWrite(pid, (input: ResultUpdateInput) =>
    api.patch<ResearchResult>(`${base(pid)}/${id}`, input),
  );
}

export function useCheckResult(pid: string, id: string) {
  return useWrite(pid, (checked: boolean) =>
    api.post<ResearchResult>(`${base(pid)}/${id}/check`, { checked }),
  );
}

export function useResultVisibility(pid: string, id: string) {
  return useWrite(pid, (visibility: ResultVisibility) =>
    api.post<ResearchResult>(`${base(pid)}/${id}/visibility`, { visibility }),
  );
}

export function useFeatureResult() {
  return useMutation({
    mutationFn: ({ slug, featured }: { slug: string; featured: boolean }) =>
      api.put<PublicResult>(`/admin/results/${slug}/featured`, { featured }),
  });
}

export function useDeleteResult(pid: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => api.delete(`${base(pid)}/${id}`),
    onSuccess: (_d, id) => {
      qc.setQueryData<ResearchResult[]>(resultsKey(pid), (list) =>
        list?.filter((x) => x.id !== id),
      );
    },
  });
}

/** 发布对话框里可选的课题共享文件（个人空间的文件不出现） */
export function useProjectFiles(pid: string, enabled: boolean) {
  return useQuery({
    queryKey: ['p', pid, 'files'],
    enabled: Boolean(pid) && enabled,
    queryFn: ({ signal }) => api.get<FileObject[]>(`/projects/${pid}/files`, { signal }),
    select: (files) => files.filter((f) => f.visibility !== 'personal'),
  });
}

export function resultFileUrl(pid: string, id: string, index: number, download = false) {
  return resolveApiUrl(`${base(pid)}/${id}/files/${index}`, download ? { download: 1 } : undefined);
}

export function publicFileUrl(slug: string, index: number, download = false) {
  return resolveApiUrl(
    `/public/results/${slug}/files/${index}`,
    download ? { download: 1 } : undefined,
  );
}

export function usePublicResult(slug: string) {
  return useQuery({
    queryKey: ['public-result', slug],
    enabled: Boolean(slug),
    retry: false,
    queryFn: ({ signal }) => api.get<PublicResult>(`/public/results/${slug}`, { signal }),
  });
}
