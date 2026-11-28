import { useState } from 'react';
import { ArrowLeft } from 'lucide-react';
import type { NotebookEnvId } from '@srh/shared';
import { Button, Dialog, Sheet, toast } from '@/components/ui';
import { ApiRequestError } from '@/lib/api';
import { useIsMobile } from '@/lib/use-media-query';
import { tr } from '@/lib/i18n';
import { useChangeNotebookEnv, useNotebookEnvDetail, useNotebookEnvs } from '../../api';
import { EnvDetailBody, EnvDetailError, EnvDetailSkeleton } from './EnvDetail';
import { EnvPicker, EnvPickerSkeleton } from './EnvPicker';
import { envName } from './env-meta';

/**
 * 调用方每次打开时换一个 key，面板状态（看哪个环境、是否在切换）从头开始。
 * Notebook 的「计算环境」面板：当前环境的自检和完整包清单；有写权限的人可以换环境。
 * 手机上从底部升起，桌面从右侧滑入。
 */
export function EnvSheet({
  pid,
  notebookId,
  current,
  open,
  onOpenChange,
  writable,
}: {
  pid: string;
  notebookId: string;
  current: NotebookEnvId;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  writable: boolean;
}) {
  const mobile = useIsMobile();
  const [mode, setMode] = useState<'detail' | 'switch'>('detail');
  const [viewing, setViewing] = useState<NotebookEnvId>(current);
  const [pending, setPending] = useState<NotebookEnvId | null>(null);

  const detail = useNotebookEnvDetail(pid, open ? viewing : null);
  const list = useNotebookEnvs(open && mode === 'switch' ? pid : '');
  const change = useChangeNotebookEnv(pid, notebookId);

  const confirm = async () => {
    if (!pending) return;
    try {
      await change.mutateAsync(pending);
      toast.success(
        tr('已切换到「{name}」', {
          name: envName(list.data?.envs.find((e) => e.id === pending) ?? { name: pending }),
        }),
        tr('下次运行会在新环境里启动内核，之前的变量已清空。'),
      );
      setPending(null);
      onOpenChange(false);
    } catch (err) {
      toast.error(tr('没有切换成功'), err instanceof ApiRequestError ? err.message : undefined);
    }
  };

  const viewingOther = viewing !== current;
  return (
    <>
      <Sheet
        open={open}
        onOpenChange={onOpenChange}
        side={mobile ? 'bottom' : 'right'}
        width="min(36rem, 100vw)"
        title={mode === 'switch' ? tr('切换计算环境') : tr('计算环境')}
        footer={
          writable && mode === 'detail' && !viewingOther ? (
            <Button
              variant="secondary"
              className="w-full sm:w-auto"
              onClick={() => setMode('switch')}
            >
              {tr('切换环境')}
            </Button>
          ) : mode === 'switch' || viewingOther ? (
            <Button
              variant="ghost"
              leftIcon={<ArrowLeft size={16} />}
              onClick={() => {
                setMode(viewingOther ? 'switch' : 'detail');
                setViewing(current);
              }}
            >
              {tr('返回')}
            </Button>
          ) : undefined
        }
      >
        <div className="px-4 py-4">
          {mode === 'switch' && !viewingOther ? (
            <div className="flex flex-col gap-3">
              <p className="text-small text-fg-muted">
                {tr('换环境会关闭当前内核、清空变量；课题文件都保留，pip 补装的包按环境分开存放。')}
              </p>
              {list.isPending ? (
                <EnvPickerSkeleton />
              ) : list.isError ? (
                <EnvDetailError message={list.error.message} onRetry={() => void list.refetch()} />
              ) : (
                <EnvPicker
                  envs={list.data.envs}
                  value={current}
                  defaultEnv={list.data.defaultEnv}
                  onChange={(env) => env !== current && setPending(env)}
                  onShowDetail={(env) => setViewing(env)}
                />
              )}
            </div>
          ) : detail.isPending ? (
            <EnvDetailSkeleton />
          ) : detail.isError ? (
            <EnvDetailError message={detail.error.message} onRetry={() => void detail.refetch()} />
          ) : (
            <EnvDetailBody env={detail.data} />
          )}
        </div>
      </Sheet>
      <Dialog
        open={pending !== null}
        onOpenChange={(v) => !v && setPending(null)}
        size="sm"
        title={tr('切换计算环境？')}
        description={tr('当前内核会被关闭，变量清空。单元格和输出不变，下次运行时在新环境里启动。')}
        footer={
          <>
            <Button variant="ghost" onClick={() => setPending(null)}>
              {tr('取消')}
            </Button>
            <Button variant="primary" loading={change.isPending} onClick={() => void confirm()}>
              {tr('切换')}
            </Button>
          </>
        }
      />
    </>
  );
}
