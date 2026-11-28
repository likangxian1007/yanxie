import { memo, useCallback, useMemo, type ReactNode } from 'react';
import { Markdown, type MarkdownProps } from '@/components/ui';
import { citationNumber, encodeCitations } from '../lib/citations';
import { CitationChip } from './CitationChip';

/**
 * 带引用标记的 Markdown：agent 回复里的 `[[简称]](目标)` 和 `[citekey, p.4 ¶2]`
 * 换成编号引用 [1] [2]…，悬停 / 点开看来源摘要并跳转；没有引用时和 Markdown 完全一样。
 */
export const CitedMarkdown = memo(function CitedMarkdown({
  projectId,
  children,
  ...rest
}: MarkdownProps & { projectId: string }) {
  const { markdown, citations } = useMemo(() => encodeCitations(children), [children]);
  const renderLink = useCallback(
    (href: string | undefined, _children: ReactNode) => {
      const n = citationNumber(href);
      const c = n ? citations[n - 1] : undefined;
      return c ? <CitationChip projectId={projectId} citation={c} /> : undefined;
    },
    [citations, projectId],
  );
  if (!citations.length) return <Markdown {...rest}>{children}</Markdown>;
  return (
    <Markdown {...rest} renderLink={renderLink}>
      {markdown}
    </Markdown>
  );
});
