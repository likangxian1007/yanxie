import { z } from 'zod';
import { ApiError, PAGE_DESCRIPTION_MAX, PAGE_TITLE_MAX } from '@srh/shared';
import { readProjectFileText } from '../../modules/files/service';
import {
  getPageDetail,
  getPageVersion,
  listPages,
  listSubmissions,
  publishPage,
  setPageShare,
  shareUrl,
} from '../../modules/pages/service';
import { agentViewer } from './viewer';
import { ALL_ROLES, defineTool, ToolError } from './types';

/**
 * 交互页面（feat/pages）：agent 发布一份完整 HTML 页面（报告、图表看板、小工具），
 * 成员在聊天旁的面板里用沙箱打开。同一页面再发布是新版本。
 */
function wrap<T>(p: Promise<T>): Promise<T> {
  return p.catch((err: unknown) => {
    if (err instanceof ApiError) throw new ToolError(err.message, err.details);
    throw err;
  });
}

export const pageTools = [
  defineTool({
    name: 'publish_page',
    description:
      '把一份可交互的 HTML 页面（报告、图表看板、计算器、对比表等小工具）发布到课题里，成员在聊天旁的面板中打开。' +
      '页面运行在沙箱里：可以用内联 <script>/<style>，也可以从 cdn.jsdelivr.net、unpkg.com、cdnjs.cloudflare.com 加载库（如 ECharts、Chart.js、Plotly、D3）；' +
      '但不能访问研协接口、Cookie 和 localStorage，数据要直接写进页面里。要适配手机宽度（360px 起）。' +
      '改已有页面时传 page_id，会成为该页面的新版本，旧版本保留。' +
      '发布后必须在 reply（或协调者的 post_message）的 outputs 里附上 {kind:"page", ref:<page_id>, title}，成员才能在消息上看到卡片。' +
      '收数据（问卷、报名表、打分表）：页面里调用 window.srh.submit(对象) 提交一条记录，它返回 Promise，成功后给填写人显示“已提交”；' +
      '不用自己写 fetch。对象的键用中文题目或简短字段名，值用字符串、数字或数组。课题成员在研协里看汇总、导出 CSV，你可以用 page_submissions 读取。' +
      '要发给课题外的人填写（如问卷）就传 share:true，返回的 share_url 免登录可打开，把它写进回复里。',
    roles: ALL_ROLES,
    schema: z.object({
      title: z.string().trim().min(1).max(PAGE_TITLE_MAX).describe('页面标题，短一点'),
      html: z
        .string()
        .optional()
        .describe('完整 HTML 文档（推荐 <!doctype html> 开头）；只给片段时会自动补成完整文档'),
      file: z
        .string()
        .optional()
        .describe('或者：项目里已有的 .html 文件路径 / 文件 id（fil_…），与 html 二选一'),
      page_id: z.string().optional().describe('给已有页面发布新版本时传它的 id（pg_…）'),
      description: z
        .string()
        .max(PAGE_DESCRIPTION_MAX)
        .optional()
        .describe('一句话说明这个页面是什么'),
      note: z.string().max(200).optional().describe('这一版改了什么（发新版本时写）'),
      share: z
        .boolean()
        .optional()
        .describe('true = 开启公开分享，返回免登录的 share_url（问卷等要发给别人填写时用）'),
    }),
    async run(tc, args) {
      let html = args.html ?? '';
      if (!html.trim() && args.file) {
        const owner = (await agentViewer(tc)).userId;
        const read = await wrap(
          readProjectFileText(
            tc.ctx,
            tc.project.id,
            args.file.replace(/^\/+/u, ''),
            600_000,
            owner,
          ),
        );
        if (read.truncated) throw new ToolError('这个 HTML 文件太大（上限 512KB）');
        html = read.text;
      }
      if (!html.trim()) throw new ToolError('请给 html，或给一个项目里的 .html 文件');
      const viewer = (await agentViewer(tc)).userId;
      const threadId = tc.thread?.id ?? null;
      const { page, version, created } = await wrap(
        publishPage(
          tc.ctx,
          tc.actor,
          tc.project.id,
          {
            title: args.title,
            html,
            description: args.description,
            note: args.note,
            pageId: args.page_id,
            threadId,
          },
          viewer,
        ),
      );
      let link: string | null = page.shareToken ? shareUrl(tc.ctx, page.shareToken) : null;
      if (args.share && !link) {
        const shared = await wrap(setPageShare(tc.ctx, tc.project.id, page.id, viewer, 'enable'));
        link = shared.shareToken ? shareUrl(tc.ctx, shared.shareToken) : null;
      }
      return {
        page_id: page.id,
        version,
        created,
        ...(link ? { share_url: link } : {}),
        attach: { kind: 'page', ref: page.id, title: page.title },
        note: created
          ? '页面已发布（第 1 版）。现在在 reply 的 outputs 里附上 attach，成员才看得到卡片。'
          : `已发布为第 ${version} 版，旧版本保留可切换。在 reply 的 outputs 里附上 attach。`,
      };
    },
  }),

  defineTool({
    name: 'list_pages',
    description:
      '列出课题里已发布的交互页面（标题、id、最新版本、所在线程）。改页面前先用它找到 page_id。',
    roles: ALL_ROLES,
    schema: z.object({
      this_thread_only: z.boolean().optional().describe('只看当前线程发布的页面'),
    }),
    async run(tc, args) {
      const viewer = (await agentViewer(tc)).userId;
      const pages = await listPages(tc.ctx, tc.project.id, viewer, {
        threadId: args.this_thread_only && tc.thread ? tc.thread.id : undefined,
        limit: 50,
      });
      return {
        pages: pages.map((p) => ({
          page_id: p.id,
          title: p.title,
          description: p.description,
          latest_version: p.latestVersion,
          thread_id: p.threadId,
          updated_at: p.updatedAt,
        })),
      };
    },
  }),

  defineTool({
    name: 'read_page',
    description:
      '读取一个交互页面某一版的 HTML 源码（默认最新版）和版本列表，用于在它的基础上修改。',
    roles: ALL_ROLES,
    schema: z.object({
      page_id: z.string().min(1),
      version: z.number().int().positive().optional(),
    }),
    async run(tc, args) {
      const viewer = (await agentViewer(tc)).userId;
      const detail = await wrap(getPageDetail(tc.ctx, tc.project.id, args.page_id, viewer));
      const { content } = await wrap(
        getPageVersion(tc.ctx, tc.project.id, args.page_id, viewer, args.version),
      );
      return {
        page_id: detail.id,
        title: detail.title,
        version: content.version,
        versions: detail.versions.map((v) => ({
          version: v.version,
          note: v.note,
          at: v.createdAt,
        })),
        html: content.html,
      };
    },
  }),
  defineTool({
    name: 'page_submissions',
    description:
      '读取一个页面收到的数据（问卷答卷等，页面里 window.srh.submit 提交的记录），新的在前。用来统计、写分析或回答“收到多少份”。',
    roles: ALL_ROLES,
    schema: z.object({
      page_id: z.string().describe('页面 id（pg_…）'),
      limit: z.number().int().min(1).max(500).optional().describe('最多返回多少条，默认 200'),
    }),
    async run(tc, args) {
      const viewer = (await agentViewer(tc)).userId;
      const detail = await wrap(getPageDetail(tc.ctx, tc.project.id, args.page_id, viewer));
      const items = await wrap(
        listSubmissions(tc.ctx, tc.project.id, args.page_id, viewer, args.limit ?? 200),
      );
      return {
        page_id: detail.id,
        title: detail.title,
        total: detail.submissionCount,
        share_url: detail.shareToken ? shareUrl(tc.ctx, detail.shareToken) : null,
        items: items.map((i) => ({
          at: i.createdAt,
          source: i.source,
          version: i.version,
          data: i.data,
        })),
      };
    },
  }),
];
