import { z } from 'zod';
import { ApiError, BOUNDARY_LIMITS } from '@srh/shared';
import { addBoundary, storedBoundaries } from '../../modules/projects/boundaries';
import { getThreadRow } from '../../modules/threads/service';
import { getMessageRow } from '../../modules/timeline/service';
import { defineTool, ToolError } from './types';

/**
 * record_boundary：成员定下常驻禁令（「以后都别碰正式方案」「不要用 SWaT 的测试集调参」）时，
 * 当轮就把它记下来。规则存在对话之外，每一轮都在系统提示里，压缩不会丢；
 * block 里的词出现在工具调用参数里会被直接拒绝。agent 只能引用成员的消息添加，只有成员能删。
 */
export const boundaryTools = [
  defineTool({
    name: 'record_boundary',
    description:
      '成员定下长期有效的禁令或边界时（「不要再改正式方案」「以后都别用 X」「禁止把数据发到外面」），在那一轮先调用它记下来，再做别的。规则存在对话之外，每一轮都会出现在你的上下文里，压缩也不会丢；block 里的词出现在任何工具调用参数中都会被直接拒绝。只记成员明确定下的规则，引用那条成员消息；不要替成员发明规则。scope 默认：线程里是 thread，协调者是 project。被拦下时不要换写法绕过，告诉成员。',
    roles: ['coordinator', 'thread'] as const,
    schema: z.object({
      message_id: z.string().describe('定下这条规则的成员消息 id'),
      rule: z
        .string()
        .min(1)
        .max(BOUNDARY_LIMITS.ruleChars)
        .describe('规则，用成员自己的话，简短完整'),
      block: z
        .array(z.string().min(1).max(BOUNDARY_LIMITS.blockChars))
        .max(BOUNDARY_LIMITS.block)
        .optional()
        .describe(
          '规则明确禁止出现在工具调用里的确切字符串（最多 10 个）；规则是关于做法而不是具体文字时留空',
        ),
      scope: z
        .enum(['thread', 'project'])
        .optional()
        .describe('thread = 只对这个线程；project = 整个课题，只在成员这么说时用'),
      thread_id: z.string().optional().describe('仅协调者：scope=thread 时规则属于哪个线程'),
    }),
    async run(tc, args) {
      const m = await getMessageRow(tc.ctx, tc.project.id, args.message_id);
      if (!m || !m.agentVisible) throw new ToolError(`找不到消息 ${args.message_id}`);
      if (m.authorKind !== 'user')
        throw new ToolError(`消息 ${args.message_id} 不是成员发的；只记成员亲自定下的规则`);
      const coordinator = tc.session.role === 'coordinator';
      const scope = args.scope ?? (coordinator ? 'project' : 'thread');
      let threadId: string | null = null;
      if (scope === 'thread') {
        if (coordinator) {
          if (!args.thread_id) throw new ToolError('协调者记线程规则时要给 thread_id');
          const row = await getThreadRow(tc.ctx, tc.project.id, args.thread_id);
          if (!row || row.kind !== 'project')
            throw new ToolError(`找不到项目线程 ${args.thread_id}`);
          threadId = row.id;
        } else {
          threadId = tc.thread?.id ?? null;
          if (!threadId) throw new ToolError('这个会话没有线程');
        }
      }
      try {
        const rule = await addBoundary(
          tc.ctx,
          tc.project.id,
          {
            text: args.rule,
            block: args.block ?? [],
            threadId,
            via: 'agent',
            userId: m.authorId,
            messageId: m.id,
          },
          tc.actor,
        );
        // 本轮剩下的工具调用立刻按新规则拦截（下一轮会从数据库重新读）
        const current = storedBoundaries(tc.project.settings);
        if (!current.some((r) => r.id === rule.id))
          tc.project.settings = { ...(tc.project.settings ?? {}), boundaries: [...current, rule] };
        return {
          ok: true,
          id: rule.id,
          scope: rule.threadId ? 'thread' : 'project',
          blocked: rule.block,
          note: '已记下。成员可以在「设置 → 协调者指令 → 常驻规则」或线程标题旁的「规则」里看到并删除它。',
        };
      } catch (err) {
        if (err instanceof ApiError) throw new ToolError(err.message);
        throw err;
      }
    },
  }),
];
