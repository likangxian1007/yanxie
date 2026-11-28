import type { FastifyReply } from 'fastify';
import {
  ApiError,
  ResultCheckInput,
  ResultCreateInput,
  ResultFeaturedInput,
  ResultListQuery,
  ResultUpdateInput,
  ResultVisibilityInput,
  type ResultAttachment,
} from '@srh/shared';
import { parse } from '../../lib/http';
import { can, requireProject } from '../auth/guard';
import { requireAdminUser } from '../feedback';
import type { ModuleDef } from '../types';
import {
  createResult,
  deleteResult,
  getPublic,
  getResultRow,
  listFeatured,
  listResults,
  readSnapshot,
  setChecked,
  setFeatured,
  setVisibility,
  toPublic,
  toResult,
  updateResult,
} from './service';

/**
 * 研究成果卡（API.md §2.29）。
 *
 *   GET    P/results                         ?cursor&limit → Page<ResearchResult>
 *   POST   P/results                         ResultCreateInput → 201 ResearchResult（write）
 *   GET    P/results/:resultId               ResearchResult
 *   PATCH  P/results/:resultId               ResultUpdateInput { baseVersion, … }（write）
 *   POST   P/results/:resultId/check         { checked }（write）成员手动标「已核对」
 *   POST   P/results/:resultId/visibility    { visibility }（manage）公开 / 改回课题内
 *   DELETE P/results/:resultId               204（发布人本人或 manage）
 *   GET    P/results/:resultId/files/:index  快照文件（view）
 *
 *   GET    /public/results                   免登录：公开且上了精选的（官网「真实成果」）
 *   GET    /public/results/:slug             免登录：一张公开的成果
 *   GET    /public/results/:slug/files/:index 免登录：公开成果的快照文件
 *   PUT    /admin/results/:slug/featured     { featured }（平台管理员）
 */
type P = { projectId: string };
type PR = P & { resultId: string };

/** 只有这些类型内联显示，其余一律当附件下载（与 files 模块同一份白名单，另加 SVG） */
const INLINE_TYPES: Record<string, string> = {
  'image/png': 'image/png',
  'image/jpeg': 'image/jpeg',
  'image/gif': 'image/gif',
  'image/webp': 'image/webp',
  // SVG 不内联：按附件下载（<img> 里照常显示），直接打开也不会当文档执行
  'application/pdf': 'application/pdf',
  'text/plain': 'text/plain; charset=utf-8',
  'text/markdown': 'text/plain; charset=utf-8',
  'text/csv': 'text/plain; charset=utf-8',
};

function attachmentType(mime: string): string {
  const base = mime.split(';')[0]!.trim().toLowerCase();
  const textLike = base.startsWith('text/') || base === 'application/json';
  return textLike ? `${base}; charset=utf-8` : base || 'application/octet-stream';
}

