import { z } from 'zod';
import { ApiError } from '@srh/shared';
import { parse } from '../../lib/http';
import { requireProject } from '../auth/guard';
import type { ModuleDef } from '../types';
import {
  addSubmission,
  cleanSubmission,
  getPageDetail,
  getPageRow,
  getPageVersion,
  getSharedPage,
  injectRuntime,
  listPages,
  listSubmissions,
  setPageShare,
  submissionsCsv,
} from './service';

/**
 * 交互页面（feat/pages）。
 *
 *   GET P/pages                              ?threadId → { items: ProjectPage[] }
 *   GET P/pages/:pageId                      ProjectPageDetail（含版本列表）
 *   GET P/pages/:pageId/versions/:version    PageVersionContent（含 html，前端放进沙箱 iframe srcdoc）
 *   GET P/pages/:pageId/raw                  ?v= 直接打开整页（CSP sandbox：不同源、拿不到登录态）
 *   POST P/pages/:pageId/share               { action: enable|reset|disable } 公开分享开关（write）
 *   GET P/pages/:pageId/submissions          收到的数据；?format=csv 导出 CSV
 *   POST P/pages/:pageId/submissions         成员在研协面板里提交（页面 window.srh.submit → 面板转发）
 *
 * 免登录（分享链接）：
 *   GET  /public/pages/:token                最新版本整页（CSP sandbox，注入 window.srh.submit）
 *   POST /public/pages/:token/submissions    访客提交（限频、限大小，CORS 放行，不读 Cookie）
 */
/** 访客提交限频：同一 IP 对同一页面 10 分钟 20 次，同一 IP 所有页面 10 分钟 60 次 */
const WINDOW_MS = 10 * 60 * 1000;
const PER_IP_PAGE = 20;
const PER_IP = 60;
const hits = new Map<string, number[]>();
function hit(key: string, limit: number, now: number): boolean {
  const arr = (hits.get(key) ?? []).filter((t) => now - t < WINDOW_MS);
  if (arr.length >= limit) {
    hits.set(key, arr);
    return false;
  }
  arr.push(now);
  hits.set(key, arr);
  if (hits.size > 20000) {
    for (const [k, v] of hits) if (!v.length || now - v[v.length - 1]! >= WINDOW_MS) hits.delete(k);
  }
  return true;
}
export function resetPageSubmitLimits(): void {
  hits.clear();
}
const ShareBody = z.object({ action: z.enum(['enable', 'reset', 'disable']) });
type P = { projectId: string };
type PP = P & { pageId: string };

const ListQuery = z.object({ threadId: z.string().optional() });

function versionParam(raw: string | undefined): number | undefined {
  if (raw === undefined || raw === '' || raw === 'latest') return undefined;
  if (!/^\d{1,5}$/u.test(raw)) throw new ApiError('not_found', '版本不存在');
  return Number(raw);
}

/**
 * 直接打开整页时的响应头：CSP sandbox 让文档成为不透明源（opaque origin），
 * 读不到研协的 Cookie / localStorage，同源接口请求也带不上登录态。
 */
const RAW_CSP =
  'sandbox allow-scripts allow-popups allow-popups-to-escape-sandbox allow-forms allow-modals allow-downloads';

