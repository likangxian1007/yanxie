import type { RouteObject } from 'react-router';
import { tr } from '@/lib/i18n';

const loadResultsPage = () =>
  import('./pages/ResultsPage').then((m) => ({ Component: m.ResultsPage }));
const loadResultDetailPage = () =>
  import('./pages/ResultDetailPage').then((m) => ({ Component: m.ResultDetailPage }));

/** 课题的「成果」页与详情页，按需加载。 */
export const resultsRoutes: RouteObject[] = [
  { path: 'results', lazy: loadResultsPage, handle: { title: tr('成果') } },
  { path: 'results/:resultId', lazy: loadResultDetailPage, handle: { title: tr('成果') } },
];
