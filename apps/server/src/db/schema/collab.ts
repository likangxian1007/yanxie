import { customType, index, integer, jsonb, pgTable, text } from 'drizzle-orm/pg-core';
import type { DocumentKind, ReportStats, ResourceSpace, ReportStatus } from '@srh/shared';
import { actor, createdAt, id, textArray, ts, updatedAt } from './_helpers';
import { projects, users } from './core';

/** Yjs 二进制状态 */
export const bytea = customType<{ data: Uint8Array; driverData: Uint8Array }>({
  dataType: () => 'bytea',
});

export const documents = pgTable(
  'documents',
  {
    id: id(),
    projectId: text('project_id')
      .notNull()
      .references(() => projects.id, { onDelete: 'cascade' }),
    parentId: text('parent_id'),
    kind: text('kind').$type<DocumentKind>().notNull().default('doc'),
    title: text('title').notNull().default('未命名文档'),
    icon: text('icon'),
    /** Y.encodeStateAsUpdate 的结果，由 /collab 持久化 */
    ydocState: bytea('ydoc_state'),
    /** 纯文本快照（搜索、agent 读取） */
    contentText: text('content_text').notNull().default(''),
    createdBy: actor('created_by'),
    updatedBy: jsonb('updated_by'),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
    archivedAt: ts('archived_at'),
    /** team：项目共享区（旧数据都是 team）；personal：owner_user_id 的个人空间（见 sharing.ts） */
    space: text('space').$type<ResourceSpace>().notNull().default('team'),
    /** 个人空间的所有者；用户被删除时连同其个人文档一起删除 */
    ownerUserId: text('owner_user_id').references(() => users.id, { onDelete: 'cascade' }),
  },
  (t) => [
    index('documents_project_idx').on(t.projectId, t.parentId),
    index('documents_space_idx').on(t.projectId, t.space, t.ownerUserId),
  ],
);

export const documentVersions = pgTable('document_versions', {
  id: id(),
  documentId: text('document_id')
    .notNull()
    .references(() => documents.id, { onDelete: 'cascade' }),
  label: text('label').notNull(),
  ydocState: bytea('ydoc_state').notNull(),
  createdBy: actor('created_by'),
  createdAt: createdAt(),
});

/**
 * 富文本文档的行内评论（飞书式批注）。parentId 为空的是一条评论串的首条，锚点、引用原文与
 * 解决状态都记在首条上；回复的 parentId 指向首条。锚点是两端的 Y.RelativePosition（JSON），
 * 不写进文档内容，并发编辑后各端按 Yjs 结构重新算出位置。
 */
export const documentComments = pgTable(
  'document_comments',
  {
    id: id(),
    documentId: text('document_id')
      .notNull()
      .references(() => documents.id, { onDelete: 'cascade' }),
    projectId: text('project_id')
      .notNull()
      .references(() => projects.id, { onDelete: 'cascade' }),
    parentId: text('parent_id'),
    author: actor('author'),
    body: text('body').notNull(),
    mentions: textArray('mentions'),
    anchor: jsonb('anchor').$type<{
      start: Record<string, unknown>;
      end: Record<string, unknown>;
    }>(),
    quote: text('quote').notNull().default(''),
    resolvedAt: ts('resolved_at'),
    resolvedBy: jsonb('resolved_by'),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [index('document_comments_doc_idx').on(t.documentId, t.createdAt)],
);

export const reports = pgTable(
  'reports',
  {
    id: id(),
    projectId: text('project_id')
      .notNull()
      .references(() => projects.id, { onDelete: 'cascade' }),
    title: text('title').notNull(),
    periodStart: ts('period_start').notNull(),
    periodEnd: ts('period_end').notNull(),
    status: text('status').$type<ReportStatus>().notNull().default('draft'),
    content: text('content').notNull().default(''),
    documentId: text('document_id'),
    stats: jsonb('stats').$type<ReportStats>(),
    error: text('error'),
    /** 乐观并发：PATCH 带 baseVersion 时比对 */
    version: integer('version').notNull().default(1),
    createdBy: actor('created_by'),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [index('reports_project_idx').on(t.projectId, t.createdAt)],
);
