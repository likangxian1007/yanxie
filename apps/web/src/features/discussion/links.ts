export function parseDiscussion(value: string | null): string | null {
  return value && /^(project|thr_[A-Za-z0-9]+)$/.test(value) ? value : null;
}

export function discussionParams(search: string, scope: string) {
  const params = new URLSearchParams(search);
  params.delete('thread');
  params.delete('threadTab');
  params.delete('preview');
  params.set('discussion', scope);
  return params;
}

export interface DiscussionReturn {
  pathname: string;
  search: string;
  hash: string;
  scope: string;
}
export function readDiscussionReturn(
  state: unknown,
  pathname: string,
  scope: string,
): DiscussionReturn | null {
  const target = (state as { discussionReturn?: DiscussionReturn } | null)?.discussionReturn;
  return target &&
    target.pathname === pathname &&
    target.scope === scope &&
    typeof target.search === 'string' &&
    typeof target.hash === 'string'
    ? target
    : null;
}
