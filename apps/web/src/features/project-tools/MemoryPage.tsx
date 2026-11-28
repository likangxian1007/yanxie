import { Page } from '@/components/layout/Page';
import { useProjectId } from '@/lib/project';
import { MemorySection } from '@/features/settings/components/MemorySection';

/** 项目记忆页：和 设置 → 项目记忆 同一个组件，从侧栏「工具」直达。 */
export function MemoryPage() {
  const pid = useProjectId();
  return (
    <Page width="doc" className="pb-12 md:pt-9">
      <MemorySection pid={pid} />
    </Page>
  );
}
