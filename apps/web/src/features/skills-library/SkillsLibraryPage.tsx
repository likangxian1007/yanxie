import { Page } from '@/components/layout/Page';
import { useProjectId } from '@/lib/project';
import { SkillsSection } from '@/features/settings/components/harness/SkillsSection';

/** 技能库页：复用 设置 → 技能 的科研 Skill 库，筛选状态同样记在网址里。 */
export function SkillsLibraryPage() {
  const pid = useProjectId();
  return (
    <Page width="doc" className="pb-12 md:pt-9">
      <SkillsSection pid={pid} />
    </Page>
  );
}
