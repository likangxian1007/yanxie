import type { Boundary, Project } from '@srh/shared';

/** 把「123, abc；“x y”」拆成拦截词：逗号、分号、顿号、换行分隔，去掉两边引号 */
export function splitBlock(s: string): string[] {
  const out: string[] = [];
  for (const raw of s.split(/[,，;；、\n]/u)) {
    const v = raw
      .trim()
      .replace(/^["“「'](.*)["”」']$/u, '$1')
      .trim();
    if (v && !out.includes(v)) out.push(v);
  }
  return out;
}

/** 课题里存着的全部规则 */
export function allBoundaries(project: Project | null | undefined): Boundary[] {
  const list = project?.agentSettings?.boundaries;
  return Array.isArray(list) ? list : [];
}

/**
 * 某处要看的规则：threadId 为 null 时只看整个课题的；给了线程时是课题的 + 本线程的（agent 在那里遵守的全部）。
 */
export function boundariesIn(project: Project | null | undefined, threadId: string | null) {
  const all = allBoundaries(project);
  return threadId
    ? all.filter((r) => !r.threadId || r.threadId === threadId)
    : all.filter((r) => !r.threadId);
}
