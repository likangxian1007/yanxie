import { integer, index, jsonb, pgTable, text } from 'drizzle-orm/pg-core';
import type { PublishedArticle, PublishingSubmission } from '@srh/shared';
import { projects } from './core';
import { createdAt, id, ts } from './_helpers';

export const manuscripts = pgTable(
  'publishing_manuscripts',
  {
    id: id(),
    projectId: text('project_id').references(() => projects.id, { onDelete: 'cascade' }),
    state: jsonb('state').$type<PublishingSubmission>().notNull(),
    createdAt: createdAt(),
  },
  (t) => [index('publishing_manuscripts_project').on(t.projectId)],
);
export const pressSequences = pgTable('publishing_sequences', {
  key: text('key').primaryKey(),
  last: integer('last').notNull(),
});
export const pressArticles = pgTable(
  'publishing_articles',
  {
    id: text('id')
      .primaryKey()
      .references(() => manuscripts.id, { onDelete: 'cascade' }),
    venue: text('venue').notNull(),
    article: jsonb('article').$type<PublishedArticle>().notNull(),
    createdAt: createdAt(),
  },
  (t) => [index('publishing_articles_venue').on(t.venue, t.createdAt)],
);
export const pressInvites = pgTable('publishing_invites', {
  digest: text('digest').primaryKey(),
  manuscriptId: text('manuscript_id')
    .notNull()
    .references(() => manuscripts.id, { onDelete: 'cascade' }),
  email: text('email').notNull(),
  expiresAt: ts('expires_at').notNull(),
});
export const pressJobs = pgTable(
  'publishing_jobs',
  {
    id: id(),
    manuscriptId: text('manuscript_id')
      .notNull()
      .references(() => manuscripts.id, { onDelete: 'cascade' }),
    kind: text('kind').$type<'mail' | 'screen' | 'review' | 'decide'>().notNull(),
    payload: jsonb('payload').$type<Record<string, string>>().notNull(),
    dueAt: ts('due_at').notNull(),
    lease: text('lease'),
    leaseUntil: ts('lease_until'),
    attempts: integer('attempts').notNull().default(0),
    status: text('status').notNull().default('pending'),
  },
  (t) => [index('publishing_jobs_due').on(t.status, t.dueAt)],
);
export const pressReadings = pgTable('publishing_readings', {
  id: id(),
  manuscriptId: text('manuscript_id')
    .notNull()
    .references(() => manuscripts.id, { onDelete: 'cascade' }),
  rule: text('rule').notNull(),
  model: text('model').notNull(),
  result: jsonb('result').notNull(),
  createdAt: createdAt(),
});
