import { parseDiscussion } from '@/features/discussion/links';
import { parsePreview, type ResourceType } from '@/features/resource-preview/links';
import type { PanelTab } from './panel-views';

/**
 * 辅助面板标签栏（对标 Codex / Claude 桌面版）：前面是常驻视图（线程、待办、动态、用量、产出），
 * 后面是打开的标签（团队讨论、某篇文档的预览……），每个都能关，「+」再加回来。
 *
 * 当前显示哪个标签仍以 URL 为准（?discussion= / ?preview= / ?thread=），刷新、分享、前进后退都不变；
 * 这里只多记一份「打开过哪些标签」，按课题分开，存在 sessionStorage，切走再切回来还在。
 */
export type OpenedTab =
  | { kind: 'discussion'; scope: string }
  | { kind: 'preview'; type: ResourceType; id: string };

/** 一个课题最多同时开着几个标签；超出时关掉最早打开的那个 */
export const MAX_OPENED_TABS = 8;

export function openedTabKey(tab: OpenedTab): string {
  return tab.kind === 'discussion'
    ? `discussion:${tab.scope}`
    : `preview:${tab.type}:${tab.id}`;
}

export function parseOpenedTabKey(key: string): OpenedTab | null {
  if (key.startsWith('discussion:')) {
    const scope = parseDiscussion(key.slice('discussion:'.length));
    return scope ? { kind: 'discussion', scope } : null;
  }
  if (key.startsWith('preview:')) {
    const preview = parsePreview(key.slice('preview:'.length));
    return preview ? { kind: 'preview', ...preview } : null;
  }
  return null;
}

/** 地址栏指向的打开标签；讨论和预览同时出现时讨论优先（与面板原来的规则一致） */
export function openedTabFromParams(params: URLSearchParams): OpenedTab | null {
  const scope = parseDiscussion(params.get('discussion'));
  if (scope) return { kind: 'discussion', scope };
  const preview = parsePreview(params.get('preview'));
  return preview ? { kind: 'preview', ...preview } : null;
}

/** 切到某个打开的标签：只留它自己的参数，去掉线程和另一种标签的参数 */
export function paramsForOpenedTab(params: URLSearchParams, tab: OpenedTab): URLSearchParams {
  const next = new URLSearchParams(params);
  next.delete('thread');
  next.delete('threadTab');
  next.delete('preview');
  next.delete('discussion');
  if (tab.kind === 'discussion') next.set('discussion', tab.scope);
  else next.set('preview', `${tab.type}:${tab.id}`);
  return next;
}

/** 加到末尾（已经开着就不动位置）；超过上限时关掉最早的，但不会关掉刚加的这个 */
export function addOpenedKey(list: readonly string[], key: string): string[] {
  if (list.includes(key)) return [...list];
  const next = [...list, key];
  while (next.length > MAX_OPENED_TABS) next.shift();
  return next;
}

export function removeOpenedKey(list: readonly string[], key: string): string[] {
  return list.filter((k) => k !== key);
}

/** 标签栏里的一项：常驻视图用 `view:<id>` 当 key，和打开的标签放在同一条键空间里 */
export type BarTab = { key: string; kind: 'view'; view: PanelTab } | { key: string; kind: 'opened'; tab: OpenedTab };

export const viewKey = (view: PanelTab) => `view:${view}`;

/** 关掉当前标签后去哪：优先右边的邻居，没有就左边，和浏览器一致 */
export function neighborAfterClose(keys: readonly string[], closing: string): string | null {
  const i = keys.indexOf(closing);
  if (i < 0) return null;
  return keys[i + 1] ?? keys[i - 1] ?? null;
}

/** 方向键、Home、End 在全部标签之间移动（循环） */
export function neighborBarKey(keys: readonly string[], current: string, key: string): string | null {
  if (!keys.length) return null;
  if (key === 'Home') return keys[0]!;
  if (key === 'End') return keys[keys.length - 1]!;
  const i = Math.max(0, keys.indexOf(current));
  if (key === 'ArrowRight') return keys[(i + 1) % keys.length]!;
  if (key === 'ArrowLeft') return keys[(i - 1 + keys.length) % keys.length]!;
  return null;
}
