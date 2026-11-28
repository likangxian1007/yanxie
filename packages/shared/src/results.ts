import { z } from 'zod';
import { ActorRef } from './entities';
import { tr } from './i18n';

/**
 * 研究成果（feat/research-results，API.md §2.29）：课题组把自己课题里真实跑出来的结果
 * 发布成一张成果卡——原始指令、主图、论文式图注、运行信息、方法依据和附件。
 *
 * - 发布时把主图和附件的字节固定成快照并记下 SHA-256，之后原文件再改，已发布的卡片不变。
 * - 没有自动审核：成员看过后手动标「已核对」，改动内容后标记自动清掉。
 * - 默认只在课题内可见；有管理权限的成员可以打开公开链接（/app/r/<slug>，免登录只读）。
 * - 公开的成果由平台管理员标「上精选」后出现在官网的「真实成果」板块。
 *
 * 卡片版式（窗口框 + 文件名 + 「图 1｜」图注 + 一行运行信息）参考 tsingyuai/scientify（MIT）。
 */

export const RESULT_TITLE_MAX = 80;
export const RESULT_PROMPT_MAX = 1000;
export const RESULT_CAPTION_MAX = 1000;
export const RESULT_META_MAX = 200;
export const RESULT_METHOD_TEXT_MAX = 2000;
export const RESULT_ATTACHMENTS_MAX = 10;
/** 单个快照文件上限（与项目文件一致） */
export const RESULT_FILE_MAX_BYTES = 20 * 1024 * 1024;
/** 一张成果卡所有快照合计上限 */
export const RESULT_TOTAL_MAX_BYTES = 60 * 1024 * 1024;

export const RESULT_SOURCE_KINDS = ['thread', 'timeline', 'research', 'file', 'manual'] as const;
export const ResultSourceKind = z.enum(RESULT_SOURCE_KINDS);
export type ResultSourceKind = z.infer<typeof ResultSourceKind>;

export const RESULT_VISIBILITIES = ['project', 'public'] as const;
export const ResultVisibility = z.enum(RESULT_VISIBILITIES);
export type ResultVisibility = z.infer<typeof ResultVisibility>;

/** 方法依据的六项，顺序即展示顺序 */
export const RESULT_METHOD_KEYS = [
  'baseModel',
  'methodSource',
  'paramSource',
  'rationale',
  'values',
  'convergence',
] as const;
export type ResultMethodKey = (typeof RESULT_METHOD_KEYS)[number];

/** 方法依据各项的显示名（调用时翻译，界面语言切换后也对） */
export function resultMethodLabel(key: ResultMethodKey): string {
  switch (key) {
    case 'baseModel':
      return tr('基础模型');
    case 'methodSource':
      return tr('方法来源');
    case 'paramSource':
      return tr('参数来源');
    case 'rationale':
      return tr('选择理由');
    case 'values':
      return tr('全部取值');
    case 'convergence':
      return tr('收敛结果');
  }
}

/** 运行信息：一行等宽字展示，全部可空 */
export const ResultMeta = z.object({
  software: z.string().trim().max(RESULT_META_MAX).optional(),
  scale: z.string().trim().max(RESULT_META_MAX).optional(),
  duration: z.string().trim().max(RESULT_META_MAX).optional(),
  keyNumbers: z.string().trim().max(RESULT_META_MAX).optional(),
});
export type ResultMeta = z.infer<typeof ResultMeta>;

/** 发布后固定下来的一份文件 */
export const ResultAttachment = z.object({
  /** 在本卡片里的序号，下载地址 …/files/<index> */
  index: z.number().int().nonnegative(),
  name: z.string(),
  label: z.string(),
  mime: z.string(),
  size: z.number().int().nonnegative(),
  sha256: z.string(),
  /** figure = 主图；method = 方法依据引用的文件；file = 普通附件 */
  role: z.enum(['figure', 'method', 'file']),
  /** 从哪里固定的：项目文件路径或研究空间产物 id（只作溯源展示） */
  origin: z.string(),
});
export type ResultAttachment = z.infer<typeof ResultAttachment>;

export const ResultMethodEntry = z.object({
  text: z.string(),
  /** 引用的快照文件序号（attachments 里 role = method 的那一项） */
  attachment: z.number().int().nonnegative().nullable(),
});
export type ResultMethodEntry = z.infer<typeof ResultMethodEntry>;

export const ResultMethod = z.object(
  Object.fromEntries(RESULT_METHOD_KEYS.map((k) => [k, ResultMethodEntry.optional()])) as Record<
    ResultMethodKey,
    z.ZodOptional<typeof ResultMethodEntry>
  >,
);
export type ResultMethod = z.infer<typeof ResultMethod>;

