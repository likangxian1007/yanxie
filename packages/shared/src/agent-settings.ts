import { z } from 'zod';
import { GoalStatus } from './enums';
import { tr } from './i18n';

/**
 * 持续目标、项目默认模型与协调者禁言（对齐 DSH Projects）。
 * 单独成文件：entities.ts 的 Project / AgentSession 只引用这里的类型，避免与 harness.ts 循环依赖。
 */

export const GOAL_STATUS_LABEL: Record<GoalStatus, string> = {
  active: tr('推进中'),
  paused: tr('已暂停'),
  blocked: tr('受阻'),
};

/** 与 harness.ts ReasoningEffort 取值一致（这里不能 import 它：会形成循环依赖） */
const Effort = z.enum(['off', 'low', 'medium', 'high', 'max']);

/**
 * projects.settings：项目级 agent 设置。
 * - coordinatorModel / coordinatorEffort：协调者默认模型与强度
 * - threadModel / threadEffort：项目线程（新建与未单独选过模型的）默认模型与强度
 * null / 缺省 = 跟随部署默认。个人会话不受影响。
 */
const AgentDefaults = z.object({
  coordinatorModel: z.string().max(200).nullable().optional(),
  coordinatorEffort: Effort.nullable().optional(),
  threadModel: z.string().max(200).nullable().optional(),
  threadEffort: Effort.nullable().optional(),
});

/** 常驻规则的上限（与 DSH 一致） */
export const BOUNDARY_LIMITS = { rules: 50, ruleChars: 500, block: 10, blockChars: 200 } as const;

/**
 * 常驻规则（对标 DSH 的 Boundaries）：成员定下的禁令，整个课题或某个线程。
 * 不在对话里，压缩后也一直在 agent 的上下文里；block 里的词出现在工具调用参数中会被直接拒绝。
 * agent 只能引用成员的消息记下规则，只有成员能删。
 */
export const Boundary = z.object({
  id: z.string(),
  text: z.string(),
  block: z.array(z.string()),
  /** null = 整个课题 */
  threadId: z.string().nullable(),
  /** 谁记下的：成员自己加的，还是 agent 按成员的话记的 */
  via: z.enum(['member', 'agent']),
  /** 成员（agent 记的是被引用消息的作者） */
  userId: z.string().nullable(),
  /** agent 记下时引用的成员消息 */
  messageId: z.string().nullable(),
  at: z.string(),
});
export type Boundary = z.infer<typeof Boundary>;

/** POST P/boundaries：成员在界面上加一条规则 */
export const BoundaryCreateInput = z.object({
  text: z.string().trim().min(1).max(BOUNDARY_LIMITS.ruleChars),
  block: z
    .array(z.string().trim().min(1).max(BOUNDARY_LIMITS.blockChars))
    .max(BOUNDARY_LIMITS.block)
    .default([]),
  threadId: z.string().nullable().default(null),
});
export type BoundaryCreateInput = z.infer<typeof BoundaryCreateInput>;

export const ProjectAgentSettings = AgentDefaults.extend({
  /** 常驻规则；只能经 P/boundaries 和 record_boundary 改，PATCH agent-settings 不收 */
  boundaries: z.array(Boundary).optional(),
});
export type ProjectAgentSettings = z.infer<typeof ProjectAgentSettings>;

/** PATCH P/agent-settings 的请求体：只改传入的键，null 清除（不含常驻规则） */
export const ProjectAgentSettingsInput = AgentDefaults;

/**
 * PATCH P/agents/:sessionId/goal：
 * - text：设定 / 改写目标（状态回到 active）
 * - status：active（继续）/ paused（暂停）/ blocked（标为受阻，配 note）
 * - clear：清除目标
 */
export const GoalUpdateInput = z
  .object({
    text: z.string().trim().min(1).max(4000).optional(),
    status: GoalStatus.optional(),
    note: z.string().trim().max(2000).nullable().optional(),
    clear: z.literal(true).optional(),
  })
  .refine((v) => v.clear || v.text !== undefined || v.status !== undefined, {
    message: tr('至少要改目标文字、状态或清除目标'),
  });
export type GoalUpdateInput = z.infer<typeof GoalUpdateInput>;

/** PATCH P/threads/:threadId/coordinator-mute */
export const CoordinatorMuteInput = z.object({ muted: z.boolean() });
export type CoordinatorMuteInput = z.infer<typeof CoordinatorMuteInput>;

/** POST P/threads/:threadId/fork：分支出新线程（带着原线程到现在的对话） */
export const ThreadForkInput = z.object({
  title: z.string().trim().max(80).nullable().optional(),
  /** 要新线程做什么；写了就作为成员在新线程里的第一条消息，唤醒它 */
  note: z.string().trim().max(8000).nullable().optional(),
});
export type ThreadForkInput = z.infer<typeof ThreadForkInput>;
