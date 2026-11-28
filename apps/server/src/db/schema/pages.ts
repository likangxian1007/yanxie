import { index, integer, jsonb, pgTable, text, uniqueIndex } from 'drizzle-orm/pg-core';
import { actor, createdAt, id, updatedAt } from './_helpers';
import { projects } from './core';

/**
 * 交互页面（feat/pages）：agent 发布的 HTML 页面，每次发布一个版本，旧版本保留。
 * 页面内容存库（单版本上限 512KB），由前端放进沙箱 iframe（srcdoc，无 allow-same-origin）运行。
 */
export const projectPages = pgTable(
  'project_pages',
  {
    id: id(),
    projectId: text('project_id')
      .notNull()
      .references(() => projects.id, { onDelete: 'cascade' }),
    /** 首次发布所在的线程；null = 协作台时间线 */
    threadId: text('thread_id'),
    title: text('title').notNull(),
    description: text('description').notNull().default(''),
    latestVersion: integer('latest_version').notNull().default(1),
    /** 公开分享链接的口令；null = 未分享。重置即换一个新口令，旧链接立刻失效 */
    shareToken: text('share_token'),
    createdBy: actor('created_by'),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    index('project_pages_project_idx').on(t.projectId, t.updatedAt),
    uniqueIndex('project_pages_share_token_uq').on(t.shareToken),
  ],
);

export const projectPageVersions = pgTable(
  'project_page_versions',
  {
    id: id(),
    pageId: text('page_id')
      .notNull()
      .references(() => projectPages.id, { onDelete: 'cascade' }),
    version: integer('version').notNull(),
    html: text('html').notNull(),
    bytes: integer('bytes').notNull(),
    note: text('note').notNull().default(''),
    createdBy: actor('created_by'),
    createdAt: createdAt(),
  },
  (t) => [uniqueIndex('project_page_versions_uq').on(t.pageId, t.version)],
);

/**
 * 页面收到的数据（问卷答卷等）：页面里调 window.srh.submit(data) 提交。
 * 来源 public = 分享链接上的匿名访客；member = 课题成员在研协面板里提交。
 */
export const projectPageSubmissions = pgTable(
  'project_page_submissions',
  {
    id: id(),
    pageId: text('page_id')
      .notNull()
      .references(() => projectPages.id, { onDelete: 'cascade' }),
    projectId: text('project_id')
      .notNull()
      .references(() => projects.id, { onDelete: 'cascade' }),
    version: integer('version').notNull(),
    data: jsonb('data').$type<Record<string, unknown>>().notNull(),
    source: text('source').notNull(),
    submittedBy: text('submitted_by'),
    createdAt: createdAt(),
  },
  (t) => [index('project_page_submissions_page_idx').on(t.pageId, t.createdAt)],
);
