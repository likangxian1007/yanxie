import { boolean, index, pgTable, text } from 'drizzle-orm/pg-core';
import type { ProjectTodoStatus } from '@srh/shared';
import { actor, createdAt, id, ts, updatedAt } from './_helpers';
import { threads } from './agents';
import { projects, users } from './core';

/**
 * 项目待办账本：成员被欠下的结果（不是进度清单）。归属：后端（modules/project-todos、
 * agents/tools/todos.ts）。线程删除时连同它的待办一起删除；提出人被删除时只清空 requested_by。
 */
export const projectTodos = pgTable(
  'project_todos',
  {
    id: id(),
    projectId: text('project_id')
      .notNull()
      .references(() => projects.id, { onDelete: 'cascade' }),
    threadId: text('thread_id').references(() => threads.id, { onDelete: 'cascade' }),
    text: text('text').notNull(),
    status: text('status').$type<ProjectTodoStatus>().notNull().default('open'),
    note: text('note'),
    evidence: text('evidence'),
    requestedBy: text('requested_by').references(() => users.id, { onDelete: 'set null' }),
    createdBy: actor('created_by'),
    auto: boolean('auto').notNull().default(false),
    messageId: text('message_id'),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
    doneAt: ts('done_at'),
  },
  (t) => [
    index('project_todos_project_idx').on(t.projectId, t.status),
    index('project_todos_thread_idx').on(t.threadId),
  ],
);
