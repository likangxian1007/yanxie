import { z } from 'zod';
import { ApiError, PROJECT_TODO_STATUSES, type ProjectTodo } from '@srh/shared';
import { getThreadRow } from '../../modules/threads/service';
import { getMessageRow } from '../../modules/timeline/service';
import {
  createProjectTodo,
  getProjectTodoRow,
  listProjectTodos,
  updateProjectTodo,
} from '../../modules/project-todos/service';
import { defineTool, ToolError, type ToolContext } from './types';

/**
 * 项目待办账本的 agent 工具：todo_list、todo_add、todo_update（API.md §2.27）。
 * 待办是成员被欠下的结果，不是进度清单：update_status 的清单规划手头的工作，
 * 待办一直留到成员拿到结果。线程 agent 只能动本线程的（和不属于任何线程的），协调者能动全部。
 * 只有成员能删除待办。
 */
const ROLES = ['coordinator', 'thread'] as const;

function myThreadId(tc: ToolContext): string | null {
  return tc.session.role === 'coordinator' ? null : (tc.thread?.id ?? null);
}

async function threadTitle(tc: ToolContext, id: string | null): Promise<string | undefined> {
  if (!id) return undefined;
  return (await getThreadRow(tc.ctx, tc.project.id, id))?.title;
}

async function view(tc: ToolContext, x: ProjectTodo) {
  return {
    id: x.id,
    text: x.text,
    status: x.status,
    thread_id: x.threadId ?? undefined,
    thread: tc.session.role === 'coordinator' ? await threadTitle(tc, x.threadId) : undefined,
    message_id: x.messageId ?? undefined,
    note: x.note ?? undefined,
    evidence: x.evidence ?? undefined,
    auto: x.auto || undefined,
    updated_at: x.updatedAt,
    done_at: x.doneAt ?? undefined,
  };
}

/** 服务层的校验错误转成工具错误，原文给模型看 */
async function guard<T>(fn: () => Promise<T>): Promise<T> {
  try {
    return await fn();
  } catch (err) {
    if (err instanceof ApiError) throw new ToolError(err.message);
    throw err;
  }
}

async function projectThread(tc: ToolContext, id: string) {
  const row = await getThreadRow(tc.ctx, tc.project.id, id);
  if (!row || row.kind !== 'project') throw new ToolError(`找不到项目线程 ${id}`);
  return row;
}

