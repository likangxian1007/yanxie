import { z } from 'zod';
import { SUBAGENT_MAX_RUNNING_PER_SESSION, SUBAGENT_MAX_ROUNDS } from '@srh/shared';
import { runtimeHooks } from '../runtime/hooks';
import { getSubagent, listSubagents, toSubagent } from '../runtime/subagents';
import { ALL_ROLES, defineTool, ToolError } from './types';

/**
 * 子 agent 工具（对标 DSH 的 subagent）：spawn_subagent、list_subagents、stop_subagent。
 * 运行器在 agents/runtime/subagents.ts；运行时没启动（测试、未配置模型）时这些工具不出现。
 */
const enabled = () => Boolean(runtimeHooks.subagents);

export const subagentTools = [
  defineTool({
    name: 'spawn_subagent',
    description:
      '把一件独立、聚焦的小任务交给后台子 agent（它用自己的上下文工作，只把结论交回给你，中间过程不占你的上下文）。' +
      '适合：能拆成互不依赖的几块、每块要读大量材料而你只需要结论的工作，例如分头检索几个方向的文献、各读几篇论文做对比、核对一组数字的出处。' +
      '不适合：小事、强依赖上一步结果的、需要和成员沟通或需要改动共享文档的。' +
      `子 agent 只有查找/阅读/检索类工具（外加新建文件），不能发消息、认领、改文档，最多 ${SUBAGENT_MAX_ROUNDS} 步；` +
      `同一会话同时最多 ${SUBAGENT_MAX_RUNNING_PER_SESSION} 个。立即返回，不等它做完：可以一次派几个并行，然后继续做别的或结束这一轮；` +
      '每个子 agent 结束时都会唤醒你并带回结论。prompt 要写完整（它看不到你的对话）：目标、范围、要交回什么格式。',
    roles: ALL_ROLES,
    enabled,
    schema: z.object({
      name: z
        .string()
        .max(40)
        .optional()
        .describe('短名字，小写字母、数字和连字符，如 lit-graph-rl；不传则按描述生成'),
      description: z
        .string()
        .min(2)
        .max(120)
        .describe('一句话：这个子 agent 在做什么（界面上显示）'),
      prompt: z
        .string()
        .min(4)
        .max(12_000)
        .describe('完整、自足的任务说明：目标、范围、已知线索、交回的结论格式'),
    }),
    run: async (tc, args) => {
      const runner = runtimeHooks.subagents;
      if (!runner) throw new ToolError('子 agent 暂时不可用，这一步先自己做。');
      const sub = await runner.spawn(tc, {
        name: args.name,
        description: args.description,
        prompt: args.prompt,
      });
      await tc.setActivity(`派出子 agent ${sub.name}`);
      return {
        ok: true,
        subagent_id: sub.id,
        name: sub.name,
        note: '已在后台开始。它结束时会唤醒你并带回结论；现在可以继续做别的，或派更多子 agent，或结束这一轮。',
      };
    },
  }),
  defineTool({
    name: 'list_subagents',
    description:
      '列出本会话派过的子 agent 及状态；传 subagent_id 时返回那一个的完整结论（唤醒里结论过长被截断时用它取全文）。',
    roles: ALL_ROLES,
    enabled,
    schema: z.object({
      subagent_id: z.string().optional(),
      limit: z.number().int().min(1).max(50).default(20),
    }),
    run: async (tc, args) => {
      if (args.subagent_id) {
        const row = await getSubagent(tc.ctx, tc.session.id, args.subagent_id);
        if (!row) throw new ToolError(`本会话没有子 agent ${args.subagent_id}`);
        const s = toSubagent(row);
        return {
          id: s.id,
          name: s.name,
          description: s.description,
          status: s.status,
          prompt: s.prompt,
          result: s.result,
          error: s.error,
          tool_calls: s.toolCalls,
          current: s.current,
        };
      }
      const rows = await listSubagents(tc.ctx, tc.session.id, args.limit);
      return {
        subagents: rows.map((r) => ({
          id: r.id,
          name: r.name,
          description: r.description,
          status: r.status,
          current: r.current ?? undefined,
          tool_calls: r.toolCalls,
          created_at: r.createdAt.toISOString(),
          has_result: Boolean(r.result) || undefined,
        })),
      };
    },
  }),
  defineTool({
    name: 'stop_subagent',
    description:
      '停下本会话一个还在跑的子 agent（不再需要它的结果时）。被停下的子 agent 也会唤醒你一次。',
    roles: ALL_ROLES,
    enabled,
    schema: z.object({ subagent_id: z.string() }),
    run: async (tc, args) => {
      const row = await getSubagent(tc.ctx, tc.session.id, args.subagent_id);
      if (!row) throw new ToolError(`本会话没有子 agent ${args.subagent_id}`);
      if (row.status !== 'running') return { ok: true, status: row.status, note: '它已经结束了' };
      const stopped = await runtimeHooks.subagents?.stop(row.id, '主 agent 停下了它');
      return { ok: Boolean(stopped) };
    },
  }),
];
