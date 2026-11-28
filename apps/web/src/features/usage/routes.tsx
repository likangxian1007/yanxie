import type { RouteObject } from 'react-router';
import { tr } from '@/lib/i18n';

const loadUsagePage = () => import('./pages/UsagePage').then((m) => ({ Component: m.UsagePage }));

/** 课题用量独立页（相对 /p/:projectId）；UsageView 之后也会放进辅助面板。 */
export const usageRoutes: RouteObject[] = [
  { path: 'usage', lazy: loadUsagePage, handle: { title: tr('用量') } },
];
