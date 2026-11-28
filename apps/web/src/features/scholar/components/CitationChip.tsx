import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { Link, useLocation, useNavigate } from 'react-router';
import { useQuery } from '@tanstack/react-query';
import type { FileObject, Message } from '@srh/shared';
import {
  ArrowUpRight,
  BookOpen,
  FileText,
  Globe,
  Link2,
  MessageSquare,
  type LucideIcon,
} from 'lucide-react';
import { Popover, Skeleton } from '@/components/ui';
import { api } from '@/lib/api';
import { withBase } from '@/lib/base-path';
import { cn } from '@/lib/cn';
import { tr, trServer } from '@/lib/i18n';
import {
  findRefElement,
  flashElement,
  goToRefPath,
  prefersReducedMotion,
} from '@/lib/message-link';
import { internalHref } from '@/lib/outputs';
import { usePaper, usePapers } from '@/features/library/api';
import { paperHref } from '@/features/library/lib/scope';
import { previewReturnTo } from '@/features/resource-preview/links';
import { hostOf, type Citation } from '../lib/citations';

/**
 * 回复里的一个引用标记：[n] 小胶囊。
 * 桌面悬停 / 手机点按弹出来源摘要（论文段落原文、文件名、消息摘录、网址），摘要里的按钮跳到原处。
 * 来源在当前账号看不到或已删除时，摘要里如实说明，不编内容。
 */

const KIND_ICON: Record<Citation['kind'], LucideIcon> = {
  paper: BookOpen,
  passage: BookOpen,
  file: FileText,
  message: MessageSquare,
  object: Link2,
  web: Globe,
};

const KIND_LABEL: Record<Citation['kind'], string> = {
  paper: tr('文献库论文'),
  passage: tr('文献库段落'),
  file: tr('项目文件'),
  message: tr('消息'),
  object: tr('项目内容'),
  web: tr('网页'),
};

function useHoverOpen() {
  const [open, setOpen] = useState(false);
  const [viaHover, setViaHover] = useState(false);
  const timer = useRef<number | undefined>(undefined);
  const viaHoverRef = useRef(viaHover);
  useEffect(() => {
    viaHoverRef.current = viaHover;
  }, [viaHover]);
  const clear = () => window.clearTimeout(timer.current);
  useEffect(() => clear, []);
  const enter = (e: { pointerType: string }) => {
    if (e.pointerType !== 'mouse') return;
    clear();
    timer.current = window.setTimeout(() => {
      setViaHover(true);
      setOpen(true);
    }, 220);
  };
  const leave = (e: { pointerType: string }) => {
    if (e.pointerType !== 'mouse') return;
    clear();
    timer.current = window.setTimeout(() => setOpen((o) => (viaHoverRef.current ? false : o)), 160);
  };
  return {
    open,
    viaHover,
    setOpen: (v: boolean) => {
      clear();
      setViaHover(false);
      setOpen(v);
    },
    enter,
    leave,
    keep: clear,
  };
}

export function CitationChip({ projectId, citation }: { projectId: string; citation: Citation }) {
  const h = useHoverOpen();
  const Icon = KIND_ICON[citation.kind];
  return (
    <Popover
      open={h.open}
      onOpenChange={h.setOpen}
      side="top"
      align="center"
      autoFocus={!h.viaHover}
      label={tr('引用 {n} 的来源', { n: citation.n })}
      className="w-[min(22rem,calc(100vw-1.5rem))] p-0"
      trigger={
        <button
          type="button"
          data-cite={citation.n}
          onPointerEnter={h.enter}
          onPointerLeave={h.leave}
          aria-label={tr('引用 {n}：{label}', { n: citation.n, label: citation.label })}
          className={cn(
            'relative mx-px inline-flex h-[1.35em] min-w-[1.35em] items-center justify-center gap-0.5 rounded-sm px-1',
            'align-[0.12em] font-sans text-[0.72em] leading-none font-semibold tabular-nums',
            'bg-accent-soft text-accent-text transition-colors duration-(--dur-fast) hover:bg-accent/20',
            'aria-expanded:bg-accent-solid aria-expanded:text-accent-fg',
            'focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-(--ring)',
            // 手机上的触控范围扩到 44px，不改变排版
            'after:absolute after:-inset-x-2 after:-inset-y-3 after:content-[""] pointer-fine:after:hidden',
          )}
        >
          <Icon size={10} strokeWidth={2} aria-hidden className="max-sm:hidden" />
          {citation.n}
        </button>
      }
    >
      <div onPointerEnter={h.keep} onPointerLeave={h.leave}>
        <SourceCard projectId={projectId} citation={citation} onDone={() => h.setOpen(false)} />
      </div>
    </Popover>
  );
}

