import { z } from 'zod';

/**
 * 按量计费与充值（API.md §2.24）。归属：modules/billing。
 *
 * 单位：积分（整数），1 积分 = 0.001 美元零售价。
 */

export const CreditKind = z.enum(['signup', 'usage', 'topup', 'refund', 'adjust', 'transfer']);
export type CreditKind = z.infer<typeof CreditKind>;

/** personal = 个人积分；team = 项目团队积分 */
export const CreditWallet = z.enum(['personal', 'team']);
export type CreditWallet = z.infer<typeof CreditWallet>;

export interface CreditLedgerEntry {
  id: string;
  delta: number;
  kind: CreditKind;
  model: string | null;
  inputTokens: number | null;
  outputTokens: number | null;
  projectId: string | null;
  note: string | null;
  createdAt: string;
  /** 变动的钱包（旧数据都是 personal） */
  wallet?: CreditWallet;
}

export interface TopupPack {
  sku: string;
  /** 十进制美元字符串，如 "5.00" */
  price: string;
  currency: string;
  credits: number;
}

export interface ModelPrice {
  /** `<providerId>/<model>` */
  modelId: string;
  name: string;
  /** 每 100 万 token 的积分（含倍率） */
  inputPerMillion: number;
  outputPerMillion: number;
}

/** GET /billing/me */
export interface BillingOverview {
  enabled: boolean;
  /** 管理员免扣费 */
  exempt: boolean;
  balance: number;
  /** 是否可以充值（服务器配了 KyrenPay） */
  topupEnabled: boolean;
  packs: TopupPack[];
  prices: ModelPrice[];
  recent: CreditLedgerEntry[];
  /** 我所在项目的团队积分（只列有余额、有上限或我能管理的项目） */
  teams?: TeamWalletSummary[];
}

/** 一个项目的团队积分（从「我」的角度） */
export interface TeamWalletSummary {
  projectId: string;
  projectName: string;
  /** 我是项目 owner / admin，可以转入、充值、设上限 */
  canManage: boolean;
  balance: number;
  /** 我本月用掉的团队积分 */
  monthUsed: number;
  /** 我每月可用的团队积分上限；null = 不限 */
  monthlyCap: number | null;
}

/** 成员本月用量（GET /billing/projects/:id，仅 owner / admin 可见） */
export interface TeamMemberUsage {
  userId: string;
  name: string;
  role: string;
  monthUsed: number;
  monthlyCap: number | null;
}

/** GET /billing/projects/:id —— 聊天框的余额提示也用它 */
export interface ProjectBillingView extends TeamWalletSummary {
  enabled: boolean;
  /** 管理员免扣费 */
  exempt: boolean;
  personalBalance: number;
  /** 在这个项目里下一次调用平台模型会扣哪个钱包 */
  source: CreditWallet;
  /** 仅 canManage 时返回 */
  members: TeamMemberUsage[] | null;
}

/** POST /billing/projects/:id/transfer：个人积分转入团队 */
export const CreditTransferInput = z.object({
  credits: z.number().int().min(1).max(10_000_000),
});
export type CreditTransferInput = z.infer<typeof CreditTransferInput>;

/** PUT /billing/projects/:id/members/:userId/cap；null = 不限 */
export const MemberCapInput = z.object({
  monthlyCap: z.number().int().min(0).max(100_000_000).nullable(),
});
export type MemberCapInput = z.infer<typeof MemberCapInput>;

/** GET /billing/projects/:id/turns?ids=… 每轮 agent 的积分消耗 */
export interface TurnCredits {
  turnId: string;
  credits: number;
  inputTokens: number;
  outputTokens: number;
}

export const TopupInput = z.object({
  sku: z.string().min(1).max(40),
  /** 充到哪；默认 personal。team 需要 projectId，且是项目 owner / admin */
  wallet: CreditWallet.optional(),
  projectId: z.string().min(1).max(64).optional(),
});
export type TopupInput = z.infer<typeof TopupInput>;

export interface TopupCheckout {
  ref: string;
  url: string;
}

export const PayOrderStatus = z.enum(['created', 'paid', 'refunded', 'failed']);
export type PayOrderStatus = z.infer<typeof PayOrderStatus>;

