import type { QueryClient } from '@tanstack/react-query';
import type { RouteObject } from 'react-router';
// 列表页的数据模块静态引入：预取时不必先多等一跳去下载它们（线上一跳几百毫秒）。
// 这些模块只有查询定义和小工具，编辑器等大依赖仍跟着各自页面懒加载。
import { inboxQueryOptions } from '@/features/inbox/inbox-api';
import { reportsQueryOptions } from '@/features/reports/api';
import { agentsQueryOptions, threadsQueryOptions } from '@/lib/project';
import { tr } from '@/lib/i18n';

type RoutesModule = () => Promise<RouteObject[]>;
type LazyResult = { element?: RouteObject['element']; Component?: RouteObject['Component'] };

/** 列表页首屏数据：与页面里 useQuery 同一个查询键，提前放进缓存后进入页面不再显示骨架屏。 */
export type PagePrefetch = (qc: QueryClient, projectId: string) => Promise<unknown>;

export interface LazyRouteSpec {
  path?: string;
  index?: true;
  title: string;
}

export interface LazyRouteGroup {
  name: string;
  specs: LazyRouteSpec[];
  load: RoutesModule;
  /** 列表页（不带参数的那条路由）的首屏数据 */
  prefetch?: PagePrefetch;
  /** false：空闲时不提前下载这组代码（只在进入或悬停时下载，例如云电脑的 noVNC） */
  idle?: false;
}

const modules = new WeakMap<RoutesModule, Promise<RouteObject[]>>();
const pages = new WeakMap<() => Promise<LazyResult>, Promise<LazyResult>>();

/** 代码加载去重；失败不缓存，刷新/重试可以重新请求。不会执行页面中的数据请求。 */
function loadOnce<T>(cache: WeakMap<() => Promise<T>, Promise<T>>, load: () => Promise<T>) {
  let pending = cache.get(load);
  if (!pending) {
    pending = Promise.resolve().then(load);
    cache.set(load, pending);
    void pending.catch(() => cache.delete(load));
  }
  return pending;
}

export async function loadRoute(group: LazyRouteGroup, spec: LazyRouteSpec): Promise<LazyResult> {
  const routes = await loadOnce(modules, group.load);
  const route = routes.find((r) => (spec.index ? r.index : r.path === spec.path));
  if (!route) throw new Error(tr('路由 {value} 不存在', { value: spec.path ?? '(index)' }));
  if (typeof route.lazy === 'function') {
    return loadOnce(pages, route.lazy as () => Promise<LazyResult>);
  }
  return { element: route.element, ...(route.Component ? { Component: route.Component } : {}) };
}

/** 标题与路径同步注册，页面与详情编辑器各自延迟加载。 */
export function lazyRoutes(specs: LazyRouteSpec[], load: RoutesModule): RouteObject[] {
  const group = { name: '', specs, load };
  return specs.map((spec) => ({
    ...(spec.index ? { index: true as const } : { path: spec.path }),
    handle: { title: spec.title },
    lazy: () => loadRoute(group, spec),
  }));
}

