import { useState } from 'react';
import type { NotebookEnvId } from '@srh/shared';
import { Sheet, toast } from '@/components/ui';
import { ApiRequestError } from '@/lib/api';
import { canManage, useMyRole } from '@/lib/project';
import { useIsMobile } from '@/lib/use-media-query';
import { tr } from '@/lib/i18n';
import { ErrorCard, ReadOnlyNote, SettingsCard } from '@/features/settings/components/parts';
import { useNotebookEnvDetail, useNotebookEnvs, useSetDefaultNotebookEnv } from '../../api';
import { EnvDetailBody, EnvDetailError, EnvDetailSkeleton } from './EnvDetail';
import { EnvPicker, EnvPickerSkeleton } from './EnvPicker';

/**
 * 课题设置 →「计算环境」：选新建 Notebook 的默认环境，查看每个环境的自检与包清单。
 * 只影响之后新建的 Notebook；已有 Notebook 在自己的顶部切换。
 */
export function KernelEnvSection({ pid }: { pid: string }) {
  const role = useMyRole(pid);
  const manage = canManage(role);
  const mobile = useIsMobile();
  const envs = useNotebookEnvs(pid);
  const save = useSetDefaultNotebookEnv(pid);
  const [peek, setPeek] = useState<NotebookEnvId | null>(null);
  const detail = useNotebookEnvDetail(pid, peek);

  const choose = async (env: NotebookEnvId) => {
    if (env === envs.data?.defaultEnv) return;
    try {
      await save.mutateAsync(env);
      toast.success(tr('默认环境已更新'), tr('之后新建的 Notebook 会用这个环境。'));
    } catch (err) {
      toast.error(tr('没有保存成功'), err instanceof ApiRequestError ? err.message : undefined);
    }
  };

  return (
    <div className="flex flex-col gap-7">
      <SettingsCard
        title={tr('计算环境')}
        description={tr(
          '每个环境预装一个领域的软件包，版本固定，构建后自动自检。选中的环境是本课题新建 Notebook 的默认环境；已有的 Notebook 可以在顶部单独切换。',
        )}
        actions={!manage && role ? <ReadOnlyNote /> : undefined}
      >
        {envs.isPending ? (
          <EnvPickerSkeleton />
        ) : envs.isError ? (
          <ErrorCard error={envs.error} onRetry={() => void envs.refetch()} />
        ) : (
          <EnvPicker
            label={tr('默认计算环境')}
            envs={envs.data.envs}
            value={envs.data.defaultEnv}
            defaultEnv={envs.data.defaultEnv}
            disabled={!manage || save.isPending}
            onChange={(env) => void choose(env)}
            onShowDetail={setPeek}
          />
        )}
      </SettingsCard>
      <SettingsCard
        title={tr('网络与安装')}
        description={tr(
          '内核只能访问 PyPI：可以 pip install 补装包（装在课题目录里，重启不丢），但连不上 GitHub、Hugging Face、CRAN 等网站。需要预训练模型或在线数据时，先上传到课题文件。',
        )}
      />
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
    </div>
  );
}
