import { useMemo } from 'react';
import {
  useInfiniteQuery,
  useMutation,
  useQueryClient,
  type InfiniteData,
} from '@tanstack/react-query';
import type { AgentSession, AgentStep, AgentStopResult, Page, Thread } from '@srh/shared';
import { api } from '@/lib/api';
import { removeThread, upsertThread } from '@/lib/apply-event';
import { qk } from '@/lib/query-keys';
import { flattenSteps } from './thread-utils';

// ---------------------------------------------------------------- 线程

export type ThreadPatch = {
  title?: string;
  label?: string | null;
  resolved?: boolean;
  /** 计划（状态清单原文）：成员在计划卡上直接改 */
  statusText?: string;
};

/** PATCH 线程：先乐观改详情缓存，成功后按事件同样的方式写进列表缓存。 */
export function useUpdateThread(pid: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ id, patch }: { id: string; patch: ThreadPatch }) =>
      api.patch<Thread>(`/projects/${pid}/threads/${id}`, patch),
    onMutate: async ({ id, patch }) => {
      const key = qk.thread(pid, id);
      await qc.cancelQueries({ queryKey: key });
      const prev = qc.getQueryData<Thread>(key);
      if (prev) qc.setQueryData<Thread>(key, { ...prev, ...patch });
      return { prev };
    },
    onSuccess: (t) => upsertThread(qc, pid, t),
    onError: (_e, { id }, ctx) => {
      if (ctx?.prev) qc.setQueryData(qk.thread(pid, id), ctx.prev);
    },
  });
}

/** 对一个项目线程禁言 / 解除禁言协调者（与 /mute、/unmute 同一个动作）。 */
export function useCoordinatorMute(pid: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ id, muted }: { id: string; muted: boolean }) =>
      api.patch<Thread>(`/projects/${pid}/threads/${id}/coordinator-mute`, { muted }),
    onSuccess: (t) => upsertThread(qc, pid, t),
  });
}

/** 删除自己的个人会话（项目线程不能删，只能归档）。 */
export function useDeleteThread(pid: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => api.delete<void>(`/projects/${pid}/threads/${id}`),
    onSuccess: (_r, id) => removeThread(qc, pid, id),
  });
}

/** 中止 agent 当前这一轮。 */
export function useStopAgent(pid: string) {
  const qc = useQueryClient();
  return useMutation({
    // 服务端也会取消排队中、还没开始的一轮（stopped 说明停掉了什么）
    mutationFn: (sid: string) => api.post<AgentStopResult>(`/projects/${pid}/agents/${sid}/stop`),
    onSuccess: (a) => {
      if (!a?.id) return;
      qc.setQueryData<AgentSession[]>(qk.agents(pid), (list) =>
        list?.map((x) => (x.id === a.id ? a : x)),
      );
    },
  });
}

// ---------------------------------------------------------------- agent 思路

export type StepPages = InfiniteData<Page<AgentStep>, string | null>;

/**
 * agent 的步骤：按 order=desc 分页（每页新→旧），和 apply-event 把新步骤插到第一页最前一致；
 * 返回的 steps 已经转成旧→新。
 */
export function useAgentSteps(pid: string, sid: string | null | undefined) {
  const query = useInfiniteQuery({
    queryKey: qk.agentSteps(pid, sid ?? ''),
    queryFn: ({ pageParam, signal }) =>
      api.get<Page<AgentStep>>(`/projects/${pid}/agents/${sid}/steps`, {
        signal,
        query: { order: 'desc', limit: 50, cursor: pageParam ?? undefined },
      }),
    initialPageParam: null as string | null,
    getNextPageParam: (last) => last.nextCursor,
    enabled: Boolean(pid && sid),
    staleTime: 30_000,
  });
  const steps = useMemo(() => flattenSteps(query.data?.pages), [query.data]);
  return { ...query, steps };
}
