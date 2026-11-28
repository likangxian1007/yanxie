/** 研究成果卡的免登录出口与平台精选开关：只给网页（官网、公开页、运维后台）用，不开放给令牌。 */
export const RESULTS_INTERACTIVE_ROUTES = new Set([
  'GET /public/results',
  'GET /public/results/:slug',
  'GET /public/results/:slug/files/:index',
  'PUT /admin/results/:slug/featured',
]);
