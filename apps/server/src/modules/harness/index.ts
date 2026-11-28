import { and, eq, inArray } from 'drizzle-orm';
import {
  ApiError,
  BoundaryCreateInput,
  BtwInput,
  CommandRunInput,
  GoalUpdateInput,
  ProjectAgentSettingsInput,
  McpServerCreateInput,
  McpServerUpdateInput,
  ProfileCreateInput,
  ProfileUpdateInput,
  ProviderCreateInput,
  ProviderUpdateInput,
  SessionSettingsInput,
  SkillCreateInput,
  SkillForkInput,
  SkillImportInput,
  SkillUpdateInput,
  type Skill,
  SlashCommandCreateInput,
  SlashCommandUpdateInput,
  type ActorRef,
  type AgentRole,
  type Boundary,
  type BtwResult,
  type CommandRunResult,
  type ProjectAgentSettings,
  type HarnessSummary,
} from '@srh/shared';
import { modelCatalog, resolveModel } from '../../agents/llm/registry';
import { runtimeHooks } from '../../agents/runtime/hooks';
import { agentSessions, projects } from '../../db/schema';
import { toProject } from '../projects/service';
import { defaultsFor, mergeAgentSettings, projectAgentSettings } from '../projects/agent-settings';
import { changeGoal, goalChangeFromInput } from '../agents/goal';
import { setCoordinatorMuted } from '../threads/service';
import { addBoundary, removeBoundary, storedBoundaries } from '../projects/boundaries';
import { parse } from '../../lib/http';
import { apiTokenFor, requireProject, type ProjectAccess } from '../auth/guard';
import { getSession, markContextStale, toAgentSession, updateSession } from '../agents/service';
import { getThreadRow, threadVisibleTo } from '../threads/service';
import type { ModuleDef } from '../types';
import { forDisplay, listCommands, listProfiles, listSkills, skillUsageStats } from './catalog';
import * as svc from './service';

/**
 * Agent harness 能力（API.md §2.13，ARCHITECTURE.md §7.6）：模型与推理强度、MCP 服务器、Skill、
 * 斜杠指令、科研 profile。归属：harness 线程。
 *
 *   GET    P/harness                         输入框一次取齐：模型目录 + 指令 + skill + profile
 *   GET    P/models                          模型目录
 *   POST   P/providers  PATCH/DELETE P/providers/:id  POST P/providers/:id/test
 *   GET    P/mcp-servers  POST  PATCH/DELETE P/mcp-servers/:id  POST P/mcp-servers/:id/refresh
 *   GET    P/skills  POST  POST P/skills/import  PATCH/DELETE P/skills/:id
 *   GET    P/commands  POST  PATCH/DELETE P/commands/:id  POST P/commands/run
 *   GET    P/profiles  POST  PATCH/DELETE P/profiles/:id
 *   PATCH  P/agents/:sessionId/settings      会话的模型 / 强度 / profile（model:null 回到课题默认）
 *   PATCH  P/agents/:sessionId/goal          持续目标：设定 / 暂停 / 恢复 / 标受阻 / 清除
 *   GET/PATCH P/agent-settings               课题默认：协调者 / 新线程的模型与强度
 */
type P = { projectId: string };
type PI = P & { id: string };
type PS = P & { sessionId: string };

/** 个人作用域只在个人工作区里有意义；设置页 / 输入框都按「我」来看 */
function me(access: ProjectAccess) {
  return access.user.id;
}

