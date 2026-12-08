import { eq } from 'drizzle-orm';
import { ApiError, type BtwResult } from '@srh/shared';
import type { AppContext } from '../../context';
import { agentSessions, projects, threads, users } from '../../db/schema';
import type { ChatModel, ChatRequest } from '../llm/complete';
import { sessionRoute } from '../harness';
import { contextBudget, estimateTokens } from './budget';
import { buildSystemPrompt } from './context';
import { loadHistory, renderTranscript } from './turn';
import { esc } from './wake';

/**
 * /btw 旁支提问（对标 DSH 的 btw）：拿 agent 当前的上下文问一句，只读。
 * - 上下文 = 这个会话的系统提示（含压缩摘要）+ 到此刻为止的对话（包括正在跑的这一轮已落库的步骤）；
 * - 不给工具、不写 agent_steps、不消费唤醒、不动会话状态：不进主对话，也不打断正在跑的一轮；
 * - 用会话的模型与强度；计费走正常的模型调用计费（note: agent-btw，算在这个会话上）。
 */
export const BTW_NOTE =
  '<side-question-mode>\n' +
  '成员在旁边顺手问你一个问题（/btw）。这是只读的旁支提问：\n' +
  '- 只根据上面的系统信息和下面的对话记录直接用文字回答，简洁、具体；\n' +
  '- 这次没有任何工具可用，不要调用工具、不要说「我去查一下 / 我来做」；\n' +
  '- 你的回答不会进入主对话，也不会改变你正在做的工作；上面关于用 reply / post_message 结束一轮的要求这次不适用；\n' +
  '- 对话记录里没有的信息就如实说不知道，不要编造。\n' +
  '</side-question-mode>';

/** 对话记录从最近往前取，放进预算为止 */
export function recentTranscript(lines: string[], maxTokens: number): string {
  const kept: string[] = [];
  let used = 0;
  for (let i = lines.length - 1; i >= 0; i--) {
    const t = estimateTokens(lines[i]!) + 1;
    if (used + t > maxTokens) break;
    kept.unshift(lines[i]!);
    used += t;
  }
  const dropped = lines.length - kept.length;
  return (dropped ? `…（更早的 ${dropped} 条记录放不下，已省略）\n` : '') + kept.join('\n');
}

export async function sideQuestion(
  ctx: AppContext,
  model: ChatModel,
  sessionId: string,
  question: string,
  userId: string,
): Promise<BtwResult> {
  const [session] = await ctx.db.db
    .select()
    .from(agentSessions)
    .where(eq(agentSessions.id, sessionId));
  if (!session) throw new ApiError('not_found', '这里还没有 agent 会话');
  const [project] = await ctx.db.db
    .select()
    .from(projects)
    .where(eq(projects.id, session.projectId));
  if (!project) throw new ApiError('not_found', '项目不存在');
  const thread = session.threadId
    ? ((await ctx.db.db.select().from(threads).where(eq(threads.id, session.threadId)))[0] ?? null)
    : null;
  const [asker] = await ctx.db.db
    .select({ name: users.name })
    .from(users)
    .where(eq(users.id, userId));

  const budget = contextBudget(ctx.config);
  const system = [
    await buildSystemPrompt(ctx, {
      session,
      project,
      thread,
      toolNames: [],
      requesterUserId: userId,
      budget,
    }),
    BTW_NOTE,
  ].join('\n\n');
  const history = await loadHistory(ctx, session);
  const room = Math.max(2_000, budget.prompt - estimateTokens(system) - 4_000);
  const transcript = history.messages.length
    ? recentTranscript(renderTranscript(history.messages), room)
    : '（还没有对话）';
  const user =
    `<conversation-so-far>\n${transcript}\n</conversation-so-far>\n\n` +
    `<side-question from="${esc(asker?.name ?? '成员')}">${esc(question)}</side-question>`;

  const billing: ChatRequest['billing'] = {
    payerUserId: userId,
    projectId: session.projectId,
    note: 'agent-btw',
    sessionId: session.id,
    ...(thread?.kind === 'personal' ? { scope: 'personal' as const } : {}),
  };
  const res = await model.chat({
    route: await sessionRoute(ctx, session, thread),
    ...(ctx.config.YANXIE_SECURITY === 'protected' ? { protectionIntent: question } : {}),
    billing,
    messages: [
      { role: 'system', content: system },
      { role: 'user', content: user },
    ],
  });
  return {
    question,
    answer: res.content.trim() || '（模型没有给出回答，换个问法再试一次）',
    model: res.model,
  };
}
