/** 交互页面（agent 发布的可交互页面）：沙箱面板、版本、分享与收数据只给网页用，不开放给令牌和 MCP。 */
export const PAGES_INTERACTIVE_ROUTES = new Set([
  'GET /projects/:projectId/pages',
  'GET /projects/:projectId/pages/:pageId',
  'GET /projects/:projectId/pages/:pageId/raw',
  'GET /projects/:projectId/pages/:pageId/submissions',
  'GET /projects/:projectId/pages/:pageId/versions/:version',
  'GET /public/pages/:token',
  'POST /projects/:projectId/pages/:pageId/share',
  'POST /projects/:projectId/pages/:pageId/submissions',
  'POST /public/pages/:token/submissions',
]);