function Shell({
  citation,
  title,
  sub,
  children,
  action,
}: {
  citation: Citation;
  title: ReactNode;
  sub?: ReactNode;
  children?: ReactNode;
  action?: ReactNode;
}) {
  const Icon = KIND_ICON[citation.kind];
  return (
    <div className="flex flex-col gap-2 p-3">
      <div className="flex items-center gap-1.5 text-caption text-fg-subtle">
        <span className="inline-flex h-5 min-w-5 items-center justify-center rounded-sm bg-accent-soft px-1 text-caption font-semibold text-accent-text tabular-nums">
          {citation.n}
        </span>
        <Icon size={14} strokeWidth={1.75} aria-hidden />
        <span>{KIND_LABEL[citation.kind]}</span>
      </div>
      <div className="min-w-0">
        <div className="line-clamp-3 text-body font-semibold text-fg">{title}</div>
        {sub && <div className="mt-0.5 truncate text-small text-fg-muted">{sub}</div>}
      </div>
      {children}
      {action && <div className="flex justify-end pt-0.5">{action}</div>}
    </div>
  );
}

const ACTION_CLS =
  'inline-flex min-h-9 items-center gap-1 rounded-md px-2.5 text-small font-medium text-accent-text hover:bg-accent-soft max-md:min-h-11';

function JumpLink({
  to,
  children,
  onDone,
}: {
  to: string;
  children: ReactNode;
  onDone: () => void;
}) {
  return (
    <Link to={to} className={ACTION_CLS} onClick={onDone}>
      {children}
      <ArrowUpRight size={16} strokeWidth={1.75} aria-hidden />
    </Link>
  );
}

function ExternalLink({ href, children }: { href: string; children: ReactNode }) {
  return (
    <a href={href} target="_blank" rel="noreferrer noopener" className={ACTION_CLS}>
      {children}
      <ArrowUpRight size={16} strokeWidth={1.75} aria-hidden />
    </a>
  );
}

const Quote = ({ children }: { children: ReactNode }) => (
  <blockquote className="line-clamp-5 border-l-2 border-line-strong pl-2.5 text-small text-fg-muted">
    {children}
  </blockquote>
);

const Missing = ({ children }: { children: ReactNode }) => (
  <p className="text-small text-fg-muted">{children}</p>
);

function SourceCard({
  projectId,
  citation,
  onDone,
}: {
  projectId: string;
  citation: Citation;
  onDone: () => void;
}) {
  switch (citation.kind) {
    case 'paper':
    case 'passage':
      return <PaperSource projectId={projectId} citation={citation} onDone={onDone} />;
    case 'file':
      return <FileSource projectId={projectId} citation={citation} />;
    case 'message':
      return <MessageSource projectId={projectId} citation={citation} onDone={onDone} />;
    case 'web':
      return (
        <Shell
          citation={citation}
          title={citation.label}
          sub={hostOf(citation.target)}
          action={<ExternalLink href={citation.target}>{tr('打开网页')}</ExternalLink>}
        >
          <p className="text-caption break-all text-fg-subtle">{citation.target}</p>
        </Shell>
      );
    case 'object': {
      const to = internalHref(projectId, citation.target);
      return (
        <Shell
          citation={citation}
          title={citation.label}
          action={
            to ? (
              <JumpLink to={to} onDone={onDone}>
                {tr('打开')}
              </JumpLink>
            ) : undefined
          }
        />
      );
    }
  }
}

