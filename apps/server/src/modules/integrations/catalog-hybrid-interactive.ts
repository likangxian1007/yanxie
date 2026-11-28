/** 混合 AI 看板与脱敏预览只给网页会话用：会探测本机模型、调用本机推理。 */
export const HYBRID_INTERACTIVE_ROUTES = new Set([
  'GET /hybrid/status',
  'POST /hybrid/redact-preview',
  // 「仅本地」文档 AI 交给本机网关前取提示词（docs/compute.md §5.1）
  'POST /projects/:projectId/docs/:docId/ai/prompt',
]);
