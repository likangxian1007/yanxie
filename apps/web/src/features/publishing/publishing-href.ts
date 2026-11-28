import { useCallback } from 'react';
import {
  useNavigate as useRouterNavigate,
  useParams,
  type NavigateOptions,
  type To,
} from 'react-router';

/**
 * 期刊与会议、投稿与稿件页面既有顶层地址（/press、/submit、/publishing，外部链接和邮件里用），
 * 也挂在课题外壳里（/p/:projectId/press 等，侧栏保留）。在课题里打开时，页面内的站内链接
 * 换成课题下的同名地址，点一下不会跳出外壳。
 *
 * 课题里的 `publishing` 原本就是「课题稿件」，所以账号下的全部稿件（顶层 /publishing）对应
 * `publishing/all`。
 */
export function embedPublishingPath(projectId: string | undefined, to: string): string {
  if (!projectId) return to;
  const base = `/p/${projectId}`;
  if (/^\/(?:press|submit)(?=[/?#]|$)/u.test(to)) return base + to;
  if (/^\/publishing(?=[?#]|$)/u.test(to)) return `${base}/publishing/all${to.slice(11)}`;
  if (to.startsWith('/publishing/')) return base + to;
  return to;
}

/** 当前页面在课题外壳里时，把出版相关的顶层地址换成课题内地址。 */
export function usePublishingHref(): (to: string) => string {
  const { projectId } = useParams();
  return useCallback((to: string) => embedPublishingPath(projectId, to), [projectId]);
}

export function usePublishingTo(to: To): To {
  const href = usePublishingHref();
  return typeof to === 'string' ? href(to) : to;
}

/** 与 react-router 的 useNavigate 相同，只是出版地址在课题里会留在外壳内。 */
export function useNavigate() {
  const navigate = useRouterNavigate();
  const href = usePublishingHref();
  return useCallback(
    (to: To, options?: NavigateOptions) =>
      navigate(typeof to === 'string' ? href(to) : to, options),
    [href, navigate],
  );
}
