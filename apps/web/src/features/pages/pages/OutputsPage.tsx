import { useMemo, useState } from 'react';
import { Link } from 'react-router';
import {
  AppWindow,
  ChevronDown,
  FileText,
  FlaskConical,
  Image as ImageIcon,
  LayoutGrid,
  Link2,
  List,
  MessagesSquare,
  Package,
  Paperclip,
  Presentation,
} from 'lucide-react';
import type { OutputItem } from '@srh/shared';
import { Button, EmptyState, RelativeTime, Select, Skeleton } from '@/components/ui';
import { Page, PageTitle } from '@/components/layout/Page';
import { cn } from '@/lib/cn';
import { tr } from '@/lib/i18n';
import { fileInlineUrl } from '@/lib/image-attachments';
import { outputHref } from '@/lib/outputs';
import { useProjectId } from '@/lib/project';
import { usePagePanel, useProjectOutputs } from '../api';

/**
 * 课题产出库：agent 在各线程里交付的页面、图片、文件，按线程分组。
 * 版式参考 DSH Project 的 Artifacts 视图：分组可折叠、类型筛选、网格 / 列表切换。
 */
type Kind = 'page' | 'image' | 'file' | 'other';
type Filter = 'all' | Kind;

const KIND_LABEL: Record<Kind, string> = {
  page: tr('页面'),
  image: tr('图片'),
  file: tr('文件'),
  other: tr('其他'),
};

function kindOf(o: OutputItem): Kind {
  if (o.kind === 'page') return 'page';
  if (o.kind === 'file') return o.mime?.startsWith('image/') ? 'image' : 'file';
  return 'other';
}

function OutputIcon({ o, size, className }: { o: OutputItem; size: number; className: string }) {
  const props = { size, strokeWidth: 1.5, className, 'aria-hidden': true } as const;
  const k = kindOf(o);
  if (k === 'page') return <AppWindow {...props} />;
  if (k === 'image') return <ImageIcon {...props} />;
  if (k === 'file') return <Paperclip {...props} />;
  switch (o.kind) {
    case 'link':
      return <Link2 {...props} />;
    case 'document':
      return <FileText {...props} />;
    case 'report':
      return <Presentation {...props} />;
    case 'experiment':
    case 'research':
      return <FlaskConical {...props} />;
    default:
      return <Package {...props} />;
  }
}

const TAG_CLS: Record<Kind, string> = {
  page: 'bg-accent-soft text-accent-text',
  image: 'bg-subtle text-fg-muted',
  file: 'bg-subtle text-fg-muted',
  other: 'bg-subtle text-fg-muted',
};

interface Group {
  key: string;
  threadId: string | null;
  title: string;
  items: OutputItem[];
  latest: string;
}

/** 同一页面、同一文件被多条消息附上时只留最新一条 */
export function dedupe(items: OutputItem[]): OutputItem[] {
  const seen = new Set<string>();
  return items.filter((o) => {
    const k = `${o.kind}:${o.ref}`;
    if (seen.has(k)) return false;
    seen.add(k);
    return true;
  });
}

