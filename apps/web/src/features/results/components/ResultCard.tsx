import { Link } from 'react-router';
import { BadgeCheck, FileText, Globe } from 'lucide-react';
import type { ResearchResult } from '@srh/shared';
import { Badge } from '@/components/ui';
import { tr } from '@/lib/i18n';
import { resultFileUrl } from '../api';
import { Caption, FigureWindow, MetaLine, PromptQuote } from './ResultParts';

/** 成果页网格里的一张卡：任务名 → 原始指令 → 窗口框主图 → 图注 → 运行信息 */
export function ResultCard({ pid, result }: { pid: string; result: ResearchResult }) {
  const fig = result.figure === null ? null : result.attachments[result.figure];
  return (
    <Link
      to={`/p/${pid}/results/${result.id}`}
      className="group flex h-full flex-col gap-3 rounded-2xl border border-line bg-surface p-4 shadow-xs transition-colors duration-(--dur-fast) hover:border-line-strong focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-(--color-ring)"
    >
      <div className="flex items-start justify-between gap-2">
        <h3 className="min-w-0 text-body font-semibold text-fg">{result.title}</h3>
        <div className="flex shrink-0 items-center gap-1">
          {result.checked && (
            <Badge tone="success">
              <BadgeCheck size={12} strokeWidth={1.75} aria-hidden />
              {tr('已核对')}
            </Badge>
          )}
          {result.visibility === 'public' && (
            <Badge tone="accent">
              <Globe size={12} strokeWidth={1.75} aria-hidden />
              {tr('公开')}
            </Badge>
          )}
        </div>
      </div>
      <PromptQuote text={result.prompt} className="line-clamp-2" />
      {fig ? (
        <FigureWindow
          src={resultFileUrl(pid, result.id, fig.index)}
          name={fig.name}
          alt={result.caption || result.title}
        />
      ) : (
        // 没有主图：列出固定的文件，不放空窗口
        <ul className="flex flex-col gap-1 rounded-xl border border-line bg-subtle p-3">
          {result.attachments.slice(0, 4).map((a) => (
            <li
              key={a.index}
              className="flex min-w-0 items-center gap-1.5 font-mono text-caption text-fg-muted"
            >
              <FileText size={12} strokeWidth={1.75} aria-hidden className="shrink-0" />
              <span className="truncate">{a.name}</span>
            </li>
          ))}
        </ul>
      )}
      <Caption text={result.caption} className="line-clamp-3" />
      <MetaLine meta={result.meta} className="mt-auto" />
    </Link>
  );
}
