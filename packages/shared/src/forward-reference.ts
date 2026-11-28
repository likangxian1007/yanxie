import type { OutputRef } from './entities';
import { isId } from './ids';

/** 两侧使用同一份链接文本预览和发布这条消息里已有的成果。 */
export function forwardReference(projectId: string, output: OutputRef): string | null {
  let href: string;
  if (output.kind === 'document' && isId('document', output.ref))
    href = `/p/${projectId}/docs/${output.ref}`;
  else if (output.kind === 'report' && isId('report', output.ref))
    href = `/p/${projectId}/reports/${output.ref}`;
  else if (output.kind === 'research' && isId('researchRecord', output.ref))
    href = `/p/${projectId}/research/${output.ref}`;
  else if (output.kind === 'link') {
    try {
      const url = new URL(output.ref);
      if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password) return null;
      href = url.href.replaceAll('(', '%28').replaceAll(')', '%29');
    } catch {
      return null;
    }
  } else return null;
  const label = output.title.replace(/[[\]\\]/gu, '\\$&').replace(/[\r\n]/gu, ' ');
  return `[${label}](${href})`;
}
