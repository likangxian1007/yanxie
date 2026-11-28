import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import {
  ExternalLink,
  History,
  Maximize2,
  Minimize2,
  RotateCw,
  Share2,
  Table2,
  X,
} from 'lucide-react';
import { IconButton, Popover, RelativeTime, Select, Skeleton } from '@/components/ui';
import { cn } from '@/lib/cn';
import { tr } from '@/lib/i18n';
import { pageKey, pageRawUrl, usePageDetail, usePagePanel, usePageVersion } from '../api';
import { PageShareBox, PageSubmissionsView, usePanelSubmitBridge } from './PageData';

/**
 * 沙箱权限：允许脚本、表单、弹窗和下载，但不给 allow-same-origin，
 * 所以页面是不透明源（opaque origin）：读不到研协的 Cookie、localStorage，也调不了带登录态的接口。
 */
export const PAGE_SANDBOX =
  'allow-scripts allow-forms allow-popups allow-popups-to-escape-sandbox allow-modals allow-downloads';

/** 在沙箱 iframe 里跑一版页面 HTML。 */
export function SandboxedPage({
  html,
  title,
  reloadKey,
  className,
}: {
  html: string;
  title: string;
  reloadKey?: number;
  className?: string;
}) {
  return (
    <iframe
      key={reloadKey}
      title={title}
      srcDoc={html}
      sandbox={PAGE_SANDBOX}
      referrerPolicy="no-referrer"
      allow="fullscreen; clipboard-write"
      className={cn('block h-full w-full border-0 bg-white', className)}
    />
  );
}

/**
 * 聊天旁的页面面板：地址栏带 ?page=pg_… 时出现。
 * 桌面在主内容右侧并排（聊天还能继续用），窄屏铺满全屏。
 */