export const ResearchResult = z.object({
  id: z.string(),
  projectId: z.string(),
  title: z.string(),
  /** 成员下达的原始指令（原话） */
  prompt: z.string(),
  /** 论文式图注正文，展示时前面加「图 1｜」 */
  caption: z.string(),
  meta: ResultMeta,
  method: ResultMethod,
  /** 主图在 attachments 里的序号；没有主图为 null */
  figure: z.number().int().nonnegative().nullable(),
  attachments: z.array(ResultAttachment),
  source: z.object({
    kind: ResultSourceKind,
    id: z.string().nullable(),
    title: z.string().nullable(),
  }),
  /** 成员手动标的「已核对」；改动内容后清空 */
  checked: z.object({ by: ActorRef, at: z.string() }).nullable(),
  visibility: ResultVisibility,
  /** 公开链接的短码（/app/r/<slug>）；从未公开过为 null */
  publicSlug: z.string().nullable(),
  /** 平台管理员标的「上精选」（只对公开的成果生效） */
  featured: z.boolean(),
  /** 卡片内容（文字 + 各快照 SHA-256）的指纹 */
  contentHash: z.string(),
  version: z.number().int().positive(),
  createdBy: ActorRef,
  /** 发布人（成员本人，或 agent 代发时的请求人）；发布人能删除自己的成果 */
  ownerUserId: z.string().nullable(),
  createdAt: z.string(),
  updatedAt: z.string(),
});
export type ResearchResult = z.infer<typeof ResearchResult>;

/** 要固定的一个文件：项目共享文件（id 或路径）或研究空间产物版本（rart_…） */
export const ResultFileRef = z
  .object({
    fileId: z.string().min(1).optional(),
    path: z.string().min(1).max(300).optional(),
    artifactId: z.string().min(1).optional(),
    label: z.string().trim().max(80).optional(),
  })
  .refine(
    (v) => [v.fileId, v.path, v.artifactId].filter(Boolean).length === 1,
    tr('文件要用 fileId、path、artifactId 其中一种指定'),
  );
export type ResultFileRef = z.infer<typeof ResultFileRef>;

const MethodEntryInput = z.object({
  text: z.string().trim().max(RESULT_METHOD_TEXT_MAX),
  file: ResultFileRef.optional(),
});

export const ResultMethodInput = z.object(
  Object.fromEntries(RESULT_METHOD_KEYS.map((k) => [k, MethodEntryInput.optional()])) as Record<
    ResultMethodKey,
    z.ZodOptional<typeof MethodEntryInput>
  >,
);
export type ResultMethodInput = z.input<typeof ResultMethodInput>;

export const ResultCreateInput = z.object({
  title: z.string().trim().min(1).max(RESULT_TITLE_MAX),
  prompt: z.string().trim().max(RESULT_PROMPT_MAX).default(''),
  caption: z.string().trim().max(RESULT_CAPTION_MAX).default(''),
  figure: ResultFileRef.optional(),
  attachments: z.array(ResultFileRef).max(RESULT_ATTACHMENTS_MAX).default([]),
  meta: ResultMeta.default({}),
  method: ResultMethodInput.default({}),
  source: z
    .object({
      kind: ResultSourceKind,
      id: z.string().max(80).nullable().optional(),
    })
    .default({ kind: 'manual' }),
});
export type ResultCreateInput = z.input<typeof ResultCreateInput>;

/** 改文字内容（文件快照发布后不能换，要换请重新发布一张） */
export const ResultUpdateInput = z.object({
  baseVersion: z.number().int().positive(),
  title: z.string().trim().min(1).max(RESULT_TITLE_MAX).optional(),
  prompt: z.string().trim().max(RESULT_PROMPT_MAX).optional(),
  caption: z.string().trim().max(RESULT_CAPTION_MAX).optional(),
  meta: ResultMeta.optional(),
});
export type ResultUpdateInput = z.input<typeof ResultUpdateInput>;

export const ResultCheckInput = z.object({ checked: z.boolean() });
export const ResultVisibilityInput = z.object({ visibility: ResultVisibility });
export const ResultFeaturedInput = z.object({ featured: z.boolean() });

export const ResultListQuery = z.object({
  cursor: z.string().optional(),
  limit: z.coerce.number().int().min(1).max(100).default(50),
});

/** 免登录看到的成果：不含创建人账号、来源线程、课题 id 等内部信息 */
export const PublicResult = ResearchResult.pick({
  title: true,
  prompt: true,
  caption: true,
  meta: true,
  method: true,
  figure: true,
  attachments: true,
  contentHash: true,
  featured: true,
}).extend({
  slug: z.string(),
  /** 所在课题名（不含成员姓名、账号等信息） */
  projectName: z.string(),
  checked: z.boolean(),
  publishedAt: z.string(),
});
export type PublicResult = z.infer<typeof PublicResult>;

export const RESULT_EVENT_PAYLOADS = {
  'result.created': ResearchResult,
  'result.updated': ResearchResult,
  'result.deleted': z.object({ id: z.string() }),
};
