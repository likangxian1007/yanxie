import type { MouseEvent } from 'react';
import { useNavigate } from 'react-router';
import { Markdown } from '@/components/ui';
import { isExperimentLogRef } from '../lib/links';

export function ReportMarkdown({ pid, children }: { pid: string; children: string }) {
  const navigate = useNavigate();

  const onClick = (e: MouseEvent<HTMLDivElement>) => {
    if (e.defaultPrevented || e.button !== 0) return;
    const a = (e.target as HTMLElement).closest('a');
    if (!a || !e.currentTarget.contains(a)) return;
    if (!isExperimentLogRef(a.getAttribute('href'))) return;
    e.preventDefault();
    const newTab = e.metaKey || e.ctrlKey;
    const go = (path: string) => {
      if (newTab) window.open(path, '_blank', 'noopener');
      else navigate(path);
    };
    go(`/p/${pid}/experiments`);
  };

  return (
    // 只是事件委托：键盘回车在 <a> 上同样会触发 click
    <div onClick={onClick}>
      <Markdown>{children}</Markdown>
    </div>
  );
}
