import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api } from '@/lib/api';
import type {
  ComputeCatalog,
  ComputeCloudInstance,
  ComputeFilesResponse,
  ComputeHost,
  ComputeHostCheck,
  ComputeHostCreateInput,
  ComputeHostStats,
  ComputeHostsResponse,
  ComputeHostUpdateInput,
  ComputeInstanceAction,
  ComputeRentInput,
  ComputeSshKey,
} from '@srh/shared';
import { computeKeys } from '../queries';

/** 云主机与服务器（docs/compute.md §8）的接口 */

export const hostKeys = {
  catalog: ['compute', 'catalog'] as const,
  hosts: ['compute', 'hosts'] as const,
  history: ['compute', 'cloud-history'] as const,
  sshKey: ['compute', 'ssh-key'] as const,
  stats: (id: string) => ['compute', 'hosts', id, 'stats'] as const,
  files: (id: string, path: string) => ['compute', 'hosts', id, 'files', path] as const,
};

const enc = encodeURIComponent;

export function useCatalog() {
  return useQuery({
    queryKey: hostKeys.catalog,
    queryFn: ({ signal }) => api.get<ComputeCatalog>('/compute/catalog', { signal }),
    staleTime: 30_000,
  });
}

export function useHosts() {
  return useQuery({
    queryKey: hostKeys.hosts,
    queryFn: ({ signal }) => api.get<ComputeHostsResponse>('/compute/hosts', { signal }),
    select: (r) => r.hosts,
    // 有云主机还在开机时刷快一点
    refetchInterval: (q) =>
      q.state.data?.hosts.some((h) => h.cloud && h.cloud.status !== 'ready') ? 5000 : 30_000,
  });
}

export function useCloudHistory() {
  return useQuery({
    queryKey: hostKeys.history,
    queryFn: ({ signal }) =>
      api.get<{ instances: ComputeCloudInstance[] }>('/compute/cloud/history', { signal }),
    select: (r) => r.instances,
    refetchInterval: 15_000,
  });
}

export function useSshKey() {
  return useQuery({
    queryKey: hostKeys.sshKey,
    queryFn: ({ signal }) => api.get<ComputeSshKey>('/compute/ssh-key', { signal }),
    staleTime: Infinity,
  });
}

export function useRotateSshKey() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: () => api.post<ComputeSshKey>('/compute/ssh-key/rotate'),
    onSuccess: (k) => qc.setQueryData(hostKeys.sshKey, k),
  });
}

function useInvalidateAll() {
  const qc = useQueryClient();
  return () => {
    void qc.invalidateQueries({ queryKey: hostKeys.hosts });
    void qc.invalidateQueries({ queryKey: hostKeys.history });
    void qc.invalidateQueries({ queryKey: hostKeys.catalog });
    void qc.invalidateQueries({ queryKey: computeKeys.cloud });
  };
}

export function useRent() {
  const done = useInvalidateAll();
  return useMutation({
    mutationFn: (input: ComputeRentInput) =>
      api.post<{ instance: ComputeCloudInstance; hostId: string }>('/compute/cloud/rent', input),
    onSuccess: done,
  });
}

export function useDestroyInstance() {
  const done = useInvalidateAll();
  return useMutation({
    mutationFn: (id: string) =>
      api.post<{ ok: boolean }>(`/compute/cloud/instances/${enc(id)}/destroy`),
    onSuccess: done,
  });
}

export function useInstanceAction() {
  const done = useInvalidateAll();
  return useMutation({
    mutationFn: ({ id, action }: { id: string; action: ComputeInstanceAction }) =>
      api.post<{ ok: boolean }>(`/compute/cloud/instances/${enc(id)}/action`, { action }),
    onSuccess: done,
  });
}

export function useCreateHost() {
  const done = useInvalidateAll();
  return useMutation({
    mutationFn: (input: ComputeHostCreateInput) =>
      api.post<{ host: ComputeHost }>('/compute/hosts', input),
    onSuccess: done,
  });
}

export function useUpdateHost() {
  const done = useInvalidateAll();
  return useMutation({
    mutationFn: ({ id, ...input }: ComputeHostUpdateInput & { id: string }) =>
      api.patch<{ host: ComputeHost }>(`/compute/hosts/${enc(id)}`, input),
    onSuccess: done,
  });
}

export function useDeleteHost() {
  const done = useInvalidateAll();
  return useMutation({
    mutationFn: (id: string) => api.delete<{ ok: boolean }>(`/compute/hosts/${enc(id)}`),
    onSuccess: done,
  });
}

export function useCheckHost() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => api.post<ComputeHostCheck>(`/compute/hosts/${enc(id)}/check`),
    onSettled: () => qc.invalidateQueries({ queryKey: hostKeys.hosts }),
  });
}

export function useHostStats(id: string | null, enabled: boolean) {
  return useQuery({
    queryKey: hostKeys.stats(id ?? ''),
    queryFn: ({ signal }) =>
      api.get<ComputeHostStats>(`/compute/hosts/${enc(id!)}/stats`, { signal }),
    enabled: !!id && enabled,
    refetchInterval: 15_000,
    retry: false,
  });
}

export function useHostFiles(id: string | null, path: string, enabled: boolean) {
  return useQuery({
    queryKey: hostKeys.files(id ?? '', path),
    queryFn: ({ signal }) =>
      api.get<ComputeFilesResponse>(`/compute/hosts/${enc(id!)}/files`, {
        signal,
        query: path ? { path } : undefined,
      }),
    enabled: !!id && enabled,
    retry: false,
    placeholderData: (prev) => prev,
  });
}

export function useFileOp(id: string | null) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ op, path }: { op: 'mkdir' | 'delete'; path: string }) =>
      api.post(`/compute/hosts/${enc(id!)}/files/${op}`, { path }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['compute', 'hosts', id, 'files'] }),
  });
}

export function useUpload(id: string | null) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ dir, file }: { dir: string; file: File }) => {
      const form = new FormData();
      form.append('file', file, file.name);
      return api.post<{ path: string }>(
        `/compute/hosts/${enc(id!)}/files/upload?path=${enc(dir)}`,
        form,
      );
    },
    onSuccess: () => qc.invalidateQueries({ queryKey: ['compute', 'hosts', id, 'files'] }),
  });
}
