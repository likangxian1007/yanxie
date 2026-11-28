import { readFile } from 'node:fs/promises';
import { describeImage } from '../../agents/vision';
import { extractPdf } from '../../websearch/extract';
import { and, desc, eq, ilike, isNull, or } from 'drizzle-orm';
import {
  ApiError,
  type ReportMaterial,
  type ReportMaterialRef,
  type ReportStats,
} from '@srh/shared';
import type { AppContext } from '../../context';
import { documents, files, messages, outputs, threads } from '../../db/schema';
import { createManualVersion, readVersion } from '../versioning/service';
import {
  getFile,
  conversationDiskPath,
  readProjectFileText,
  isTextMime,
  snapshotSharedFile,
} from '../files/service';
import { excerpt } from '../timeline/service';
import type { ActorRef } from '@srh/shared';

type Source = NonNullable<ReportStats['materials']>[number];
const teamMessage = or(isNull(messages.threadId), eq(threads.kind, 'project'));
function messageTitle(body: string, name: string) {
  return excerpt(body, 64) || `${name}分享的材料`;
}
function ref(
  kind: ReportMaterialRef['kind'],
  id: string,
  title: string,
  href: string,
  time: Date,
): ReportMaterial {
  return { kind, id, title, href, revision: time.toISOString() };
}

export async function listMaterials(
  ctx: AppContext,
  pid: string,
  search: string,
  includeTeamDiscussion = false,
): Promise<ReportMaterial[]> {
  const db = ctx.db.db;
  const term = `%${search}%`;
  const [docs, uploads, discussion] = await Promise.all([
    db
      .select({ id: documents.id, title: documents.title, at: documents.updatedAt })
      .from(documents)
      .where(
        and(
          eq(documents.projectId, pid),
          eq(documents.space, 'team'),
          isNull(documents.archivedAt),
          search ? ilike(documents.title, term) : undefined,
        ),
      )
      .orderBy(desc(documents.updatedAt))
      .limit(30),
    db
      .select({ id: files.id, title: files.name, at: files.createdAt })
      .from(files)
      .where(and(eq(files.projectId, pid), search ? ilike(files.name, term) : undefined))
      .orderBy(desc(files.createdAt))
      .limit(30),
    db
      .select({
        id: messages.id,
        body: messages.body,
        name: messages.authorName,
        at: messages.createdAt,
      })
      .from(messages)
      .leftJoin(threads, eq(messages.threadId, threads.id))
      .where(
        and(
          eq(messages.projectId, pid),
          isNull(messages.deletedAt),
          teamMessage,
          includeTeamDiscussion ? undefined : eq(messages.agentVisible, true),
          eq(messages.authorKind, 'user'),
          search ? ilike(messages.body, term) : undefined,
        ),
      )
      .orderBy(desc(messages.createdAt))
      .limit(30),
  ]);
  return [
    ...docs.map((d) => ref('document', d.id, d.title, `/p/${pid}/docs/${d.id}`, d.at)),
    ...uploads.map((f) =>
      ref('file', f.id, f.title, `/api/v1/projects/${pid}/files/${f.id}`, f.at),
    ),
    ...discussion.map((m) =>
      ref('message', m.id, messageTitle(m.body, m.name), `/p/${pid}/go/${m.id}`, m.at),
    ),
  ].sort((a, b) => b.revision.localeCompare(a.revision));
}

