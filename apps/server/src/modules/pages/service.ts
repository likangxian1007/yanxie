import { randomBytes } from 'node:crypto';
import { and, count, desc, eq, inArray, isNull, ne, or } from 'drizzle-orm';
import {
  API_PREFIX,
  ApiError,
  newId,
  PAGE_DESCRIPTION_MAX,
  PAGE_HTML_MAX_BYTES,
  PAGE_SUBMISSION_MAX_BYTES,
  PAGE_SUBMISSIONS_MAX,
  PAGE_TITLE_MAX,
  type PageSubmission,
  type ActorRef,
  type PageVersionContent,
  type PageVersionSummary,
  type ProjectPage,
  type ProjectPageDetail,
} from '@srh/shared';
import type { AppContext } from '../../context';
import {
  projectPages,
  projectPageSubmissions,
  projectPageVersions,
  threads,
} from '../../db/schema';

/**
 * 交互页面（feat/pages）。
 * 可见性跟着首次发布所在的线程走：个人会话里发的页面只有会话主人看得到，其余课题成员都能看。
 */
type PageRow = typeof projectPages.$inferSelect;
type VersionRow = typeof projectPageVersions.$inferSelect;

export function toPage(row: PageRow): ProjectPage {
  return {
    id: row.id,
    projectId: row.projectId,
    threadId: row.threadId ?? null,
    title: row.title,
    description: row.description,
    latestVersion: row.latestVersion,
    shareToken: row.shareToken ?? null,
    createdBy: row.createdBy,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

function toSummary(row: Omit<VersionRow, 'html'>): PageVersionSummary {
  return {
    version: row.version,
    bytes: row.bytes,
    note: row.note,
    createdBy: row.createdBy,
    createdAt: row.createdAt.toISOString(),
  };
}

/** 个人会话的页面只给主人；viewerUserId=null 表示不限（agent 在自己能看到的范围里查时传入请求人） */
function visibleCond(viewerUserId: string | null) {
  return or(
    isNull(threads.id),
    ne(threads.kind, 'personal'),
    viewerUserId ? eq(threads.ownerUserId, viewerUserId) : undefined,
  );
}

export async function listPages(
  ctx: AppContext,
  projectId: string,
  viewerUserId: string | null,
  opts: { threadId?: string | undefined; limit?: number } = {},
): Promise<ProjectPage[]> {
  const rows = await ctx.db.db
    .select({ p: projectPages })
    .from(projectPages)
    .leftJoin(threads, eq(threads.id, projectPages.threadId))
    .where(
      and(
        eq(projectPages.projectId, projectId),
        visibleCond(viewerUserId),
        opts.threadId ? eq(projectPages.threadId, opts.threadId) : undefined,
      ),
    )
    .orderBy(desc(projectPages.updatedAt))
    .limit(opts.limit ?? 200);
  return rows.map((r) => toPage(r.p));
}

export async function getPageRow(
  ctx: AppContext,
  projectId: string,
  pageId: string,
  viewerUserId: string | null,
): Promise<PageRow> {
  const [row] = await ctx.db.db
    .select({ p: projectPages })
    .from(projectPages)
    .leftJoin(threads, eq(threads.id, projectPages.threadId))
    .where(
      and(
        eq(projectPages.projectId, projectId),
        eq(projectPages.id, pageId),
        visibleCond(viewerUserId),
      ),
    );
  if (!row) throw new ApiError('not_found', '页面不存在');
  return row.p;
}

export async function getPageDetail(
  ctx: AppContext,
  projectId: string,
  pageId: string,
  viewerUserId: string | null,
): Promise<ProjectPageDetail> {
  const page = await getPageRow(ctx, projectId, pageId, viewerUserId);
  const versions = await ctx.db.db
    .select({
      id: projectPageVersions.id,
      pageId: projectPageVersions.pageId,
      version: projectPageVersions.version,
      bytes: projectPageVersions.bytes,
      note: projectPageVersions.note,
      createdBy: projectPageVersions.createdBy,
      createdAt: projectPageVersions.createdAt,
    })
    .from(projectPageVersions)
    .where(eq(projectPageVersions.pageId, page.id))
    .orderBy(desc(projectPageVersions.version));
  const [cnt] = await ctx.db.db
    .select({ n: count() })
    .from(projectPageSubmissions)
    .where(eq(projectPageSubmissions.pageId, page.id));
  return {
    ...toPage(page),
    versions: versions.map(toSummary),
    submissionCount: Number(cnt?.n ?? 0),
  };
}

export async function getPageVersion(
  ctx: AppContext,
  projectId: string,
  pageId: string,
  viewerUserId: string | null,
  version?: number,
): Promise<{ page: ProjectPage; content: PageVersionContent }> {
  const page = await getPageRow(ctx, projectId, pageId, viewerUserId);
  const v = version ?? page.latestVersion;
  const [row] = await ctx.db.db
    .select()
    .from(projectPageVersions)
    .where(and(eq(projectPageVersions.pageId, page.id), eq(projectPageVersions.version, v)));
  if (!row) throw new ApiError('not_found', `页面没有第 ${v} 版`);
  return { page: toPage(page), content: { ...toSummary(row), pageId: page.id, html: row.html } };
}

export async function pageTitles(
  ctx: AppContext,
  projectId: string,
  ids: string[],
): Promise<Map<string, PageRow>> {
  if (!ids.length) return new Map();
  const rows = await ctx.db.db
    .select()
    .from(projectPages)
    .where(and(eq(projectPages.projectId, projectId), inArray(projectPages.id, ids)));
  return new Map(rows.map((r) => [r.id, r]));
}

/** 补全成完整 HTML 文档：agent 只给了片段时套上 doctype、charset 和移动端 viewport */
export function normalizeHtml(raw: string, title: string): string {
  const html = raw.trim();
  if (/^<!doctype html/iu.test(html) || /^<html[\s>]/iu.test(html)) return html;
  const esc = title.replace(/[<&>]/gu, (c) => ({ '<': '&lt;', '&': '&amp;', '>': '&gt;' })[c]!);
  return `<!doctype html>\n<html lang="zh-CN">\n<head>\n<meta charset="utf-8">\n<meta name="viewport" content="width=device-width, initial-scale=1">\n<title>${esc}</title>\n</head>\n<body>\n${html}\n</body>\n</html>`;
}

export interface PublishInput {
  title: string;
  html: string;
  description?: string | undefined;
  note?: string | undefined;
  /** 给已有页面发新版本 */
  pageId?: string | undefined;
  threadId: string | null;
}

export async function publishPage(
  ctx: AppContext,
  actor: ActorRef,
  projectId: string,
  input: PublishInput,
  viewerUserId: string | null,
): Promise<{ page: ProjectPage; version: number; created: boolean }> {
  const title = input.title.trim().slice(0, PAGE_TITLE_MAX);
  if (!title) throw new ApiError('bad_request', '页面要有标题');
  const html = normalizeHtml(input.html, title);
  const bytes = Buffer.byteLength(html, 'utf8');
  if (!input.html.trim()) throw new ApiError('bad_request', 'HTML 是空的');
  if (bytes > PAGE_HTML_MAX_BYTES)
    throw new ApiError(
      'bad_request',
      `页面太大（${Math.round(bytes / 1024)}KB），上限 ${PAGE_HTML_MAX_BYTES / 1024}KB；大数据请放项目文件，页面里只放汇总`,
    );
  const description = (input.description ?? '').trim().slice(0, PAGE_DESCRIPTION_MAX);
  const note = (input.note ?? '').trim().slice(0, 200);
  const now = new Date();

  if (input.pageId) {
    const existing = await getPageRow(ctx, projectId, input.pageId, viewerUserId);
    return ctx.db.db.transaction(async (tx) => {
      const [locked] = await tx
        .select()
        .from(projectPages)
        .where(eq(projectPages.id, existing.id))
        .for('update');
      const version = (locked?.latestVersion ?? existing.latestVersion) + 1;
      await tx.insert(projectPageVersions).values({
        id: newId('pageVersion'),
        pageId: existing.id,
        version,
        html,
        bytes,
        note,
        createdBy: actor,
      });
      const [updated] = await tx
        .update(projectPages)
        .set({
          title,
          ...(description ? { description } : {}),
          latestVersion: version,
          updatedAt: now,
        })
        .where(eq(projectPages.id, existing.id))
        .returning();
      return { page: toPage(updated!), version, created: false };
    });
  }

  return ctx.db.db.transaction(async (tx) => {
    const id = newId('page');
    const [row] = await tx
      .insert(projectPages)
      .values({
        id,
        projectId,
        threadId: input.threadId,
        title,
        description,
        latestVersion: 1,
        createdBy: actor,
      })
      .returning();
    await tx.insert(projectPageVersions).values({
      id: newId('pageVersion'),
      pageId: id,
      version: 1,
      html,
      bytes,
      note,
      createdBy: actor,
    });
    return { page: toPage(row!), version: 1, created: true };
  });
}

// ───────────── 分享链接与页面收数据（问卷等） ─────────────

function newShareToken(): string {
  return randomBytes(18).toString('base64url');
}

/** 开启 / 重置 / 关闭公开分享；返回新的页面状态 */
export async function setPageShare(
  ctx: AppContext,
  projectId: string,
  pageId: string,
  viewerUserId: string | null,
  action: 'enable' | 'reset' | 'disable',
): Promise<ProjectPage> {
  const page = await getPageRow(ctx, projectId, pageId, viewerUserId);
  let token: string | null = page.shareToken ?? null;
  if (action === 'disable') token = null;
  else if (action === 'reset' || !token) token = newShareToken();
  const [row] = await ctx.db.db
    .update(projectPages)
    .set({ shareToken: token })
    .where(eq(projectPages.id, page.id))
    .returning();
  return toPage(row!);
}

/** 免登录：按分享口令取页面最新版本；未分享或口令失效抛 not_found */
export async function getSharedPage(
  ctx: AppContext,
  token: string,
): Promise<{ page: PageRow; html: string; version: number }> {
  if (!/^[\w-]{16,64}$/u.test(token)) throw new ApiError('not_found', '链接无效或已关闭分享');
  const [page] = await ctx.db.db
    .select()
    .from(projectPages)
    .where(eq(projectPages.shareToken, token));
  if (!page) throw new ApiError('not_found', '链接无效或已关闭分享');
  const [v] = await ctx.db.db
    .select()
    .from(projectPageVersions)
    .where(
      and(
        eq(projectPageVersions.pageId, page.id),
        eq(projectPageVersions.version, page.latestVersion),
      ),
    );
  if (!v) throw new ApiError('not_found', '链接无效或已关闭分享');
  return { page, html: v.html, version: v.version };
}

/** 校验并规整提交的数据：必须是 JSON 对象，序列化后不超过上限 */
export function cleanSubmission(raw: unknown): Record<string, unknown> {
  let data = raw;
  if (typeof data === 'string') {
    try {
      data = JSON.parse(data);
    } catch {
      throw new ApiError('bad_request', '提交的数据不是合法 JSON');
    }
  }
  if (!data || typeof data !== 'object' || Array.isArray(data)) {
    throw new ApiError('bad_request', '提交的数据必须是一个对象，例如 {"q1":"A"}');
  }
  const obj = (data as { data?: unknown }).data;
  const body = obj && typeof obj === 'object' && !Array.isArray(obj) ? obj : data;
  const json = JSON.stringify(body);
  if (Buffer.byteLength(json, 'utf8') > PAGE_SUBMISSION_MAX_BYTES) {
    throw new ApiError('bad_request', `单条提交不能超过 ${PAGE_SUBMISSION_MAX_BYTES / 1024} KB`);
  }
  return JSON.parse(json) as Record<string, unknown>;
}

export async function addSubmission(
  ctx: AppContext,
  page: PageRow,
  version: number,
  data: Record<string, unknown>,
  source: 'public' | 'member',
  submittedBy: string | null,
): Promise<{ id: string }> {
  const [cnt] = await ctx.db.db
    .select({ n: count() })
    .from(projectPageSubmissions)
    .where(eq(projectPageSubmissions.pageId, page.id));
  if (Number(cnt?.n ?? 0) >= PAGE_SUBMISSIONS_MAX) {
    throw new ApiError('conflict', '这个页面收到的数据已达上限，暂不接收新的提交');
  }
  const id = newId('pageSubmission');
  await ctx.db.db.insert(projectPageSubmissions).values({
    id,
    pageId: page.id,
    projectId: page.projectId,
    version,
    data,
    source,
    submittedBy,
  });
  return { id };
}

export async function listSubmissions(
  ctx: AppContext,
  projectId: string,
  pageId: string,
  viewerUserId: string | null,
  limit = PAGE_SUBMISSIONS_MAX,
): Promise<PageSubmission[]> {
  const page = await getPageRow(ctx, projectId, pageId, viewerUserId);
  const rows = await ctx.db.db
    .select()
    .from(projectPageSubmissions)
    .where(eq(projectPageSubmissions.pageId, page.id))
    .orderBy(desc(projectPageSubmissions.createdAt))
    .limit(limit);
  return rows.map((r) => ({
    id: r.id,
    version: r.version,
    data: r.data,
    source: r.source === 'member' ? 'member' : 'public',
    submittedBy: r.submittedBy ?? null,
    createdAt: r.createdAt.toISOString(),
  }));
}

function csvCell(v: unknown): string {
  const s = v === null || v === undefined ? '' : typeof v === 'string' ? v : JSON.stringify(v);
  return /[",\n\r]/u.test(s) ? `"${s.replace(/"/gu, '""')}"` : s;
}

/** 导出 CSV：列 = 提交时间、来源、版本 + 所有出现过的字段（按首次出现顺序）；带 BOM 方便 Excel 打开中文 */
export function submissionsCsv(items: PageSubmission[]): string {
  const keys: string[] = [];
  const seen = new Set<string>();
  const ordered = [...items].reverse();
  for (const it of ordered) {
    for (const k of Object.keys(it.data)) {
      if (seen.has(k)) continue;
      seen.add(k);
      keys.push(k);
    }
  }
  const lines = [['提交时间', '来源', '版本', ...keys].map(csvCell).join(',')];
  for (const it of ordered) {
    lines.push(
      [
        it.createdAt,
        it.source === 'member' ? '成员' : '分享链接',
        it.version,
        ...keys.map((k) => it.data[k]),
      ]
        .map(csvCell)
        .join(','),
    );
  }
  return '\uFEFF' + lines.join('\r\n') + '\r\n';
}

/**
 * 页面运行时：注入到页面 <head> 最前面，提供 window.srh.submit(data) → Promise。
 * mode=public：直接 POST 到分享链接下的 /submissions（不同源，CORS 放行，带不上任何登录态）；
 * mode=panel：postMessage 给研协面板，由面板以当前成员身份提交。
 */
export function pageRuntimeScript(mode: 'public' | 'panel'): string {
  const js =
    mode === 'public'
      ? `(function(){var u=location.pathname.replace(/\\/+$/,'')+'/submissions';window.srh={shared:true,submit:function(d){return fetch(u,{method:'POST',headers:{'Content-Type':'text/plain;charset=utf-8'},body:JSON.stringify({data:d})}).then(function(r){return r.json().catch(function(){return {}}).then(function(j){if(!r.ok)throw new Error((j&&j.error&&j.error.message)||('提交失败 '+r.status));return j;});});}};})();`
      : `(function(){var n=0,w={};window.addEventListener('message',function(e){var m=e.data;if(!m||m.type!=='srh:submit:result'||!w[m.id])return;var p=w[m.id];delete w[m.id];m.ok?p[0](m.result||{}):p[1](new Error(m.error||'提交失败'));});window.srh={shared:false,submit:function(d){return new Promise(function(ok,no){var id=++n;w[id]=[ok,no];parent.postMessage({type:'srh:submit',id:id,data:d},'*');setTimeout(function(){if(w[id]){delete w[id];no(new Error('提交超时'));}},15000);});}};})();`;
  return `<script>${js}</script>`;
}

export function injectRuntime(html: string, mode: 'public' | 'panel'): string {
  const tag = pageRuntimeScript(mode);
  const m = /<head[^>]*>/iu.exec(html);
  if (m) return html.slice(0, m.index + m[0].length) + tag + html.slice(m.index + m[0].length);
  return tag + html;
}

/** 分享链接的完整地址（PUBLIC_URL 是 Web 入口，例如 https://co.thinkloft.io/app） */
export function shareUrl(ctx: AppContext, token: string): string {
  return `${ctx.config.PUBLIC_URL.replace(/\/+$/u, '')}${API_PREFIX}/public/pages/${token}`;
}
