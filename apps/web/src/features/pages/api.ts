import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type {
  OutputItem,
  Page,
  PageSubmission,
  PageVersionContent,
  ProjectPage,
  ProjectPageDetail,
} from '@srh/shared';
import { useCallback } from 'react';
import { useSearchParams } from 'react-router';
import { api } from '@/lib/api';
import { absoluteUrl, withBase } from '@/lib/base-path';

/** 交互页面（feat/pages）的数据层：agent 发布的 HTML 页面、版本，以及课题产出库。 */
const base = (pid: string) => `/projects/${pid}/pages`;

export const pagesKey = (pid: string) => ['p', pid, 'pages'] as const;
export const pageKey = (pid: string, id: string) => ['p', pid, 'pages', id] as const;

export function usePages(pid: string) {
  return useQuery({
    queryKey: pagesKey(pid),
    enabled: Boolean(pid),
    queryFn: ({ signal }) => api.get<{ items: ProjectPage[] }>(base(pid), { signal }),
  });
}

export function usePageDetail(pid: string, pageId: string | null) {
  return useQuery({
    queryKey: pageKey(pid, pageId ?? ''),
    enabled: Boolean(pid && pageId),
    staleTime: 0,
    queryFn: ({ signal }) => api.get<ProjectPageDetail>(`${base(pid)}/${pageId}`, { signal }),
  });
}

export function usePageVersion(pid: string, pageId: string | null, version: number | null) {
  return useQuery({
    queryKey: [...pageKey(pid, pageId ?? ''), 'v', version ?? 'latest'] as const,
    enabled: Boolean(pid && pageId && version),
    // 某一版的内容不会再变
    staleTime: Infinity,
    queryFn: ({ signal }) =>
      api.get<PageVersionContent>(`${base(pid)}/${pageId}/versions/${version}`, { signal }),
  });
}

/** 新标签页里直接打开（服务器加 CSP sandbox，页面拿不到研协登录态） */
export function pageRawUrl(pid: string, pageId: string, version?: number | null) {
  return withBase(`/api/v1${base(pid)}/${pageId}/raw${version ? `?v=${version}` : ''}`);
}

/** 课题产出库：消息上挂过的所有产出（拉完所有页，每页 100） */
export function useProjectOutputs(pid: string) {
  return useQuery({
    queryKey: ['p', pid, 'outputs-library'] as const,
    enabled: Boolean(pid),
    queryFn: async ({ signal }) => {
      const all: OutputItem[] = [];
      let cursor: string | null = null;
      for (let i = 0; i < 20; i++) {
        const qs = new URLSearchParams({ limit: '100' });
        if (cursor) qs.set('cursor', cursor);
        const page: Page<OutputItem> = await api.get<Page<OutputItem>>(
          `/projects/${pid}/outputs?${qs.toString()}`,
          { signal },
        );
        all.push(...page.items);
        cursor = page.nextCursor;
        if (!cursor) break;
      }
      return all;
    },
  });
}

/** 打开的页面放在地址栏 ?page=pg_…&pv=版本，刷新、分享链接都还在；面板在 AppShell 里统一渲染 */
export function usePagePanel() {
  const [params, setParams] = useSearchParams();
  const pageId = params.get('page');
  const pv = params.get('pv');
  const version = pv && /^\d+$/u.test(pv) ? Number(pv) : null;
  const open = useCallback(
    (id: string, v?: number | null) =>
      setParams((prev) => {
        const next = new URLSearchParams(prev);
        next.set('page', id);
        if (v) next.set('pv', String(v));
        else next.delete('pv');
        return next;
      }),
    [setParams],
  );
  const close = useCallback(
    () =>
      setParams((prev) => {
        const next = new URLSearchParams(prev);
        next.delete('page');
        next.delete('pv');
        return next;
      }),
    [setParams],
  );
  return { pageId: pageId && pageId.startsWith('pg_') ? pageId : null, version, open, close };
}

/** 免登录分享链接（完整地址，可直接复制发给别人） */
export function pageShareUrl(token: string) {
  return absoluteUrl(`/api/v1/public/pages/${token}`);
}

export function pageSubmissionsCsvUrl(pid: string, pageId: string) {
  return withBase(`/api/v1${base(pid)}/${pageId}/submissions?format=csv`);
}

export function usePageShare(pid: string, pageId: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (action: 'enable' | 'reset' | 'disable') =>
      api.post<ProjectPage>(`${base(pid)}/${pageId}/share`, { action }),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: pageKey(pid, pageId) });
      void qc.invalidateQueries({ queryKey: pagesKey(pid) });
    },
  });
}

export function usePageSubmissions(pid: string, pageId: string | null, enabled: boolean) {
  return useQuery({
    queryKey: [...pageKey(pid, pageId ?? ''), 'submissions'] as const,
    enabled: !!pid && !!pageId && enabled,
    refetchInterval: enabled ? 10_000 : false,
    queryFn: ({ signal }) =>
      api.get<{ items: PageSubmission[] }>(`${base(pid)}/${pageId}/submissions`, { signal }),
  });
}

/** 成员在面板里提交（页面 window.srh.submit → postMessage → 这里） */
export function submitPageData(pid: string, pageId: string, data: unknown) {
  return api.post<{ ok: boolean; id: string }>(`${base(pid)}/${pageId}/submissions`, data);
}
