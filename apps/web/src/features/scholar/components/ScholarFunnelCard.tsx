import { useMemo, useState } from 'react';
import { Link, useLocation } from 'react-router';
import { motion } from 'motion/react';
import type { ScholarFunnel, ScholarFunnelPaper } from '@srh/shared';
import {
  ArrowUpRight,
  BookCheck,
  ChevronDown,
  FileDown,
  Plus,
  Quote,
  SearchCheck,
} from 'lucide-react';
import { Button, RelativeTime, Tooltip, toast } from '@/components/ui';
import { cn } from '@/lib/cn';
import { getLang, tr } from '@/lib/i18n';
import { useMotionPreset } from '@/lib/motion';
import { canWrite, useMyRole } from '@/lib/project';
import { useImportPaper, usePapers } from '@/features/library/api';
import { paperHref } from '@/features/library/lib/scope';
import { previewReturnTo } from '@/features/resource-preview/links';
import { compactCount, funnelRatios, importInputFor, matchLibrary, paperMeta } from '../lib/funnel';

/**
 * 检索漏斗卡（paper_search 在线程里发的 widget 消息）。
 * 上半部分：检索到 N → 去重 M → 纳入 K → 已加入文献库 J（J 按文献库实时对照，加入后立刻变）。
 * 下半部分：纳入的论文，每篇一键加入团队文献库（复用文献库导入与多源 PDF 下载）。
 */

const SOURCE_NAME: Record<string, string> = {
  openalex: 'OpenAlex',
  crossref: 'Crossref',
  arxiv: 'arXiv',
  europepmc: 'Europe PMC',
};

const COLLAPSED = 4;

export function ScholarFunnelCard({
  projectId,
  funnel,
  createdAt,
}: {
  projectId: string;
  funnel: ScholarFunnel;
  createdAt: string;
}) {
  const { variants, stagger } = useMotionPreset();
  const library = usePapers(projectId);
  const matched = useMemo(
    () => matchLibrary(funnel.papers, library.data),
    [funnel.papers, library.data],
  );
  const inLibrary = library.data
    ? matched.filter(Boolean).length
    : Math.max(funnel.inLibrary, funnel.papers.filter((p) => p.libraryPaperId).length);
  const [expanded, setExpanded] = useState(false);
  const shown = expanded ? funnel.papers : funnel.papers.slice(0, COLLAPSED);
  const steps = [
    { label: tr('检索到'), value: funnel.retrieved },
    { label: tr('去重后'), value: funnel.unique },
    { label: tr('纳入'), value: funnel.included },
    { label: tr('已入库'), value: inLibrary },
  ];
  const ratios = funnelRatios(steps.map((s) => s.value));
  const sources = Object.entries(funnel.sources);
  const failed = sources.filter(([, s]) => s && !s.ok);

  return (
    <section
      aria-label={tr('检索漏斗')}
      className="mt-1.5 max-w-2xl overflow-hidden rounded-xl border border-line bg-surface shadow-xs"
    >
      <header className="flex flex-wrap items-start gap-x-3 gap-y-1.5 px-4 pt-3.5">
        <div className="flex min-w-0 flex-1 items-center gap-2">
          <span className="inline-flex size-7 shrink-0 items-center justify-center rounded-md bg-agent-soft text-agent-text">
            <SearchCheck size={16} strokeWidth={1.75} aria-hidden />
          </span>
          <div className="min-w-0">
            <h3 className="text-body font-semibold text-fg">{tr('检索漏斗')}</h3>
            <p className="truncate text-caption text-fg-subtle">
              {funnel.queries.map((q) => `「${q}」`).join(' ')}
            </p>
          </div>
        </div>
        <RelativeTime
          iso={funnel.searchedAt || createdAt}
          className="pt-1 text-caption text-fg-subtle"
        />
      </header>

      {/* 漏斗：手机 2×2，桌面一行四格；条形长度 = 占第一层的比例 */}
      <motion.ol
        variants={stagger(0.06)}
        initial="hidden"
        animate="visible"
        className="grid grid-cols-2 gap-px border-y border-line bg-line sm:grid-cols-4 mt-3"
      >
        {steps.map((s, i) => (
          <motion.li
            key={s.label}
            variants={variants.fadeUp}
            className="relative flex flex-col gap-1.5 bg-surface px-4 py-3"
          >
            <span className="flex items-center gap-1 text-caption text-fg-subtle">
              {i > 0 && (
                <span aria-hidden className="text-fg-subtle/70">
                  →
                </span>
              )}
              {s.label}
            </span>
            <span
              className={cn(
                'text-h2 leading-none font-semibold tabular-nums',
                i === 3 ? 'text-success-text' : 'text-fg',
              )}
            >
              {s.value}
              <span className="ml-0.5 text-small font-normal text-fg-subtle">{tr('篇')}</span>
            </span>
            <span className="h-1 w-full overflow-hidden rounded-full bg-muted" aria-hidden>
              <motion.span
                className={cn(
                  'block h-full origin-left rounded-full',
                  i === 3 ? 'bg-success' : 'bg-accent',
                )}
                initial={{ scaleX: 0 }}
                animate={{ scaleX: ratios[i] }}
                transition={{ duration: 0.5, delay: 0.1 + i * 0.06, ease: [0.22, 1, 0.36, 1] }}
                style={{ width: '100%' }}
              />
            </span>
          </motion.li>
        ))}
      </motion.ol>

      <div className="flex flex-wrap items-center gap-x-3 gap-y-1 px-4 pt-2.5 text-caption text-fg-subtle">
        {sources.map(([name, s]) => (
          <span key={name} className="inline-flex items-center gap-1">
            <span
              aria-hidden
              className={cn('size-1.5 rounded-full', s?.ok ? 'bg-success' : 'bg-danger')}
            />
            {SOURCE_NAME[name] ?? name}
            {s?.ok && <span className="tabular-nums">{s.count}</span>}
          </span>
        ))}
        {(funnel.filters.yearFrom || funnel.filters.yearTo) && (
          <span className="tabular-nums">
            {funnel.filters.yearFrom ?? '…'}–{funnel.filters.yearTo ?? '…'}
          </span>
        )}
      </div>
      {failed.length > 0 && (
        <p className="px-4 pt-1 text-caption text-warning-text">
          {tr('{names} 这次没有返回结果，漏斗只统计了其他来源', {
            names: failed.map(([n]) => SOURCE_NAME[n] ?? n).join(tr('、')),
          })}
        </p>
      )}

      <ul className="mt-2 divide-y divide-line border-t border-line">
        {shown.map((p, i) => (
          <PaperRow
            key={`${p.doi ?? p.arxiv ?? p.title}-${i}`}
            projectId={projectId}
            paper={p}
            libraryId={
              matched[i]?.id ?? (library.data ? undefined : (p.libraryPaperId ?? undefined))
            }
          />
        ))}
      </ul>
      {funnel.papers.length > COLLAPSED && (
        <button
          type="button"
          onClick={() => setExpanded((v) => !v)}
          className="flex min-h-11 w-full items-center justify-center gap-1 border-t border-line text-small font-medium text-fg-muted hover:bg-subtle hover:text-fg"
          aria-expanded={expanded}
        >
          {expanded ? tr('收起') : tr('展开其余 {n} 篇', { n: funnel.papers.length - COLLAPSED })}
          <ChevronDown
            size={16}
            strokeWidth={1.75}
            aria-hidden
            className={cn('transition-transform duration-(--dur-fast)', expanded && 'rotate-180')}
          />
        </button>
      )}
    </section>
  );
}

