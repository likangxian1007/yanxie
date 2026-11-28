import { and, asc, eq, lte } from 'drizzle-orm';
import { ApiError, newId, type ActorRef, type Thread } from '@srh/shared';
import type { AppContext } from '../../context';
import { agentSessions, agentSteps } from '../../db/schema';
import { createMessage } from '../timeline/service';
import { createProjectThread, SYSTEM } from './service';
import type { threads } from '../../db/schema';

/**
 * 分支出新线程（对标 DSH 的 fork）：新线程带着原线程到现在为止的全部对话（压缩摘要 + 已完成的轮次）
 * 和同一个模型 / 强度 / profile 接着做；原线程原封不动、照常继续，两边互不影响。
 * 原线程正在跑时只带已完成的轮次。根消息是一条系统消息（不唤醒协调者）；
 * 成员写了要新线程做什么时，作为新线程里他的第一条消息发出，唤醒新线程的 agent。
 */
export async function forkThread(
  ctx: AppContext,
  source: typeof threads.$inferSelect,
  input: { title?: string | null; note?: string | null },
  member: { id: string; name: string },
  actor: ActorRef,
): Promise<Thread> {
  if (source.kind !== 'project') throw new ApiError('bad_request', '只有项目线程能分支');
  const [session] = await ctx.db.db
    .select()
    .from(agentSessions)
    .where(and(eq(agentSessions.threadId, source.id), eq(agentSessions.role, 'thread')));
  if (!session) throw new ApiError('bad_request', '这个线程还没有 agent 对话，不能分支');

  const title = (input.title?.trim() || `${source.title}（分支）`).slice(0, 80);
  const root = await createMessage(ctx, {
    projectId: source.projectId,
    threadId: null,
    author: SYSTEM,
    body: `${member.name} 从「${source.title}」分支出新线程「${title}」`,
  });
  const res = await createProjectThread(ctx, {
    projectId: source.projectId,
    rootMessageId: root.id,
    title,
    workingForUserId: member.id,
    actor,
  });

  // 原线程正在跑：最后一轮还没完成，不带
  const turns = await ctx.db.db
    .selectDistinct({ turnId: agentSteps.turnId })
    .from(agentSteps)
    .where(eq(agentSteps.sessionId, session.id))
    .orderBy(asc(agentSteps.turnId));
  const finished = session.status === 'running' ? turns.slice(0, -1) : turns;
  const through = finished.at(-1)?.turnId ?? null;

  await ctx.db.db.transaction(async (tx) => {
    if (through) {
      const steps = await tx
        .select()
        .from(agentSteps)
        .where(and(eq(agentSteps.sessionId, session.id), lte(agentSteps.turnId, through)))
        .orderBy(asc(agentSteps.turnId), asc(agentSteps.index));
      for (let i = 0; i < steps.length; i += 500) {
        await tx.insert(agentSteps).values(
          steps.slice(i, i + 500).map((s) => ({
            ...s,
            id: newId('agentStep'),
            sessionId: res.sessionId,
          })),
        );
      }
    }
    await tx
      .update(agentSessions)
      .set({
        model: session.model,
        effort: session.effort,
        profile: session.profile,
        modelPinned: session.modelPinned,
        contextSummary: session.contextSummary,
        summaryThroughTurnId: session.summaryThroughTurnId,
        tokenUsage: { input: 0, output: 0, cached: 0 },
        // 没有交代新任务就先停着，等成员在新线程里说话
        status: input.note?.trim() ? 'queued' : 'idle',
      })
      .where(eq(agentSessions.id, res.sessionId));
  });

  if (input.note?.trim()) {
    await createMessage(ctx, {
      projectId: source.projectId,
      threadId: res.thread.id,
      author: { kind: 'user', id: member.id, name: member.name },
      body: input.note.trim(),
    });
  }
  return res.thread;
}