/** RFC 6266 / 5987：ASCII 回退名 + UTF-8 原名 */
function contentDisposition(kind: 'inline' | 'attachment', name: string): string {
  const fallback = name.replace(/[^\x20-\x7e]/gu, '_').replace(/["\\]/gu, '_') || 'file';
  const encoded = encodeURIComponent(name).replace(
    /['()*]/gu,
    (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`,
  );
  return `${kind}; filename="${fallback}"; filename*=UTF-8''${encoded}`;
}

function sendSnapshot(
  reply: FastifyReply,
  file: ResultAttachment,
  bytes: Buffer,
  download: boolean,
  cache: string,
) {
  const inlineType = INLINE_TYPES[file.mime.split(';')[0]!.trim().toLowerCase()];
  const asFile = download || !inlineType;
  reply
    .header('Content-Type', asFile ? attachmentType(file.mime) : inlineType)
    .header('Content-Disposition', contentDisposition(asFile ? 'attachment' : 'inline', file.name))
    .header('X-Content-Type-Options', 'nosniff')
    .header('Cache-Control', cache)
    .header('ETag', `"${file.sha256}"`);
  if (asFile || inlineType !== 'application/pdf') {
    reply.header(
      'Content-Security-Policy',
      "default-src 'none'; style-src 'unsafe-inline'; sandbox",
    );
  }
  return reply.send(bytes);
}

function fileIndex(raw: string): number {
  if (!/^\d{1,2}$/u.test(raw)) throw new ApiError('not_found', '文件不存在');
  return Number(raw);
}

const isDownload = (q: unknown) => {
  const d = (q as { download?: string } | undefined)?.download;
  return d === '1' || d === 'true';
};

export const resultsModule: ModuleDef = {
  name: 'results',
  owner: 'backend',
  register(app) {
    const ctx = app.ctx;
    const base = '/projects/:projectId/results';

    app.get<{ Params: P }>(base, async (req) => {
      await requireProject(req, req.params.projectId, 'view');
      const q = parse(ResultListQuery, req.query ?? {});
      return listResults(ctx, req.params.projectId, q);
    });

    app.post<{ Params: P }>(base, async (req, reply) => {
      const { user, actor } = await requireProject(req, req.params.projectId, 'write');
      const input = parse(ResultCreateInput, req.body ?? {});
      const result = await createResult(ctx, actor, req.params.projectId, input, {
        ownerUserId: user.id,
      });
      return reply.status(201).send(result);
    });

    app.get<{ Params: PR }>(`${base}/:resultId`, async (req) => {
      await requireProject(req, req.params.projectId, 'view');
      return toResult(await getResultRow(ctx, req.params.projectId, req.params.resultId));
    });

    app.patch<{ Params: PR }>(`${base}/:resultId`, async (req) => {
      const { actor } = await requireProject(req, req.params.projectId, 'write');
      const input = parse(ResultUpdateInput, req.body ?? {});
      return updateResult(ctx, actor, req.params.projectId, req.params.resultId, input);
    });

    app.post<{ Params: PR }>(`${base}/:resultId/check`, async (req) => {
      const { actor } = await requireProject(req, req.params.projectId, 'write');
      const input = parse(ResultCheckInput, req.body ?? {});
      return setChecked(ctx, actor, req.params.projectId, req.params.resultId, input.checked);
    });

    app.post<{ Params: PR }>(`${base}/:resultId/visibility`, async (req) => {
      const { actor } = await requireProject(req, req.params.projectId, 'manage');
      const input = parse(ResultVisibilityInput, req.body ?? {});
      return setVisibility(ctx, actor, req.params.projectId, req.params.resultId, input.visibility);
    });

    app.delete<{ Params: PR }>(`${base}/:resultId`, async (req, reply) => {
      const { user, role, actor } = await requireProject(req, req.params.projectId, 'write');
      const row = await getResultRow(ctx, req.params.projectId, req.params.resultId);
      if (row.ownerUserId !== user.id && !can(role, 'manage'))
        throw new ApiError('forbidden', '只有发布人或课题负责人、导师能删除成果');
      await deleteResult(ctx, actor, req.params.projectId, row.id);
      return reply.status(204).send();
    });

    app.get<{ Params: PR & { index: string } }>(
      `${base}/:resultId/files/:index`,
      async (req, reply) => {
        await requireProject(req, req.params.projectId, 'view');
        const row = await getResultRow(ctx, req.params.projectId, req.params.resultId);
        const { file, bytes } = await readSnapshot(ctx, row, fileIndex(req.params.index));
        return sendSnapshot(reply, file, bytes, isDownload(req.query), 'private, no-cache');
      },
    );

    // ---------------------------------------------------------------- 免登录

    app.get('/public/results', async (_req, reply) => {
      reply.header('Cache-Control', 'public, max-age=60');
      return listFeatured(ctx);
    });

    app.get<{ Params: { slug: string } }>('/public/results/:slug', async (req, reply) => {
      const x = await getPublic(ctx, req.params.slug);
      reply.header('Cache-Control', 'public, max-age=60');
      return toPublic(x);
    });

    app.get<{ Params: { slug: string; index: string } }>(
      '/public/results/:slug/files/:index',
      async (req, reply) => {
        const { row } = await getPublic(ctx, req.params.slug);
        const { file, bytes } = await readSnapshot(ctx, row, fileIndex(req.params.index));
        // 快照字节不会变；改回课题内可见后最多 5 分钟内缓存失效
        return sendSnapshot(reply, file, bytes, isDownload(req.query), 'public, max-age=300');
      },
    );

    app.put<{ Params: { slug: string } }>('/admin/results/:slug/featured', async (req) => {
      const admin = await requireAdminUser(req);
      const input = parse(ResultFeaturedInput, req.body ?? {});
      return setFeatured(
        ctx,
        { kind: 'user', id: admin.id, name: admin.name },
        req.params.slug,
        input.featured,
      );
    });
  },
};
