import { MessageCircleQuestion, X } from 'lucide-react';
import { IconButton, Markdown, Spinner } from '@/components/ui';
import { tr } from '@/lib/i18n';

export interface BtwState {
  question: string;
  answer?: string;
  error?: string;
}

/**
 * /btw 旁支提问的回答：浮在输入框正上方，可关掉。
 * 回答不进对话、agent 正在做的事不受影响，所以只在这里显示一次。
 */
export function BtwCard({ state, onDismiss }: { state: BtwState; onDismiss: () => void }) {
  const pending = state.answer === undefined && state.error === undefined;
  return (
    <section
      aria-label={tr('旁支提问')}
      aria-busy={pending || undefined}
      className="flex max-h-[40vh] min-w-0 flex-col rounded-lg border border-line bg-surface shadow-sm"
    >
      <header className="flex min-w-0 items-start gap-2 px-3 pt-2">
        <MessageCircleQuestion
          size={16}
          strokeWidth={1.75}
          aria-hidden
          className="mt-0.5 shrink-0 text-agent-text"
        />
        <p className="min-w-0 flex-1 text-small break-words text-fg">
          <span className="font-medium text-fg-muted">{tr('旁支提问')}</span>
          <span aria-hidden> · </span>
          {state.question}
        </p>
        <IconButton
          size="sm"
          label={tr('关闭旁支提问')}
          onClick={onDismiss}
          className="-my-1 -mr-1 max-md:size-11"
        >
          <X strokeWidth={1.75} aria-hidden />
        </IconButton>
      </header>
      <div className="min-h-0 overflow-y-auto px-3 pt-1 pb-2" aria-live="polite">
        {pending ? (
          <p className="flex items-center gap-2 text-small text-fg-subtle">
            <Spinner size={14} />
            {tr('正在根据当前上下文回答…')}
          </p>
        ) : state.error !== undefined ? (
          <p className="text-small text-danger">{state.error}</p>
        ) : (
          <Markdown size="compact">{state.answer ?? ''}</Markdown>
        )}
        {!pending && state.error === undefined && (
          <p className="mt-1 text-caption text-fg-subtle">
            {tr('这次问答不进对话，agent 正在做的事不受影响。')}
          </p>
        )}
      </div>
    </section>
  );
}