function PaperSource({
  projectId,
  citation,
  onDone,
}: {
  projectId: string;
  citation: Citation;
  onDone: () => void;
}) {
  const location = useLocation();
  const list = usePapers(projectId);
  const paperId =
    citation.kind === 'paper'
      ? citation.target
      : list.data?.find((p) => p.citekey === citation.target)?.id;
  const detail = usePaper(projectId, paperId ?? '');
  if (list.isPending || (paperId && detail.isPending))
    return (
      <div className="flex flex-col gap-2 p-3" aria-busy>
        <Skeleton className="h-4 w-24" />
        <Skeleton className="h-4 w-full" />
        <Skeleton className="h-12 w-full" />
      </div>
    );
  const paper = detail.data;
  if (!paperId || !paper || paper.archivedAt)
    return (
      <Shell citation={citation} title={citation.label}>
        <Missing>{tr('文献库里找不到这篇论文，可能已删除或你没有权限查看。')}</Missing>
      </Shell>
    );
  const chunk =
    citation.kind === 'passage'
      ? paper.structure?.chunks.find(
          (c) => c.page === citation.page && (citation.para == null || c.para === citation.para),
        )
      : undefined;
  const returnTo = previewReturnTo(location);
  const authors = paper.authors.map((a) => a.name).filter(Boolean);
  const sub = [
    authors.length > 1 ? `${authors[0]} ${tr('等')}` : authors[0],
    paper.year,
    paper.venue,
  ]
    .filter(Boolean)
    .join(' · ');
  const loc =
    citation.kind === 'passage'
      ? citation.para
        ? tr('第 {page} 页第 {para} 段', { page: citation.page!, para: citation.para })
        : tr('第 {page} 页', { page: citation.page! })
      : null;
  return (
    <Shell
      citation={citation}
      title={paper.title}
      sub={sub}
      action={
        <JumpLink to={paperHref(projectId, paper.id, returnTo, chunk?.seq)} onDone={onDone}>
          {chunk ? tr('跳到原文') : tr('打开论文')}
        </JumpLink>
      }
    >
      {loc && <p className="text-caption text-fg-subtle tabular-nums">{loc}</p>}
      {chunk ? (
        <Quote>{chunk.text}</Quote>
      ) : citation.kind === 'passage' ? (
        <Missing>{tr('这一段还没解析出来，打开论文后翻到对应页查看。')}</Missing>
      ) : paper.abstract ? (
        <Quote>{paper.abstract}</Quote>
      ) : null}
    </Shell>
  );
}

function FileSource({ projectId, citation }: { projectId: string; citation: Citation }) {
  const files = useQuery({
    queryKey: ['p', projectId, 'files'],
    queryFn: ({ signal }) => api.get<FileObject[]>(`/projects/${projectId}/files`, { signal }),
    staleTime: 30_000,
  });
  const file = files.data?.find((f) => f.id === citation.target);
  const href = withBase(`/api/v1/projects/${projectId}/files/${citation.target}`);
  return (
    <Shell
      citation={citation}
      title={file?.name ?? citation.label}
      sub={file?.path}
      action={<ExternalLink href={href}>{tr('打开文件')}</ExternalLink>}
    >
      {files.isPending && <Skeleton className="h-4 w-32" />}
      {file && (
        <p className="text-caption text-fg-subtle tabular-nums">
          {[file.mime.split(';')[0], formatBytes(file.size)].join(' · ')}
        </p>
      )}
    </Shell>
  );
}

function formatBytes(n: number) {
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)} KB`;
  return `${(n / 1024 / 1024).toFixed(1)} MB`;
}

function MessageSource({
  projectId,
  citation,
  onDone,
}: {
  projectId: string;
  citation: Citation;
  onDone: () => void;
}) {
  const navigate = useNavigate();
  const isDecision = citation.target.startsWith('dec_');
  const msg = useQuery({
    queryKey: ['p', projectId, 'message', citation.target],
    queryFn: ({ signal }) =>
      api.get<Message>(`/projects/${projectId}/messages/${citation.target}`, { signal }),
    enabled: !isDecision,
    staleTime: 60_000,
    retry: false,
  });
  const excerpt = useMemo(
    () =>
      msg.data?.body
        .replace(/```[\s\S]*?```/gu, ' ')
        .replace(/[#>*_`]+/gu, '')
        .replace(/\s+/gu, ' ')
        .trim()
        .slice(0, 280),
    [msg.data?.body],
  );
  const jump = () => {
    onDone();
    const el = findRefElement(citation.target);
    if (el) flashElement(el, prefersReducedMotion());
    else void navigate(goToRefPath(projectId, citation.target));
  };
  return (
    <Shell
      citation={citation}
      title={msg.data ? trServer(msg.data.author.name) : citation.label}
      action={
        <button type="button" className={ACTION_CLS} onClick={jump}>
          {tr('跳到消息')}
          <ArrowUpRight size={16} strokeWidth={1.75} aria-hidden />
        </button>
      }
    >
      {msg.isPending && !isDecision && <Skeleton className="h-10 w-full" />}
      {msg.isError && <Missing>{tr('这条消息你看不到，或已被删除。')}</Missing>}
      {excerpt && <Quote>{excerpt}</Quote>}
    </Shell>
  );
}
