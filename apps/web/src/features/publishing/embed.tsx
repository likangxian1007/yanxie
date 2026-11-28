import { useLayoutEffect, type ReactNode, type Ref } from 'react';
import {
  Link as RouterLink,
  Navigate as RouterNavigate,
  useLocation,
  type LinkProps,
  type NavigateProps,
} from 'react-router';
import { usePublishingTo } from './publishing-href';

/** 与 react-router 的 Link 相同，只是出版地址在课题里会留在外壳内（见 publishing-href.ts）。 */
export function Link({ to, ref, ...rest }: LinkProps & { ref?: Ref<HTMLAnchorElement> }) {
  return <RouterLink ref={ref} to={usePublishingTo(to)} {...rest} />;
}

export function Navigate({ to, ...rest }: NavigateProps) {
  return <RouterNavigate to={usePublishingTo(to)} {...rest} />;
}

/**
 * 课题外壳主区里的出版页面：去掉独立站点的整屏高度，跟着主区排版。
 * 外壳的滚动容器在切页时不归零（例如从滚到底的协作台过来），进入刊会页面从顶部看起；
 * 带 #锚点 的地址（海报、正文小节）交给浏览器定位。
 */
export function EmbeddedPublishing({ children }: { children: ReactNode }) {
  const { pathname, hash } = useLocation();
  useLayoutEffect(() => {
    const scroller = document.getElementById('app-scroll');
    if (scroller && !hash) scroller.scrollTop = 0;
  }, [pathname, hash]);
  return <div className="pub-embedded flex min-w-0 flex-1 flex-col">{children}</div>;
}