export function PageViewerPanel({ projectId }: { projectId: string | null | undefined }) {
  const pid = projectId ?? '';
  const { pageId, version, open, close } = usePagePanel();
  const detail = usePageDetail(pid, pageId);
  const latest = detail.data?.latestVersion ?? null;
  const current = version ?? latest;
  const content = usePageVersion(pid, pageId, current);
  const [wide, setWide] = useState(false);
  const [reloadKey, setReloadKey] = useState(0);
  const panelRef = useRef<HTMLElement>(null);
  const [dataFor, setDataFor] = useState<string | null>(null);
  const showData = !!pageId && dataFor === pageId;
  const setShowData = (f: (v: boolean) => boolean) => setDataFor(f(showData) ? pageId : null);
  const qc = useQueryClient();
  const refreshData = useCallback(() => {
    if (pageId) void qc.invalidateQueries({ queryKey: pageKey(pid, pageId) });
  }, [qc, pid, pageId]);
  usePanelSubmitBridge(pid, pageId, refreshData);

  useEffect(() => {
    if (!pageId) return;
    const onKey = (e: KeyboardEvent) => {
      if (
        e.key === 'Escape' &&
        !e.defaultPrevented &&
        !document.querySelector('[aria-modal="true"]')
      )
        close();
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [pageId, close]);

  useEffect(() => {
    if (pageId) panelRef.current?.focus();
  }, [pageId]);

  const options = useMemo(
    () =>
      (detail.data?.versions ?? []).map((v) => ({
        value: String(v.version),
        label:
          v.version === latest
            ? tr('第 {n} 版（最新）', { n: v.version })
            : tr('第 {n} 版', { n: v.version }),
      })),
    [detail.data?.versions, latest],
  );

  if (!pid || !pageId) return null;
  const meta = detail.data?.versions.find((v) => v.version === current);
  const title = detail.data?.title ?? tr('页面');

  return (
    <aside
      ref={panelRef}
      tabIndex={-1}
      aria-label={tr('页面：{title}', { title })}
      data-page-panel
      className={cn(
        'flex flex-col bg-surface outline-none',
        // 窄屏：铺满
        'fixed inset-0 z-modal',
        // 桌面：主内容右侧并排
        'lg:relative lg:inset-auto lg:z-auto lg:h-full lg:shrink-0 lg:border-l lg:border-line',
        wide ? 'lg:w-[min(1100px,70vw)]' : 'lg:w-[min(760px,50vw)]',
      )}
    >
      <header className="flex items-center gap-2 border-b border-line px-3 py-2">
        <div className="min-w-0 flex-1">
          <h2 className="truncate text-body font-medium text-fg" title={title}>
            {detail.isLoading ? <Skeleton className="h-4 w-40" /> : title}
          </h2>
          {meta && (
            <p className="truncate text-caption text-fg-muted">
              {meta.createdBy.name} · <RelativeTime iso={meta.createdAt} />
              {meta.note ? ` · ${meta.note}` : ''}
            </p>
          )}
        </div>
        {options.length > 1 && (
          <div className="flex items-center gap-1">
            <History size={14} className="hidden text-fg-subtle sm:block" aria-hidden />
            <Select
              size="sm"
              aria-label={tr('切换版本')}
              wrapperClassName="w-auto"
              className="w-auto"
              value={String(current ?? '')}
              options={options}
              onChange={(e) => {
                const v = Number(e.target.value);
                open(pageId, v === latest ? null : v);
              }}
            />
          </div>
        )}
        {detail.data && (
          <button
            type="button"
            aria-pressed={showData}
            title={tr('收到的数据')}
            onClick={() => setShowData((v) => !v)}
            className={cn(
              'inline-flex h-8 items-center gap-1 rounded-md px-2 text-small text-fg-muted hover:bg-subtle hover:text-fg',
              showData && 'bg-subtle text-fg',
            )}
          >
            <Table2 size={15} aria-hidden />
            <span>{detail.data.submissionCount}</span>
          </button>
        )}
        {detail.data && (
          <Popover
            label={tr('分享')}
            align="end"
            trigger={
              <IconButton label={tr('分享')} size="sm">
                <Share2 size={15} className={detail.data.shareToken ? 'text-accent' : undefined} />
              </IconButton>
            }
          >
            <PageShareBox pid={pid} page={detail.data} />
          </Popover>
        )}
        <IconButton label={tr('重新加载')} size="sm" onClick={() => setReloadKey((k) => k + 1)}>
          <RotateCw size={15} />
        </IconButton>
        <IconButton
          label={wide ? tr('收窄') : tr('加宽')}
          size="sm"
          className="hidden lg:inline-flex"
          onClick={() => setWide((w) => !w)}
        >
          {wide ? <Minimize2 size={15} /> : <Maximize2 size={15} />}
        </IconButton>
        <a
          href={pageRawUrl(pid, pageId, current)}
          target="_blank"
          rel="noreferrer noopener"
          aria-label={tr('在新标签页打开')}
          title={tr('在新标签页打开')}
          className="inline-flex size-8 items-center justify-center rounded-md text-fg-muted hover:bg-subtle hover:text-fg"
        >
          <ExternalLink size={15} />
        </a>
        <IconButton label={tr('关闭')} size="sm" onClick={close}>
          <X size={16} />
        </IconButton>
      </header>
      <div className="relative min-h-0 flex-1 bg-white">
        {showData && detail.data ? (
          <PageSubmissionsView pid={pid} page={detail.data} />
        ) : detail.isError || content.isError ? (
          <div className="flex h-full items-center justify-center p-6 text-center text-small text-fg-muted">
            {tr('页面打不开：可能已被删除，或你没有权限查看。')}
          </div>
        ) : content.data ? (
          <SandboxedPage html={content.data.html} title={title} reloadKey={reloadKey} />
        ) : (
          <div className="space-y-3 p-4">
            <Skeleton className="h-6 w-1/2" />
            <Skeleton className="h-40 w-full" />
            <Skeleton className="h-4 w-3/4" />
          </div>
        )}
      </div>
    </aside>
  );
}
