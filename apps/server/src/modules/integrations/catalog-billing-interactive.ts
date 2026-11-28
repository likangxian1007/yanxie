/** 余额、充值与积分调整只给网页会话；KyrenPay webhook 自带验签、不走令牌。逐条登记，避免被意外开放给令牌。 */
export const BILLING_INTERACTIVE_ROUTES = new Set([
  'GET /billing/me',
  'GET /billing/orders/:ref',
  'POST /admin/credits',
  'POST /billing/kyren-webhook',
  'POST /billing/topup',
  'GET /billing/projects/:id',
  'GET /billing/projects/:id/turns',
  'POST /billing/projects/:id/transfer',
  'PUT /billing/projects/:id/members/:userId/cap',
  // 课题用量（API.md §2.24.2）：与积分明细同级，只给网页会话
  'GET /projects/:projectId/usage',
]);
