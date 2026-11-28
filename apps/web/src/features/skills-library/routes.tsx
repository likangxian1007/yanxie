import type { RouteObject } from 'react-router';
import { tr } from '@/lib/i18n';

const loadSkillsLibraryPage = () =>
  import('./SkillsLibraryPage').then((m) => ({ Component: m.SkillsLibraryPage }));

/** 课题侧栏「技能库」：与 设置 → 技能 同一个组件，单独一条路由方便从侧栏直达。 */
export const skillsLibraryRoutes: RouteObject[] = [
  { path: 'skills', lazy: loadSkillsLibraryPage, handle: { title: tr('技能库') } },
];
