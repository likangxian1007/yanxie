import { useEffect, useSyncExternalStore } from 'react';
import { BASE } from './markdown';

/** 极简 history 路由：站点挂在 /docs 下 */
export type Route =
  | { kind: 'home' }
  | { kind: 'section'; section: string }
  | { kind: 'page'; section: string; slug: string }
  | { kind: 'changelog' }
  | { kind: 'gallery' }
  | { kind: 'notfound' };

export function parseRoute(pathname: string): Route {
  let p = pathname;
  if (p.startsWith(BASE)) p = p.slice(BASE.length);
  const parts = p.split('/').filter(Boolean).map(decodeURIComponent);
  if (parts.length === 0) return { kind: 'home' };
  if (parts[0] === 'changelog' && parts.length === 1) return { kind: 'changelog' };
  if (parts[0] === '__diagrams' && parts.length === 1) return { kind: 'gallery' };
  if (parts.length === 1) return { kind: 'section', section: parts[0]! };
  if (parts.length === 2) return { kind: 'page', section: parts[0]!, slug: parts[1]! };
  return { kind: 'notfound' };
}

const listeners = new Set<() => void>();
const snapshot = () => window.location.pathname + window.location.search + window.location.hash;
function subscribe(cb: () => void) {
  listeners.add(cb);
  window.addEventListener('popstate', cb);
  return () => {
    listeners.delete(cb);
    window.removeEventListener('popstate', cb);
  };
}

export function navigate(to: string, opts: { replace?: boolean } = {}): void {
  const url = new URL(to, window.location.href);
  // 语言参数保留在 localStorage 里，地址栏不带
  url.searchParams.delete('lang');
  const next = url.pathname + url.search + url.hash;
  if (next === snapshot()) {
    if (url.hash) scrollToHash(url.hash);
    return;
  }
  if (opts.replace) window.history.replaceState(null, '', next);
  else window.history.pushState(null, '', next);
  listeners.forEach((l) => l());
}

export function useLocation(): { pathname: string; hash: string; route: Route } {
  const loc = useSyncExternalStore(subscribe, snapshot, () => '/docs/');
  const u = new URL(loc, 'https://x');
  return { pathname: u.pathname, hash: u.hash, route: parseRoute(u.pathname) };
}

export function href(path: string): string {
  return path.startsWith(BASE) ? path : `${BASE}${path.startsWith('/') ? path : `/${path}`}`;
}

export function scrollToHash(hash: string, smooth = true): boolean {
  const id = decodeURIComponent(hash.replace(/^#/u, ''));
  if (!id) return false;
  const el = document.getElementById(id);
  if (!el) return false;
  const reduce = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
  el.scrollIntoView({ behavior: smooth && !reduce ? 'smooth' : 'auto', block: 'start' });
  el.classList.remove('flash-target');
  void el.offsetWidth;
  el.classList.add('flash-target');
  return true;
}

/** 全站拦截 <a data-internal> 与同站 /docs 链接，走前端路由 */
export function useLinkInterceptor(): void {
  useEffect(() => {
    const onClick = (e: MouseEvent) => {
      if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey)
        return;
      const a = (e.target as HTMLElement).closest('a');
      if (!a || a.target === '_blank' || a.hasAttribute('download')) return;
      const raw = a.getAttribute('href');
      if (!raw) return;
      if (raw.startsWith('#')) {
        e.preventDefault();
        window.history.replaceState(null, '', raw);
        scrollToHash(raw);
        return;
      }
      const url = new URL(raw, window.location.href);
      if (url.origin !== window.location.origin || !url.pathname.startsWith(BASE)) return;
      e.preventDefault();
      navigate(url.pathname + url.search + url.hash);
    };
    document.addEventListener('click', onClick);
    return () => document.removeEventListener('click', onClick);
  }, []);
}
