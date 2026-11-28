import type { RouteObject } from 'react-router';

const loadVenueAuthorPages = () => import('./VenueAuthorPages');

/**
 * 课题外壳里的出版页面。期刊与会议、投稿、稿件详情同时保留顶层地址（/press、/submit、
 * /publishing，见 app/router.tsx）；在课题里打开时侧栏保留，页面内链接也留在课题里（见 embed.tsx）。
 */
export const publishingRoutes: RouteObject[] = [
  {
    path: 'publishing',
    lazy: () => import('./ManuscriptsPage').then((m) => ({ Component: m.ManuscriptsPage })),
  },
  {
    path: 'publishing/all',
    lazy: () => import('./ManuscriptsPage').then((m) => ({ Component: m.AllManuscriptsPage })),
  },
  {
    path: 'publishing/submissions/:id',
    lazy: () => import('./SubmissionPage').then((m) => ({ Component: m.SubmissionPage })),
  },
  {
    path: 'publishing/invitations/:token',
    lazy: () => import('./InvitationPage').then((m) => ({ Component: m.InvitationPage })),
  },
  {
    path: 'press/:venue?/:article?',
    lazy: () => import('./PressPage').then((m) => ({ Component: m.EmbeddedPressPage })),
  },
  {
    path: 'submit/:venue',
    lazy: () => loadVenueAuthorPages().then((m) => ({ Component: m.EmbeddedVenueAuthorHomePage })),
  },
  {
    path: 'submit/:venue/new',
    lazy: () => loadVenueAuthorPages().then((m) => ({ Component: m.EmbeddedVenueSubmissionPage })),
  },
  {
    path: 'submit/:venue/intake/:submissionId',
    lazy: () => loadVenueAuthorPages().then((m) => ({ Component: m.EmbeddedVenueManuscriptPage })),
  },
  {
    path: 'submit/:venue/manuscripts/:submissionId',
    lazy: () => loadVenueAuthorPages().then((m) => ({ Component: m.EmbeddedVenueManuscriptPage })),
  },
  {
    path: 'submit/:venue/commit',
    lazy: () => loadVenueAuthorPages().then((m) => ({ Component: m.EmbeddedVenueCommitPage })),
  },
];
