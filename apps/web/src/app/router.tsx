import { createBrowserRouter, type RouteObject } from 'react-router';
import { ShellLayout } from '@/components/layout/AppShell';
import { BASE } from '@/lib/base-path';
import { PROJECT_LAZY, lazyRoutes } from './lazy-routes';
import { FullPageLoading } from './pages/FullPageState';
import { NotFoundPage } from './pages/NotFoundPage';
import { RouteErrorPage } from './pages/RouteErrorPage';
import { tr } from '@/lib/i18n';

/** 静态登记 URL 与标题，项目外壳和每个功能页独立加载。 */
export const projectChildRoutes: RouteObject[] = [
  ...PROJECT_LAZY.flatMap((g) => lazyRoutes(g.specs, g.load)),
  {
    path: 'go/:refId',
    handle: { title: tr('正在打开') },
    lazy: () => import('./pages/GoToRefPage').then((m) => ({ Component: m.GoToRefPage })),
  },
];

export const routes: RouteObject[] = [
  {
    path: '/',
    errorElement: <RouteErrorPage />,
    hydrateFallbackElement: <FullPageLoading />,
    lazy: () => import('./pages/HomeRedirect').then((m) => ({ Component: m.HomeRedirect })),
  },
  {
    path: '/new',
    handle: { title: tr('新建课题') },
    errorElement: <RouteErrorPage />,
    hydrateFallbackElement: <FullPageLoading />,
    lazy: () => import('./pages/NewProjectPage').then((m) => ({ Component: m.NewProjectPage })),
  },
  {
    path: '/press/:venue?/:article?',
    handle: { title: tr('期刊与会议') },
    errorElement: <RouteErrorPage />,
    hydrateFallbackElement: <FullPageLoading />,
    lazy: () => import('@/features/publishing/PressPage').then((m) => ({ Component: m.PressPage })),
  },
  {
    path: '/submit/:venue',
    errorElement: <RouteErrorPage />,
    hydrateFallbackElement: <FullPageLoading />,
    lazy: () =>
      import('@/features/publishing/VenueAuthorPages').then((m) => ({
        Component: m.VenueAuthorHomePage,
      })),
  },
  {
    path: '/submit/:venue/new',
    errorElement: <RouteErrorPage />,
    hydrateFallbackElement: <FullPageLoading />,
    lazy: () =>
      import('@/features/publishing/VenueAuthorPages').then((m) => ({
        Component: m.VenueSubmissionPage,
      })),
  },
  {
    path: '/submit/:venue/intake/:submissionId',
    errorElement: <RouteErrorPage />,
    hydrateFallbackElement: <FullPageLoading />,
    lazy: () =>
      import('@/features/publishing/VenueAuthorPages').then((m) => ({
        Component: m.VenueManuscriptPage,
      })),
  },
  {
    path: '/submit/:venue/manuscripts/:submissionId',
    errorElement: <RouteErrorPage />,
    hydrateFallbackElement: <FullPageLoading />,
    lazy: () =>
      import('@/features/publishing/VenueAuthorPages').then((m) => ({
        Component: m.VenueManuscriptPage,
      })),
  },
  {
    path: '/submit/:venue/commit',
    errorElement: <RouteErrorPage />,
    hydrateFallbackElement: <FullPageLoading />,
    lazy: () =>
      import('@/features/publishing/VenueAuthorPages').then((m) => ({
        Component: m.VenueCommitPage,
      })),
  },
  {
    path: '/publishing',
    handle: { title: tr('我的稿件') },
    errorElement: <RouteErrorPage />,
    hydrateFallbackElement: <FullPageLoading />,
    lazy: () =>
      import('@/features/publishing/PublishingShell').then((m) => ({
        Component: m.PublishingShell,
      })),
    children: [
      {
        index: true,
        lazy: () =>
          import('@/features/publishing/ManuscriptsPage').then((m) => ({
            Component: m.ManuscriptsPage,
          })),
      },
      {
        path: 'submissions/:id',
        lazy: () =>
          import('@/features/publishing/SubmissionPage').then((m) => ({
            Component: m.SubmissionPage,
          })),
      },
      {
        path: 'invitations/:token',
        lazy: () =>
          import('@/features/publishing/InvitationPage').then((m) => ({
            Component: m.InvitationPage,
          })),
      },
    ],
  },
  {
    path: '/invite/:token',
    handle: { title: tr('加入课题') },
    errorElement: <RouteErrorPage />,
    hydrateFallbackElement: <FullPageLoading />,
    lazy: () => import('./pages/InviteAcceptPage').then((m) => ({ Component: m.InviteAcceptPage })),
  },
  {
    path: '/s/:token',
    handle: { title: tr('打开分享链接') },
    errorElement: <RouteErrorPage />,
    hydrateFallbackElement: <FullPageLoading />,
    lazy: () =>
      import('@/features/sharing/ShareLinkPage').then((m) => ({ Component: m.ShareLinkPage })),
  },
  {
    path: '/r/:slug',
    handle: { title: tr('研究成果') },
    errorElement: <RouteErrorPage />,
    hydrateFallbackElement: <FullPageLoading />,
    lazy: () =>
      import('@/features/results/PublicResultPage').then((m) => ({
        Component: m.PublicResultPage,
      })),
  },
  {
    path: '/login',
    handle: { title: tr('登录') },
    errorElement: <RouteErrorPage />,
    hydrateFallbackElement: <FullPageLoading />,
    lazy: () => import('./pages/LoginPage').then((m) => ({ Component: m.LoginPage })),
  },
  {
    path: '/register',
    handle: { title: tr('注册') },
    errorElement: <RouteErrorPage />,
    hydrateFallbackElement: <FullPageLoading />,
    lazy: () => import('./pages/RegisterPage').then((m) => ({ Component: m.RegisterPage })),
  },
  {
    path: '/forgot-password',
    handle: { title: tr('找回密码') },
    errorElement: <RouteErrorPage />,
    hydrateFallbackElement: <FullPageLoading />,
    lazy: () =>
      import('./pages/ForgotPasswordPage').then((m) => ({ Component: m.ForgotPasswordPage })),
  },
  {
    path: '/reset-password',
    handle: { title: tr('重置密码') },
    errorElement: <RouteErrorPage />,
    hydrateFallbackElement: <FullPageLoading />,
    lazy: () =>
      import('./pages/ResetPasswordPage').then((m) => ({ Component: m.ResetPasswordPage })),
  },
  {
    // 课题页和账号级页面（个人文献库、云主机与算力、反馈中心、余额、运维后台）共用同一个外壳：
    // 在它们之间切换时侧栏和顶栏保持挂载，不再整页重建（以前跨过 /p 与 /compute 会白一下）。
    // 外壳随首屏一起打包：线上是 HTTP/1.1，懒加载时外壳要再拉 60 多个小分片、
    // 每个都排队往返一次，首次打开项目要十几秒。登录页因此多下载一些，但只在登录时出现一次。
    id: 'shell',
    Component: ShellLayout,
    errorElement: <RouteErrorPage />,
    hydrateFallbackElement: <FullPageLoading />,
    children: [
      {
        path: '/p/:projectId',
        children: [
          ...projectChildRoutes,
          { path: '*', element: <NotFoundPage inShell />, handle: { title: tr('页面不存在') } },
        ],
      },
      {
        path: '/library',
        handle: { title: tr('个人文献库') },
        children: [
          {
            index: true,
            lazy: () =>
              import('@/features/library/pages/LibraryPage').then((m) => ({
                Component: m.LibraryPage,
              })),
          },
          {
            path: ':paperId',
            lazy: () =>
              import('@/features/library/pages/PaperReaderPage').then((m) => ({
                Component: m.PaperReaderPage,
              })),
          },
        ],
      },
      {
        path: '/feedback',
        handle: { title: tr('反馈中心') },
        children: [
          {
            index: true,
            lazy: () =>
              import('@/features/feedback/pages/FeedbackCenterPage').then((m) => ({
                Component: m.FeedbackCenterPage,
              })),
          },
          {
            path: ':no',
            handle: { title: tr('工单') },
            lazy: () =>
              import('@/features/feedback/pages/TicketDetailPage').then((m) => ({
                Component: m.TicketDetailPage,
              })),
          },
        ],
      },
      {
        path: '/billing',
        handle: { title: tr('余额与充值') },
        children: [
          {
            index: true,
            lazy: () =>
              import('@/features/billing/pages/BillingPage').then((m) => ({
                Component: m.BillingPage,
              })),
          },
        ],
      },
      {
        path: '/hybrid',
        handle: { title: tr('混合 AI') },
        children: [
          {
            index: true,
            lazy: () =>
              import('@/features/hybrid/HybridPage').then((m) => ({
                Component: m.HybridPage,
              })),
          },
        ],
      },
      {
        path: '/compute',
        handle: { title: tr('算力') },
        children: [
          {
            // 云主机与算力（docs/compute.md §8）：二级导航 + 子页
            lazy: () =>
              import('@/features/compute/hosts/ComputeLayout').then((m) => ({
                Component: m.ComputeLayout,
              })),
            children: [
              {
                index: true,
                lazy: () =>
                  import('@/features/compute/ComputePage').then((m) => ({
                    Component: m.ComputePage,
                  })),
              },
              {
                // xterm 单独拆包：只在打开终端时加载
                path: 'terminal',
                lazy: () =>
                  import('@/features/compute/hosts/TerminalPage').then((m) => ({
                    Component: m.TerminalPage,
                  })),
              },
              ...(
                [
                  ['host', 'OverviewPage'],
                  ['storage', 'StoragePage'],
                  ['settings', 'SettingsPage'],
                  ['plans', 'PlansPage'],
                  ['rentals', 'RentalsPage'],
                  ['history', 'HistoryPage'],
                  ['servers', 'ServersPage'],
                  ['pcs', 'PcsPage'],
                ] as const
              ).map(([path, name]) => ({
                path,
                lazy: () =>
                  import('@/features/compute/hosts/pages').then((m) => ({ Component: m[name] })),
              })),
            ],
          },
        ],
      },
      {
        path: '/admin',
        handle: { title: tr('运维后台') },
        children: [
          {
            index: true,
            lazy: () =>
              import('@/features/admin/pages/AdminPage').then((m) => ({ Component: m.AdminPage })),
          },
        ],
      },
    ],
  },
  { path: '*', element: <NotFoundPage />, handle: { title: tr('页面不存在') } },
];

export function createAppRouter() {
  return createBrowserRouter(routes, BASE ? { basename: BASE } : undefined);
}
