import { AppWindow, ChevronRight } from 'lucide-react';
import type { OutputRef } from '@srh/shared';
import { cn } from '@/lib/cn';
import { tr } from '@/lib/i18n';
import { usePagePanel } from '../api';

/** 消息上的交互页面卡片：点开在聊天旁的面板里用沙箱运行。 */
export function PageOutputCard({ output }: { output: OutputRef }) {
  const { pageId, open } = usePagePanel();
  const active = pageId === output.ref;
  return (
    <button
      type="button"
      onClick={() => open(output.ref)}
      aria-pressed={active}
      className={cn(
        'group flex w-full max-w-sm items-center gap-3 rounded-lg border bg-surface px-3 py-2.5 text-left shadow-xs',
        'transition-colors duration-(--dur-fast) hover:border-line-strong',
        active ? 'border-accent ring-1 ring-accent/30' : 'border-line',
      )}
    >
      <span className="flex size-9 shrink-0 items-center justify-center rounded-md bg-accent-soft text-accent-text">
        <AppWindow size={18} strokeWidth={1.75} aria-hidden />
      </span>
      <span className="min-w-0 flex-1">
        <span className="block truncate text-small font-medium text-fg">{output.title}</span>
        <span className="block text-caption text-fg-muted">
          {active ? tr('已在右侧打开') : tr('交互页面 · 点击打开')}
        </span>
      </span>
      <ChevronRight
        size={16}
        className="shrink-0 text-fg-subtle transition-transform duration-(--dur-fast) group-hover:translate-x-0.5"
        aria-hidden
      />
    </button>
  );
}
