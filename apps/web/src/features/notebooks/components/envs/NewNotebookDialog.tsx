import { useId, useState } from 'react';
import type { Notebook, NotebookEnvId } from '@srh/shared';
import { Button, Dialog, Input, Sheet, toast } from '@/components/ui';
import { ApiRequestError } from '@/lib/api';
import { useIsMobile } from '@/lib/use-media-query';
import { tr } from '@/lib/i18n';
import { useCreateNotebook, useNotebookEnvDetail, useNotebookEnvs } from '../../api';
import { EnvDetailBody, EnvDetailError, EnvDetailSkeleton } from './EnvDetail';
import { EnvPicker, EnvPickerSkeleton } from './EnvPicker';

/**
 * 新建 Notebook：标题 + 计算环境。只在打开时挂载（NewNotebookButton），所以每次打开都是新的状态。默认选课题的默认环境；点「N 个包」看完整清单和自检。
 */
export function NewNotebookDialog({
  pid,
  open,
  onOpenChange,
  onCreated,
}: {
  pid: string;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onCreated: (nb: Notebook) => void;
}) {
  const titleId = useId();
  const mobile = useIsMobile();
  const envs = useNotebookEnvs(open ? pid : '');
  const create = useCreateNotebook(pid);
  const [title, setTitle] = useState('');
  const [env, setEnv] = useState<NotebookEnvId | null>(null);
  const [peek, setPeek] = useState<NotebookEnvId | null>(null);
  const detail = useNotebookEnvDetail(pid, peek);
  const chosen = env ?? envs.data?.defaultEnv ?? 'general';

  const submit = async () => {
    try {
      const nb = await create.mutateAsync({
        title: title.trim() || tr('研究 Notebook'),
        env: chosen,
      });
      onOpenChange(false);
      onCreated(nb);
    } catch (err) {
      toast.error(tr('没有建成'), err instanceof ApiRequestError ? err.message : undefined);
    }
  };

  return (
    <>
      <Dialog
        open={open}
        onOpenChange={onOpenChange}
        size="md"
        title={tr('新建 Notebook')}
        description={tr('计算环境决定预装哪些软件包，之后也可以在 Notebook 顶部切换。')}
        footer={
          <>
            <Button variant="ghost" onClick={() => onOpenChange(false)}>
              {tr('取消')}
            </Button>
            <Button
              variant="primary"
              loading={create.isPending}
              disabled={envs.isPending}
              onClick={() => void submit()}
            >
              {tr('新建')}
            </Button>
          </>
        }
      >
        <div className="flex flex-col gap-4">
          <div className="flex flex-col gap-1.5">
            <label htmlFor={titleId} className="text-small font-medium text-fg">
              {tr('标题')}
            </label>
            <Input
              id={titleId}
              value={title}
              maxLength={200}
              placeholder={tr('研究 Notebook')}
              onChange={(e) => setTitle(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && !e.nativeEvent.isComposing) void submit();
              }}
            />
          </div>
          <div className="flex flex-col gap-1.5">
            <span className="text-small font-medium text-fg">{tr('计算环境')}</span>
            {envs.isPending ? (
              <EnvPickerSkeleton />
            ) : envs.isError ? (
              <EnvDetailError message={envs.error.message} onRetry={() => void envs.refetch()} />
            ) : (
              <EnvPicker
                envs={envs.data.envs}
                value={chosen}
                defaultEnv={envs.data.defaultEnv}
                onChange={setEnv}
                onShowDetail={setPeek}
              />
            )}
          </div>
        </div>
      </Dialog>
      <Sheet
        open={peek !== null}
        onOpenChange={(v) => !v && setPeek(null)}
        side={mobile ? 'bottom' : 'right'}
        width="min(36rem, 100vw)"
        title={tr('计算环境')}
      >
        <div className="px-4 py-4">
          {detail.isPending ? (
            <EnvDetailSkeleton />
          ) : detail.isError ? (
            <EnvDetailError message={detail.error.message} onRetry={() => void detail.refetch()} />
          ) : (
            <EnvDetailBody env={detail.data} />
          )}
        </div>
      </Sheet>
    </>
  );
}