export function OutputTile({
  pid,
  o,
  view,
  activePage,
  onOpenPage,
}: {
  pid: string;
  o: OutputItem;
  view: 'grid' | 'list';
  activePage: string | null;
  onOpenPage: (id: string) => void;
}) {
  const k = kindOf(o);
  const when = o.updatedAt ?? o.createdAt;
  const tag = (
    <span className={cn('rounded px-1.5 py-0.5 text-caption', TAG_CLS[k])}>
      {k === 'other' ? tr('其他') : KIND_LABEL[k]}
      {k === 'page' && o.pageVersion && o.pageVersion > 1 ? ` · v${o.pageVersion}` : ''}
    </span>
  );
  const body =
    view === 'grid' ? (
      <>
        <div
          className={cn(
            'flex aspect-16/10 w-full items-center justify-center overflow-hidden rounded-md border border-line bg-subtle',
            k === 'page' && 'bg-accent-soft/50',
          )}
        >
          {k === 'image' ? (
            <img
              src={fileInlineUrl(pid, o.ref)}
              alt=""
              loading="lazy"
              className="h-full w-full object-cover"
            />
          ) : (
            <OutputIcon o={o} size={28} className="text-fg-subtle" />
          )}
        </div>
        <div className="mt-2 min-w-0">
          <p className="truncate text-small font-medium text-fg" title={o.title}>
            {o.title}
          </p>
          <div className="mt-1 flex items-center gap-2 text-caption text-fg-muted">
            {tag}
            <RelativeTime iso={when} />
          </div>
        </div>
      </>
    ) : (
      <>
        <OutputIcon o={o} size={16} className="shrink-0 text-fg-subtle" />
        <span className="min-w-0 flex-1 truncate text-small text-fg" title={o.title}>
          {o.title}
        </span>
        {tag}
        <RelativeTime
          iso={when}
          className="hidden w-20 shrink-0 text-right text-caption text-fg-muted sm:block"
        />
      </>
    );
  const cls = cn(
    'group text-left transition-colors duration-(--dur-fast)',
    view === 'grid'
      ? 'block rounded-lg border border-line bg-surface p-2 shadow-xs hover:border-line-strong'
      : 'flex items-center gap-3 rounded-md px-2 py-2 hover:bg-subtle',
    k === 'page' && activePage === o.ref && 'border-accent ring-1 ring-accent/30',
  );
  if (k === 'page') {
    return (
      <button type="button" className={cn(cls, 'w-full')} onClick={() => onOpenPage(o.ref)}>
        {body}
      </button>
    );
  }
  if (k === 'image') {
    return (
      <a className={cls} href={fileInlineUrl(pid, o.ref)} target="_blank" rel="noreferrer">
        {body}
      </a>
    );
  }
  const { href, external } = outputHref(pid, o);
  if (external || href.startsWith('#'))
    return (
      <a className={cls} href={href} target="_blank" rel="noreferrer noopener">
        {body}
      </a>
    );
  return (
    <Link className={cls} to={href}>
      {body}
    </Link>
  );
}