/** 协作功能路由表（相对 /p/:projectId）。 */
export const COLLAB_LAZY: LazyRouteGroup[] = [
  {
    name: 'notebooks',
    specs: [{ path: 'notebooks/:notebookId', title: 'Notebook' }],
    load: () => import('@/features/notebooks/routes').then((m) => m.notebookRoutes),
  },
  {
    name: 'retired',
    specs: [
      { path: 'experiments', title: tr('内容已移除') },
      { path: 'experiments/:experimentId', title: tr('内容已移除') },
      { path: 'desktop', title: tr('内容已移除') },
    ],
    load: () => import('@/features/retired/routes').then((m) => m.retiredRoutes),
  },
  {
    name: 'docs',
    specs: [
      { path: 'docs', title: tr('文档') },
      { path: 'docs/:docId', title: tr('文档') },
    ],
    load: () => import('@/features/docs/routes').then((m) => m.docsRoutes),
  },
  {
    name: 'publishing',
    // 期刊与会议、投稿和稿件在课题里打开（侧栏保留）；顶层 /press、/submit、/publishing 仍可直接访问
    specs: [
      { path: 'publishing', title: tr('我的稿件') },
      { path: 'publishing/all', title: tr('我的稿件') },
      { path: 'publishing/submissions/:id', title: tr('我的稿件') },
      { path: 'publishing/invitations/:token', title: tr('我的稿件') },
      { path: 'press/:venue?/:article?', title: tr('期刊与会议') },
      { path: 'submit/:venue', title: tr('投稿') },
      { path: 'submit/:venue/new', title: tr('投稿') },
      { path: 'submit/:venue/intake/:submissionId', title: tr('投稿') },
      { path: 'submit/:venue/manuscripts/:submissionId', title: tr('投稿') },
      { path: 'submit/:venue/commit', title: tr('投稿') },
    ],
    idle: false,
    load: () => import('@/features/publishing/routes').then((m) => m.publishingRoutes),
  },
  {
    name: 'research',
    specs: [
      { path: 'research', title: tr('研究空间') },
      { path: 'research/:recordId', title: tr('研究空间') },
      { path: 'research-items/:itemId', title: tr('研究内容') },
      { path: 'research-findings/:findingId', title: tr('研究结论') },
      { path: 'research-templates', title: tr('研究空间') },
      { path: 'research-sources', title: tr('研究资料') },
      { path: 'research-sources/:sourceId', title: tr('研究资料') },
    ],
    load: () => import('@/features/research/routes').then((m) => m.researchRoutes),
  },
  {
    name: 'versioning',
    specs: [{ path: 'proposals/:proposalId', title: tr('改动提案') }],
    load: () => import('@/features/versioning/routes').then((m) => m.versioningRoutes),
  },
  {
    name: 'reports',
    specs: [
      { path: 'reports', title: tr('组会汇报') },
      { path: 'reports/:reportId', title: tr('组会汇报') },
    ],
    load: () => import('@/features/reports/routes').then((m) => m.reportsRoutes),
    prefetch: (qc, pid) => qc.prefetchQuery(reportsQueryOptions(pid)),
  },
  {
    name: 'pages',
    specs: [{ path: 'outputs', title: tr('产出') }],
    load: () => import('@/features/pages/routes').then((m) => m.pagesRoutes),
  },
  {
    name: 'results',
    specs: [
      { path: 'results', title: tr('成果') },
      { path: 'results/:resultId', title: tr('成果') },
    ],
    load: () => import('@/features/results/routes').then((m) => m.resultsRoutes),
  },
  {
    name: 'skills-library',
    specs: [{ path: 'skills', title: tr('技能库') }],
    load: () => import('@/features/skills-library/routes').then((m) => m.skillsLibraryRoutes),
  },
  {
    name: 'project-tools',
    specs: [
      { path: 'memory', title: tr('项目记忆') },
      { path: 'routines', title: tr('定时任务') },
    ],
    load: () => import('@/features/project-tools/routes').then((m) => m.projectToolsRoutes),
  },
  {
    name: 'library',
    specs: [
      { path: 'library', title: tr('文献库') },
      { path: 'library/:paperId', title: tr('论文阅读') },
    ],
    load: () => import('@/features/library/routes').then((m) => m.libraryRoutes),
  },
];

/** 所有项目页共用一份代码加载入口，路由导航与意图预加载共享缓存。 */
export const PROJECT_LAZY: LazyRouteGroup[] = [
  {
    name: 'coordinator',
    specs: [{ index: true, title: tr('协作台') }],
    load: () => import('@/features/coordinator/routes').then((m) => m.coordinatorRoutes),
  },
  {
    name: 'workspace',
    specs: [
      { path: 'workspace', title: tr('我的工作区') },
      { path: 'workspace/:threadId', title: tr('我的工作区') },
    ],
    load: () => import('@/features/workspace/routes').then((m) => m.workspaceRoutes),
    prefetch: (qc, pid) =>
      Promise.all([
        qc.prefetchQuery(threadsQueryOptions(pid, { kind: 'personal' })),
        qc.prefetchQuery(agentsQueryOptions(pid)),
      ]),
  },
  {
    name: 'threads',
    specs: [
      { path: 'threads', title: tr('线程') },
      { path: 'threads/:threadId', title: tr('线程详情') },
    ],
    load: () => import('@/features/threads/routes').then((m) => m.threadsRoutes),
    prefetch: (qc, pid) =>
      Promise.all([
        qc.prefetchQuery(threadsQueryOptions(pid, { kind: 'project' })),
        qc.prefetchQuery(agentsQueryOptions(pid)),
      ]),
  },
  ...COLLAB_LAZY,
  {
    name: 'inbox',
    specs: [{ path: 'inbox', title: tr('待我处理') }],
    load: () => import('@/features/inbox/routes').then((m) => m.inboxRoutes),
    prefetch: (qc, pid) => qc.prefetchQuery(inboxQueryOptions(pid, false)),
  },
  {
    name: 'settings',
    specs: [{ path: 'settings', title: tr('设置') }],
    load: () => import('@/features/settings/routes').then((m) => m.settingsRoutes),
  },
  {
    name: 'usage',
    specs: [{ path: 'usage', title: tr('用量') }],
    load: () => import('@/features/usage/routes').then((m) => m.usageRoutes),
  },
  {
    name: 'help',
    specs: [{ path: 'help', title: tr('帮助中心') }],
    load: () => import('@/features/help/routes').then((m) => m.helpRoutes),
  },
];
