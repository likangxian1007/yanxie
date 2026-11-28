import type { RouteObject } from 'react-router';
import { tr } from '@/lib/i18n';

const loadMemoryPage = () => import('./MemoryPage').then((m) => ({ Component: m.MemoryPage }));
const loadRoutinesPage = () =>
  import('./RoutinesPage').then((m) => ({ Component: m.RoutinesPage }));

/** 侧栏「工具」组里的日常功能：与设置里的同名分区共用组件，设置入口保留。 */
export const projectToolsRoutes: RouteObject[] = [
  { path: 'memory', lazy: loadMemoryPage, handle: { title: tr('项目记忆') } },
  { path: 'routines', lazy: loadRoutinesPage, handle: { title: tr('定时任务') } },
];