export const harnessModule: ModuleDef = {
  name: 'harness',
  owner: 'backend',
  register(app) {
    const ctx = app.ctx;
    const base = '/projects/:projectId';

    app.get<{ Params: P }>(`${base}/harness`, async (req): Promise<HarnessSummary> => {
      const access = await requireProject(req, req.params.projectId, 'view');
      const pid = req.params.projectId;
      const [catalog, commands, skills, profiles, usage] = await Promise.all([
        modelCatalog(ctx, pid),
        listCommands(ctx, pid, me(access)),
        listSkills(ctx, pid, me(access)),
        listProfiles(ctx, pid, me(access)),
        skillUsageStats(ctx, pid),
      ]);
      return { catalog, commands, skills: forDisplay(skills, usage), profiles };
    });

    app.get<{ Params: P }>(`${base}/models`, async (req) => {
      await requireProject(req, req.params.projectId, 'view');
      return modelCatalog(ctx, req.params.projectId);
    });

    // ------------------------------------------------------------ provider
    app.post<{ Params: P }>(`${base}/providers`, async (req, reply) => {
      const access = await requireProject(req, req.params.projectId, 'manage');
      return reply
        .status(201)
        .send(
          await svc.createProvider(
            ctx,
            access,
            req.params.projectId,
            parse(ProviderCreateInput, req.body),
          ),
        );
    });
    app.patch<{ Params: PI }>(`${base}/providers/:id`, async (req) => {
      const access = await requireProject(req, req.params.projectId, 'manage');
      return svc.updateProvider(
        ctx,
        access,
        req.params.projectId,
        req.params.id,
        parse(ProviderUpdateInput, req.body),
      );
    });
    app.delete<{ Params: PI }>(`${base}/providers/:id`, async (req, reply) => {
      const access = await requireProject(req, req.params.projectId, 'manage');
      await svc.deleteProvider(ctx, access, req.params.projectId, req.params.id);
      return reply.status(204).send();
    });
    app.post<{ Params: PI }>(`${base}/providers/:id/test`, async (req) => {
      await requireProject(req, req.params.projectId, 'manage');
      return svc.testProvider(ctx, req.params.projectId, req.params.id);
    });

    // ------------------------------------------------------------ MCP
    app.get<{ Params: P }>(`${base}/mcp-servers`, async (req) => {
      const access = await requireProject(req, req.params.projectId, 'view');
      return svc.listMcpServers(ctx, access, req.params.projectId);
    });
    app.post<{ Params: P }>(`${base}/mcp-servers`, async (req, reply) => {
      const access = await requireProject(req, req.params.projectId, 'write');
      return reply
        .status(201)
        .send(
          await svc.createMcpServer(
            ctx,
            access,
            req.params.projectId,
            parse(McpServerCreateInput, req.body),
          ),
        );
    });
    app.patch<{ Params: PI }>(`${base}/mcp-servers/:id`, async (req) => {
      const access = await requireProject(req, req.params.projectId, 'write');
      return svc.updateMcpServer(
        ctx,
        access,
        req.params.projectId,
        req.params.id,
        parse(McpServerUpdateInput, req.body),
      );
    });
    app.delete<{ Params: PI }>(`${base}/mcp-servers/:id`, async (req, reply) => {
      const access = await requireProject(req, req.params.projectId, 'write');
      await svc.deleteMcpServer(ctx, access, req.params.projectId, req.params.id);
      return reply.status(204).send();
    });
    app.post<{ Params: PI }>(`${base}/mcp-servers/:id/refresh`, async (req) => {
      const access = await requireProject(req, req.params.projectId, 'write');
      return svc.refreshMcpServer(ctx, access, req.params.projectId, req.params.id);
    });

    // ------------------------------------------------------------ skill
    app.get<{ Params: P }>(`${base}/skills`, async (req) => {
      const access = await requireProject(req, req.params.projectId, 'view');
      const [list, usage] = await Promise.all([
        listSkills(ctx, req.params.projectId, me(access), false),
        skillUsageStats(ctx, req.params.projectId),
      ]);
      return forDisplay(list, usage);
    });
    /** 单个 skill 的完整内容（内置库在列表里省略了正文和其余案例）；id 可以是 builtin:<slug> */
    app.get<{ Params: PI }>(`${base}/skills/:id`, async (req): Promise<Skill> => {
      const access = await requireProject(req, req.params.projectId, 'view');
      const pid = req.params.projectId;
      const s = (await listSkills(ctx, pid, me(access), false)).find((x) => x.id === req.params.id);
      if (!s) throw new ApiError('not_found', '找不到这个 skill');
      const u = (await skillUsageStats(ctx, pid)).get(s.slug);
      return { ...s, usageCount: u?.count ?? 0, lastUsedAt: u?.lastUsedAt ?? null };
    });
    /** 复制成组内方法（课题级 skill，可编辑，版本从 1 起） */
    app.post<{ Params: PI }>(`${base}/skills/:id/fork`, async (req, reply) => {
      const access = await requireProject(req, req.params.projectId, 'write');
      const pid = req.params.projectId;
      const input = parse(SkillForkInput, req.body ?? {});
      const source = (await listSkills(ctx, pid, me(access), false)).find(
        (x) => x.id === req.params.id,
      );
      if (!source) throw new ApiError('not_found', '找不到这个 skill');
      return reply.status(201).send(await svc.forkSkill(ctx, access, pid, source, input));
    });
    app.post<{ Params: P }>(`${base}/skills`, async (req, reply) => {
      const access = await requireProject(req, req.params.projectId, 'write');
      return reply
        .status(201)
        .send(
          await svc.createSkill(
            ctx,
            access,
            req.params.projectId,
            parse(SkillCreateInput, req.body),
          ),
        );
    });
    app.post<{ Params: P }>(`${base}/skills/import`, async (req, reply) => {
      const access = await requireProject(req, req.params.projectId, 'write');
      return reply
        .status(201)
        .send(
          await svc.importSkill(
            ctx,
            access,
            req.params.projectId,
            parse(SkillImportInput, req.body),
          ),
        );
    });
    app.patch<{ Params: PI }>(`${base}/skills/:id`, async (req) => {
      const access = await requireProject(req, req.params.projectId, 'write');
      return svc.updateSkill(
        ctx,
        access,
        req.params.projectId,
        req.params.id,
        parse(SkillUpdateInput, req.body),
      );
    });
    app.delete<{ Params: PI }>(`${base}/skills/:id`, async (req, reply) => {
      const access = await requireProject(req, req.params.projectId, 'write');
      await svc.deleteSkill(ctx, access, req.params.projectId, req.params.id);
      return reply.status(204).send();
    });

    // ------------------------------------------------------------ 指令
    app.get<{ Params: P }>(`${base}/commands`, async (req) => {
      const access = await requireProject(req, req.params.projectId, 'view');
      return listCommands(ctx, req.params.projectId, me(access));
    });
    app.post<{ Params: P }>(`${base}/commands`, async (req, reply) => {
      const access = await requireProject(req, req.params.projectId, 'write');
      return reply
        .status(201)
        .send(
          await svc.createCommand(
            ctx,
            access,
            req.params.projectId,
            parse(SlashCommandCreateInput, req.body),
          ),
        );
    });
    app.patch<{ Params: PI }>(`${base}/commands/:id`, async (req) => {
      const access = await requireProject(req, req.params.projectId, 'write');
      return svc.updateCommand(
        ctx,
        access,
        req.params.projectId,
        req.params.id,
        parse(SlashCommandUpdateInput, req.body),
      );
    });
    app.delete<{ Params: PI }>(`${base}/commands/:id`, async (req, reply) => {
      const access = await requireProject(req, req.params.projectId, 'write');
      await svc.deleteCommand(ctx, access, req.params.projectId, req.params.id);
      return reply.status(204).send();
    });

    // ------------------------------------------------------------ 课题默认模型
    app.get<{ Params: P }>(`${base}/agent-settings`, async (req) => {
      await requireProject(req, req.params.projectId, 'view');
      return projectAgentSettings(ctx, req.params.projectId);
    });
    app.patch<{ Params: P }>(`${base}/agent-settings`, async (req) => {
      const access = await requireProject(req, req.params.projectId, 'manage');
      const pid = req.params.projectId;
      const input = parse(ProjectAgentSettingsInput, req.body);
      for (const key of ['coordinatorModel', 'threadModel'] as const) {
        const model = input[key];
        if (!model) continue;
        const r = await resolveModel(ctx, pid, model, null);
        if (r.id !== model)
          throw new ApiError('validation_failed', '所选模型在当前项目不可用，请重新选择', {
            issues: [{ path: key, message: '模型不存在或已停用' }],
          });
      }
      const next = mergeAgentSettings(await projectAgentSettings(ctx, pid), input);
      const [row] = await ctx.db.db
        .update(projects)
        .set({ settings: next, updatedAt: new Date() })
        .where(eq(projects.id, pid))
        .returning();
      await ctx.bus.publish({
        projectId: pid,
        type: 'project.updated',
        payload: toProject(row!),
        actor: access.actor,
      });
      await followDefaults(pid, next, access.actor);
      return next;
    });

    // ------------------------------------------------------------ 常驻规则
    app.get<{ Params: P }>(`${base}/boundaries`, async (req): Promise<Boundary[]> => {
      await requireProject(req, req.params.projectId, 'view');
      return storedBoundaries(await projectAgentSettings(ctx, req.params.projectId));
    });
    app.post<{ Params: P }>(`${base}/boundaries`, async (req, reply) => {
      const access = await requireProject(req, req.params.projectId, 'write');
      if (access.actor.kind !== 'user')
        throw new ApiError('forbidden', '常驻规则只能由成员在界面上添加');
      const input = parse(BoundaryCreateInput, req.body);
      if (input.threadId) {
        const thread = await getThreadRow(ctx, req.params.projectId, input.threadId);
        if (!thread) throw new ApiError('not_found', '线程不存在');
      }
      const rule = await addBoundary(
        ctx,
        req.params.projectId,
        { ...input, via: 'member', userId: access.actor.id },
        access.actor,
      );
      return reply.status(201).send(rule);
    });
    app.delete<{ Params: PI }>(`${base}/boundaries/:id`, async (req, reply) => {
      const access = await requireProject(req, req.params.projectId, 'write');
      // agent（含外部接入的 API 令牌）不能删：规则就是用来约束它们的
      if (access.actor.kind !== 'user') throw new ApiError('forbidden', '常驻规则只能由成员删除');
      const done = await removeBoundary(ctx, req.params.projectId, req.params.id, access.actor);
      if (!done) throw new ApiError('not_found', '这条规则已经不在了');
      return reply.status(204).send();
    });

    /**
     * /btw 旁支提问：拿协调者（threadId=null）或线程 agent 当前的上下文问一句，只读、不调工具。
     * 回答直接返回给输入框，不写进对话历史，agent 正在跑的一轮不受影响；空闲时也能问。
     */
    app.post<{ Params: P }>(`${base}/btw`, async (req): Promise<BtwResult> => {
      const access = await requireProject(req, req.params.projectId, 'write');
      if (access.actor.kind !== 'user' || (await apiTokenFor(req)))
        throw new ApiError('forbidden', '只有成员能用 /btw 旁支提问');
      const input = parse(BtwInput, req.body);
      const session = await sessionFor(access, req.params.projectId, input.threadId);
      if (!runtimeHooks.sideQuestion)
        throw new ApiError('llm_unavailable', '模型服务没有启动，暂时不能旁支提问');
      return runtimeHooks.sideQuestion(session.id, input.question, access.user.id);
    });

    /** 会话类指令：/clear、/compact、/goal clear|pause|resume、/mute、/unmute */
    app.post<{ Params: P }>(`${base}/commands/run`, async (req): Promise<CommandRunResult> => {
      const access = await requireProject(req, req.params.projectId, 'write');
      const input = parse(CommandRunInput, req.body);
      const session = await sessionFor(access, req.params.projectId, input.threadId);
      const name = input.name.replace(/^\//u, '');
      if (name === 'clear') {
        if (session.status === 'running')
          return { ok: false, text: 'agent 正在工作，先停止再清空上下文', messageId: null };
        const had = await svc.clearSessionContext(ctx, session.id);
        await markContextStale(ctx, session.id, 'cleared', access.actor);
        return {
          ok: true,
          text: had ? '已清空 agent 的对话上下文，消息记录仍然保留' : '上下文本来就是空的',
          messageId: null,
        };
      }
      if (name === 'compact') {
        if (session.status === 'running')
          return { ok: false, text: 'agent 正在工作，等这一轮结束再压缩', messageId: null };
        if (!runtimeHooks.compactSession)
          return { ok: false, text: '模型服务没有启动，暂时不能压缩', messageId: null };
        const done = await runtimeHooks.compactSession(session.id);
        if (done) await markContextStale(ctx, session.id, 'compacted', access.actor);
        return {
          ok: true,
          text: done ? '已把较早的对话压缩成摘要' : '对话还很短，不需要压缩',
          messageId: null,
        };
      }
      const goalArg = input.args.trim().toLowerCase();
      if (name === 'goal' && goalArg === 'clear') {
        await changeGoal(ctx, session, { kind: 'clear' }, access.actor);
        return { ok: true, text: '已清除持续目标', messageId: null };
      }
      if (name === 'goal' && (goalArg === 'pause' || goalArg === 'resume')) {
        if (!session.goal) return { ok: false, text: '这里还没有持续目标', messageId: null };
        const status = goalArg === 'pause' ? 'paused' : 'active';
        if (session.goalStatus === status)
          return {
            ok: false,
            text: status === 'paused' ? '持续目标已经暂停了' : '持续目标正在推进',
            messageId: null,
          };
        await changeGoal(ctx, session, { kind: 'status', status }, access.actor);
        return {
          ok: true,
          text: status === 'paused' ? '已暂停持续目标，agent 不会再自动推进' : '已恢复持续目标',
          messageId: null,
        };
      }
      if (name === 'mute' || name === 'unmute') {
        if (!input.threadId) return { ok: false, text: '这个指令要在线程里用', messageId: null };
        const t = await getThreadRow(ctx, req.params.projectId, input.threadId);
        if (!t || t.kind !== 'project')
          return { ok: false, text: '只有项目线程可以禁言协调者', messageId: null };
        const muted = name === 'mute';
        const r = await setCoordinatorMuted(ctx, t, muted, access.actor);
        return {
          ok: r.changed,
          text: r.changed
            ? muted
              ? '已禁言协调者：它不会再给这个线程发消息、催促或打断'
              : '已解除禁言，协调者可以重新跟进这个线程'
            : muted
              ? '这个线程已经禁言了协调者'
              : '这个线程没有禁言协调者',
          messageId: null,
        };
      }
      throw new ApiError('bad_request', `/${name} 不是会话类指令，直接作为消息发送即可`);
    });

    // ------------------------------------------------------------ profile
    app.get<{ Params: P }>(`${base}/profiles`, async (req) => {
      const access = await requireProject(req, req.params.projectId, 'view');
      return listProfiles(ctx, req.params.projectId, me(access), false);
    });
    app.post<{ Params: P }>(`${base}/profiles`, async (req, reply) => {
      const access = await requireProject(req, req.params.projectId, 'write');
      return reply
        .status(201)
        .send(
          await svc.createProfile(
            ctx,
            access,
            req.params.projectId,
            parse(ProfileCreateInput, req.body),
          ),
        );
    });
    app.patch<{ Params: PI }>(`${base}/profiles/:id`, async (req) => {
      const access = await requireProject(req, req.params.projectId, 'write');
      return svc.updateProfile(
        ctx,
        access,
        req.params.projectId,
        req.params.id,
        parse(ProfileUpdateInput, req.body),
      );
    });
    app.delete<{ Params: PI }>(`${base}/profiles/:id`, async (req, reply) => {
      const access = await requireProject(req, req.params.projectId, 'write');
      await svc.deleteProfile(ctx, access, req.params.projectId, req.params.id);
      return reply.status(204).send();
    });

    // ------------------------------------------------------------ 会话设置
    app.patch<{ Params: PS }>(`${base}/agents/:sessionId/settings`, async (req) => {
      const access = await requireProject(req, req.params.projectId, 'write');
      const input = parse(SessionSettingsInput, req.body);
      const row = await getSession(ctx, req.params.projectId, req.params.sessionId);
      if (!row) throw new ApiError('not_found', 'agent 会话不存在');
      await assertSessionVisible(access, row.threadId);
      const set: Partial<typeof row> = {};
      if (input.model !== undefined) {
        // 校验模型存在；null 回到课题默认（协调者 / 项目线程跟随设置里的默认，个人会话回到部署默认）
        if (input.model) {
          const r = await resolveModel(ctx, row.projectId, input.model, null);
          if (r.id !== input.model)
            throw new ApiError('validation_failed', `没有这个模型：${input.model}`, {
              issues: [{ path: 'model', message: '模型不存在或已停用' }],
            });
          set.model = input.model;
          set.modelPinned = true;
        } else {
          const d = await roleDefault(row.projectId, row.role);
          set.model = d.model;
          set.modelPinned = false;
          // 回到默认时强度也跟着默认走，除非这次同时指定了强度
          if (input.effort === undefined && row.role !== 'personal') set.effort = d.effort;
        }
      }
      if (input.effort !== undefined) {
        set.effort = input.effort;
        // 只改强度也算「单独选过」：之后课题默认变了不再覆盖
        if (input.model === undefined || input.model) set.modelPinned = true;
      }
      if (input.profile !== undefined) {
        if (input.profile) {
          const owner = await personalOwner(row.projectId, row.threadId);
          const profiles = await listProfiles(ctx, row.projectId, owner);
          if (!profiles.some((p) => p.slug === input.profile))
            throw new ApiError('validation_failed', `没有这个 profile：${input.profile}`);
        }
        set.profile = input.profile;
      }
      const updated = Object.keys(set).length
        ? await updateSession(ctx, row.id, set, access.actor)
        : row;
      return toAgentSession(updated ?? row);
    });

    // ------------------------------------------------------------ 持续目标
    app.patch<{ Params: PS }>(`${base}/agents/:sessionId/goal`, async (req) => {
      const access = await requireProject(req, req.params.projectId, 'write');
      const input = parse(GoalUpdateInput, req.body);
      const row = await getSession(ctx, req.params.projectId, req.params.sessionId);
      if (!row) throw new ApiError('not_found', 'agent 会话不存在');
      await assertSessionVisible(access, row.threadId);
      const updated = await changeGoal(ctx, row, goalChangeFromInput(input), access.actor);
      return toAgentSession(updated);
    });

    /** 某个角色的课题默认：设置里没配就用部署默认 */
    async function roleDefault(projectId: string, role: AgentRole) {
      const d = defaultsFor(await projectAgentSettings(ctx, projectId), role);
      return {
        model: d.model ?? (await modelCatalog(ctx, projectId)).defaultModel,
        effort: d.effort,
      };
    }

    /** 课题默认改了：没单独选过模型的协调者 / 项目线程会话一起改（下一次调用起生效） */
    async function followDefaults(
      projectId: string,
      settings: ProjectAgentSettings,
      actor: ActorRef,
    ) {
      const fallback = (await modelCatalog(ctx, projectId)).defaultModel;
      for (const role of ['coordinator', 'thread'] as const) {
        const d = defaultsFor(settings, role);
        const rows = await ctx.db.db
          .select()
          .from(agentSessions)
          .where(
            and(
              eq(agentSessions.projectId, projectId),
              eq(agentSessions.role, role),
              eq(agentSessions.modelPinned, false),
            ),
          );
        const model = d.model ?? fallback;
        const stale = rows.filter((r) => r.model !== model || r.effort !== d.effort);
        if (!stale.length) continue;
        await ctx.db.db
          .update(agentSessions)
          .set({ model, effort: d.effort })
          .where(
            inArray(
              agentSessions.id,
              stale.map((r) => r.id),
            ),
          );
        for (const r of stale) {
          await ctx.bus.publish({
            projectId,
            threadId: r.threadId,
            type: 'agent.updated',
            payload: toAgentSession({ ...r, model, effort: d.effort }),
            actor,
          });
        }
      }
    }

    async function personalOwner(projectId: string, threadId: string | null) {
      if (!threadId) return null;
      const t = await getThreadRow(ctx, projectId, threadId).catch(() => null);
      return t?.kind === 'personal' ? t.ownerUserId : null;
    }

    async function assertSessionVisible(access: ProjectAccess, threadId: string | null) {
      if (!threadId) return;
      const t = await getThreadRow(ctx, access.project.id, threadId);
      if (!t || !threadVisibleTo(t, access.user.id))
        throw new ApiError('not_found', 'agent 会话不存在');
    }

    async function sessionFor(access: ProjectAccess, projectId: string, threadId: string | null) {
      const [row] = await ctx.db.db
        .select()
        .from(agentSessions)
        .where(
          threadId
            ? and(eq(agentSessions.projectId, projectId), eq(agentSessions.threadId, threadId))
            : and(eq(agentSessions.projectId, projectId), eq(agentSessions.role, 'coordinator')),
        );
      if (!row) throw new ApiError('not_found', '这里还没有 agent 会话');
      await assertSessionVisible(access, row.threadId);
      return row;
    }
  },
};
