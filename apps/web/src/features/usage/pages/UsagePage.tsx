import { Page, PageHeader } from '@/components/layout/Page';
import { tr } from '@/lib/i18n';
import { useProject, useProjectId } from '@/lib/project';
import { UsageView } from '../components/UsageView';

/** /p/:projectId/usage：课题用量 */
export function UsagePage() {
  const projectId = useProjectId();
  const project = useProject(projectId);
  return (
    <Page width="doc">
      <PageHeader title={tr('用量')} description={tr('这个课题里智能体消耗的 tokens 与积分')} />
      <UsageView projectId={projectId} projectName={project.data?.name} />
    </Page>
  );
}
