import { useQuery } from '@tanstack/react-query';

/** 构建信息（apps/web/tooling/build-info.ts 生成，vite define 注入） */
export interface BuildInfo {
  /** 北京时间构建日期，如 2026.11.27；和更新日志的版本号前缀一致 */
  version: string;
  /** 构建对应的提交短哈希 */
  sha: string;
  /** 构建时间（ISO） */
  builtAt: string;
}

export const BUILD_INFO: BuildInfo =
  typeof __BUILD_INFO__ === 'object' && __BUILD_INFO__ !== null
    ? __BUILD_INFO__
    : { version: '0.0.0', sha: 'dev', builtAt: '' };

/** 两份构建是不是同一个：先比提交哈希，拿不到哈希时比构建时间 */
export function isSameBuild(a: BuildInfo, b: BuildInfo): boolean {
  if (a.sha && b.sha && a.sha !== 'dev' && b.sha !== 'dev') return a.sha === b.sha;
  return a.builtAt === b.builtAt;
}

function isBuildInfo(v: unknown): v is BuildInfo {
  if (!v || typeof v !== 'object') return false;
  const o = v as Record<string, unknown>;
  return (
    typeof o.version === 'string' && typeof o.sha === 'string' && typeof o.builtAt === 'string'
  );
}

/** 读服务器上当前部署的构建（version.json，no-cache 托管） */
export async function fetchDeployedBuild(): Promise<BuildInfo> {
  const res = await fetch(`${import.meta.env.BASE_URL}version.json`, { cache: 'no-store' });
  if (!res.ok) throw new Error(`version.json ${res.status}`);
  const data: unknown = await res.json();
  if (!isBuildInfo(data)) throw new Error('version.json 格式不对');
  return data;
}

/**
 * 服务器上部署的版本，用来判断这个页面是不是旧了。
 * 每 5 分钟、切回标签页时各查一次；查不到（离线、开发环境）就当作没有新版本。
 */
export function useDeployedBuild() {
  const query = useQuery({
    queryKey: ['deployed-build'],
    queryFn: fetchDeployedBuild,
    refetchInterval: 5 * 60_000,
    refetchOnWindowFocus: true,
    retry: false,
    staleTime: 30_000,
  });
  const latest = query.data;
  const updateAvailable = !!latest && !isSameBuild(latest, BUILD_INFO);
  return { ...query, latest, updateAvailable };
}
