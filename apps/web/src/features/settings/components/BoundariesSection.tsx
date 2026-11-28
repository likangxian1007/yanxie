import { BoundariesEditor } from '@/features/harness/components/BoundariesEditor';
import { useMyRole, useProject } from '@/lib/project';
import { tr } from '@/lib/i18n';
import { ErrorCard, SectionSkeleton, SettingsCard } from './parts';

/**
 * 设置 → 协调者指令 → 常驻规则：整个课题的禁令。线程自己的规则在线程头部的「规则」里。
 * 成员（非访客）能加能删；agent 只能引用成员的话记下，不能删。
 */
export function BoundariesSection({ pid }: { pid: string }) {
  const project = useProject(pid);
  const role = useMyRole(pid);
  let body;
  if (project.isPending) body = <SectionSkeleton rows={2} />;
  else if (project.isError)
    body = <ErrorCard error={project.error} onRetry={() => void project.refetch()} />;
  else body = <BoundariesEditor pid={pid} writable={Boolean(role) && role !== 'guest'} />;
  return (
    <div className="flex flex-col gap-4">
      <SettingsCard
        title={tr('常驻规则')}
        description={tr(
          '成员定下的禁令，协调者和所有线程每一轮都会遵守，压缩上下文也不会丢。填了拦截词的，agent 的工具调用里一出现就会被直接拒绝。只有成员能删。',
        )}
      />
      {body}
    </div>
  );
}
