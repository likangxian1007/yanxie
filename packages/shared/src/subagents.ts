import { z } from 'zod';

/**
 * 子 agent（对标 DSH 的 subagent）：线程 / 个人会话 / 协调者里的主 agent 把一件
 * 独立、聚焦的小任务（查一组文献、读几篇论文、核一组数字）交给一个后台子 agent。
 * 子 agent 用自己的上下文跑完，只把结论交回主 agent；中间步骤不占主 agent 的上下文。
 *
 * - 只有主 agent 能派（spawn_subagent），子 agent 不能再派子 agent（一层）；
 * - 子 agent 不能对外发言（没有 reply / post_message 等），也不能认领、改待办、改记忆；
 * - 完成（或出错、被停下）时给主 agent 发一条唤醒，结论随唤醒交回；
 * - 界面：主 agent 的工作卡片下方「N 个子 agent 在后台工作」，展开看每个子 agent 当前在做什么，
 *   「关系图」里看主 agent 与各子 agent 的派发关系、状态和每一步。
 */
export const SubagentStatus = z.enum(['running', 'done', 'failed', 'stopped']);
export type SubagentStatus = z.infer<typeof SubagentStatus>;

/** 子 agent 的一步（精简过，给人看的进度） */
export const SubagentLogEntry = z.object({
  at: z.string(),
  /** tool：调用工具；text：写下的文字；note：系统说明（出错、步数用尽等） */
  kind: z.enum(['tool', 'text', 'note']),
  /** 工具名（kind=tool） */
  name: z.string().nullable(),
  /** 一行摘要：工具参数要点 / 文字开头 */
  summary: z.string(),
  /** 工具是否成功；还在跑或不是工具为 null */
  ok: z.boolean().nullable(),
});
export type SubagentLogEntry = z.infer<typeof SubagentLogEntry>;

export const Subagent = z.object({
  id: z.string(),
  projectId: z.string(),
  /** 派它的主 agent 会话 */
  sessionId: z.string(),
  threadId: z.string().nullable(),
  /** 主 agent 在哪一轮派的它（同一轮派的子 agent 在关系图里同属一批） */
  turnId: z.string(),
  /** 短名字（如 lit-scan-1） */
  name: z.string(),
  /** 一句话说明这个子 agent 在做什么 */
  description: z.string(),
  /** 主 agent 交给它的完整任务 */
  prompt: z.string(),
  status: SubagentStatus,
  /** 交回给主 agent 的结论（完成后才有） */
  result: z.string().nullable(),
  /** 出错或被停下的原因 */
  error: z.string().nullable(),
  toolCalls: z.number().int(),
  rounds: z.number().int(),
  /** 正在做的事（一行），结束后为 null */
  current: z.string().nullable(),
  /** 最近的步骤（最多 60 条） */
  log: z.array(SubagentLogEntry),
  tokenUsage: z.object({ input: z.number(), output: z.number(), cached: z.number() }),
  model: z.string().nullable(),
  createdAt: z.string(),
  updatedAt: z.string(),
  finishedAt: z.string().nullable(),
});
export type Subagent = z.infer<typeof Subagent>;

/** 同一会话同时在跑的子 agent 上限；全平台另有总上限（服务端配置） */
export const SUBAGENT_MAX_RUNNING_PER_SESSION = 4;
/** 子 agent 自己的工具循环最多这么多步 */
export const SUBAGENT_MAX_ROUNDS = 16;
/** 日志最多保留的条数 */
export const SUBAGENT_LOG_LIMIT = 60;
