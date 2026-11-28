import { eq } from 'drizzle-orm';
import type { AgentRole, ProjectAgentSettings, ReasoningEffort } from '@srh/shared';
import type { AppContext } from '../../context';
import { projects } from '../../db/schema';

/**
 * 项目级 agent 默认（设置 → 模型 → 协作台默认）：
 * - 协调者用 coordinatorModel / coordinatorEffort
 * - 项目线程用 threadModel / threadEffort
 * 个人会话不看这里。会话 modelPinned=false 时每一轮都按这里解析，所以默认改了从下一次调用起生效。
 */
export function defaultsFor(
  settings: ProjectAgentSettings | null | undefined,
  role: AgentRole,
): { model: string | null; effort: ReasoningEffort | null } {
  const s = settings ?? {};
  if (role === 'coordinator')
    return { model: s.coordinatorModel ?? null, effort: s.coordinatorEffort ?? null };
  if (role === 'thread') return { model: s.threadModel ?? null, effort: s.threadEffort ?? null };
  return { model: null, effort: null };
}

export async function projectAgentSettings(
  ctx: AppContext,
  projectId: string,
): Promise<ProjectAgentSettings> {
  const [row] = await ctx.db.db
    .select({ settings: projects.settings })
    .from(projects)
    .where(eq(projects.id, projectId));
  return row?.settings ?? {};
}

export async function projectAgentDefaults(ctx: AppContext, projectId: string, role: AgentRole) {
  return defaultsFor(await projectAgentSettings(ctx, projectId), role);
}

/** 只保留 ProjectAgentSettings 的键，去掉 null（null = 跟随部署默认） */
export function mergeAgentSettings(
  current: ProjectAgentSettings,
  patch: ProjectAgentSettings,
): ProjectAgentSettings {
  const next: Record<string, unknown> = { ...current };
  for (const [k, v] of Object.entries(patch)) {
    if (v === undefined) continue;
    if (v === null) delete next[k];
    else next[k] = v;
  }
  return next as ProjectAgentSettings;
}
