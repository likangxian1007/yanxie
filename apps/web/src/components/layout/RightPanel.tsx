import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate, useLocation, useParams, useSearchParams } from 'react-router';
import { FileText, MessagesSquare, X } from 'lucide-react';
import { useQuery } from '@tanstack/react-query';
import type { DocumentMeta } from '@srh/shared';
import { Badge, IconButton } from '@/components/ui';
import { api } from '@/lib/api';
import { useMeUser } from '@/lib/session';
import { ck } from '@/features/collab-kit/keys';
import { discussionKey, useDiscussionReading } from '@/features/discussion/reading-store';
import { cn } from '@/lib/cn';
import { isProfessionalWorkspace, useLayoutStore } from './layout-store';
import { useMediaQuery } from '@/lib/use-media-query';
import { useFocusTrap } from './focus-trap';
import { DeferredPanel } from './right-panel-loader';
import {
  effectivePanelTab,
  PANEL_VIEW_LABEL,
  togglePanelView,
  visiblePanelTabs,
  type PanelTab,
} from './panel-views';
import { PanelViewsMenu, type PanelOpenItem } from './PanelViewsMenu';
import { PanelTabBar, panelId, tabId, type BarTabView } from './PanelTabBar';
import {
  neighborAfterClose,
  openedTabFromParams,
  openedTabKey,
  paramsForOpenedTab,
  parseOpenedTabKey,
  viewKey,
  type BarTab,
  type OpenedTab,
} from './panel-tabs';
import { PanelResizeHandle } from './PanelResizeHandle';
import { usePanelWidth } from './panel-width';
import { usePanelViews } from './use-panel-views';
import { usePanelThreads } from '@/features/coordinator/use-panel-threads';
import {
  RESOURCE_LABEL,
  parsePreview,
  previewFocusTarget,
} from '@/features/resource-preview/links';

import { readDiscussionReturn, parseDiscussion } from '@/features/discussion/links';
import { tr } from '@/lib/i18n';

const loadDiscussion = () =>
  import('@/features/discussion/TeamDiscussion').then((m) => ({ default: m.TeamDiscussion }));

const INLINE_QUERY = '(min-width: 1280px)';
const loadThreads = () =>
  import('./RightPanelThreads').then((m) => ({ default: m.RightPanelThreads }));
const loadActivity = () =>
  import('./RightPanelActivity').then((m) => ({ default: m.RightPanelActivity }));
const loadTodos = () => import('./RightPanelTodos').then((m) => ({ default: m.RightPanelTodos }));
const loadUsage = () => import('./RightPanelUsage').then((m) => ({ default: m.RightPanelUsage }));
const loadOutputs = () =>
  import('./RightPanelOutputs').then((m) => ({ default: m.RightPanelOutputs }));
const LAZY_TABS = [
  { id: 'todos', load: loadTodos },
  { id: 'activity', load: loadActivity },
  { id: 'usage', load: loadUsage },
  { id: 'outputs', load: loadOutputs },
] as const;
const EMPTY: readonly string[] = [];
/** 「+」里列出的最近文档数 */
const RECENT_DOCS = 5;
const loadPreview = () =>
  import('@/features/resource-preview/ResourcePreview').then((m) => ({
    default: m.ResourcePreview,
  }));

/** 线程标签上的「等你处理」数：只在面板打开后挂载，关着的面板不拉线程数据 */
function WaitingBadge({ projectId }: { projectId: string }) {
  const { waitingOnMe } = usePanelThreads(projectId);
  if (!waitingOnMe) return null;
  return (
    <Badge
      tone="warning"
      animateKey={waitingOnMe}
      className="h-4 px-1.5"
      title={tr('{n} 个线程等你处理', { n: waitingOnMe })}
    >
      {waitingOnMe}
      <span className="sr-only">{tr('个等你处理')}</span>
    </Badge>
  );
}

/**
 * 全局只有一个辅助面板。隐藏保留组件状态，线程草稿不会因切换标签而消失。
 * ≥1280px 时左边缘可拖动调整宽度（按账号记住）；更窄时仍是覆盖式抽屉。
 */
