import { getPageRow } from '../../modules/pages/service';
import { and, eq, gt, inArray, isNull } from 'drizzle-orm';
import { z } from 'zod';
import { getConversationFile, snapshotSharedFile } from '../../modules/files/service';
import { agentViewer } from './viewer';
import { isId, OutputKind } from '@srh/shared';
import { agentSessions, decisions, messages, threads } from '../../db/schema';
import {
  createDecision,
  createProjectThread,
  getThreadRow,
  settleDecision,
  toThread,
  updateThread,
} from '../../modules/threads/service';
import {
  createMessage,
  editMessage,
  getMessageRow,
  setReaction,
} from '../../modules/timeline/service';
import { createProjectTodo, startThreadTodos } from '../../modules/project-todos/service';
import { proposeTidy } from '../../modules/threads/tidy';
import { enqueueWake } from '../runtime/wake';
import { ALL_ROLES, defineTool, ToolError, WORKER_ROLES, type ToolContext } from './types';

/**
 * 说话与协调类工具：reply、post_message、update_status、react、no_reply_needed、start_thread、
 * message_thread、ask_decision、send_to_coordinator……
 * 单写者规则（ARCHITECTURE §5.4）在这里强制：reply 没有 thread_id，只能写自己的线程；协调者没有 reply。
 */
const Outputs = z
  .array(
    z.object({
      kind: OutputKind.exclude(['experiment']),
      ref: z.string().min(1),
      title: z.string().min(1).max(200),
    }),
  )
  .max(10)
  .optional()
  .describe(
    '本条消息交付的产出（文件 id、链接 URL、文档 id、汇报 id、交互页面 page_id），会进资料库',
  );

async function pinFile(tc: ToolContext, id: string) {
  const owner = (await agentViewer(tc)).userId;
  const file = await getConversationFile(tc.ctx, tc.project.id, id, owner);
  if (!file) throw new ToolError('引用的文件不在当前会话的可见范围');
  if (file.ownerUserId || (!owner && file.path.startsWith('attachments/'))) return file;
  return snapshotSharedFile(tc.ctx, tc.project.id, file.id, owner, tc.actor);
}

async function delivery(
  tc: ToolContext,
  selected: z.infer<typeof Outputs>,
  references: string[] = [],
) {
  const outputs = [];
  for (const o of selected ?? []) {
    if (o.kind === 'file' && isId('file', o.ref)) {
      const pinned = await pinFile(tc, o.ref);
      outputs.push({ ...o, ref: pinned.id });
    } else if (o.kind === 'page') {
      // 交互页面：ref 必须是本课题里真实发布过的页面，否则消息上会出现打不开的卡片
      const page = await getPageRow(
        tc.ctx,
        tc.project.id,
        o.ref,
        (await agentViewer(tc)).userId,
      ).catch(() => null);
      if (!page)
        throw new ToolError(`页面 ${o.ref} 不存在：先用 publish_page 发布，再附上它返回的 page_id`);
      outputs.push({ ...o, title: o.title || page.title });
    } else {
      outputs.push(o);
    }
  }
  const meta: Record<string, unknown> = { agentSessionId: tc.session.id };
  if (outputs.length) {
    const files = [];
    const automatic = tc.sources?.files ?? [];
    for (const id of new Set([...references, ...automatic.map((f) => f.id)])) {
      const pinned = await pinFile(tc, id);
      files.push({ id: pinned.id, title: pinned.name });
    }
    meta.deliverySources = { files, requests: tc.sources?.requests ?? [] };
  }
  return { outputs, meta };
}

const sourceFiles = z
  .array(z.string().min(1))
  .max(12)
  .optional()
  .describe('用于这次结果的数据、脚本或配置文件 id。本轮成员消息附件会自动关联。');

function ownThread(tc: ToolContext) {
  if (!tc.thread) throw new ToolError('这个会话没有线程');
  return tc.thread;
}

function activityFromStatus(text: string): string | null {
  const line = text
    .split(/\r?\n/u)
    .map((l) => l.replace(/\*\*/gu, '').trim())
    .find((l) => l.startsWith('✱'));
  return line ? line.slice(1).trim().slice(0, 80) : null;
}

