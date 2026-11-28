import { useEffect, useRef, useState, type KeyboardEvent, type ReactNode } from 'react';
import { AnimatePresence, LayoutGroup, motion } from 'motion/react';
import {
  Activity,
  BookOpen,
  ChartColumn,
  FileText,
  FlaskConical,
  ListChecks,
  ListTree,
  MessagesSquare,
  Presentation,
  Shapes,
  X,
} from 'lucide-react';
import { cn } from '@/lib/cn';
import { tr } from '@/lib/i18n';
import { useMotionPreset } from '@/lib/motion';
import type { ResourceType } from '@/features/resource-preview/links';
import { neighborBarKey, type BarTab } from './panel-tabs';
import type { PanelTab } from './panel-views';

const RESOURCE_ICON: Record<ResourceType, typeof FileText> = {
  doc: FileText,
  paper: BookOpen,
  experiment: FlaskConical,
  report: Presentation,
};

export interface BarTabView {
  tab: BarTab;
  label: string;
  /** 悬停看到的完整名字（标签里放不下时） */
  title?: string;
  closable: boolean;
  /** 讨论有新消息 */
  unread?: boolean;
  badge?: ReactNode;
}

const VIEW_ICON: Record<PanelTab, typeof FileText> = {
  threads: ListTree,
  todos: ListChecks,
  activity: Activity,
  usage: ChartColumn,
  outputs: Shapes,
};

export function barTabIcon(tab: BarTab): ReactNode {
  const Icon =
    tab.kind === 'view'
      ? VIEW_ICON[tab.view]
      : tab.tab.kind === 'discussion'
        ? MessagesSquare
        : RESOURCE_ICON[tab.tab.type];
  return <Icon size={14} strokeWidth={1.75} aria-hidden className="shrink-0" />;
}

/**
 * 辅助面板顶部的标签栏：常驻视图 + 打开的标签排成一条，选中块用 layoutId 在标签之间滑动，
 * 新标签从「+」那一侧长出来、其余标签平移让位，关掉时收起、邻居补位（全部只动 transform / opacity）。
 * 放不下时先把没选中的标签收成图标（名字留给读屏和悬停提示，信息不丢），还放不下再横向滚动，
 * 两端渐隐提示还有内容，当前标签自动滚进视野。
 */
