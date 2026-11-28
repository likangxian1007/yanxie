import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { Subagent } from '@srh/shared';
import { api } from '@/lib/api';
import { upsertSubagent } from '@/lib/apply-event';
import { qk } from '@/lib/query-keys';

/**
 * 主 agent 会话派出的子 agent（新→旧，最多 50）。
 * 派出、每次进度、结束都由 'agent.subagent' 事件写进同一份缓存（lib/apply-event.ts）。
 */
export function useSubagents(pid: string, sid: string | null | undefined) {
  return useQuery({
    queryKey: qk.subagents(pid, sid ?? ''),
    queryFn: async ({ signal }) => {
      const res = await api.get<Subagent[]>(`/projects/${pid}/agents/${sid}/subagents`, { signal });
      // 旧服务端没有这个接口、或代理回了别的东西时，当作没有子 agent
      return Array.isArray(res) ? res : [];
    },
    enabled: Boolean(pid && sid),
    staleTime: 30_000,
  });
}

/** 停下一个还在跑的子 agent（需要写权限）。 */
export function useStopSubagent(pid: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ sessionId, id }: { sessionId: string; id: string }) =>
      api.post<Subagent>(`/projects/${pid}/agents/${sessionId}/subagents/${id}/stop`),
    onSuccess: (s) => {
      if (s?.id) upsertSubagent(qc, s);
    },
  });
}
