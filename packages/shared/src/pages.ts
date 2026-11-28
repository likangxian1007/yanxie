import { z } from 'zod';
import { ActorRef } from './entities';

/**
 * 交互页面（feat/pages）：agent 在课题或线程里发布的一份完整 HTML 页面（报告、图表看板、小工具）。
 *
 * - 同一页面再次发布是新版本，旧版本都保留，可以切换回去看。
 * - 页面在沙箱 iframe 里运行（不带 allow-same-origin），拿不到研协的 Cookie、localStorage 和接口权限。
 * - 回复里以产出 kind=page、ref=页面 id 挂上，消息上显示一张卡片；课题的「产出」页汇总所有页面。
 */

/** 单个版本 HTML 上限（字节） */
export const PAGE_HTML_MAX_BYTES = 512 * 1024;
export const PAGE_TITLE_MAX = 120;
export const PAGE_DESCRIPTION_MAX = 300;

export const PageVersionSummary = z.object({
  version: z.number().int(),
  bytes: z.number().int(),
  note: z.string(),
  createdBy: ActorRef,
  createdAt: z.string(),
});
export type PageVersionSummary = z.infer<typeof PageVersionSummary>;

export const ProjectPage = z.object({
  id: z.string(),
  projectId: z.string(),
  threadId: z.string().nullable(),
  title: z.string(),
  description: z.string(),
  latestVersion: z.number().int(),
  /** 公开分享口令；null = 未分享（只有课题成员能拿到） */
  shareToken: z.string().nullable(),
  createdBy: ActorRef,
  createdAt: z.string(),
  updatedAt: z.string(),
});
export type ProjectPage = z.infer<typeof ProjectPage>;

export type ProjectPageDetail = ProjectPage & {
  versions: PageVersionSummary[];
  /** 页面收到的数据条数（问卷答卷等） */
  submissionCount: number;
};

/** 页面提交数据（window.srh.submit）单条上限（字节，按 JSON 计） */
export const PAGE_SUBMISSION_MAX_BYTES = 16 * 1024;
/** 每个页面最多保存的提交条数 */
export const PAGE_SUBMISSIONS_MAX = 5000;

export interface PageSubmission {
  id: string;
  version: number;
  data: Record<string, unknown>;
  /** public = 分享链接上的访客；member = 课题成员在研协里提交 */
  source: 'public' | 'member';
  submittedBy: string | null;
  createdAt: string;
}

export type PageVersionContent = PageVersionSummary & { pageId: string; html: string };
