import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api, ApiRequestError } from '@/lib/api';
import type {
  ComputeCloudStatus,
  ComputeDecisionsResponse,
  ComputeJobDetail,
  ComputeJobResponse,
  ComputeJobsResponse,
  ComputeNodeCreated,
  ComputeNodesResponse,
  ComputePolicyInput,
  ComputePolicyResponse,
  ComputePolicyView,
  ScienceJob,
  ScienceJobsResponse,
} from './types';

/** 算力页在前台时每 3 秒刷新；切到后台标签页 React Query 自动暂停轮询 */
export const COMPUTE_POLL_MS = 3000;

export const computeKeys = {
  all: ['compute'] as const,
  nodes: ['compute', 'nodes'] as const,
  decisions: ['compute', 'decisions'] as const,
  policy: ['compute', 'policy'] as const,
  jobs: ['compute', 'jobs'] as const,
  job: (id: string) => ['compute', 'jobs', id] as const,
  scienceJobs: ['compute', 'science-jobs'] as const,
  cloud: ['compute', 'cloud'] as const,
};

/** 功能没开时所有 /compute 接口都 404 */
export function isComputeDisabled(error: unknown): boolean {
  return error instanceof ApiRequestError && error.status === 404;
}

export function useComputeNodes() {
  return useQuery({
    queryKey: computeKeys.nodes,
    queryFn: ({ signal }) => api.get<ComputeNodesResponse>('/compute/nodes', { signal }),
    refetchInterval: (q) => (isComputeDisabled(q.state.error) ? false : COMPUTE_POLL_MS),
    staleTime: 0,
  });
}

export function useComputeDecisions(enabled: boolean) {
  return useQuery({
    queryKey: computeKeys.decisions,
    queryFn: ({ signal }) =>
      api.get<ComputeDecisionsResponse>('/compute/decisions', { signal, query: { limit: 50 } }),
    select: (r) => r.decisions,
    enabled,
    refetchInterval: COMPUTE_POLL_MS,
    staleTime: 0,
  });
}

export function useComputePolicy(enabled: boolean) {
  return useQuery({
    queryKey: computeKeys.policy,
    queryFn: ({ signal }) =>
      api.get<ComputePolicyResponse>('/compute/policy', { signal }).then((r) => r.policy),
    enabled,
    refetchInterval: COMPUTE_POLL_MS * 5,
  });
}

export function useUpdatePolicy() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (p: ComputePolicyInput) =>
      api.put<ComputePolicyResponse>('/compute/policy', p).then((r) => r.policy),
    onMutate: async (p) => {
      await qc.cancelQueries({ queryKey: computeKeys.policy });
      const prev = qc.getQueryData<ComputePolicyView>(computeKeys.policy);
      if (prev)
        qc.setQueryData<ComputePolicyView>(computeKeys.policy, {
          ...prev,
          ...p,
          maxCloudSpendPerDay: p.maxCloudSpendPerDay ?? null,
        });
      return { prev };
    },
    onError: (_e, _p, ctx) => {
      if (ctx?.prev) qc.setQueryData(computeKeys.policy, ctx.prev);
    },
    onSuccess: (p) => qc.setQueryData(computeKeys.policy, p),
  });
}

export function useCreateNode() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (body: { name: string; tier: 'pc' | 'private' | 'cloud' }) =>
      api.post<ComputeNodeCreated>('/compute/nodes', body),
    onSuccess: () => qc.invalidateQueries({ queryKey: computeKeys.nodes }),
  });
}

export function useRevokeNode() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => api.delete(`/compute/nodes/${encodeURIComponent(id)}`),
    onSuccess: (_r, id) => {
      qc.setQueryData<ComputeNodesResponse>(computeKeys.nodes, (old) =>
        old ? { ...old, nodes: old.nodes.filter((n) => n.id !== id) } : old,
      );
      void qc.invalidateQueries({ queryKey: computeKeys.nodes });
    },
  });
}

export function useComputeJobs(enabled: boolean) {
  return useQuery({
    queryKey: computeKeys.jobs,
    queryFn: ({ signal }) => api.get<ComputeJobsResponse>('/compute/jobs', { signal }),
    select: (r) => r.jobs,
    enabled,
    refetchInterval: COMPUTE_POLL_MS,
    staleTime: 0,
  });
}

export function useComputeJob(id: string | null) {
  return useQuery({
    queryKey: computeKeys.job(id ?? ''),
    queryFn: ({ signal }) =>
      api.get<ComputeJobDetail>(`/compute/jobs/${encodeURIComponent(id!)}`, { signal }),
    enabled: !!id,
    refetchInterval: (q) => {
      const s = q.state.data?.job.status;
      return s === 'queued' || s === 'running' ? COMPUTE_POLL_MS : false;
    },
    staleTime: 0,
  });
}

export function useCreateJob() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (body: { nodeId: string; template: string; params: Record<string, string> }) =>
      api.post<ComputeJobResponse>('/compute/jobs', body).then((r) => r.job),
    onSuccess: () => qc.invalidateQueries({ queryKey: computeKeys.jobs }),
  });
}

/** 科研计算任务（Python 脚本 / 参数网格 / 基准测试），docs/compute.md §5 */
export function useScienceJobs(enabled: boolean) {
  return useQuery({
    queryKey: computeKeys.scienceJobs,
    queryFn: ({ signal }) => api.get<ScienceJobsResponse>('/compute/science-jobs', { signal }),
    select: (r) => r.jobs,
    enabled,
    refetchInterval: COMPUTE_POLL_MS,
    staleTime: 0,
  });
}

/** 云端按需开机（Vultr）的预算、今日花费与云主机，docs/compute.md §6 */
export function useComputeCloud(enabled: boolean) {
  return useQuery({
    queryKey: computeKeys.cloud,
    queryFn: ({ signal }) => api.get<ComputeCloudStatus>('/compute/cloud', { signal }),
    enabled,
    refetchInterval: COMPUTE_POLL_MS * 2,
    staleTime: 0,
  });
}

export function useRunBenchmark() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (nodeId: string) =>
      api.post<{ job: ScienceJob }>(`/compute/nodes/${encodeURIComponent(nodeId)}/benchmark`),
    onSuccess: () => qc.invalidateQueries({ queryKey: computeKeys.scienceJobs }),
  });
}

export function useCancelScienceJob() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (id: string) =>
      api.post<{ job: ScienceJob }>(`/compute/science-jobs/${encodeURIComponent(id)}/cancel`),
    onSuccess: () => qc.invalidateQueries({ queryKey: computeKeys.scienceJobs }),
  });
}

export function useDestroyCloudInstance() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (id: string) =>
      api.post<{ ok: boolean }>(`/compute/cloud/instances/${encodeURIComponent(id)}/destroy`),
    onSuccess: () => qc.invalidateQueries({ queryKey: computeKeys.cloud }),
  });
}

export function useCancelJob() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (id: string) =>
      api.post<ComputeJobResponse>(`/compute/jobs/${encodeURIComponent(id)}/cancel`),
    onSuccess: (_r, id) => {
      void qc.invalidateQueries({ queryKey: computeKeys.jobs });
      void qc.invalidateQueries({ queryKey: computeKeys.job(id) });
    },
  });
}
