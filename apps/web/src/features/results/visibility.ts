/**
 * 「成果」暂时隐藏（kk 2026-11-27）：侧栏入口、「发布为成果」按钮先不显示，agent 也不再拿到 publish_result。
 * 页面、路由与数据都保留，已有的成果链接仍能打开；以后要恢复，把这里改回 true，
 * 并在 apps/server/src/agents/tools/index.ts 里恢复 resultTools。
 */
export const RESULTS_VISIBLE = false as boolean;
