import { createHash } from 'node:crypto';
import { copyFile, mkdir, rm } from 'node:fs/promises';
import { dirname } from 'node:path';
import { and, eq, isNull, sql } from 'drizzle-orm';
import {
  ApiError,
  forwardReference,
  newId,
  type ActorRef,
  type ThreadForwardInput,
} from '@srh/shared';
import type { z } from 'zod';
import type { AppContext } from '../../context';
import {
  documents,
  files,
  messages,
  outputs,
  reports,
  researchEntities,
  threads,
} from '../../db/schema';
import { conversationDiskPath, diskPath, getConversationFile } from '../files/service';
import { toMessages } from '../timeline/service';
import { toThread, type ThreadRow } from './service';

/** 同一项分享的消息、文件副本和事件一起提交。重试只返回原卡片。 */
export async function forwardSelection(
  ctx: AppContext,
  thread: ThreadRow,
  actor: ActorRef,
  input: z.output<typeof ThreadForwardInput>,
) {
  const { projectId } = thread;
  const { selection, requestId, note } = input;
  const digest = createHash('sha256')
    .update(JSON.stringify([note, selection]))
    .digest('hex');
  const staged: string[] = [];
  const result = await ctx.db.db
    .transaction(async (tx) => {
      const [current] = await tx
        .select()
        .from(threads)
        .where(eq(threads.id, thread.id))
        .for('update');
      if (!current || current.ownerUserId !== actor.id || current.kind !== 'personal')
        throw new ApiError('not_found', '个人会话不存在');
      if (requestId) {
        const [existing] = await tx
          .select()
          .from(messages)
          .where(
            and(
              eq(messages.projectId, projectId),
              eq(messages.kind, 'forward'),
              eq(messages.authorId, actor.id!),
              sql`${messages.meta}->>'threadId' = ${thread.id}`,
              sql`${messages.meta}->>'shareRequest' = ${requestId}`,
            ),
          )
          .limit(1);
        if (existing) {
          if (existing.deletedAt || existing.meta.shareDigest !== digest)
            throw new ApiError('conflict', '分享已变化，请重新确认');
          return {
            message: (await toMessages(ctx, [existing], tx))[0]!,
            event: null,
            updated: null,
          };
        }
      }
      const id = newId('message');
      const attached: { id: string; ref: string; title: string; kind: 'file' }[] = [];
      let summary = '';
      if (selection) {
        const [source] = await tx
          .select()
          .from(messages)
          .where(
            and(
              eq(messages.id, selection.messageId),
              eq(messages.threadId, thread.id),
              isNull(messages.deletedAt),
            ),
          )
          .for('share');
        if (!source || source.kind === 'activity' || !source.body.includes(selection.text))
          throw new ApiError('conflict', '所选消息已变化，请重新选择要分享的内容');
        summary = selection.text;
        const [sourceMessage] = await toMessages(ctx, [source], tx);
        if (selection.outputIds?.length) {
          const selected = new Set(selection.outputIds);
          const chosen = sourceMessage!.outputs.filter((o) => selected.has(o.id));
          if (chosen.length !== selected.size)
            throw new ApiError('validation_failed', '成果不属于所选消息');
          const links: string[] = [];
          for (const o of chosen) {
            const markdown = forwardReference(projectId, o);
            if (!markdown) throw new ApiError('validation_failed', '该成果无法作为课题链接分享');
            if (o.kind === 'document') {
              const [doc] = await tx
                .select({ id: documents.id })
                .from(documents)
                .where(
                  and(
                    eq(documents.id, o.ref),
                    eq(documents.projectId, projectId),
                    eq(documents.space, 'team'),
                  ),
                )
                .for('share');
              if (!doc)
                throw new ApiError(
                  'forbidden',
                  '这份文档尚未加入课题，请从文档分享或选择可公开的摘录',
                );
            } else if (o.kind === 'report') {
              const [report] = await tx
                .select({ id: reports.id })
                .from(reports)
                .where(and(eq(reports.id, o.ref), eq(reports.projectId, projectId)))
                .for('share');
              if (!report) throw new ApiError('not_found', '该组会稿在课题中不可用');
            } else if (o.kind === 'research') {
              const [record] = await tx
                .select({ id: researchEntities.id })
                .from(researchEntities)
                .where(
                  and(
                    eq(researchEntities.id, o.ref),
                    eq(researchEntities.projectId, projectId),
                    eq(researchEntities.kind, 'record'),
                  ),
                )
                .for('share');
              if (!record) throw new ApiError('not_found', '该研究记录在课题中不可用');
            }
            links.push(markdown);
          }
          summary = [summary, ...links].filter(Boolean).join('\n\n');
        }
        const permitted = new Set([
          ...(Array.isArray(source.meta.fileIds) ? source.meta.fileIds : []),
          ...sourceMessage!.outputs.filter((o) => o.kind === 'file').map((o) => o.ref),
        ]);
        for (const sourceId of new Set(selection.fileIds)) {
          if (!permitted.has(sourceId))
            throw new ApiError('validation_failed', '附件不属于所选消息');
          const file = await getConversationFile(ctx, projectId, sourceId, actor.id, tx);
          if (!file) throw new ApiError('not_found', '所选附件已不可用');
          const ref = newId('file');
          const path = `attachments/${projectId}/${ref}/${file.name}`;
          const dest = diskPath(ctx, projectId, path);
          await mkdir(dirname(dest), { recursive: true });
          staged.push(dest);
          await copyFile(conversationDiskPath(ctx, file), dest);
          await tx.insert(files).values({
            id: ref,
            projectId,
            name: file.name,
            path,
            mime: file.mime,
            size: file.size,
            uploadedBy: actor,
          });
          attached.push({ id: newId('output'), ref, kind: 'file', title: file.name });
        }
      }
      const [row] = await tx
        .insert(messages)
        .values({
          id,
          projectId,
          threadId: null,
          kind: 'forward',
          authorKind: actor.kind,
          authorId: actor.id,
          authorName: actor.name,
          body: note,
          agentVisible: true,
          meta: {
            threadId: thread.id,
            threadTitle: '',
            forwardedBy: actor,
            summary,
            sourceMessageId: selection?.messageId,
            shareRequest: requestId,
            shareDigest: digest,
            fileIds: attached.map((o) => o.ref),
          },
        })
        .returning();
      if (attached.length)
        await tx.insert(outputs).values(attached.map((o) => ({ ...o, projectId, messageId: id })));
      const message = (await toMessages(ctx, [row!], tx))[0]!;
      const [updated] = await tx
        .update(threads)
        .set({ forwardedAt: row!.createdAt })
        .where(eq(threads.id, thread.id))
        .returning();
      const event = await ctx.bus.record(tx, {
        projectId,
        threadId: null,
        type: 'message.created',
        payload: message,
        actor,
      });
      return { message, event, updated };
    })
    .catch(async (error: unknown) => {
      await Promise.all(staged.map((p) => rm(p, { force: true })));
      throw error;
    });
  if (result.event) ctx.bus.emit(result.event);
  if (result.updated)
    await ctx.bus.publish({
      projectId,
      threadId: thread.id,
      type: 'thread.updated',
      payload: await toThread(ctx, result.updated),
      actor,
    });
  return result.message;
}