export function RightPanel({ userId }: { userId?: string | undefined } = {}) {
  const { projectId = '' } = useParams();
  const location = useLocation();
  const navigate = useNavigate();
  const [params, setParams] = useSearchParams();
  const requestedOpen = useLayoutStore((s) => s.rightPanelOpen);
  const setOpen = useLayoutStore((s) => s.setRightPanelOpen);
  const preferredTab = useLayoutStore((s) => s.panelTab);
  const setTab = useLayoutStore((s) => s.setPanelTab);
  const inline = useMediaQuery(INLINE_QUERY);
  const blocked = isProfessionalWorkspace(location.pathname);
  const preview = useMemo(() => parsePreview(params.get('preview')), [params]);
  const discussion = parseDiscussion(params.get('discussion'));
  const selectedId = preview || discussion ? null : params.get('thread');
  const open =
    (requestedOpen || Boolean(selectedId) || Boolean(preview) || Boolean(discussion)) && !blocked;
  // 标签顺序与显隐跟账号走；面板打开时才去取
  const { views, setViews } = usePanelViews(open);
  const tabs = visiblePanelTabs(views);
  // URL 直接决定深链接视图，避免快速后退时 React 合并更新跳过中间 effect。
  const tab = discussion
    ? 'discussion'
    : preview
      ? 'preview'
      : selectedId
        ? 'threads'
        : effectivePanelTab(preferredTab, views);
  const me = useMeUser();
  const storedOpened = useLayoutStore((s) => s.openedTabs[projectId] ?? EMPTY);
  const openPanelTab = useLayoutStore((s) => s.openPanelTab);
  const closePanelTab = useLayoutStore((s) => s.closePanelTab);
  const urlTab = useMemo(() => openedTabFromParams(params), [params]);
  const urlTabKey = urlTab ? openedTabKey(urlTab) : null;
  // 地址栏打开的讨论 / 预览记成一个标签（深链接、通知跳进来也一样），之后切走还在
  useEffect(() => {
    if (urlTabKey && projectId && !blocked) openPanelTab(projectId, urlTabKey);
  }, [urlTabKey, projectId, blocked, openPanelTab]);
  const openedKeys = useMemo(
    () =>
      urlTabKey && !storedOpened.includes(urlTabKey) ? [...storedOpened, urlTabKey] : storedOpened,
    [storedOpened, urlTabKey],
  );
  const activeKey =
    urlTabKey ?? viewKey(tab === 'discussion' || tab === 'preview' ? 'threads' : tab);
  // 文档列表只在「+」菜单打开时去取；标签上的文档名先用缓存（文档页、动态面板也会填这份缓存）
  const [menuOpen, setMenuOpen] = useState(false);
  const docsQuery = useQuery({
    queryKey: ck.docs(projectId),
    queryFn: ({ signal }) => api.get<DocumentMeta[]>(`/projects/${projectId}/docs`, { signal }),
    enabled: open && menuOpen && Boolean(projectId),
    staleTime: 30_000,
  });
  const docList = Array.isArray(docsQuery.data) ? docsQuery.data : [];
  const readingSeen = useDiscussionReading((s) => s.seen);
  const readingLatest = useDiscussionReading((s) => s.latest);
  const openedLabel = (t: OpenedTab): string => {
    if (t.kind === 'discussion') return t.scope === 'project' ? tr('团队讨论') : tr('线程讨论');
    if (t.type === 'doc') {
      const title = docList.find((d) => d.id === t.id)?.title;
      if (title) return title;
    }
    return tr('{value}预览', { value: RESOURCE_LABEL[t.type] });
  };
  const barItems: BarTabView[] = [
    ...tabs.map((view): BarTabView => {
      const barTab: BarTab = { key: viewKey(view), kind: 'view', view };
      return {
        tab: barTab,
        label: PANEL_VIEW_LABEL[view](),
        closable: view !== 'threads',
        badge: view === 'threads' && open ? <WaitingBadge projectId={projectId} /> : undefined,
      };
    }),
    ...openedKeys.flatMap((key): BarTabView[] => {
      const t = parseOpenedTabKey(key);
      if (!t) return [];
      const label = openedLabel(t);
      const rk =
        t.kind === 'discussion'
          ? discussionKey(me?.id, projectId, t.scope === 'project' ? null : t.scope)
          : null;
      return [
        {
          tab: { key, kind: 'opened', tab: t },
          label,
          title: label,
          closable: true,
          unread: rk ? Boolean(readingLatest[rk] && readingLatest[rk] !== readingSeen[rk]) : false,
        },
      ];
    }),
  ];
  const panelRef = useRef<HTMLDivElement>(null);
  const resizable = inline && open;
  const settingsRoute = /\/settings\/?$/u.test(location.pathname);
  const size = usePanelWidth(userId, resizable, settingsRoute ? 224 : undefined);
  const previewWidth = useCallback((width: number) => {
    if (panelRef.current) panelRef.current.style.width = `${width}px`;
  }, []);

  const clearThread = useCallback(() => {
    if (!params.has('thread') && !params.has('preview') && !params.has('discussion')) return;
    const next = new URLSearchParams(params);
    next.delete('thread');
    next.delete('threadTab');
    next.delete('preview');
    next.delete('discussion');
    setParams(next, { state: location.state });
  }, [params, setParams, location.state]);
  const close = () => {
    if (discussion && readDiscussionReturn(location.state, location.pathname, discussion)) {
      void navigate(-1);
      return;
    }
    setOpen(false);
    clearThread();
    if (inline)
      (
        document.querySelector<HTMLElement>('[data-discussion-trigger]') ??
        previewFocusTarget() ??
        document.querySelector<HTMLElement>('[data-panel-trigger]')
      )?.focus();
  };
  useFocusTrap(panelRef, open && !inline, close, {
    restoreFocus: () =>
      document.querySelector<HTMLElement>('[data-discussion-trigger]') ??
      previewFocusTarget() ??
      document.querySelector<HTMLElement>('[data-panel-trigger]'),
  });

  // 链接和浏览器前进后退以 URL 为准；仅 URL 改变才自动打开，手动关闭不会被反向拉开。
  useEffect(() => {
    if (selectedId && !blocked) {
      setTab('threads');
    }
  }, [selectedId, location.key, blocked, setTab]);
  useEffect(() => {
    if (!discussion || (!params.has('thread') && !params.has('preview'))) return;
    const next = new URLSearchParams(params);
    next.delete('thread');
    next.delete('threadTab');
    next.delete('preview');
    setParams(next, { replace: true, state: location.state });
  }, [discussion, params, setParams, location.state]);
  useEffect(() => {
    if (discussion || !preview || !params.has('thread')) return;
    const next = new URLSearchParams(params);
    next.delete('thread');
    next.delete('threadTab');
    setParams(next, { replace: true, state: location.state });
  }, [discussion, preview, params, setParams, location.state]);
  useEffect(() => {
    if (blocked) setOpen(false);
  }, [blocked, setOpen]);

  const select = (id: string | null) => {
    const next = new URLSearchParams(params);
    next.delete('preview');
    next.delete('discussion');
    if (id) next.set('thread', id);
    else next.delete('thread');
    next.delete('threadTab');
    setParams(next, { state: location.state });
  };
  const changeTab = (next: PanelTab) => {
    setTab(next);
    setOpen(true);
    if (next !== 'threads' || preview || discussion) clearThread();
  };
  const showOpened = (t: OpenedTab) => {
    setOpen(true);
    setParams(paramsForOpenedTab(params, t), { state: location.state });
  };
  const selectKey = (key: string) => {
    const opened = parseOpenedTabKey(key);
    if (opened) showOpened(opened);
    else changeTab(key.slice('view:'.length) as PanelTab);
  };
  const closeKey = (key: string) => {
    const keys = barItems.map((i) => i.tab.key);
    const next = key === activeKey ? neighborAfterClose(keys, key) : null;
    if (parseOpenedTabKey(key)) closePanelTab(projectId, key);
    else setViews(togglePanelView(views, key.slice('view:'.length) as PanelTab));
    if (next) selectKey(next);
    else if (key === activeKey) changeTab('threads');
    // 焦点留在标签栏里，键盘关完还能接着操作
    window.requestAnimationFrame(() =>
      document.getElementById(tabId(next ?? viewKey('threads')))?.focus({ preventScroll: true }),
    );
  };
  const recentDocs = docList
    .filter((d) => d.kind === 'doc' || !d.kind)
    .slice()
    .sort((a, b) => ((a.updatedAt ?? '') < (b.updatedAt ?? '') ? 1 : -1))
    .slice(0, RECENT_DOCS);
  const discussionScopes: OpenedTab[] = [
    { kind: 'discussion', scope: 'project' },
    ...(selectedId ? [{ kind: 'discussion', scope: selectedId } as OpenedTab] : []),
  ];
  const openItems: PanelOpenItem[] = [
    ...discussionScopes.map((t) => ({
      key: openedTabKey(t),
      label: openedLabel(t),
      icon: <MessagesSquare size={14} strokeWidth={1.75} />,
      opened: openedKeys.includes(openedTabKey(t)),
      onSelect: () => showOpened(t),
    })),
    ...recentDocs.map((d) => {
      const t: OpenedTab = { kind: 'preview', type: 'doc', id: d.id };
      return {
        key: openedTabKey(t),
        label: d.title || tr('未命名文档'),
        icon: <FileText size={14} strokeWidth={1.75} />,
        opened: openedKeys.includes(openedTabKey(t)),
        onSelect: () => showOpened(t),
      };
    }),
  ];

  return (
    <>
      {open && !inline && (
        <div
          aria-hidden
          className="fixed inset-0 z-overlay bg-overlay backdrop-blur-[2px]"
          onClick={close}
        />
      )}
      <div
        ref={panelRef}
        hidden={!open}
        role={open ? (inline ? 'complementary' : 'dialog') : undefined}
        aria-label={tr('辅助面板')}
        aria-modal={!inline && open ? true : undefined}
        tabIndex={-1}
        style={inline ? { width: size.width } : undefined}
        className={cn(
          // kk-allow: 面板容器（tabIndex -1）只做程序聚焦的落点，可操作的控件都有自己的焦点环
          'chrome flex h-full min-h-0 shrink-0 flex-col border-l border-line outline-none',
          !open && 'hidden',
          inline
            ? 'relative w-(--panel-w)'
            : 'fixed inset-y-0 right-0 z-modal w-[min(var(--panel-w),100vw)] shadow-lg pb-[env(safe-area-inset-bottom)]',
        )}
      >
        {resizable && (
          <PanelResizeHandle
            width={size.width}
            bounds={size.bounds}
            onPreview={previewWidth}
            onCommit={(width) => {
              previewWidth(width);
              size.commit(width);
            }}
            onReset={() => {
              size.reset();
            }}
          />
        )}
        <div className="flex h-(--topbar-h) shrink-0 items-center justify-between gap-2 border-b border-line px-3">
          <PanelTabBar
            items={barItems}
            activeKey={activeKey}
            onSelect={selectKey}
            onClose={closeKey}
            trailing={
              <PanelViewsMenu
                views={views}
                onChange={setViews}
                openItems={openItems}
                onShowView={changeTab}
                onOpenChange={setMenuOpen}
              />
            }
          />
          <IconButton
            label={tr('关闭辅助面板')}
            size="sm"
            className="max-md:size-11"
            onClick={close}
          >
            <X strokeWidth={1.75} aria-hidden />
          </IconButton>
        </div>
        {open && urlTabKey && (
          <div
            id={panelId(urlTabKey)}
            role="tabpanel"
            aria-labelledby={tabId(urlTabKey)}
            className="flex min-h-0 flex-1 flex-col"
          >
            {discussion ? (
              <DeferredPanel
                key={`${projectId}:discussion:${discussion}`}
                active
                load={loadDiscussion}
                componentProps={{ projectId, scope: discussion }}
              />
            ) : preview ? (
              <DeferredPanel
                key={`${projectId}:${preview.type}:${preview.id}`}
                active
                load={loadPreview}
                componentProps={{ projectId, resource: preview }}
              />
            ) : null}
          </div>
        )}
        <div
          id="aux-panel-threads"
          role="tabpanel"
          aria-labelledby="aux-tab-threads"
          hidden={tab !== 'threads'}
          className={cn(
            'min-h-0 flex-1 bg-surface',
            tab === 'threads' ? 'flex flex-col' : 'hidden',
          )}
        >
          <DeferredPanel
            active={open && tab === 'threads'}
            load={loadThreads}
            componentProps={{ projectId, selectedId, onSelect: select }}
          />
        </div>
        {LAZY_TABS.map(({ id, load }) => (
          <div
            key={id}
            id={`aux-panel-${id}`}
            role="tabpanel"
            aria-labelledby={`aux-tab-${id}`}
            hidden={tab !== id}
            className={cn('min-h-0 flex-1 bg-surface', tab === id ? 'flex flex-col' : 'hidden')}
          >
            {open && tab === id && (
              <DeferredPanel
                key={`${projectId}:${id}`}
                active
                load={load}
                componentProps={{ projectId }}
              />
            )}
          </div>
        ))}
      </div>
    </>
  );
}
