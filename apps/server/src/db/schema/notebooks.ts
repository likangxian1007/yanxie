import { index, integer, jsonb, pgTable, text } from 'drizzle-orm/pg-core';
import type { ActorRef } from '@srh/shared';
import { actor, createdAt, id, ts, updatedAt } from './_helpers';
import { projects } from './core';
import { bytea } from './collab';

/**
 * Notebook（Jupyter 式）。归属：后端线程（modules/notebooks）。
 * 内容是 Y.Doc（ydoc_state），由 /collab 持久化；cell_count、language 是冗余摘要，给列表用。
 */
export const notebooks = pgTable(
  'notebooks',
  {
    id: id(),
    projectId: text('project_id')
      .notNull()
      .references(() => projects.id, { onDelete: 'cascade' }),
    title: text('title').notNull().default('未命名 Notebook'),
    language: text('language').notNull().default('python'),
    cellCount: integer('cell_count').notNull().default(0),
    ydocState: bytea('ydoc_state'),
    createdBy: actor('created_by'),
    updatedBy: jsonb('updated_by').$type<ActorRef>(),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
    deletedAt: ts('deleted_at'),
    /** 计算环境（NotebookEnvId，见 deploy/kernel/envs）；决定内核跑在哪个镜像里 */
    env: text('env').notNull().default('general'),
  },
  (t) => [index('notebooks_project_idx').on(t.projectId)],
);

/** 课题级的 Notebook 设置：新建 Notebook 默认用哪个计算环境 */
export const notebookProjectSettings = pgTable('notebook_project_settings', {
  projectId: text('project_id')
    .primaryKey()
    .references(() => projects.id, { onDelete: 'cascade' }),
  defaultEnv: text('default_env').notNull().default('general'),
  updatedBy: jsonb('updated_by').$type<ActorRef>(),
  updatedAt: updatedAt(),
});
