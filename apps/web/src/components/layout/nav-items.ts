import {
  Award,
  Shapes,
  BookOpen,
  Brain,
  CalendarClock,
  FileText,
  Inbox,
  LibraryBig,
  ListTree,
  MessagesSquare,
  Presentation,
  Microscope,
  Server,
  Settings,
  Sparkles,
  UserRound,
  type LucideIcon,
} from 'lucide-react';
import { RESULTS_VISIBLE } from '@/features/results/visibility';
import { tr } from '@/lib/i18n';

export interface NavItem {
  /** 相对项目根 `/p/:projectId` 的路径；空串为协作台；以 `/` 开头的是顶层路径 */
  to: string;
  label: string;
  icon: LucideIcon;
  /**
   * 额外算作「当前页」的顶层路径前缀（含其子路径）。
   * 例：云主机入口指向 /compute/plans，但 /compute/* 都应高亮它。
   */
  match?: string[];
}

export const INBOX_NAV: NavItem = { to: 'inbox', label: tr('待我处理'), icon: Inbox };
export const THREADS_NAV: NavItem = { to: 'threads', label: tr('线程'), icon: ListTree };
/** 科研 Skill 库，和 设置 → 技能 是同一个界面。 */
export const SKILLS_NAV: NavItem = { to: 'skills', label: tr('技能库'), icon: Sparkles };
export const MEMORY_NAV: NavItem = { to: 'memory', label: tr('项目记忆'), icon: Brain };
export const ROUTINES_NAV: NavItem = { to: 'routines', label: tr('定时任务'), icon: CalendarClock };
/** 一个入口：课题文献库页和个人文献库（/library）页顶部互相切换。 */
export const LIBRARY_NAV: NavItem = {
  to: 'library',
  label: tr('文献库'),
  icon: LibraryBig,
  match: ['/library'],
};
/** 云主机与算力是顶层页面（不挂在课题下），默认打开可租规格。 */
export const COMPUTE_NAV: NavItem = {
  to: '/compute/plans',
  label: tr('云主机与算力'),
  icon: Server,
  match: ['/compute'],
};
// 在课题外壳里打开（侧栏保留）；顶层 /press 留给外部链接
export const PRESS_NAV: NavItem = { to: 'press', label: tr('期刊与会议'), icon: BookOpen };

/** 分区下的小组（第二级）。id 用于记住折叠状态，不随界面语言变化。 */
export interface NavSubGroup {
  id: string;
  label: string;
  items: NavItem[];
}

/** 侧栏一级分区：要么直接放导航项，要么放小组，最多两级。 */
export interface NavSection {
  id: string;
  label: string;
  items?: NavItem[];
  groups?: NavSubGroup[];
}

export const NAV_SECTIONS: NavSection[] = [
  {
    id: 'work',
    label: tr('工作'),
    groups: [
      {
        id: 'work.collab',
        label: tr('协作'),
        items: [{ to: '', label: tr('协作台'), icon: MessagesSquare }, THREADS_NAV],
      },
      {
        id: 'work.mine',
        label: tr('我的'),
        items: [{ to: 'workspace', label: tr('我的工作区'), icon: UserRound }, INBOX_NAV],
      },
    ],
  },
  {
    id: 'research',
    label: tr('研究'),
    items: [
      { to: 'research', label: tr('研究空间'), icon: Microscope },
      { to: 'reports', label: tr('组会汇报'), icon: Presentation },
      { to: 'outputs', label: tr('产出'), icon: Shapes },
      ...(RESULTS_VISIBLE ? [{ to: 'results', label: tr('成果'), icon: Award }] : []),
    ],
  },
  {
    id: 'materials',
    label: tr('资料'),
    items: [{ to: 'docs', label: tr('文档'), icon: FileText }, LIBRARY_NAV],
  },
  {
    id: 'tools',
    label: tr('工具'),
    groups: [
      { id: 'tools.featured', label: tr('特色功能'), items: [COMPUTE_NAV, PRESS_NAV] },
      { id: 'tools.project', label: tr('课题工具'), items: [SKILLS_NAV, MEMORY_NAV, ROUTINES_NAV] },
    ],
  },
];

/** 分区里的全部导航项（按显示顺序）。 */
export function sectionItems(section: NavSection): NavItem[] {
  return section.items ?? (section.groups ?? []).flatMap((group) => group.items);
}

/** 不含单独登记的收件箱，兼容命令面板等现有调用。 */
export const MAIN_NAV: NavItem[] = NAV_SECTIONS.flatMap(sectionItems).filter(
  (item) => item.to !== 'inbox',
);

export const SETTINGS_NAV: NavItem = { to: 'settings', label: tr('设置'), icon: Settings };

export function projectPath(projectId: string, to: string): string {
  return to.startsWith('/') ? to : to ? `/p/${projectId}/${to}` : `/p/${projectId}`;
}

function underPath(pathname: string, base: string): boolean {
  const b = base.replace(/\/+$/u, '');
  return pathname === b || pathname.startsWith(`${b}/`);
}

/** 当前路由是否落在这个导航项上（协作台只认项目根）。 */
export function isNavItemActive(pathname: string, projectId: string, item: NavItem): boolean {
  const own = projectPath(projectId, item.to);
  if (item.to === '' ? pathname.replace(/\/+$/u, '') === own : underPath(pathname, own))
    return true;
  return (item.match ?? []).some((prefix) => underPath(pathname, prefix));
}
