import { pgTable, primaryKey, text } from 'drizzle-orm/pg-core';
import { projects } from './core';

/** Write-ahead reservations for external method questions. No source material or model prompts. */
export const advisorDisclosures = pgTable(
  'advisor_disclosures',
  {
    projectId: text('project_id')
      .notNull()
      .references(() => projects.id, { onDelete: 'cascade' }),
    provider: text('provider').notNull(),
    concept: text('concept').notNull(),
    advice: text('advice'),
  },
  (t) => [primaryKey({ columns: [t.projectId, t.provider, t.concept] })],
);
