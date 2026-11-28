import type { RouteObject } from 'react-router';

export const versioningRoutes: RouteObject[] = [
  {
    path: 'proposals/:proposalId',
    lazy: () => import('./pages/ProposalPage').then((m) => ({ Component: m.ProposalPage })),
  },
];
