import { useRef, useState, type KeyboardEvent, type ReactNode } from 'react';
import { ArrowDown, ArrowUp, Check, GripVertical, Lock, Plus } from 'lucide-react';
import type { PanelViewPref } from '@srh/shared';
import { IconButton, Popover } from '@/components/ui';
import { cn } from '@/lib/cn';
import { tr } from '@/lib/i18n';
import {
  dropPanelView,
  movePanelView,
  PANEL_VIEW_LABEL,
  togglePanelView,
  type PanelTab,
} from './panel-views';

/** 「+」菜单上半部分的一项：打开一个新标签（团队讨论、最近的文档……） */
export interface PanelOpenItem {
  key: string;
  label: string;
  icon: ReactNode;
  /** 已经开着：点了只是切过去 */
  opened?: boolean;
  onSelect: () => void;
}

/**
 * 辅助面板标签栏右侧的「+」（对标 Codex / Claude 桌面版的新标签）：
 * 上半部分打开新标签；下半部分勾选显示哪些常驻标签，拖动排序（桌面）、Alt + ↑↓（键盘）、
 * 上下按钮（触屏）。线程固定在最前，不能隐藏。
 */
export function PanelViewsMenu({
  views,
  onChange,
  openItems = [],
  onShowView,
  onOpenChange,
}: {
  views: readonly PanelViewPref[];
  onChange: (views: PanelViewPref[]) => void;
  openItems?: readonly PanelOpenItem[];
  /** 勾选显示一个常驻标签时顺便切过去（和「打开新标签」的手感一致） */
  onShowView?: (id: PanelTab) => void;
  /** 菜单开合（父组件打开时才去取最近文档） */
  onOpenChange?: (open: boolean) => void;
}) {
  const [menuOpen, setMenuOpen] = useState(false);
  const listRef = useRef<HTMLDivElement>(null);
  const [dragId, setDragId] = useState<PanelTab | null>(null);
  const [overId, setOverId] = useState<PanelTab | null>(null);

  const focusRow = (id: PanelTab) =>
    window.requestAnimationFrame(() =>
      listRef.current?.querySelector<HTMLElement>(`[data-view="${id}"]`)?.focus(),
    );

  const onKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    const rows = Array.from(
      listRef.current?.querySelectorAll<HTMLElement>(
        '[role="menuitemcheckbox"], [role="menuitem"]',
      ) ?? [],
    );
    const i = rows.indexOf(document.activeElement as HTMLElement);
    const id = rows[i]?.dataset.view as PanelTab | undefined;
    const openKey = rows[i]?.dataset.open;
    if ((e.key === 'ArrowUp' || e.key === 'ArrowDown') && e.altKey && id) {
      e.preventDefault();
      onChange(movePanelView(views, id, e.key === 'ArrowUp' ? -1 : 1));
      focusRow(id);
    } else if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      const next = (i + (e.key === 'ArrowDown' ? 1 : -1) + rows.length) % rows.length;
      rows[next]?.focus();
    } else if (e.key === 'Home' || e.key === 'End') {
      e.preventDefault();
      rows[e.key === 'Home' ? 0 : rows.length - 1]?.focus();
    } else if ((e.key === 'Enter' || e.key === ' ') && openKey) {
      e.preventDefault();
      openItems.find((item) => item.key === openKey)?.onSelect();
    } else if ((e.key === 'Enter' || e.key === ' ') && id) {
      e.preventDefault();
      toggle(id);
    } else if (e.key === 'Tab') {
      e.preventDefault();
    }
  };

  const toggle = (id: PanelTab) => {
    const shown = views.find((v) => v.id === id)?.shown ?? false;
    onChange(togglePanelView(views, id));
    if (!shown) onShowView?.(id);
  };

  return (
    <Popover
      role="menu"
      open={menuOpen}
      onOpenChange={(v) => {
        setMenuOpen(v);
        onOpenChange?.(v);
      }}
      label={tr('打开新标签')}
      align="end"
      className="w-64"
      trigger={
        <IconButton label={tr('打开新标签')} size="sm" className="max-md:size-11">
          <Plus strokeWidth={1.75} aria-hidden />
        </IconButton>
      }
    >
      {(close) => (
        <div ref={listRef} onKeyDown={onKeyDown} className="flex flex-col">
          {openItems.length > 0 && (
            <>
              <p role="presentation" className="px-2 pt-1.5 pb-1 text-caption text-fg-subtle">
                {tr('打开')}
              </p>
              {openItems.map((item) => (
                <div
                  key={item.key}
                  data-open={item.key}
                  role="menuitem"
                  tabIndex={-1}
                  onClick={() => {
                    item.onSelect();
                    close();
                  }}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' || e.key === ' ') close();
                  }}
                  className="flex min-h-8 cursor-pointer items-center gap-2 rounded-sm px-2 py-1 text-body text-fg outline-none select-none hover:bg-subtle focus:bg-subtle focus-visible:ring-2 focus-visible:ring-accent max-md:min-h-11"
                >
                  <span aria-hidden className="flex w-4 justify-center text-fg-muted">
                    {item.icon}
                  </span>
                  {/* kk-allow: 菜单宽度固定，长文档名截断，完整名字在标签和预览里 */}
                  <span className="min-w-0 flex-1 truncate">{item.label}</span>
                  {item.opened && (
                    <span className="shrink-0 text-caption text-fg-subtle">{tr('已打开')}</span>
                  )}
                </div>
              ))}
              <div role="separator" className="mx-2 my-1 h-px bg-line" />
            </>
          )}
          <p role="presentation" className="px-2 pt-1.5 pb-1 text-caption text-fg-subtle">
            {tr('常驻标签')}
          </p>
          {views.map((v, i) => {
            const locked = v.id === 'threads';
            return (
              <div
                key={v.id}
                data-view={v.id}
                role="menuitemcheckbox"
                aria-checked={v.shown}
                aria-disabled={locked || undefined}
                tabIndex={-1}
                draggable={!locked}
                onClick={() => !locked && toggle(v.id)}
                onDragStart={(e) => {
                  setDragId(v.id);
                  e.dataTransfer.effectAllowed = 'move';
                  e.dataTransfer.setData('text/plain', v.id);
                }}
                onDragOver={(e) => {
                  if (!dragId || locked) return;
                  e.preventDefault();
                  setOverId(v.id);
                }}
                onDragLeave={() => setOverId((x) => (x === v.id ? null : x))}
                onDrop={(e) => {
                  e.preventDefault();
                  if (dragId) onChange(dropPanelView(views, dragId, v.id));
                  setDragId(null);
                  setOverId(null);
                }}
                onDragEnd={() => {
                  setDragId(null);
                  setOverId(null);
                }}
                className={cn(
                  'flex min-h-8 items-center gap-2 rounded-sm px-2 py-1 text-body text-fg outline-none select-none focus-visible:ring-2 focus-visible:ring-accent max-md:min-h-11',
                  'hover:bg-subtle focus:bg-subtle',
                  locked ? 'cursor-default' : 'cursor-pointer',
                  dragId === v.id && 'opacity-50',
                  overId === v.id && dragId !== v.id && 'bg-accent-soft',
                )}
              >
                <span aria-hidden className="flex w-4 justify-center text-fg-subtle">
                  {locked ? (
                    <Lock size={14} strokeWidth={1.75} />
                  ) : (
                    <GripVertical size={14} strokeWidth={1.75} className="cursor-grab" />
                  )}
                </span>
                <span className="min-w-0 flex-1 truncate">{PANEL_VIEW_LABEL[v.id]()}</span>
                {!locked && (
                  <span className="flex items-center gap-0.5 pointer-fine:hidden">
                    <IconButton
                      label={tr('上移')}
                      size="sm"
                      tabIndex={-1}
                      tooltip={false}
                      disabled={i <= 1}
                      onClick={(e) => {
                        e.stopPropagation();
                        onChange(movePanelView(views, v.id, -1));
                      }}
                    >
                      <ArrowUp strokeWidth={1.75} aria-hidden />
                    </IconButton>
                    <IconButton
                      label={tr('下移')}
                      size="sm"
                      tabIndex={-1}
                      tooltip={false}
                      disabled={i >= views.length - 1}
                      onClick={(e) => {
                        e.stopPropagation();
                        onChange(movePanelView(views, v.id, 1));
                      }}
                    >
                      <ArrowDown strokeWidth={1.75} aria-hidden />
                    </IconButton>
                  </span>
                )}
                <span aria-hidden className="flex w-4 justify-center text-accent">
                  {v.shown && <Check size={14} strokeWidth={2} />}
                </span>
              </div>
            );
          })}
          <p role="presentation" className="px-2 pt-1.5 pb-1 text-caption text-fg-subtle">
            {tr('拖动排序（或 Alt + ↑↓）')}
          </p>
        </div>
      )}
    </Popover>
  );
}
