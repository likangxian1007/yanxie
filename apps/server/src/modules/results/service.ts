import { createHash, randomBytes } from 'node:crypto';
import { mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { dirname, resolve, sep } from 'node:path';
import { and, desc, eq, isNull, lt } from 'drizzle-orm';
import {
  ApiError,
  isId,
  newId,
  RESULT_FILE_MAX_BYTES,
  RESULT_METHOD_KEYS,
  RESULT_TOTAL_MAX_BYTES,
  ResultCreateInput,
  type ResultUpdateInput,
  type ActorRef,
  type Page,
  type PublicResult,
  type ResearchResult,
  type ResultAttachment,
  type ResultFileRef,
  type ResultMeta,
  type ResultMethod,
  type ResultSourceKind,
  type ResultVisibility,
} from '@srh/shared';
import type { z } from 'zod';
import type { AppContext } from '../../context';
import { projects, researchResults, researchWorkspaceItems, threads } from '../../db/schema';
import { diskPath, getFile, getFileByPath, guessMime } from '../files/service';
import { getArtifact, readArtifact } from '../research/artifacts';

/**
 * 研究成果卡（API.md §2.29）。
 *
 * 发布时把主图、附件和方法依据引用的文件逐个读出来，写进
 * <STORAGE_DIR>/.research-results/<projectId>/<resultId>/<index>，记下 SHA-256。
 * 之后原文件被覆盖、删除，卡片仍然读自己的快照；读快照时重新校验 SHA-256，对不上就拒绝。
 * 文件快照发布后不能替换：要换图请重新发布一张。
 */
export type ResultRow = typeof researchResults.$inferSelect;

const sha256 = (bytes: Buffer | string) => createHash('sha256').update(bytes).digest('hex');

/** 平台存储根下的快照目录；不在项目文件目录里，项目文件接口写不到 */
function snapshotDir(ctx: AppContext, projectId: string, resultId: string): string {
  if (!/^[A-Za-z0-9_-]+$/u.test(projectId) || !/^res_[A-Za-z0-9]+$/u.test(resultId))
    throw new ApiError('bad_request', '成果路径无效');
  const root = resolve(ctx.config.STORAGE_DIR, '.research-results');
  const dir = resolve(root, projectId, resultId);
  if (!dir.startsWith(root + sep)) throw new ApiError('bad_request', '成果路径无效');
  return dir;
}

function newResultId(): string {
  // 成果不在共享的 ID_PREFIX 表里登记（只追加文件、不改共享表），前缀与 ULID 规则一致
  return `res_${newId('file').slice(4)}`;
}

export function isResultId(value: string): boolean {
  return /^res_[0-9A-HJKMNP-TV-Z]{26}$/u.test(value);
}

export function toResult(row: ResultRow): ResearchResult {
  return {
    id: row.id,
    projectId: row.projectId,
    title: row.title,
    prompt: row.prompt,
    caption: row.caption,
    meta: row.meta,
    method: row.method,
    figure: row.figure ?? null,
    attachments: row.attachments,
    source: { kind: row.sourceKind, id: row.sourceId ?? null, title: row.sourceTitle ?? null },
    checked: row.checked ?? null,
    visibility: row.visibility,
    publicSlug: row.publicSlug ?? null,
    featured: row.featured,
    contentHash: row.contentHash,
    version: row.version,
    createdBy: row.createdBy,
    ownerUserId: row.ownerUserId ?? null,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

/** 卡片内容的指纹：文字 + 每份快照的 SHA-256。不含可见性、核对状态。 */
export function contentHashOf(r: {
  title: string;
  prompt: string;
  caption: string;
  meta: ResultMeta;
  method: ResultMethod;
  attachments: Pick<ResultAttachment, 'sha256' | 'role'>[];
}): string {
  return sha256(
    JSON.stringify([
      r.title,
      r.prompt,
      r.caption,
      [r.meta.software ?? '', r.meta.scale ?? '', r.meta.duration ?? '', r.meta.keyNumbers ?? ''],
      RESULT_METHOD_KEYS.map((k) => [r.method[k]?.text ?? '', r.method[k]?.attachment ?? null]),
      r.attachments.map((a) => [a.role, a.sha256]),
    ]),
  );
}

function cleanMeta(meta: ResultMeta): ResultMeta {
  const out: ResultMeta = {};
  for (const k of ['software', 'scale', 'duration', 'keyNumbers'] as const) {
    const v = meta[k]?.trim();
    if (v) out[k] = v;
  }
  return out;
}

interface Picked {
  name: string;
  mime: string;
  bytes: Buffer;
  origin: string;
}

const EXT_BY_MIME: Record<string, string> = {
  'image/png': 'png',
  'image/svg+xml': 'svg',
  'image/jpeg': 'jpg',
  'text/csv': 'csv',
  'text/markdown': 'md',
  'application/json': 'json',
  'text/plain': 'txt',
};

/** 读出要固定的一份文件：项目共享文件（id / 路径）或研究空间产物版本 */
async function pickFile(ctx: AppContext, projectId: string, ref: ResultFileRef): Promise<Picked> {
  if (ref.artifactId) {
    if (!/^rart_[A-Za-z0-9]+$/u.test(ref.artifactId))
      throw new ApiError('not_found', `研究产物 ${ref.artifactId} 不存在`);
    const row = await getArtifact(ctx, projectId, ref.artifactId);
    const { artifact, bytes } = await readArtifact(ctx, projectId, ref.artifactId);
    const [item] = await ctx.db.db
      .select({ title: researchWorkspaceItems.title })
      .from(researchWorkspaceItems)
      .where(eq(researchWorkspaceItems.id, row.itemId));
    const base = (item?.title || artifact.summary || artifact.id).slice(0, 60).trim();
    const ext = EXT_BY_MIME[artifact.mime.split(';')[0]!.trim()] ?? 'bin';
    return {
      name: `${base.replace(/[\\/:*?"<>|]/gu, '_')}.${ext}`,
      mime: artifact.mime,
      bytes,
      origin: artifact.id,
    };
  }
  const row = ref.fileId
    ? isId('file', ref.fileId)
      ? await getFile(ctx, projectId, ref.fileId)
      : null
    : await getFileByPath(ctx, projectId, ref.path!);
  if (!row) throw new ApiError('not_found', `项目文件 ${ref.fileId ?? ref.path} 不存在`);
  if (row.size > RESULT_FILE_MAX_BYTES) throw new ApiError('bad_request', '单个文件不能超过 20 MB');
  let bytes: Buffer;
  try {
    bytes = await readFile(diskPath(ctx, projectId, row.path));
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code === 'ENOENT')
      throw new ApiError('not_found', `文件 ${row.path} 的内容已丢失`);
    throw err;
  }
  const mime = row.mime === 'application/octet-stream' ? guessMime(row.path) : row.mime;
  return { name: row.name, mime, bytes, origin: row.path };
}

async function sourceTitle(
  ctx: AppContext,
  projectId: string,
  kind: ResultSourceKind,
  id: string | null,
): Promise<string | null> {
  if (!id) return null;
  if (kind === 'thread' && isId('thread', id)) {
    const [t] = await ctx.db.db
      .select({ title: threads.title, kind: threads.kind })
      .from(threads)
      .where(and(eq(threads.id, id), eq(threads.projectId, projectId)));
    // 个人会话的标题不写进团队可见的成果卡
    return t && t.kind === 'project' ? t.title : null;
  }
  return null;
}

export interface CreateOptions {
  ownerUserId: string | null;
}

export async function createResult(
  ctx: AppContext,
  actor: ActorRef,
  projectId: string,
  raw: z.input<typeof ResultCreateInput>,
  opts: CreateOptions,
): Promise<ResearchResult> {
  const input = ResultCreateInput.parse(raw);
  const id = newResultId();
  // 依次固定：主图 → 附件 → 方法依据引用的文件。同一份来源只存一次。
  const picks: { ref: ResultFileRef; role: ResultAttachment['role'] }[] = [];
  if (input.figure) picks.push({ ref: input.figure, role: 'figure' });
  for (const a of input.attachments) picks.push({ ref: a, role: 'file' });
  const methodRefs: [string, ResultFileRef][] = [];
  for (const k of RESULT_METHOD_KEYS) {
    const f = input.method[k]?.file;
    if (f) {
      methodRefs.push([k, f]);
      picks.push({ ref: f, role: 'method' });
    }
  }
  if (picks.length > 20) throw new ApiError('bad_request', '一张成果卡最多固定 20 个文件');

  const dir = snapshotDir(ctx, projectId, id);
  const attachments: ResultAttachment[] = [];
  const indexOfRef = new Map<string, number>();
  let total = 0;
  const refKey = (r: ResultFileRef) =>
    r.artifactId ? `a:${r.artifactId}` : r.fileId ? `f:${r.fileId}` : `p:${r.path}`;
  try {
    for (const { ref, role } of picks) {
      const key = refKey(ref);
      const existing = indexOfRef.get(key);
      if (existing !== undefined) {
        // 同一份文件既是主图又被方法依据引用：沿用第一次的快照
        continue;
      }
      const picked = await pickFile(ctx, projectId, ref);
      total += picked.bytes.length;
      if (total > RESULT_TOTAL_MAX_BYTES)
        throw new ApiError('bad_request', '一张成果卡的文件合计不能超过 60 MB');
      const index = attachments.length;
      const abs = resolve(dir, String(index));
      await mkdir(dirname(abs), { recursive: true });
      await writeFile(abs, picked.bytes, { flag: 'wx' });
      attachments.push({
        index,
        name: picked.name,
        label: ref.label?.trim() || picked.name,
        mime: picked.mime,
        size: picked.bytes.length,
        sha256: sha256(picked.bytes),
        role,
        origin: picked.origin,
      });
      indexOfRef.set(key, index);
    }

    const method: ResultMethod = {};
    for (const k of RESULT_METHOD_KEYS) {
      const entry = input.method[k];
      if (!entry) continue;
      const text = entry.text.trim();
      const attachment = entry.file ? (indexOfRef.get(refKey(entry.file)) ?? null) : null;
      if (text || attachment !== null) method[k] = { text, attachment };
    }
    const meta = cleanMeta(input.meta);
    const figure = input.figure ? (indexOfRef.get(refKey(input.figure)) ?? null) : null;
    // 主图只收位图：快照接口不内联 SVG（避免同源打开时执行脚本），<img> 里也就显示不了
    if (
      figure !== null &&
      !/^image\/(png|jpeg|gif|webp)$/u.test(attachments[figure]!.mime.split(';')[0]!.trim())
    )
      throw new ApiError('validation_failed', '主图要是 PNG、JPEG、WebP 或 GIF 图片', {
        issues: [{ path: 'figure', message: '主图要是 PNG、JPEG、WebP 或 GIF 图片' }],
      });
    const sourceId = input.source.id ?? null;
    const values = {
      id,
      projectId,
      title: input.title,
      prompt: input.prompt,
      caption: input.caption,
      meta,
      method,
      figure,
      attachments,
      sourceKind: input.source.kind,
      sourceId,
      sourceTitle: await sourceTitle(ctx, projectId, input.source.kind, sourceId),
      contentHash: contentHashOf({
        title: input.title,
        prompt: input.prompt,
        caption: input.caption,
        meta,
        method,
        attachments,
      }),
      createdBy: actor,
      ownerUserId: opts.ownerUserId,
    };
    const { result, ev } = await ctx.db.db.transaction(async (tx) => {
      const [row] = await tx.insert(researchResults).values(values).returning();
      const result = toResult(row!);
      const ev = await ctx.bus.record(tx, {
        projectId,
        type: 'result.created',
        payload: result,
        actor,
      });
      return { result, ev };
    });
    ctx.bus.emit(ev);
    return result;
  } catch (err) {
    await rm(dir, { recursive: true, force: true });
    throw err;
  }
}

export async function getResultRow(
  ctx: AppContext,
  projectId: string,
  resultId: string,
): Promise<ResultRow> {
  if (!isResultId(resultId)) throw new ApiError('not_found', '成果不存在');
  const [row] = await ctx.db.db
    .select()
    .from(researchResults)
    .where(and(eq(researchResults.id, resultId), eq(researchResults.projectId, projectId)));
  if (!row) throw new ApiError('not_found', '成果不存在');
  return row;
}

export async function listResults(
  ctx: AppContext,
  projectId: string,
  q: { cursor?: string | undefined; limit: number },
): Promise<Page<ResearchResult>> {
  const rows = await ctx.db.db
    .select()
    .from(researchResults)
    .where(
      and(
        eq(researchResults.projectId, projectId),
        q.cursor ? lt(researchResults.id, q.cursor) : undefined,
      ),
    )
    .orderBy(desc(researchResults.id))
    .limit(q.limit + 1);
  const items = rows.slice(0, q.limit).map(toResult);
  return { items, nextCursor: rows.length > q.limit ? (items.at(-1)?.id ?? null) : null };
}

async function save(
  ctx: AppContext,
  actor: ActorRef,
  row: ResultRow,
  patch: Partial<ResultRow>,
  baseVersion?: number,
): Promise<ResearchResult> {
  const { result, ev } = await ctx.db.db.transaction(async (tx) => {
    const [updated] = await tx
      .update(researchResults)
      .set({ ...patch, version: row.version + 1, updatedAt: new Date() })
      .where(
        and(
          eq(researchResults.id, row.id),
          eq(researchResults.version, baseVersion ?? row.version),
        ),
      )
      .returning();
    if (!updated) {
      const [cur] = await tx.select().from(researchResults).where(eq(researchResults.id, row.id));
      throw new ApiError('version_conflict', '成果已被别人改过，请刷新后再改', {
        current: cur ? toResult(cur) : null,
      });
    }
    const result = toResult(updated);
    const ev = await ctx.bus.record(tx, {
      projectId: row.projectId,
      type: 'result.updated',
      payload: result,
      actor,
    });
    return { result, ev };
  });
  ctx.bus.emit(ev);
  return result;
}

/** 改文字。内容有变化时清掉「已核对」——核对的是旧内容。 */
export async function updateResult(
  ctx: AppContext,
  actor: ActorRef,
  projectId: string,
  resultId: string,
  input: z.output<typeof ResultUpdateInput>,
): Promise<ResearchResult> {
  const row = await getResultRow(ctx, projectId, resultId);
  if (input.baseVersion !== row.version)
    throw new ApiError('version_conflict', '成果已被别人改过，请刷新后再改', {
      current: toResult(row),
    });
  const next = {
    title: input.title ?? row.title,
    prompt: input.prompt ?? row.prompt,
    caption: input.caption ?? row.caption,
    meta: input.meta ? cleanMeta(input.meta) : row.meta,
  };
  const contentHash = contentHashOf({ ...next, method: row.method, attachments: row.attachments });
  if (contentHash === row.contentHash) return toResult(row);
  return save(ctx, actor, row, { ...next, contentHash, checked: null }, input.baseVersion);
}

export async function setChecked(
  ctx: AppContext,
  actor: ActorRef,
  projectId: string,
  resultId: string,
  checked: boolean,
): Promise<ResearchResult> {
  const row = await getResultRow(ctx, projectId, resultId);
  if (Boolean(row.checked) === checked) return toResult(row);
  return save(ctx, actor, row, {
    checked: checked ? { by: actor, at: new Date().toISOString() } : null,
  });
}

export async function setVisibility(
  ctx: AppContext,
  actor: ActorRef,
  projectId: string,
  resultId: string,
  visibility: ResultVisibility,
): Promise<ResearchResult> {
  const row = await getResultRow(ctx, projectId, resultId);
  if (row.visibility === visibility) return toResult(row);
  // 第一次公开时生成短码；改回课题内可见后短码保留，再次公开沿用同一个链接
  const publicSlug = row.publicSlug ?? randomBytes(8).toString('base64url');
  return save(ctx, actor, row, { visibility, publicSlug });
}

export async function deleteResult(
  ctx: AppContext,
  actor: ActorRef,
  projectId: string,
  resultId: string,
): Promise<void> {
  const row = await getResultRow(ctx, projectId, resultId);
  const ev = await ctx.db.db.transaction(async (tx) => {
    await tx.delete(researchResults).where(eq(researchResults.id, row.id));
    return ctx.bus.record(tx, {
      projectId,
      type: 'result.deleted',
      payload: { id: row.id },
      actor,
    });
  });
  ctx.bus.emit(ev);
  await rm(snapshotDir(ctx, projectId, row.id), { recursive: true, force: true });
}

/** 读一份快照并校验 SHA-256 */
export async function readSnapshot(
  ctx: AppContext,
  row: ResultRow,
  index: number,
): Promise<{ file: ResultAttachment; bytes: Buffer }> {
  const file = row.attachments.find((a) => a.index === index);
  if (!file) throw new ApiError('not_found', '文件不存在');
  let bytes: Buffer;
  try {
    bytes = await readFile(resolve(snapshotDir(ctx, row.projectId, row.id), String(index)));
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code === 'ENOENT')
      throw new ApiError('not_found', '成果文件已丢失');
    throw err;
  }
  if (bytes.length !== file.size || sha256(bytes) !== file.sha256)
    throw new ApiError('conflict', '成果文件校验失败，无法读取');
  return { file, bytes };
}

// ---------------------------------------------------------------- 公开出口

async function publicRows(
  ctx: AppContext,
  where: ReturnType<typeof and>,
  limit: number,
): Promise<{ row: ResultRow; projectName: string }[]> {
  return ctx.db.db
    .select({ row: researchResults, projectName: projects.name })
    .from(researchResults)
    .innerJoin(projects, eq(projects.id, researchResults.projectId))
    .where(and(where, isNull(projects.archivedAt), eq(researchResults.visibility, 'public')))
    .orderBy(desc(researchResults.id))
    .limit(limit);
}

export function toPublic(x: { row: ResultRow; projectName: string }): PublicResult {
  const { row } = x;
  return {
    slug: row.publicSlug!,
    title: row.title,
    prompt: row.prompt,
    caption: row.caption,
    meta: row.meta,
    method: row.method,
    figure: row.figure ?? null,
    attachments: row.attachments.map((a) => ({ ...a, origin: '' })),
    contentHash: row.contentHash,
    featured: row.featured,
    projectName: x.projectName,
    checked: Boolean(row.checked),
    publishedAt: row.createdAt.toISOString(),
  };
}

export const FEATURED_LIMIT = 12;

/** 官网「真实成果」板块：公开且上了精选的，新到旧最多 12 张 */
export async function listFeatured(ctx: AppContext): Promise<PublicResult[]> {
  const rows = await publicRows(ctx, eq(researchResults.featured, true), FEATURED_LIMIT);
  return rows.map(toPublic);
}

export async function getPublic(ctx: AppContext, slug: string) {
  if (!/^[A-Za-z0-9_-]{6,32}$/u.test(slug)) throw new ApiError('not_found', '成果不存在或未公开');
  const [x] = await publicRows(ctx, eq(researchResults.publicSlug, slug), 1);
  if (!x) throw new ApiError('not_found', '成果不存在或未公开');
  return x;
}

/** 平台管理员上 / 下精选。只对公开的成果生效；改回课题内可见时官网自动不再显示。 */
export async function setFeatured(
  ctx: AppContext,
  actor: ActorRef,
  slug: string,
  featured: boolean,
): Promise<PublicResult> {
  const x = await getPublic(ctx, slug);
  if (x.row.featured === featured) return toPublic(x);
  await save(ctx, actor, x.row, { featured });
  return toPublic(await getPublic(ctx, slug));
}