export const pagesModule: ModuleDef = {
  name: 'pages',
  owner: 'backend',
  register(app) {
    const ctx = app.ctx;
    const base = '/projects/:projectId/pages';

    app.get<{ Params: P }>(base, async (req) => {
      const { user } = await requireProject(req, req.params.projectId, 'view');
      const q = parse(ListQuery, req.query ?? {});
      return { items: await listPages(ctx, req.params.projectId, user.id, q) };
    });

    app.get<{ Params: PP }>(`${base}/:pageId`, async (req) => {
      const { user } = await requireProject(req, req.params.projectId, 'view');
      return getPageDetail(ctx, req.params.projectId, req.params.pageId, user.id);
    });

    app.get<{ Params: PP & { version: string } }>(
      `${base}/:pageId/versions/:version`,
      async (req, reply) => {
        const { user } = await requireProject(req, req.params.projectId, 'view');
        const { content } = await getPageVersion(
          ctx,
          req.params.projectId,
          req.params.pageId,
          user.id,
          versionParam(req.params.version),
        );
        reply.header('Cache-Control', 'private, no-cache');
        // 面板里运行时注入 window.srh.submit：经 postMessage 交给研协面板，以当前成员身份提交
        return { ...content, html: injectRuntime(content.html, 'panel') };
      },
    );

    app.get<{ Params: PP; Querystring: { v?: string } }>(
      `${base}/:pageId/raw`,
      async (req, reply) => {
        const { user } = await requireProject(req, req.params.projectId, 'view');
        const { content } = await getPageVersion(
          ctx,
          req.params.projectId,
          req.params.pageId,
          user.id,
          versionParam(req.query?.v),
        );
        return reply
          .header('Content-Type', 'text/html; charset=utf-8')
          .header('Content-Security-Policy', RAW_CSP)
          .header('X-Content-Type-Options', 'nosniff')
          .header('Referrer-Policy', 'no-referrer')
          .header('Cache-Control', 'private, no-cache')
          .send(content.html);
      },
    );

    app.post<{ Params: PP }>(`${base}/:pageId/share`, async (req) => {
      const { user } = await requireProject(req, req.params.projectId, 'write');
      const body = parse(ShareBody, req.body ?? {});
      return setPageShare(ctx, req.params.projectId, req.params.pageId, user.id, body.action);
    });

    app.get<{ Params: PP; Querystring: { format?: string } }>(
      `${base}/:pageId/submissions`,
      async (req, reply) => {
        const { user } = await requireProject(req, req.params.projectId, 'view');
        const items = await listSubmissions(ctx, req.params.projectId, req.params.pageId, user.id);
        if (req.query?.format === 'csv') {
          return reply
            .header('Content-Type', 'text/csv; charset=utf-8')
            .header('Content-Disposition', `attachment; filename="page-${req.params.pageId}.csv"`)
            .header('Cache-Control', 'private, no-cache')
            .send(submissionsCsv(items));
        }
        return { items };
      },
    );

    app.post<{ Params: PP }>(`${base}/:pageId/submissions`, async (req, reply) => {
      const { user } = await requireProject(req, req.params.projectId, 'view');
      const page = await getPageRow(ctx, req.params.projectId, req.params.pageId, user.id);
      const data = cleanSubmission(req.body);
      const r = await addSubmission(ctx, page, page.latestVersion, data, 'member', user.id);
      return reply.code(201).send({ ok: true, id: r.id });
    });

    app.get<{ Params: { token: string } }>('/public/pages/:token', async (req, reply) => {
      const { html } = await getSharedPage(ctx, req.params.token);
      return reply
        .header('Content-Type', 'text/html; charset=utf-8')
        .header('Content-Security-Policy', RAW_CSP)
        .header('X-Content-Type-Options', 'nosniff')
        .header('Referrer-Policy', 'no-referrer')
        .header('X-Robots-Tag', 'noindex')
        .header('Cache-Control', 'no-cache')
        .send(injectRuntime(html, 'public'));
    });

    app.options<{ Params: { token: string } }>(
      '/public/pages/:token/submissions',
      async (_req, reply) =>
        reply
          .header('Access-Control-Allow-Origin', '*')
          .header('Access-Control-Allow-Methods', 'POST')
          .header('Access-Control-Allow-Headers', 'Content-Type')
          .header('Access-Control-Max-Age', '600')
          .code(204)
          .send(),
    );

    app.post<{ Params: { token: string } }>(
      '/public/pages/:token/submissions',
      { bodyLimit: 64 * 1024 },
      async (req, reply) => {
        reply.header('Access-Control-Allow-Origin', '*');
        const { page, version } = await getSharedPage(ctx, req.params.token);
        const now = Date.now();
        if (!hit(`${req.ip}|${page.id}`, PER_IP_PAGE, now) || !hit(req.ip, PER_IP, now)) {
          throw new ApiError('rate_limited', '提交太频繁了，请过几分钟再试');
        }
        const data = cleanSubmission(req.body);
        const r = await addSubmission(ctx, page, version, data, 'public', null);
        return reply.code(201).send({ ok: true, id: r.id });
      },
    );
  },
};