/** 成员对线程禁言了协调者时 message_thread 的回复（对齐 DSH 的 QUIET_TO_THREAD） */
export const MUTED_THREAD_ERROR =
  '成员对这个线程禁言了你：他们在直接和它协作，你不要插手。这次什么都没发出去。不要催促、改派、打断或重启它，也不要替它做决定。' +
  '如果成员在协作台明确要你转话给它，调用 message_thread 并把成员那条消息放进 context_message_ids。';

/** 消息必须属于本项目，且对这个 agent 可见（个人会话只对它自己的个人 agent 可见） */
async function visibleMessage(tc: ToolContext, messageId: string) {
  const row = await getMessageRow(tc.ctx, tc.project.id, messageId);
  // 旁聊对 agent 不存在
  if (!row || !row.agentVisible) throw new ToolError(`找不到消息 ${messageId}`);
  if (row.threadId && row.threadId !== tc.thread?.id) {
    const t = await getThreadRow(tc.ctx, tc.project.id, row.threadId);
    if (t?.kind === 'personal') throw new ToolError(`找不到消息 ${messageId}`);
  }
  return row;
}

/** start_thread 为成员的请求自动记的待办：锚点是成员消息（或转发卡片）时才记 */
async function autoTodo(
  tc: ToolContext,
  threadId: string,
  anchor: { id: string; authorKind: string; authorId: string | null; kind: string },
  title: string,
  workingFor: string | null,
) {
  if (anchor.authorKind !== 'user' && anchor.kind !== 'forward') return null;
  try {
    const { todo } = await createProjectTodo(tc.ctx, tc.actor, tc.project.id, {
      text: title,
      threadId,
      messageId: anchor.id,
      requestedBy: anchor.authorKind === 'user' ? anchor.authorId : workingFor,
      auto: true,
    });
    return todo;
  } catch (err) {
    console.error('[start_thread] 自动记待办失败', err);
    return null;
  }
}