export function OutputsPage() {
  const pid = useProjectId();
  const query = useProjectOutputs(pid);
  const { pageId, open } = usePagePanel();
  const [filter, setFilter] = useState<Filter>('all');
  const [view, setView] = useState<'grid' | 'list'>('grid');
  const [collapsed, setCollapsed] = useState<Set<string>>(() => new Set());

  const groups = useMemo<Group[]>(() => {
    const items = dedupe(query.data ?? []).filter((o) => filter === 'all' || kindOf(o) === filter);
    const map = new Map<string, Group>();
    for (const o of items) {
      const key = o.threadId ?? 'timeline';
      let g = map.get(key);
      if (!g) {
        g = {
          key,
          threadId: o.threadId,
          title: o.threadId ? (o.threadTitle ?? tr('线程')) : tr('协作台'),
          items: [],
          latest: o.updatedAt ?? o.createdAt,
        };
        map.set(key, g);
      }
      g.items.push(o);
      const when = o.updatedAt ?? o.createdAt;
      if (when > g.latest) g.latest = when;
    }
    return [...map.values()].sort((a, b) => (a.latest < b.latest ? 1 : -1));
  }, [query.data, filter]);

  const total = groups.reduce((n, g) => n + g.items.length, 0);
  const toggle = (key: string) =>
    setCollapsed((prev) => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });

  return (
    <Page width="full" className="max-w-6xl">
      <PageTitle>{tr('产出')}</PageTitle>
      <div className="mb-4 flex flex-wrap items-center gap-2">
        <h1 className="me-auto text-title font-semibold text-fg">
          {tr('产出')}
          {query.data && <span className="ms-2 text-small font-normal text-fg-muted">{total}</span>}
        </h1>
        <Select
          size="sm"
          aria-label={tr('类型')}
          wrapperClassName="w-auto"
          className="w-auto"
          value={filter}
          onChange={(e) => setFilter(e.target.value as Filter)}
          options={[
            { value: 'all', label: tr('全部类型') },
            { value: 'page', label: tr('页面') },
            { value: 'image', label: tr('图片') },
            { value: 'file', label: tr('文件') },
            { value: 'other', label: tr('其他') },
          ]}
        />
        <div
          className="flex rounded-md border border-line p-0.5"
          role="group"
          aria-label={tr('显示方式')}
        >
          {(
            [
              ['grid', LayoutGrid, tr('网格')],
              ['list', List, tr('列表')],
            ] as const
          ).map(([v, Icon, label]) => (
            <button
              key={v}
              type="button"
              aria-pressed={view === v}
              aria-label={label}
              title={label}
              onClick={() => setView(v)}
              className={cn(
                'inline-flex size-7 items-center justify-center rounded text-fg-muted',
                view === v ? 'bg-subtle text-fg' : 'hover:text-fg',
              )}
            >
              <Icon size={15} />
            </button>
          ))}
        </div>
      </div>

      {query.isPending ? (
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4" aria-busy="true">
          {[0, 1, 2, 3].map((i) => (
            <Skeleton key={i} className="aspect-16/10 w-full" />
          ))}
        </div>
      ) : query.isError ? (
        <div className="flex flex-col items-start gap-3 rounded-lg border border-line bg-danger-soft p-4 text-small text-danger">
          <p>{tr('产出没能加载出来：{message}', { message: query.error.message })}</p>
          <Button size="sm" variant="secondary" onClick={() => void query.refetch()}>
            {tr('重试')}
          </Button>
        </div>
      ) : groups.length === 0 ? (
        <EmptyState
          framed
          icon={Package}
          tone="agent"
          title={filter === 'all' ? tr('还没有产出') : tr('没有这类产出')}
          description={tr(
            'AI 在线程里交付的交互页面、图片和文件会按线程汇总在这里。可以在线程里让 AI「做一个可交互的页面」，比如数据看板或参数计算器。',
          )}
        />
      ) : (
        <div className="space-y-5">
          {groups.map((g) => {
            const isCollapsed = collapsed.has(g.key);
            return (
              <section key={g.key} aria-label={g.title}>
                <div className="mb-2 flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => toggle(g.key)}
                    aria-expanded={!isCollapsed}
                    className="flex min-w-0 items-center gap-1.5 rounded px-1 py-0.5 text-small font-medium text-fg hover:bg-subtle"
                  >
                    <ChevronDown
                      size={15}
                      className={cn(
                        'shrink-0 text-fg-subtle transition-transform duration-(--dur-fast)',
                        isCollapsed && '-rotate-90',
                      )}
                      aria-hidden
                    />
                    <span className="truncate">{g.title}</span>
                    <span className="shrink-0 font-normal text-fg-muted">{g.items.length}</span>
                  </button>
                  {g.threadId && (
                    <Link
                      to={`/p/${pid}/threads/${g.threadId}`}
                      className="ms-auto inline-flex shrink-0 items-center gap-1 text-caption text-fg-muted hover:text-fg"
                    >
                      <MessagesSquare size={13} aria-hidden />
                      {tr('打开线程')}
                    </Link>
                  )}
                </div>
                {!isCollapsed &&
                  (view === 'grid' ? (
                    <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4">
                      {g.items.map((o) => (
                        <OutputTile
                          key={o.id}
                          pid={pid}
                          o={o}
                          view="grid"
                          activePage={pageId}
                          onOpenPage={open}
                        />
                      ))}
                    </div>
                  ) : (
                    <div className="divide-y divide-line rounded-lg border border-line bg-surface px-1">
                      {g.items.map((o) => (
                        <OutputTile
                          key={o.id}
                          pid={pid}
                          o={o}
                          view="list"
                          activePage={pageId}
                          onOpenPage={open}
                        />
                      ))}
                    </div>
                  ))}
              </section>
            );
          })}
        </div>
      )}
    </Page>
  );
}
