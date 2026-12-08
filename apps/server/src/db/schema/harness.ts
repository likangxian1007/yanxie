/**
 * Agent harness 表：模型 provider、MCP 服务器、Skill、自定义斜杠指令、科研 profile。
 * 归属：harness 线程（apps/server/src/modules/harness 与 apps/server/src/agents/{harness,mcp,llm}）。
 * 作用域见 packages/shared/src/harness.ts：project = 项目共享；personal = 只对 owner_user_id 本人生效。
 */
import { boolean, index, integer, jsonb, pgTable, text, uniqueIndex } from 'drizzle-orm/pg-core';
import type {
  ActorRef,
  AgentRole,
  McpTransport,
  ReasoningEffort,
  SkillAttachment,
  SkillMeta,
  SkillOrigin,
  ThinkingFormat,
  WritableScope,
} from '@srh/shared';
import { actor, createdAt, id, jsonObject, textArray, updatedAt } from './_helpers';
import { projects, users } from './core';

export interface ProviderModelRow {
  model: string;
  name: string;
  description: string | null;
  efforts: ReasoningEffort[];
  defaultEffort: ReasoningEffort;
  /** 选择器分组（内置模型才有）：cn 国内 / intl 国外 */
  group?: 'cn' | 'intl';
}

export const llmProviders = pgTable(
  'llm_providers',
  {
    id: id(),
    projectId: text('project_id')
      .notNull()
      .references(() => projects.id, { onDelete: 'cascade' }),
    name: text('name').notNull(),
    baseUrl: text('base_url').notNull(),
    /** 存带版本与密钥编号的密文，空串表示未配置。接口只回显是否已设置。 */
    apiKey: text('api_key').notNull().default(''),
    thinkingFormat: text('thinking_format').$type<ThinkingFormat>().notNull().default('openai'),
    models: jsonb('models').$type<ProviderModelRow[]>().notNull(),
    enabled: boolean('enabled').notNull().default(true),
    createdBy: actor('created_by'),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [index('llm_providers_project_idx').on(t.projectId)],
);

export const mcpServers = pgTable(
  'mcp_servers',
  {
    id: id(),
    projectId: text('project_id')
      .notNull()
      .references(() => projects.id, { onDelete: 'cascade' }),
    scope: text('scope').$type<WritableScope>().notNull(),
    ownerUserId: text('owner_user_id').references(() => users.id, { onDelete: 'cascade' }),
    name: text('name').notNull(),
    description: text('description').notNull().default(''),
    transport: text('transport').$type<McpTransport>().notNull(),
    command: text('command').notNull().default(''),
    args: textArray('args'),
    env: jsonObject<Record<string, string>>('env'), // 保留键名，每个值独立加密
    url: text('url').notNull().default(''),
    headers: jsonObject<Record<string, string>>('headers'), // 保留键名，每个值独立加密
    enabled: boolean('enabled').notNull().default(true),
    disabledTools: textArray('disabled_tools'),
    roles: textArray('roles').$type<AgentRole[]>(),
    createdBy: actor('created_by'),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [index('mcp_servers_project_idx').on(t.projectId)],
);

export const skills = pgTable(
  'skills',
  {
    id: id(),
    projectId: text('project_id')
      .notNull()
      .references(() => projects.id, { onDelete: 'cascade' }),
    scope: text('scope').$type<WritableScope>().notNull(),
    ownerUserId: text('owner_user_id').references(() => users.id, { onDelete: 'cascade' }),
    slug: text('slug').notNull(),
    name: text('name').notNull(),
    description: text('description').notNull(),
    body: text('body').notNull().default(''),
    attachments: jsonb('attachments').$type<SkillAttachment[]>().notNull().default([]),
    enabled: boolean('enabled').notNull().default(true),
    userInvocable: boolean('user_invocable').notNull().default(true),
    modelInvocable: boolean('model_invocable').notNull().default(true),
    /** 组内方法的版本号：名字、描述、正文、附件或展示信息改动一次 +1 */
    version: integer('version').notNull().default(1),
    /** 展示元数据（一句话用途、分类、学科、阶段、案例） */
    meta: jsonb('meta').$type<Partial<SkillMeta>>().notNull().default({}),
    /** 从哪个 skill 复制来的 */
    origin: jsonb('origin').$type<SkillOrigin>(),
    updatedBy: jsonb('updated_by').$type<ActorRef>(),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [index('skills_project_idx').on(t.projectId)],
);

/**
 * skill 在课题里的调用记录：成员 /点名（ref = 消息 id）、agent load_skill（ref = turn id）各记一条，
 * 同一条消息 / 同一轮重复展开只算一次。按 slug 计数（组内方法覆盖内置时合在一起数）。
 */
export const skillUsages = pgTable(
  'skill_usages',
  {
    id: id(),
    projectId: text('project_id')
      .notNull()
      .references(() => projects.id, { onDelete: 'cascade' }),
    slug: text('slug').notNull(),
    /** member：成员点名；agent：agent 自己加载 */
    source: text('source').$type<'member' | 'agent'>().notNull(),
    ref: text('ref').notNull(),
    /** 当时生效的那一版（builtin:<slug> 或组内方法 id）与版本号 */
    skillId: text('skill_id').notNull(),
    version: integer('version').notNull().default(1),
    createdAt: createdAt(),
  },
  (t) => [
    uniqueIndex('skill_usages_ref_uq').on(t.projectId, t.slug, t.ref),
    index('skill_usages_project_idx').on(t.projectId, t.slug),
  ],
);

export const slashCommands = pgTable(
  'slash_commands',
  {
    id: id(),
    projectId: text('project_id')
      .notNull()
      .references(() => projects.id, { onDelete: 'cascade' }),
    scope: text('scope').$type<WritableScope>().notNull(),
    ownerUserId: text('owner_user_id').references(() => users.id, { onDelete: 'cascade' }),
    name: text('name').notNull(),
    description: text('description').notNull(),
    argumentHint: text('argument_hint').notNull().default(''),
    template: text('template').notNull(),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [index('slash_commands_project_idx').on(t.projectId)],
);

export const agentProfiles = pgTable(
  'agent_profiles',
  {
    id: id(),
    projectId: text('project_id')
      .notNull()
      .references(() => projects.id, { onDelete: 'cascade' }),
    scope: text('scope').$type<WritableScope>().notNull(),
    ownerUserId: text('owner_user_id').references(() => users.id, { onDelete: 'cascade' }),
    slug: text('slug').notNull(),
    name: text('name').notNull(),
    description: text('description').notNull().default(''),
    icon: text('icon').notNull().default('Sparkles'),
    prompt: text('prompt').notNull().default(''),
    skills: textArray('skills'),
    starters: textArray('starters'),
    effort: text('effort').$type<ReasoningEffort>(),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [index('agent_profiles_project_idx').on(t.projectId)],
);
