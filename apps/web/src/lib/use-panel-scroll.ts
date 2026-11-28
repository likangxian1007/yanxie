import { useLayoutEffect, useRef } from 'react';

const positions = new Map<string, number>();

/** 详情抽屉会在团队讨论打开时卸载。只记住已读面板的位置，不把内容或草稿写入磁盘。 */
export function usePanelScroll(key: string, enabled: boolean, ready: boolean, page = false) {
  const ref = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    if (!enabled || !ready) return;
    const element = page ? document.getElementById('app-scroll') : ref.current;
    if (!element) return;
    element.scrollTop = positions.get(key) ?? 0;
    const remember = () => {
      positions.delete(key);
      positions.set(key, element.scrollTop);
      if (positions.size > 100) positions.delete(positions.keys().next().value!);
    };
    element.addEventListener('scroll', remember, { passive: true });
    return () => {
      element.removeEventListener('scroll', remember);
    };
  }, [key, enabled, ready, page]);
  return ref;
}
