import { Gauge, X } from 'lucide-react';
import { IconButton } from '@/components/ui';
import { tr } from '@/lib/i18n';

/** 最高推理强度时输入框上方的用量提醒（可关掉，关掉后这个会话不再提示） */
export function MaxEffortNotice({ name, onDismiss }: { name: string; onDismiss: () => void }) {
  return (
    <div
      role="note"
      className="flex min-w-0 items-start gap-2 rounded-lg bg-warning-soft px-3 py-2 text-small text-fg"
    >
      <Gauge size={16} strokeWidth={1.75} aria-hidden className="mt-0.5 shrink-0 text-warning" />
      <p className="min-w-0 flex-1 text-pretty">
        {tr('{assistant}在最高思考强度下会想得更久，用量可能是中等强度的 3.5 倍或更多。', {
          assistant: name,
        })}
      </p>
      <IconButton size="sm" label={tr('不再提示')} onClick={onDismiss} className="-my-1 -mr-1">
        <X strokeWidth={1.75} aria-hidden />
      </IconButton>
    </div>
  );
}
