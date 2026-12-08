import type { AgentRole } from '@srh/shared';
import type { AppContext } from '../../context';
import { collabTools } from './collab';
import { computeTools } from './compute';
import { computerTools } from './computer';
import { toolAllowedInDeployment } from './deployment-policy';
import { fileTools } from './files';
import { githubTools } from './github';
import { latexTools } from './latex';
import { libraryTools } from './library';
import { messagingTools } from './messaging';
import { notebookTools } from './notebooks';
import { projectTools } from './project';
import { researchTools } from './research';
import { researchWorkspaceTools } from './research-workspace';
import { todoTools } from './todos';
import { boundaryTools } from './boundaries';
import { subagentTools } from './subagents';
import type { ToolDef } from './types';
import { visionTools } from './vision';
import { webTools } from './web';
// 「成果」暂时隐藏（kk 2026-11-27）：agent 不再拿到 publish_result；恢复时取消下面两处注释，并把 web 的 RESULTS_VISIBLE 改回 true。
// import { resultTools } from './results';
import { pageTools } from './pages';

/**
 * 工具注册表。名称与 prompts/ 里完全一致；本会话实际可用的工具名会填进 {{tool_list}}。
 * 某些工具只在条件满足时出现（协作模块已注册端口、联网已开启）。
 */
export const ALL_TOOLS: ToolDef[] = [
  ...messagingTools,
  ...pageTools,
  ...todoTools,
  ...boundaryTools,
  ...projectTools,
  ...collabTools,
  ...latexTools,
  ...notebookTools,
  ...fileTools,
  ...visionTools,
  ...webTools,
  ...libraryTools,
  ...githubTools,
  ...researchTools,
  ...researchWorkspaceTools,
  // ...resultTools,
  ...subagentTools,
  ...computeTools,
  ...computerTools,
];

export function toolsFor(ctx: AppContext, role: AgentRole): ToolDef[] {
  return ALL_TOOLS.filter(
    (t) =>
      toolAllowedInDeployment(ctx.config, t.name) &&
      t.roles.includes(role) &&
      (t.enabled?.(ctx) ?? true),
  );
}
