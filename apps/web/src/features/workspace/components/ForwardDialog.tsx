import { useState } from 'react';
import { useNavigate } from 'react-router';
import { Forward } from 'lucide-react';
import { forwardReference, isId, type Message, type Thread } from '@srh/shared';
import { Button, Dialog, Markdown, Textarea, toast } from '@/components/ui';
import { projectPath } from '@/components/layout/nav-items';
import { fileInlineUrl, isPreviewableImage } from '@/lib/image-attachments';
import { copyText } from '@/lib/clipboard';
import { clientId } from '@/lib/client-id';
import { useMessageFeed } from '@/lib/messages';
import { useForwardThread } from '../workspace-api';
import { tr } from '@/lib/i18n';

export interface ShareSelection {
  message: Message;
  text: string;
}
export interface ForwardDialogProps {
  projectId: string;
  thread: Thread;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  initial?: ShareSelection | undefined;
}
export function ForwardDialog({
  projectId,
  thread,
  open,
  onOpenChange,
  initial,
}: ForwardDialogProps) {
  const navigate = useNavigate();
  const feed = useMessageFeed(projectId, thread.id);
  const forward = useForwardThread(projectId);
  const choices = feed.messages.filter(
    (m) => !m.id.startsWith('tmp_') && m.kind !== 'activity' && (m.body || m.outputs.length),
  );
  const [chosen, setChosen] = useState<ShareSelection | undefined>(initial);
  const message = chosen?.message ?? choices.at(-1);
  const text = chosen?.text ?? message?.body ?? '';
  const [note, setNote] = useState('');
  const [outputIds, setOutputIds] = useState<string[]>([]);
  const [fileIds, setFileIds] = useState<string[]>([]);
  const [request, setRequest] = useState<{ signature: string; id: string } | null>(null);
  const files = message?.outputs.filter((o) => o.kind === 'file' && isId('file', o.ref)) ?? [];
  const references =
    message?.outputs.flatMap((o) => {
      const markdown = forwardReference(projectId, o);
      return markdown ? [{ id: o.id, title: o.title, markdown }] : [];
    }) ?? [];
  const summary = [
    text,
    ...references.filter((r) => outputIds.includes(r.id)).map((r) => r.markdown),
  ]
    .filter(Boolean)
    .join('\n\n');
  const valid =
    message && message.body.includes(text) && (text.trim() || fileIds.length || outputIds.length);
  const submit = () => {
    if (!valid || forward.isPending) return;
    const selection = {
      messageId: message.id,
      text,
      fileIds,
      ...(outputIds.length ? { outputIds } : {}),
    };
    const signature = JSON.stringify([note, selection]);
    const id = request?.signature === signature ? request.id : clientId();
    setRequest({ signature, id });
    forward.mutate(
      { thread, note, selection, requestId: id },
      {
        onSuccess: (msg) => {
          onOpenChange(false);
          navigate(`${projectPath(projectId, '')}#${msg.id}`);
        },
        onError: (e) => toast.error(tr('分享失败'), e.message),
      },
    );
  };
  return (
    <Dialog
      open={open}
      onOpenChange={(v) => {
        if (!forward.isPending) onOpenChange(v);
      }}
      title={tr('分享到协作台')}
      description={tr('课题成员和协调者可以看到下方预览。勾选的附件会生成可独立打开的课题副本。')}
      footer={
        <>
          <Button
            variant="ghost"
            disabled={!valid}
            onClick={() => {
              const copy = [
                note,
                summary,
                ...files.filter((f) => fileIds.includes(f.ref)).map((f) => f.title),
              ]
                .filter(Boolean)
                .join('\n\n');
              void copyText(copy).then((ok) =>
                ok ? toast.success(tr('已复制')) : toast.error(tr('复制失败')),
              );
            }}
          >
            {tr('复制摘要')}
          </Button>
          <Button variant="ghost" disabled={forward.isPending} onClick={() => onOpenChange(false)}>
            {tr('取消')}
          </Button>
          <Button
            variant="primary"
            leftIcon={<Forward />}
            loading={forward.isPending}
            disabled={!valid}
            onClick={submit}
          >
            {tr('分享')}
          </Button>
        </>
      }
    >
      <div className="flex min-w-0 flex-col gap-3">
        <label className="text-small">
          {tr('选择消息')}
          <select
            disabled={forward.isPending}
            className="mt-1 w-full rounded-md border border-line bg-surface p-2"
            value={message?.id ?? ''}
            onChange={(e) => {
              const m = choices.find((v) => v.id === e.target.value);
              if (m) {
                setChosen({ message: m, text: m.body });
                setFileIds([]);
                setOutputIds([]);
              }
            }}
          >
            {(initial && !choices.some((m) => m.id === initial.message.id)
              ? [initial.message, ...choices]
              : choices
            ).map((m) => (
              <option value={m.id} key={m.id}>
                {m.author.name} ·{' '}
                {(m.body || m.outputs.map((o) => o.title).join('、')).slice(0, 72)}
              </option>
            ))}
          </select>
        </label>
        {feed.hasNextPage && (
          <Button variant="ghost" onClick={() => void feed.fetchNextPage()}>
            {tr('更早的消息')}
          </Button>
        )}
        {message && (
          <>
            <label className="text-small">
              {tr('保留要分享的一段原文')}
              <Textarea
                value={text}
                rows={3}
                disabled={forward.isPending}
                onChange={(e) => setChosen({ message, text: e.target.value })}
                error={
                  !message.body.includes(text)
                    ? tr('请选择原消息中的连续文字，补充说明可以写在附言里。')
                    : undefined
                }
              />
            </label>
            {references.map((r) => (
              <label key={r.id} className="flex items-center gap-2 text-small">
                <input
                  type="checkbox"
                  disabled={forward.isPending}
                  checked={outputIds.includes(r.id)}
                  onChange={(e) =>
                    setOutputIds((ids) =>
                      e.target.checked ? [...ids, r.id] : ids.filter((id) => id !== r.id),
                    )
                  }
                />
                {r.title}
              </label>
            ))}
            {references.length > 0 && (
              <p className="text-caption text-fg-muted">
                {tr('成果链接沿用原有访问权限，个人文档可从文档内分享。')}
              </p>
            )}
            {files.map((o) => (
              <label key={o.id} className="flex items-center gap-2 text-small">
                <input
                  type="checkbox"
                  disabled={forward.isPending}
                  checked={fileIds.includes(o.ref)}
                  onChange={(e) =>
                    setFileIds((ids) =>
                      e.target.checked ? [...ids, o.ref] : ids.filter((id) => id !== o.ref),
                    )
                  }
                />
                {o.title}
              </label>
            ))}
          </>
        )}
        <label className="text-small">
          {tr('附言')}
          <Textarea
            value={note}
            rows={2}
            maxLength={5000}
            disabled={forward.isPending}
            onChange={(e) => setNote(e.target.value)}
          />
        </label>
        <section
          aria-label={tr('分享预览')}
          className="max-h-64 overflow-auto rounded-lg border border-line p-3"
        >
          <h3 className="mb-2 text-small font-medium">{tr('课题成员将看到')}</h3>
          {note && <p className="whitespace-pre-wrap">{note}</p>}
          {summary && <Markdown size="compact">{summary}</Markdown>}
          {files
            .filter((o) => fileIds.includes(o.ref))
            .map((o) => (
              <a
                key={o.id}
                href={fileInlineUrl(projectId, o.ref)}
                target="_blank"
                rel="noreferrer"
                className="my-1 block w-fit max-w-full break-all text-small text-accent-text"
              >
                {isPreviewableImage(o.title) && (
                  <img
                    src={fileInlineUrl(projectId, o.ref)}
                    alt={o.title}
                    className="mb-1 max-h-32 max-w-full rounded object-contain"
                  />
                )}
                {o.title}
              </a>
            ))}
        </section>
      </div>
    </Dialog>
  );
}