export async function captureMaterials(
  ctx: AppContext,
  pid: string,
  actor: ActorRef,
  refs: ReportMaterialRef[],
  includeTeamDiscussion = false,
): Promise<Source[]> {
  const captured: Source[] = [];
  const db = ctx.db.db;
  for (const item of refs) {
    if (captured.some((s) => s.id === item.id && s.kind === item.kind)) continue;
    if (item.kind === 'message') {
      const [m] = await db
        .select({
          body: messages.body,
          id: messages.id,
          name: messages.authorName,
          meta: messages.meta,
          at: messages.createdAt,
          edited: messages.editedAt,
        })
        .from(messages)
        .leftJoin(threads, eq(messages.threadId, threads.id))
        .where(
          and(
            eq(messages.id, item.id),
            eq(messages.projectId, pid),
            isNull(messages.deletedAt),
            teamMessage,
            includeTeamDiscussion ? undefined : eq(messages.agentVisible, true),
          ),
        );
      if (!m) throw new ApiError('not_found', '所选讨论已不可用');
      const text = [m.body, typeof m.meta.summary === 'string' ? m.meta.summary : '']
        .filter(Boolean)
        .join('\n');
      captured.push({
        ...ref(
          'message',
          m.id,
          messageTitle(text, m.name),
          `/p/${pid}/go/${m.id}`,
          m.edited ?? m.at,
        ),
        excerpt: text.slice(0, 5000),
      });
    } else if (item.kind === 'document') {
      const [doc] = await db
        .select()
        .from(documents)
        .where(
          and(eq(documents.id, item.id), eq(documents.projectId, pid), eq(documents.space, 'team')),
        );
      if (!doc) throw new ApiError('not_found', '请选择课题成员可访问的文档');
      const version = await createManualVersion(
        ctx,
        actor,
        pid,
        'document',
        doc.id,
        '组会草稿取材',
      );
      const { content } = await readVersion(ctx, pid, version.id);
      const text = content.format === 'text' ? content.text : JSON.stringify(content);
      captured.push({
        ...ref(
          'document',
          doc.id,
          doc.title,
          `/p/${pid}/docs/${doc.id}?version=${version.id}`,
          new Date(version.createdAt),
        ),
        excerpt: text.slice(0, 5000),
      });
    } else {
      const frozen = await snapshotSharedFile(ctx, pid, item.id, null, actor);
      const text = isTextMime(frozen.mime)
        ? (await readProjectFileText(ctx, pid, frozen.id, 5000)).text
        : '请打开原件核对图表与实验条件。';
      const [delivery] = await db
        .select({ id: messages.id })
        .from(outputs)
        .innerJoin(messages, eq(outputs.messageId, messages.id))
        .leftJoin(threads, eq(messages.threadId, threads.id))
        .where(
          and(
            eq(outputs.projectId, pid),
            eq(outputs.kind, 'file'),
            eq(outputs.ref, item.id),
            eq(messages.authorKind, 'agent'),
            eq(messages.agentVisible, true),
            isNull(messages.deletedAt),
            teamMessage,
          ),
        )
        .orderBy(desc(messages.id))
        .limit(1);
      captured.push({
        ...ref(
          'file',
          item.id,
          frozen.name,
          `/api/v1/projects/${pid}/files/${frozen.id}`,
          new Date(frozen.createdAt),
        ),
        excerpt: text,
        ...(delivery ? { deliveryHref: `/p/${pid}/go/${delivery.id}` } : {}),
        fileId: frozen.id,
        mime: frozen.mime,
      });
    }
  }
  return captured;
}

export async function modelMaterialNotes(
  ctx: AppContext,
  pid: string,
  actor: ActorRef,
  sources: Source[],
) {
  const notes: Source[] = [];
  for (const source of sources) {
    let excerpt = source.excerpt;
    if (source.fileId && (source.mime?.startsWith('image/') || source.mime === 'application/pdf')) {
      const file = await getFile(ctx, pid, source.fileId);
      if (!file) throw new ApiError('not_found', '所选版本的文件已不可用');
      const bytes = await readFile(conversationDiskPath(ctx, file));
      if (source.mime === 'application/pdf') {
        const pdf = await extractPdf(new Uint8Array(bytes));
        excerpt = pdf.text.slice(0, 5000) || excerpt;
      } else {
        const result = await describeImage(ctx, {
          projectId: pid,
          bytes,
          mime: file.mime,
          label: file.name,
          payerUserId: actor.kind === 'user' ? actor.id : null,
          question: '读取图题、坐标轴、图例、可见数值和实验条件。标出图中没有注明的条件。',
        });
        excerpt = [result.mode, result.text, result.note].filter(Boolean).join('\n').slice(0, 5000);
      }
    }
    notes.push({ ...source, excerpt });
  }
  return materialNotes(notes);
}

export function materialNotes(sources: Source[]): string {
  return sources
    .map((s) => {
      const title = s.title.replace(/[[\]\\]/gu, '\\$&').replace(/[\r\n]/gu, ' ');
      const image = s.mime?.startsWith('image/') ? `![${title}](${s.href})\n\n` : '';
      const origin = s.deliveryHref ? `\n\n[查看分析条件与来源](${s.deliveryHref})` : '';
      return `### [${title}](${s.href})\n\n${image}${s.excerpt}${origin}\n\n取材版本：${s.revision}`;
    })
    .join('\n\n');
}
