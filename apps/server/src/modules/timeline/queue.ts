import { and, eq, inArray, isNull, sql } from 'drizzle-orm';
import { ApiError, type ActorRef, type Message, type MessageDelivery } from '@srh/shared';
import type { AppContext } from '../../context';
import { agentWakeups, messages } from '../../db/schema';
import { SYSTEM_ACTOR } from '../projects/service';
import { notifyWake } from '../../agents/runtime/wake';
import { deleteMessage, getMessage, getMessageRow, republishMessage } from './service';

/**
 * 忙时送达（对标 DSH 的 steer / queue）：
 * - 插话（默认）：唤醒照常写入，agent 在这一轮下一次调用模型前把它并进来（turn.ts 轮内取新唤醒）；
 * - 排队：消息 meta.queued=true，路由器把唤醒标成 deferred，这一轮里跳过，下一轮开始时处理。
 * 排队中的消息可以「改成插话」（去掉 deferred）或「撤回」（作废唤醒并删掉消息，agent 永远看不到）。
 * 两个动作都用「唤醒还没被消费」做原子条件：一旦下一轮已经拿走它，就返回冲突。
 */

/** 发消息时写进 meta 的排队标记；令牌、团队讨论（agent 读不到）不排队 */
export function queueMeta(input: {
  delivery?: MessageDelivery | undefined;
  agentVisible: boolean;
  viaToken: boolean;
}): Record<string, unknown> {
  return input.delivery === 'queue' && input.agentVisible && !input.viaToken
    ? { queued: true }
    : {};
}

const ofMessage = (messageId: string) =>
  and(
    isNull(agentWakeups.consumedAt),
    sql`${agentWakeups.item}->>'type' = 'message'`,
    sql`${agentWakeups.item}->>'messageId' = ${messageId}`,
  );
const deferred = sql`${agentWakeups.item}->>'deferred' = 'true'`;

async function queuedOwnMessage(
  ctx: AppContext,
  projectId: string,
  messageId: string,
  actor: ActorRef,
) {
  const row = await getMessageRow(ctx, projectId, messageId);
  if (!row) throw new ApiError('not_found', '消息不存在');
  if (row.authorKind !== 'user' || row.authorId !== actor.id)
    throw new ApiError('forbidden', '只能改自己排队的消息');
  if (row.meta.queued !== true) throw new ApiError('conflict', '这条消息已经不在排队了');
  return row;
}

/** 摘掉「排队中」标记并广播 message.updated（开始处理、改成插话、停止时都要摘） */
export async function clearQueued(
  ctx: AppContext,
  messageIds: string[],
  actor: ActorRef = SYSTEM_ACTOR,
): Promise<void> {
  if (!messageIds.length) return;
  const rows = await ctx.db.db
    .update(messages)
    .set({ meta: sql`${messages.meta} - 'queued'` })
    .where(and(inArray(messages.id, messageIds), sql`${messages.meta}->>'queued' = 'true'`))
    .returning();
  for (const row of rows) await republishMessage(ctx, row, actor);
}

/** 改成插话：唤醒去掉 deferred，agent 下一次调用模型前就会看到 */
export async function steerQueued(
  ctx: AppContext,
  projectId: string,
  messageId: string,
  actor: ActorRef,
): Promise<Message> {
  await queuedOwnMessage(ctx, projectId, messageId, actor);
  const woken = await ctx.db.db
    .update(agentWakeups)
    .set({ item: sql`${agentWakeups.item} - 'deferred'` })
    .where(and(ofMessage(messageId), deferred))
    .returning({ sessionId: agentWakeups.sessionId });
  if (!woken.length) {
    await clearQueued(ctx, [messageId], actor);
    throw new ApiError('conflict', '这条消息已经开始处理了');
  }
  await clearQueued(ctx, [messageId], actor);
  for (const sessionId of new Set(woken.map((w) => w.sessionId))) notifyWake(sessionId);
  const latest = await getMessage(ctx, projectId, messageId);
  if (!latest) throw new ApiError('not_found', '消息不存在');
  return latest;
}

/** 撤回：作废这条消息还没被处理的唤醒（包括协调者的知情唤醒），再删掉消息 */
export async function withdrawQueued(
  ctx: AppContext,
  projectId: string,
  messageId: string,
  actor: ActorRef,
): Promise<void> {
  await queuedOwnMessage(ctx, projectId, messageId, actor);
  const claimed = await ctx.db.db
    .update(agentWakeups)
    .set({ consumedAt: new Date(), consumedTurnId: 'withdrawn' })
    .where(and(ofMessage(messageId), deferred))
    .returning({ id: agentWakeups.id });
  if (!claimed.length) {
    await clearQueued(ctx, [messageId], actor);
    throw new ApiError('conflict', '这条消息已经开始处理了，不能撤回');
  }
  await ctx.db.db
    .update(agentWakeups)
    .set({ consumedAt: new Date(), consumedTurnId: 'withdrawn' })
    .where(ofMessage(messageId));
  await deleteMessage(ctx, projectId, messageId, actor);
}

/** 某会话还在排队的消息 id（停止前先记下，停止后摘掉标记） */
export async function queuedMessageIdsOf(ctx: AppContext, sessionId: string): Promise<string[]> {
  const rows = await ctx.db.db
    .select({ item: agentWakeups.item })
    .from(agentWakeups)
    .where(and(eq(agentWakeups.sessionId, sessionId), isNull(agentWakeups.consumedAt), deferred));
  return rows.map((r) => String((r.item as { messageId?: string }).messageId));
}
