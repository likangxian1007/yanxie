import type { RouteObject } from 'react-router';
import { tr } from '@/lib/i18n';

const loadOutputsPage = () =>
  import('./pages/OutputsPage').then((m) => ({ Component: m.OutputsPage }));

/** 课题「产出」库：按线程汇总交互页面、图片和文件，按需加载。 */
export const pagesRoutes: RouteObject[] = [
  { path: 'outputs', lazy: loadOutputsPage, handle: { title: tr('产出') } },
];
