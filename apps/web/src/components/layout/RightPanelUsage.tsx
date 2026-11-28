import { UsageView } from '@/features/usage/components/UsageView';
import { useProject } from '@/lib/project';

/** 辅助面板里的用量：UsageView 用容器查询，放进 400px 的面板也能排开 */
export function RightPanelUsage({ projectId }: { projectId: string }) {
  const project = useProject(projectId);
  return (
    <div className="min-h-0 flex-1 overflow-y-auto px-4 py-4">
      <UsageView projectId={projectId} projectName={project.data?.name} />
    </div>
  );
}
