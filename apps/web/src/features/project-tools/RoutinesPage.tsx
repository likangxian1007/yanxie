import { Page } from '@/components/layout/Page';
import { useProjectId } from '@/lib/project';
import { RoutinesSection } from '@/features/settings/components/RoutinesSection';

/** 定时任务页：和 设置 → 定时任务 同一个组件，从侧栏「工具」直达。 */
export function RoutinesPage() {
  const pid = useProjectId();
  return (
    <Page width="doc" className="pb-12 md:pt-9">
      <RoutinesSection pid={pid} />
    </Page>
  );
}