export interface PayOrderView {
  ref: string;
  sku: string;
  credits: number;
  status: PayOrderStatus;
  createdAt: string;
  paidAt: string | null;
  wallet?: CreditWallet;
  projectId?: string | null;
}

export const CreditAdjustInput = z.object({
  userId: z.string().min(1),
  delta: z.number().int().min(-10_000_000).max(10_000_000),
  note: z.string().max(200).optional(),
});
export type CreditAdjustInput = z.infer<typeof CreditAdjustInput>;

// ---------------------------------------------------------------------------
// 课题用量（GET /projects/:projectId/usage，API.md §2.24.2）
// ---------------------------------------------------------------------------

/** 统计范围：最近 7 天 / 30 天 / 全部 */
export const UsageRange = z.enum(['7d', '30d', 'all']);
export type UsageRange = z.infer<typeof UsageRange>;

export const ProjectUsageQuery = z.object({
  range: UsageRange.default('30d'),
  /** 浏览器所在时区相对 UTC 的分钟数（东八区 480），按天走势用；默认 0 */
  tz: z.coerce.number().int().min(-840).max(840).default(0),
});
export type ProjectUsageQuery = z.infer<typeof ProjectUsageQuery>;

/** 一组用量的 token 与积分（tokens = input + output；cached 包含在 input 里） */
export interface UsageAmounts {
  input: number;
  output: number;
  /** input 里命中上游缓存的部分 */
  cached: number;
  tokens: number;
  /** cached / 已知缓存情况的 input；没有可算的数据时为 null */
  hitRate: number | null;
  /** 消耗的积分（计费关闭、管理员免扣时为 0） */
  credits: number;
  /** 记账的模型调用次数 */
  requests: number;
}

/**
 * 线程表的一行。
 * - coordinator：协调者（每个课题一行）
 * - thread：项目线程（可点进线程）
 * - personal：「我的个人会话」合并为一行，只出现在本人视图，不含标题与内容
 * - other：不属于任何会话的调用（文献库、文档 AI、研究空间、汇报、看图……），按 note 分行
 */
export type UsageRowKind = 'coordinator' | 'thread' | 'personal' | 'other';

export interface UsageThreadRow extends UsageAmounts {
  key: string;
  kind: UsageRowKind;
  threadId: string | null;
  /** thread 为线程标题；其余为 null（由前端显示固定文案） */
  title: string | null;
  /** other 行的来源（library / docs-ai / research / report / vision / translation …） */
  note: string | null;
  /** 用得最多的模型（`<provider>/<model>`），没有记账时为会话当前模型 */
  model: string | null;
  lastActiveAt: string | null;
  /** 合并的会话数（personal 行） */
  sessions: number;
  /** 占总 tokens 的比例 0–1 */
  share: number;
}

export interface UsageModelRow extends UsageAmounts {
  model: string;
  share: number;
}

export interface UsageMemberRow extends UsageAmounts {
  /** null = 「其他成员」合并行（不可管理者看不到他人明细） */
  userId: string | null;
  name: string | null;
  avatarColor: number;
  avatarUrl: string | null;
  isMe: boolean;
  /** 合并行包含的成员数 */
  members: number;
  /** 其中团队积分 / 个人积分各多少 */
  creditsTeam: number;
  creditsPersonal: number;
  /** 占比 0–1：有积分时按积分，否则按 tokens */
  share: number;
}

export interface UsageDay {
  /** 本地日期 YYYY-MM-DD（按请求的 tz） */
  date: string;
  tokens: number;
  credits: number;
}

export interface ProjectUsage {
  projectId: string;
  range: UsageRange;
  /** 统计起点（all 为 null） */
  since: string | null;
  generatedAt: string;
  billingEnabled: boolean;
  /** 能看到每位成员的明细（owner / advisor）；否则只有自己 + 其他成员合并行 */
  membersDetailed: boolean;
  totals: UsageAmounts & {
    /** 有用量的项目线程数 */
    threads: number;
    /** 协调者占总 tokens 的比例；没有用量时 null */
    coordinatorShare: number | null;
    creditsTeam: number;
    creditsPersonal: number;
  };
  models: UsageModelRow[];
  threads: UsageThreadRow[];
  members: UsageMemberRow[];
  days: UsageDay[];
}
