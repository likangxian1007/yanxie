import { useId, useState } from 'react';
import { useNavigate } from 'react-router';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import type { Thread } from '@srh/shared';
import { Button, Dialog, Input, Textarea, toast } from '@/components/ui';
import { projectPath } from '@/components/layout/nav-items';
import { api } from '@/lib/api';
import { qk } from '@/lib/query-keys';
import { tr } from '@/lib/i18n';

/**
 * 分支出新线程（对标 DSH 的 fork）：新线程带着原线程到现在的对话和同一个模型接着做，原线程照常继续。
 * 写了「要做什么」就马上开工，不写就先停着等你在新线程里说。
 */
export function ForkDialog({
  projectId,
  thread,
  onClose,
}: {
  projectId: string;
  thread: Thread;
  onClose: () => void;
}) {
  const id = useId();
  const qc = useQueryClient();
  const navigate = useNavigate();
  const [title, setTitle] = useState('');
  const [note, setNote] = useState('');
  const fork = useMutation({
    mutationFn: () =>
      api.post<Thread>(`/projects/${projectId}/threads/${thread.id}/fork`, {
        title: title.trim() || null,
        note: note.trim() || null,
      }),
    onSuccess: (t) => {
      void qc.invalidateQueries({ queryKey: qk.threads(projectId) });
      void qc.invalidateQueries({ queryKey: qk.agents(projectId) });
      toast({ tone: 'success', title: tr('已分支出「{title}」', { title: t.title }) });
      onClose();
      void navigate(projectPath(projectId, `threads/${t.id}`));
    },
    onError: (e) => toast.error(tr('没能分支'), e.message),
  });
  return (
    <Dialog
      open
      size="sm"
      onOpenChange={(v) => !v && !fork.isPending && onClose()}
      title={tr('分支出一个新线程')}
      description={tr(
        '新线程会带着「{title}」到现在为止的对话和同一个模型接着做；原来的线程原封不动、照常继续，两边互不影响。正在运行的线程只带上已完成的轮次。',
        { title: thread.title },
      )}
      footer={
        <>
          <Button variant="ghost" onClick={onClose} disabled={fork.isPending}>
            {tr('取消')}
          </Button>
          <Button loading={fork.isPending} onClick={() => fork.mutate()}>
            {tr('分支')}
          </Button>
        </>
      }
    >
      <div className="flex flex-col gap-3">
        <div className="flex flex-col gap-1.5">
          <label htmlFor={`${id}-title`} className="text-small font-medium text-fg">
            {tr('新线程标题')}
          </label>
          <Input
            id={`${id}-title`}
            value={title}
            maxLength={80}
            placeholder={tr('{title}（分支）', { title: thread.title })}
            onChange={(e) => setTitle(e.target.value)}
            className="max-md:min-h-11"
          />
        </div>
        <div className="flex flex-col gap-1.5">
          <label htmlFor={`${id}-note`} className="text-small font-medium text-fg">
            {tr('要新线程做什么（可选）')}
          </label>
          <Textarea
            id={`${id}-note`}
            value={note}
            rows={3}
            maxLength={8000}
            placeholder={tr('例如：换成 Transformer 基线再跑一遍，对比结果')}
            onChange={(e) => setNote(e.target.value)}
          />
          <p className="text-caption text-fg-subtle">
            {tr('写了就马上开工；不写的话新线程先停着，等你在里面说。')}
          </p>
        </div>
      </div>
    </Dialog>
  );
}