function PaperRow({
  projectId,
  paper,
  libraryId,
}: {
  projectId: string;
  paper: ScholarFunnelPaper;
  libraryId: string | undefined;
}) {
  const location = useLocation();
  const writable = canWrite(useMyRole(projectId));
  const imp = useImportPaper(projectId);
  const input = importInputFor(paper);
  const target = paper.doi
    ? `https://doi.org/${paper.doi}`
    : paper.arxiv
      ? `https://arxiv.org/abs/${paper.arxiv}`
      : paper.url;
  const lang = getLang() === 'en' ? 'en' : 'zh';

  const add = async () => {
    if (!input) return;
    try {
      const r = await imp.mutateAsync({ kind: input.kind, value: input.value });
      toast({
        title: r.duplicate ? tr('文献库里已经有这篇') : tr('已加入文献库，正在下载 PDF 并解析'),
        tone: r.duplicate ? 'info' : 'success',
      });
    } catch (err) {
      toast.error((err as Error).message || tr('加入失败，请稍后再试'));
    }
  };

  return (
    <li className="flex gap-3 px-4 py-3">
      <div className="min-w-0 flex-1">
        {target ? (
          <a
            href={target}
            target="_blank"
            rel="noreferrer noopener"
            className="line-clamp-2 text-body font-medium text-fg underline-offset-2 hover:text-accent-text hover:underline"
          >
            {paper.title}
          </a>
        ) : (
          <span className="line-clamp-2 text-body font-medium text-fg">{paper.title}</span>
        )}
        <div className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-caption text-fg-subtle">
          <span className="min-w-0 truncate">{paperMeta(paper, tr('等'))}</span>
          {paper.citations !== null && paper.citations > 0 && (
            <span className="inline-flex items-center gap-0.5 tabular-nums">
              <Quote size={12} strokeWidth={1.75} aria-hidden />
              {compactCount(paper.citations, lang)}
            </span>
          )}
          {paper.oaPdf && (
            <a
              href={paper.oaPdf}
              target="_blank"
              rel="noreferrer noopener"
              className="inline-flex items-center gap-0.5 rounded-xs bg-success-soft px-1 font-medium text-success-text hover:underline"
            >
              <FileDown size={12} strokeWidth={1.75} aria-hidden />
              {tr('开放全文')}
            </a>
          )}
        </div>
        {paper.abstract && (
          <p className="mt-1 line-clamp-2 text-small text-fg-muted max-sm:hidden">
            {paper.abstract}
          </p>
        )}
      </div>
      <div className="flex shrink-0 items-start pt-0.5">
        {libraryId ? (
          <Link
            to={paperHref(projectId, libraryId, previewReturnTo(location))}
            className="inline-flex min-h-8 items-center gap-1 rounded-md px-2 text-small font-medium text-success-text hover:bg-success-soft max-md:min-h-11"
          >
            <BookCheck size={16} strokeWidth={1.75} aria-hidden />
            <span className="max-sm:sr-only">{tr('已入库')}</span>
            <ArrowUpRight size={14} strokeWidth={1.75} aria-hidden className="max-sm:hidden" />
          </Link>
        ) : writable && input ? (
          <Button
            size="sm"
            variant="secondary"
            loading={imp.isPending}
            leftIcon={<Plus size={16} strokeWidth={1.75} aria-hidden />}
            onClick={() => void add()}
            className="max-md:h-11"
            aria-label={tr('加入文献库：{title}', { title: paper.title })}
          >
            <span className="max-sm:sr-only">{tr('加入')}</span>
          </Button>
        ) : (
          <Tooltip
            content={
              input ? tr('访客不能往文献库里加论文') : tr('没有 DOI、arXiv 号或全文链接，无法导入')
            }
          >
            <span className="inline-flex min-h-8 items-center px-2 text-caption text-fg-subtle">
              {tr('不可加入')}
            </span>
          </Tooltip>
        )}
      </div>
    </li>
  );
}
