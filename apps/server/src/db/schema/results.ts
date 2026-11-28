import { sql } from 'drizzle-orm';
import { boolean, index, integer, jsonb, pgTable, text, uniqueIndex } from 'drizzle-orm/pg-core';
import type {
  ActorRef,
  ResultAttachment,
  ResultMeta,
  ResultMethod,
  ResultSourceKind,
  ResultVisibility,
} from '@srh/shared';
import { actor, createdAt, id, updatedAt } from './_helpers';
import { projects, users } from './core';

/**
 * 研究成果卡（modules/results，API.md §2.28）。归属：feat/research-results。
 * 文件快照放在 <STORAGE_DIR>/.research-results/<projectId>/<resultId>/<index>，
 * 不在项目文件目录里，普通文件接口写不到；读取时按 attachments 里的 SHA-256 校验。
 */
export const researchResults = pgTable(
  'research_results',
  {
    id: id(),
    projectId: text('project_id')
      .notNull()
      .references(() => projects.id, { onDelete: 'cascade' }),
    title: text('title').notNull(),
    prompt: text('prompt').notNull().default(''),
    caption: text('caption').notNull().default(''),
    meta: jsonb('meta').$type<ResultMeta>().notNull().default({}),
    method: jsonb('method').$type<ResultMethod>().notNull().default({}),
    figure: integer('figure'),
    attachments: jsonb('attachments')
      .$type<ResultAttachment[]>()
      .notNull()
      .default(sql`'[]'::jsonb`),
    sourceKind: text('source_kind').$type<ResultSourceKind>().notNull(),
    sourceId: text('source_id'),
    sourceTitle: text('source_title'),
    checked: jsonb('checked').$type<{ by: ActorRef; at: string }>(),
    visibility: text('visibility').$type<ResultVisibility>().notNull().default('project'),
    publicSlug: text('public_slug'),
    featured: boolean('featured').notNull().default(false),
    contentHash: text('content_hash').notNull(),
    version: integer('version').notNull().default(1),
    createdBy: actor('created_by'),
    /** 发布人（成员本人，或 agent 所代表的请求人）；用于删除权限 */
    ownerUserId: text('owner_user_id').references(() => users.id, { onDelete: 'set null' }),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    index('research_results_project_idx').on(t.projectId, t.id),
    uniqueIndex('research_results_slug_uq').on(t.publicSlug),
    index('research_results_public_idx').on(t.visibility, t.featured),
  ],
);