export const messagingTools = [
  defineTool({
    name: 'reply',
    description:
      '在你自己的线程（或个人会话）里发一条回复。只用于结果、阻塞、需要成员拍板的决定。没有 thread_id 参数。',
    roles: WORKER_ROLES,
    visible: true,
    schema: z.object({
      body: z.string().min(1).max(20_000),
      outputs: Outputs,
      source_file_ids: sourceFiles,
    }),
    async run(tc, args) {
      const thread = ownThread(tc);
      const msg = await createMessage(tc.ctx, {
        projectId: tc.project.id,
        threadId: thread.id,
        author: tc.actor,
        body: args.body,
        ...(await delivery(tc, args.outputs, args.source_file_ids)),
      });
      return { ok: true, message_id: msg.id };
    },
  }),

  defineTool({
    name: 'post_message',
    description:
      '在项目时间线（协作台）发一条消息。协调者专用：回答项目问题、交付结果或给拆分请求建立对应的讨论。',
    roles: ['coordinator'],
    visible: true,
    schema: z.object({
      body: z.string().min(1).max(8000),
      outputs: Outputs,
      source_file_ids: sourceFiles,
    }),
    async run(tc, args) {
      const msg = await createMessage(tc.ctx, {
        projectId: tc.project.id,
        threadId: null,
        author: tc.actor,
        body: args.body,
        ...(await delivery(tc, args.outputs, args.source_file_ids)),
      });
      return { ok: true, message_id: msg.id };
    },
  }),

  defineTool({
    name: 'update_status',
    description:
      '替换本线程的进度清单（线程卡片上显示）。第 1 行标题，空一行，之后每步一行，以 ✓（完成）✱（进行中）○（未开始）开头，刚完成的一步整行加粗。',
    roles: WORKER_ROLES,
    visible: true,
    schema: z.object({
      text: z.string().min(1).max(4000),
      start_new: z.boolean().optional().describe('只在一个全新任务的第一次调用时传 true'),
    }),
    async run(tc, args) {
      const thread = ownThread(tc);
      const updated = await updateThread(tc.ctx, thread, { statusText: args.text }, tc.actor);
      tc.thread = { ...thread, statusText: args.text };
      await tc.setActivity(activityFromStatus(args.text));
      // 开工了：本线程自动记下、还没开始的待办转为「进行中」（失败不影响清单）
      if (thread.kind === 'project')
        await startThreadTodos(tc.ctx, tc.actor, tc.project.id, thread.id).catch((err) =>
          console.error('[update_status] 待办转进行中失败', err),
        );
      return { ok: true, status_bucket: updated.statusBucket };
    },
  }),

  defineTool({
    name: 'update_message',
    description: '修改你自己之前发的一条消息（更正、划掉错误结论、补链接）。不会通知任何人。',
    roles: ALL_ROLES,
    schema: z.object({ message_id: z.string(), body: z.string().min(1).max(20_000) }),
    async run(tc, args) {
      const row = await visibleMessage(tc, args.message_id);
      if (row.authorKind !== 'agent') throw new ToolError('只能修改 agent 自己发的消息');
      // 同一线程的 agent 都以本线程会话为作者；协调者只能改自己的
      if (row.authorId !== tc.session.id) throw new ToolError('只能修改你自己发的消息');
      await editMessage(tc.ctx, tc.project.id, row.id, tc.actor, args.body);
      return { ok: true };
    },
  }),

  defineTool({
    name: 'react',
    description:
      '给一条消息加表情反应作为确认：👀 我在做了；👍 收到/同意/已处理；🎉 真正值得庆祝的结果。',
    roles: ALL_ROLES,
    visible: true,
    schema: z.object({ message_id: z.string(), emoji: z.string().min(1).max(16) }),
    async run(tc, args) {
      await visibleMessage(tc, args.message_id);
      await setReaction(tc.ctx, tc.project.id, args.message_id, tc.actor, args.emoji, true);
      return { ok: true };
    },
  }),

  defineTool({
    name: 'unreact',
    description: '去掉你之前加的表情（之后发了正式回复时，去掉作占位用的 👀）。',
    roles: ALL_ROLES,
    schema: z.object({ message_id: z.string(), emoji: z.string().min(1).max(16) }),
    async run(tc, args) {
      await visibleMessage(tc, args.message_id);
      await setReaction(tc.ctx, tc.project.id, args.message_id, tc.actor, args.emoji, false);
      return { ok: true };
    },
  }),

  defineTool({
    name: 'no_reply_needed',
    description:
      '这一轮不需要对外说任何话时调用（成员之间聊天、只为知情的动态、重复的消息）。调用后本轮结束。',
    roles: ALL_ROLES,
    visible: true,
    schema: z.object({
      // 模型偶尔传中文理由：不认识的一律当 other，不要因此让一轮多跑一步（验收附录 E 观察）
      reason: z
        .preprocess(
          (v) =>
            typeof v === 'string' &&
            ![
              'nothing_to_add',
              'duplicate',
              'awaiting_context',
              'not_relevant',
              'user_requested_silence',
              'other',
            ].includes(v)
              ? 'other'
              : v,
          z.enum([
            'nothing_to_add',
            'duplicate',
            'awaiting_context',
            'not_relevant',
            'user_requested_silence',
            'other',
          ]),
        )
        .optional(),
    }),
    async run() {
      return { ok: true };
    },
  }),

  defineTool({
    name: 'set_thread_label',
    description:
      '设置本线程的标签（两三个字的模块名，优先复用 list_threads 里已有的标签原文；可用「父/子」两级，如「文献/综述」）。空串清除。协调者开线程时已打过标签的，不用再改。',
    roles: ['thread'],
    schema: z.object({ label: z.string().max(40) }),
    async run(tc, args) {
      const thread = ownThread(tc);
      await updateThread(tc.ctx, thread, { label: args.label.trim() || null }, tc.actor);
      return { ok: true };
    },
  }),

  defineTool({
    name: 'propose_tidy',
    description:
      '整理项目线程：发一张整理卡到协作台，列出要补的标签、要合并的近似标签、要标为已解决的线程（已完成且空闲超过 3 天）。成员勾选并点「应用」后才生效，你这一步什么都不会直接改。一次整理只发一张卡；没有可整理的就别发。',
    roles: ['coordinator'],
    visible: true,
    schema: z.object({
      summary: z
        .string()
        .min(1)
        .max(300)
        .describe(
          '一句话说这次整理了什么，例如「补 3 个标签，合并 2 组近似标签，收起 1 个已完成线程」',
        ),
      labels: z
        .array(
          z.object({
            thread_id: z.string(),
            label: z.string().max(40).nullable().describe('新标签；null 清除'),
            reason: z.string().max(120).optional(),
          }),
        )
        .max(60)
        .optional(),
      merges: z
        .array(
          z.object({
            from: z.string().min(1).max(40),
            to: z.string().min(1).max(40),
            reason: z.string().max(120).optional(),
          }),
        )
        .max(20)
        .optional(),
      resolve: z
        .array(z.object({ thread_id: z.string(), reason: z.string().max(120).optional() }))
        .max(40)
        .optional(),
    }),
    async run(tc, args) {
      const res = await proposeTidy(tc.ctx, tc.project.id, tc.actor, args);
      if (!res.messageId) {
        return {
          ok: false,
          posted: false,
          note: '没有需要改的，整理卡没发',
          rejected: res.rejected,
        };
      }
      return {
        ok: true,
        message_id: res.messageId,
        changes: res.changes.length,
        ...(res.rejected.length ? { rejected: res.rejected } : {}),
      };
    },
  }),

  defineTool({
    name: 'set_thread_resolved',
    description:
      '把线程标为已解决（resolved=true）或重开（false）。线程 agent 只能操作自己的线程（不传 thread_id）；协调者必须传 thread_id。已解决会释放该线程的认领。',
    roles: ['coordinator', 'thread'],
    schema: z.object({ thread_id: z.string().optional(), resolved: z.boolean() }),
    async run(tc, args) {
      let row;
      if (tc.session.role === 'coordinator') {
        if (!args.thread_id) throw new ToolError('协调者需要传 thread_id');
        row = await getThreadRow(tc.ctx, tc.project.id, args.thread_id);
      } else {
        if (args.thread_id && args.thread_id !== tc.thread?.id) {
          throw new ToolError('只能解决你自己的线程');
        }
        row = tc.thread;
      }
      if (!row || row.kind !== 'project') throw new ToolError('找不到这个项目线程');
      const t = await updateThread(tc.ctx, row, { resolved: args.resolved }, tc.actor);
      if (tc.thread?.id === row.id) tc.thread = { ...row, resolved: args.resolved };
      return { ok: true, thread_id: t.id, resolved: t.resolved };
    },
  }),

  defineTool({
    name: 'ask_decision',
    description:
      '发一张决策卡：一个只有成员能拍板的分叉（改变目标、成员会注意到的产出、不可撤销的一步）。问题动词开头约 12 个字；2–4 个选项，每个一两个词 + 一句后果；标推荐项与理由。卡片不阻塞工作，按推荐项继续。',
    roles: WORKER_ROLES,
    visible: true,
    schema: z.object({
      question: z.string().min(1).max(300),
      context: z.string().max(1200).optional(),
      options: z
        .array(
          z.object({ label: z.string().min(1).max(40), consequence: z.string().min(1).max(200) }),
        )
        .min(2)
        .max(4),
      recommended: z.number().int().min(0).max(3),
      reason: z.string().max(200).optional(),
    }),
    async run(tc, args) {
      const thread = ownThread(tc);
      const d = await createDecision(tc.ctx, {
        projectId: tc.project.id,
        threadId: thread.id,
        actor: tc.actor,
        question: args.question,
        context: args.context,
        options: args.options,
        recommended: args.recommended,
        reason: args.reason,
        notifyUserId: tc.session.workingForUserId,
      });
      return { ok: true, decision_id: d.id, message_id: d.messageId };
    },
  }),

  defineTool({
    name: 'close_decision',
    description:
      '成员用文字（而不是点卡片）回答了决策卡时，关闭卡片：chose 为你按他的话采用的选项序号；不传 chose = 撤回卡片。成员已点选的卡片以成员为准，不能改。',
    roles: WORKER_ROLES,
    schema: z.object({ message_id: z.string(), chose: z.number().int().min(0).max(3).optional() }),
    async run(tc, args) {
      const [row] = await tc.ctx.db.db
        .select()
        .from(decisions)
        .where(
          and(eq(decisions.messageId, args.message_id), eq(decisions.projectId, tc.project.id)),
        );
      if (!row || row.threadId !== tc.thread?.id) throw new ToolError('找不到本线程的这张决策卡');
      if (row.state !== 'open') {
        return {
          ok: true,
          already: row.state,
          chosen: row.chosen,
          note: '卡片已被处理，以现有结果为准',
        };
      }
      const d = await settleDecision(tc.ctx, row, args.chose ?? null, tc.actor);
      return { ok: true, state: d.state, chosen: d.chosen };
    },
  }),

  defineTool({
    name: 'send_to_coordinator',
    description:
      '给协调者发一条备注（成员看不到）：只在协调者必须知道某事才能做它的工作时用，例如需要把建议稿转给另一个线程、发现与别的线程目标冲突。',
    roles: WORKER_ROLES,
    schema: z.object({ text: z.string().min(1).max(4000) }),
    async run(tc, args) {
      const [coord] = await tc.ctx.db.db
        .select()
        .from(agentSessions)
        .where(
          and(eq(agentSessions.projectId, tc.project.id), eq(agentSessions.role, 'coordinator')),
        );
      if (!coord) throw new ToolError('项目没有协调者');
      await enqueueWake(tc.ctx, coord, 'cross-session', {
        type: 'cross-session',
        fromSessionId: tc.session.id,
        // 个人会话的内容不外泄：只给标题，不给线程 id
        fromThreadId: tc.thread?.kind === 'project' ? tc.thread.id : null,
        fromTitle: tc.thread?.kind === 'personal' ? '某成员的个人会话' : (tc.thread?.title ?? ''),
        text: args.text,
      });
      return { ok: true, delivered: true };
    },
  }),

  defineTool({
    name: 'start_thread',
    description:
      '为一个新需求开线程，交给线程 agent 去做。anchor_message_id 是成员的请求消息（或你为拆分项发的那行、或转发卡片）。成员原话放 context_message_ids，服务器逐字转给线程。同一锚点重复调用返回 already_running。',
    roles: ['coordinator'],
    visible: true,
    schema: z.object({
      anchor_message_id: z.string(),
      title: z.string().min(2).max(40).describe('4 到 12 个字，用成员自己的词'),
      label: z
        .string()
        .max(40)
        .optional()
        .describe(
          '线程标签：优先复用 list_threads 里已有的标签原文；需要细分时用「父/子」两级（如「文献/综述」）；都不合适才起一个两三个字的新标签',
        ),
      brief: z.string().min(1).max(6000),
      context_message_ids: z.array(z.string()).max(8).optional(),
      ack: z.string().min(1).max(300).optional().describe('兼容旧请求，开工状态显示在原消息上'),
      project_ack: z
        .string()
        .max(200)
        .optional()
        .describe('兼容旧请求，状态由原消息上的线程卡显示'),
      project_post_id: z.string().optional().describe('兼容旧请求，返回原问题的消息 id'),
      working_for_user_id: z.string().optional(),
    }),
    async run(tc, args) {
      const anchor = await getMessageRow(tc.ctx, tc.project.id, args.anchor_message_id);
      if (!anchor) throw new ToolError(`找不到锚点消息 ${args.anchor_message_id}`);
      if (anchor.threadId) throw new ToolError('锚点必须是时间线上的消息，不能是线程里的回复');
      const workingFor =
        args.working_for_user_id ??
        (anchor.authorKind === 'user' ? anchor.authorId : null) ??
        tc.requesterUserId;

      const res = await createProjectThread(tc.ctx, {
        projectId: tc.project.id,
        rootMessageId: anchor.id,
        title: args.title.trim(),
        label: args.label ?? null,
        workingForUserId: workingFor,
        actor: tc.actor,
      });
      if (res.alreadyRunning) {
        return {
          already_running: true,
          thread_id: res.thread.id,
          note: '这个锚点已经有线程，这次什么都没送达；用 message_thread 转过去',
        };
      }
      // 成员的回执：为这次请求记一条待办，线程交付前一直留着（失败不影响开线程）
      const todo = await autoTodo(tc, res.thread.id, anchor, args.title.trim(), workingFor);
      const cited = [
        ...(anchor.authorKind === 'user' || anchor.kind === 'forward' ? [anchor.id] : []),
        ...(args.context_message_ids ?? []),
      ];
      await enqueueWake(tc.ctx, { id: res.sessionId, projectId: tc.project.id }, 'spawn', {
        type: 'relay',
        reason: 'spawn',
        note: args.brief,
        citedIds: [...new Set(cited)].slice(0, 9),
        fromSessionId: tc.session.id,
      });
      return {
        ok: true,
        thread_id: res.thread.id,
        link: `[${res.thread.title}](#${res.thread.id})`,
        project_post_id: anchor.id,
        ...(todo ? { todo_id: todo.id } : {}),
      };
    },
  }),

  defineTool({
    name: 'message_thread',
    description:
      '把跟进转给已有线程（线程 agent 会被唤醒）。note 一两句写给线程 agent；成员原话一律放 context_message_ids。目标线程已解决且转的是成员新消息时会自动重开（返回 reopened）。',
    roles: ['coordinator'],
    visible: true,
    schema: z.object({
      thread_id: z.string(),
      note: z.string().min(1).max(4000),
      context_message_ids: z.array(z.string()).max(8).optional(),
    }),
    async run(tc, args) {
      const row = await getThreadRow(tc.ctx, tc.project.id, args.thread_id);
      if (!row || row.kind !== 'project') throw new ToolError('找不到这个项目线程');
      const [session] = await tc.ctx.db.db
        .select()
        .from(agentSessions)
        .where(eq(agentSessions.threadId, row.id));
      if (!session) throw new ToolError('这个线程没有 agent');
      const ids = args.context_message_ids ?? [];
      if (row.coordinatorMutedAt) {
        // 禁言期间只放行：引用了成员在禁言之后发的消息（成员明确让协调者转话）
        const asked = ids.length
          ? await tc.ctx.db.db
              .select({ id: messages.id })
              .from(messages)
              .where(
                and(
                  inArray(messages.id, ids),
                  eq(messages.projectId, tc.project.id),
                  eq(messages.authorKind, 'user'),
                  eq(messages.agentVisible, true),
                  isNull(messages.deletedAt),
                  gt(messages.createdAt, row.coordinatorMutedAt),
                ),
              )
          : [];
        if (!asked.length) {
          return {
            ok: false,
            delivered: false,
            coordinator_muted: true,
            error: MUTED_THREAD_ERROR,
          };
        }
      }
      let reopened = false;
      if (row.resolved && ids.length) {
        const userMsgs = await tc.ctx.db.db
          .select({ id: messages.id })
          .from(messages)
          .where(
            and(
              inArray(messages.id, ids),
              eq(messages.projectId, tc.project.id),
              eq(messages.authorKind, 'user'),
              isNull(messages.deletedAt),
            ),
          );
        if (userMsgs.length) {
          await updateThread(tc.ctx, row, { resolved: false }, tc.actor);
          reopened = true;
        }
      }
      await enqueueWake(tc.ctx, session, 'mention', {
        type: 'relay',
        reason: 'followup',
        note: args.note,
        citedIds: ids,
        fromSessionId: tc.session.id,
      });
      const [fresh] = await tc.ctx.db.db.select().from(threads).where(eq(threads.id, row.id));
      const t = await toThread(tc.ctx, fresh!);
      return {
        ok: true,
        delivered: true,
        reopened,
        resolved: t.resolved,
        link: `[${t.title}](#${t.id})`,
      };
    },
  }),
];