export const todoTools = [
  defineTool({
    name: 'todo_list',
    description:
      '列出待办。待办是成员被欠下的结果，不是进度清单；它存在对话之外，压缩后也在（会话上下文里已有未完成的）。线程 agent 看本线程的，协调者看整个项目的；要看已完成的或某个线程的用它。',
    roles: ROLES,
    schema: z.object({
      status: z
        .enum(['open', 'done', 'all'])
        .optional()
        .describe('open（默认：open、doing、blocked）、done（done 与 dropped）或 all'),
      thread_id: z
        .string()
        .optional()
        .describe('仅协调者：只看这个线程的（"none" = 不属于任何线程的）'),
    }),
    async run(tc, args) {
      const mine = myThreadId(tc);
      const threadId =
        tc.session.role === 'coordinator'
          ? args.thread_id === 'none'
            ? null
            : args.thread_id || undefined
          : mine;
      if (tc.session.role !== 'coordinator' && !mine) throw new ToolError('这个会话没有线程');
      const list = await listProjectTodos(tc.ctx, tc.project.id, {
        threadId,
        status: args.status ?? 'open',
      });
      return { todos: await Promise.all(list.map((x) => view(tc, x))) };
    },
  }),

  defineTool({
    name: 'todo_add',
    description:
      '记一条待办：成员被欠下、这一轮之后还要交付的结果（新提的要求、跟进、答应要做的核对）。待办是成员被欠下的结果，不是进度清单：进度清单（update_status）规划手头的工作，待办一直留到成员拿到结果；它存在对话之外，压缩后仍在你的上下文里，成员在「待办」里能看到这件事被接下了。协调者 start_thread 时已自动为成员的请求记了一条，不要重复记；线程里成员又提了新要求时各记一条。一行，用成员的语言和原话。',
    roles: ROLES,
    schema: z.object({
      text: z.string().min(1).max(300).describe('欠成员的是什么，一行（最多 300 字）'),
      message_id: z.string().optional().describe('提出它的成员消息 id（有的话）'),
      thread_id: z.string().optional().describe('仅协调者：归哪个线程（不传 = 整个项目的）'),
      status: z.enum(['open', 'doing', 'blocked']).optional().describe('默认 open'),
      note: z.string().max(1000).optional().describe('可选备注（在等什么、要记住的细节）'),
    }),
    async run(tc, args) {
      let requestedBy = tc.requesterUserId ?? tc.session.workingForUserId ?? null;
      if (args.message_id) {
        const m = await getMessageRow(tc.ctx, tc.project.id, args.message_id);
        if (!m || !m.agentVisible) throw new ToolError(`找不到消息 ${args.message_id}`);
        if (m.authorKind !== 'user') throw new ToolError(`消息 ${args.message_id} 不是成员发的`);
        requestedBy = m.authorId;
      }
      let threadId: string | null;
      if (tc.session.role === 'coordinator') {
        threadId = args.thread_id ? (await projectThread(tc, args.thread_id)).id : null;
      } else {
        threadId = myThreadId(tc);
        if (!threadId) throw new ToolError('这个会话没有线程');
      }
      const { todo, created } = await guard(() =>
        createProjectTodo(tc.ctx, tc.actor, tc.project.id, {
          text: args.text,
          threadId,
          status: args.status,
          note: args.note,
          messageId: args.message_id ?? null,
          requestedBy,
        }),
      );
      return {
        ok: true,
        ...(created ? {} : { already: true, note: '已有同样的未完成待办，沿用它' }),
        todo: await view(tc, todo),
      };
    },
  }),

  defineTool({
    name: 'todo_update',
    description:
      '随工作推进改待办。待办是成员被欠下的结果，不是进度清单。开始做时 doing；只有成员能解开时 blocked（note 写在等什么）；成员拿到结果后 done，evidence 写成员拿到了什么（合并的 PR、上线的版本、文件、交付的那条回复）；不再欠成员时 dropped，note 写原因（成员不要了、另一条待办覆盖了）。只是写完代码、推送了或计划好了不算完成。线程 agent 只能改本线程的（和不属于任何线程的）；协调者可以用 thread_id 把它移到别的线程。只有成员能删除待办。',
    roles: ROLES,
    schema: z.object({
      id: z.string().describe('待办 id（tdo_…）'),
      status: z.enum(PROJECT_TODO_STATUSES).optional(),
      text: z.string().max(300).optional().describe('改写文字：只在成员改了要求时用'),
      note: z.string().max(1000).optional().describe('备注：在等什么，或为什么放弃（"" 清空）'),
      evidence: z
        .string()
        .max(1000)
        .optional()
        .describe('标记 done 时必填：成员拿到了什么（PR 链接、上线版本、文件、回复）'),
      thread_id: z
        .string()
        .optional()
        .describe('仅协调者：移到这个线程（"none" = 改成整个项目的）'),
    }),
    async run(tc, args) {
      const row = await getProjectTodoRow(tc.ctx, tc.project.id, args.id);
      if (!row) throw new ToolError(`项目里没有待办 ${args.id}`);
      if (tc.session.role !== 'coordinator' && row.threadId && row.threadId !== myThreadId(tc)) {
        const title = (await threadTitle(tc, row.threadId)) ?? row.threadId;
        throw new ToolError(
          `待办 ${args.id} 属于另一个线程「${title}」：用 send_to_coordinator 告诉协调者`,
        );
      }
      let threadId: string | null | undefined;
      if (tc.session.role === 'coordinator' && args.thread_id !== undefined) {
        threadId =
          args.thread_id === 'none' || !args.thread_id
            ? null
            : (await projectThread(tc, args.thread_id)).id;
      }
      const next = await guard(() =>
        updateProjectTodo(tc.ctx, tc.actor, tc.project.id, row.id, {
          status: args.status,
          text: args.text,
          note: args.note,
          evidence: args.evidence,
          threadId,
        }),
      );
      return { ok: true, todo: await view(tc, next) };
    },
  }),
];