export function PanelTabBar({
  items,
  activeKey,
  onSelect,
  onClose,
  trailing,
}: {
  items: readonly BarTabView[];
  activeKey: string;
  onSelect: (key: string) => void;
  onClose: (key: string) => void;
  /** 标签后面紧跟的「+」 */
  trailing: ReactNode;
}) {
  const { spring, reduced } = useMotionPreset();
  const scrollerRef = useRef<HTMLDivElement>(null);
  const [edges, setEdges] = useState({ left: false, right: false });
  const [compact, setCompact] = useState(false);
  /** 展开（带名字）时需要的宽度；收成图标后用它判断空间够了没有，够了再展开，避免来回抖 */
  const fullWidth = useRef(0);
  const keys = items.map((i) => i.tab.key);
  const signature = items.map((i) => `${i.tab.key}:${i.label}`).join('|');

  // 标签增减、改名时重新按「带名字」量一次（渲染期间比对，免得 effect 里再 setState 多渲染一轮）
  const [measuredFor, setMeasuredFor] = useState(signature);
  if (measuredFor !== signature) {
    setMeasuredFor(signature);
    setCompact(false);
  }
  useEffect(() => {
    fullWidth.current = 0;
  }, [signature]);

  // 两端渐隐：只在真的有被挡住的内容时出现；同时决定要不要收成图标
  useEffect(() => {
    const el = scrollerRef.current;
    if (!el) return;
    const update = () => {
      const left = el.scrollLeft > 2;
      const right = el.scrollLeft + el.clientWidth < el.scrollWidth - 2;
      setEdges((e) => (e.left === left && e.right === right ? e : { left, right }));
      setCompact((c) => {
        if (!c) {
          if (el.scrollWidth > el.clientWidth + 1) {
            fullWidth.current = el.scrollWidth;
            return true;
          }
          return false;
        }
        return fullWidth.current > el.clientWidth + 1;
      });
    };
    update();
    el.addEventListener('scroll', update, { passive: true });
    // 测试环境（jsdom）没有 ResizeObserver
    const ro = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(update);
    ro?.observe(el);
    if (el.firstElementChild) ro?.observe(el.firstElementChild);
    return () => {
      el.removeEventListener('scroll', update);
      ro?.disconnect();
    };
  }, []);

  // 当前标签滚进视野（新开的标签在最右边，常常被挡住）
  useEffect(() => {
    const el = document.getElementById(tabId(activeKey));
    el?.scrollIntoView?.({
      block: 'nearest',
      inline: 'nearest',
      behavior: reduced ? 'auto' : 'smooth',
    });
  }, [activeKey, reduced]);

  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    const current = (event.target as HTMLElement).dataset.tabKey;
    if (!current) return;
    if (event.key === 'Delete' || event.key === 'Backspace') {
      const item = items.find((i) => i.tab.key === current);
      if (!item?.closable) return;
      event.preventDefault();
      onClose(current);
      return;
    }
    const next = neighborBarKey(keys, current, event.key);
    if (!next) return;
    event.preventDefault();
    onSelect(next);
    document.getElementById(tabId(next))?.focus();
  };

  const fade = edges.left || edges.right;
  // 遮罩只看透明度，颜色本身无所谓；用 var 拼出来，两端各渐隐 24px
  const solid = 'var(--fg)';
  const mask = `linear-gradient(to right, ${edges.left ? 'transparent' : solid} 0, ${solid} 24px, ${solid} calc(100% - 24px), ${edges.right ? 'transparent' : solid} 100%)`;

  return (
    <div className="flex min-w-0 flex-1 items-center gap-1">
      <div
        ref={scrollerRef}
        className="min-w-0 scroll-px-6 overflow-x-auto overscroll-x-contain [scrollbar-width:none]"
        style={fade ? { maskImage: mask, WebkitMaskImage: mask } : undefined}
      >
        <LayoutGroup id="aux-panel-tabs">
          <div
            role="tablist"
            aria-label={tr('辅助面板内容')}
            onKeyDown={onKeyDown}
            className="flex w-max items-center gap-0.5 rounded-md bg-muted/60 p-0.5"
          >
            <AnimatePresence initial={false} mode="popLayout">
              {items.map((item) => {
                const { tab } = item;
                const active = tab.key === activeKey;
                return (
                  <motion.div
                    key={tab.key}
                    layout="position"
                    initial={{ opacity: 0, scale: 0.9 }}
                    animate={{ opacity: 1, scale: 1 }}
                    exit={{ opacity: 0, scale: 0.9 }}
                    transition={spring.snappy}
                    style={{ originX: 1 }}
                    className="group relative flex shrink-0 items-center"
                  >
                    {active && (
                      <motion.span
                        layoutId="aux-tab-active"
                        transition={spring.snappy}
                        aria-hidden
                        className="absolute inset-0 rounded-sm bg-surface shadow-xs ring-1 ring-line dark:bg-muted"
                      />
                    )}
                    <button
                      type="button"
                      role="tab"
                      id={tabId(tab.key)}
                      data-tab-key={tab.key}
                      aria-controls={panelId(tab.key)}
                      aria-selected={active}
                      tabIndex={active ? 0 : -1}
                      title={compact && !active ? item.label : item.title}
                      onClick={() => onSelect(tab.key)}
                      onAuxClick={(e) => {
                        // 中键关闭，和浏览器标签一致
                        if (e.button !== 1 || !item.closable) return;
                        e.preventDefault();
                        onClose(tab.key);
                      }}
                      className={cn(
                        'relative inline-flex h-7 items-center gap-1.5 rounded-sm pl-2.5 text-small whitespace-nowrap outline-none',
                        'transition-colors duration-(--dur-fast) ease-(--ease-standard)',
                        'focus-visible:ring-2 focus-visible:ring-accent max-md:min-h-11',
                        compact && !active ? 'pr-2' : item.closable ? 'pr-7' : 'pr-2.5',
                        compact && !active && 'pl-2',
                        active
                          ? 'font-medium text-fg'
                          : 'text-fg-muted hover:bg-subtle/70 hover:text-fg',
                      )}
                    >
                      {barTabIcon(tab)}
                      {compact && !active ? (
                        <span className="sr-only">{item.label}</span>
                      ) : (
                        // kk-allow: 标签宽度有上限，完整名字在 title 悬停提示里
                        <span className="max-w-32 truncate">{item.label}</span>
                      )}
                      {item.badge}
                      {item.unread && !active && (
                        <span
                          aria-hidden
                          className="size-1.5 shrink-0 rounded-full bg-accent-solid"
                        />
                      )}
                      {item.unread && <span className="sr-only">{tr('有新消息')}</span>}
                    </button>
                    {item.closable && !(compact && !active) && (
                      <button
                        type="button"
                        tabIndex={-1}
                        aria-label={tr('关闭「{name}」标签', { name: item.label })}
                        onClick={() => onClose(tab.key)}
                        className={cn(
                          'absolute right-1 inline-flex size-5 items-center justify-center rounded-xs text-fg-subtle',
                          'transition-[opacity,background-color,color] duration-(--dur-fast) ease-(--ease-standard)',
                          'hover:bg-subtle hover:text-fg active:scale-95',
                          active
                            ? 'opacity-100'
                            : 'opacity-0 group-hover:opacity-100 pointer-coarse:opacity-100',
                        )}
                      >
                        <X size={14} strokeWidth={1.75} aria-hidden />
                      </button>
                    )}
                  </motion.div>
                );
              })}
            </AnimatePresence>
          </div>
        </LayoutGroup>
      </div>
      {trailing}
    </div>
  );
}

/** 标签和面板的 DOM id：view:threads → aux-tab-threads（保持旧 id，链接和测试不变） */
export function tabId(key: string): string {
  return `aux-tab-${key.startsWith('view:') ? key.slice(5) : key}`;
}
export function panelId(key: string): string {
  return `aux-panel-${key.startsWith('view:') ? key.slice(5) : key}`;
}
