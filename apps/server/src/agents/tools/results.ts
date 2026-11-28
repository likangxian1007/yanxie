import { z } from 'zod';
import {
  ApiError,
  RESULT_ATTACHMENTS_MAX,
  RESULT_CAPTION_MAX,
  RESULT_METHOD_KEYS,
  RESULT_PROMPT_MAX,
  RESULT_TITLE_MAX,
  type ResultFileRef,
} from '@srh/shared';
import { createResult } from '../../modules/results/service';
import { defineTool, ToolError } from './types';

/**
 * publish_result：把成员要求发布的真实结果做成一张成果卡（API.md §2.29）。
 * 只在成员明确要求「发布成果 / 做成成果卡」时调用；agent 不主动发布，也不替成员标「已核对」。
 * 只能固定团队可见的项目文件和研究空间产物，个人空间的文件读不到。
 */
const FileArg = z
  .string()
  .trim()
  .min(1)
  .describe('项目文件路径（如 results/fig1.png）、文件 id（fil_…）或研究空间产物版本 id（rart_…）');

function toRef(value: string, label?: string): ResultFileRef {
  const ref: ResultFileRef = value.startsWith('rart_')
    ? { artifactId: value }
    : /^fil_[0-9A-Z]{26}$/u.test(value)
      ? { fileId: value }
      : { path: value.replace(/^\/+/u, '') };
  if (label) ref.label = label;
  return ref;
}

const MethodArg = z
  .object({
    text: z.string().max(2000).optional().describe('这一项的说明，可以留空'),
    file: FileArg.optional().describe('支撑这一项的文件（可选）'),
  })
  .optional();

const schema = z.object({
  title: z.string().trim().min(1).max(RESULT_TITLE_MAX).describe('任务名，短一点'),
  prompt: z
    .string()
    .max(RESULT_PROMPT_MAX)
    .describe('成员下达这项任务时的原话，照抄，不要改写或润色'),
  caption: z
    .string()
    .max(RESULT_CAPTION_MAX)
    .describe('论文式图注正文（不写「图 1｜」前缀），如「(a) …；(b) …」，只写图里确实有的东西'),
  figure: FileArg.optional().describe(
    '主图，要是 png、jpg、webp 或 gif 图片（svg 请先导出成 png）',
  ),
  attachments: z
    .array(z.object({ file: FileArg, label: z.string().max(80).optional() }))
    .max(RESULT_ATTACHMENTS_MAX)
    .optional()
    .describe('一起固定的数据、代码、日志等文件'),
  software: z.string().max(200).optional().describe('软件 / 模型与版本，如 PyTorch 2.5 · TCN'),
  scale: z.string().max(200).optional().describe('数据规模，如 12 台机组 · 8.6 万条'),
  duration: z.string().max(200).optional().describe('运行耗时，如 14 分钟'),
  key_numbers: z.string().max(200).optional().describe('关键数值，如 F1 0.87 · AUROC 0.93'),
  method: z
    .object({
      base_model: MethodArg,
      method_source: MethodArg,
      param_source: MethodArg,
      rationale: MethodArg,
      values: MethodArg,
      convergence: MethodArg,
    })
    .optional()
    .describe(
      '方法依据：基础模型、方法来源（论文 / 代码出处）、参数来源、选择理由、全部取值、收敛结果；没有的项不写',
    ),
});

const METHOD_ARG_KEYS = {
  baseModel: 'base_model',
  methodSource: 'method_source',
  paramSource: 'param_source',
  rationale: 'rationale',
  values: 'values',
  convergence: 'convergence',
} as const;

export const resultTools = [
  defineTool({
    name: 'publish_result',
    description:
      '把一项已经跑出来的真实结果发布成课题的成果卡：原始指令、主图、图注、运行信息、方法依据和附件。发布时文件按 SHA-256 固定成快照，之后再改原文件卡片也不变。只在成员明确要求发布成果时调用，不要主动发布；数值和图注只写确实跑出来的。',
    roles: ['coordinator', 'thread'],
    schema,
    async run(tc, args) {
      if (!tc.requesterUserId) throw new ToolError('这一轮不是成员发起的，不能发布成果');
      const method: Record<string, { text: string; file?: ResultFileRef }> = {};
      for (const key of RESULT_METHOD_KEYS) {
        const entry = args.method?.[METHOD_ARG_KEYS[key]];
        if (!entry) continue;
        const text = entry.text?.trim() ?? '';
        if (!text && !entry.file) continue;
        method[key] = { text, ...(entry.file ? { file: toRef(entry.file) } : {}) };
      }
      const threadId = tc.thread?.kind === 'project' ? tc.thread.id : null;
      try {
        const result = await createResult(
          tc.ctx,
          tc.actor,
          tc.project.id,
          {
            title: args.title,
            prompt: args.prompt,
            caption: args.caption,
            ...(args.figure ? { figure: toRef(args.figure) } : {}),
            attachments: (args.attachments ?? []).map((a) => toRef(a.file, a.label)),
            meta: {
              software: args.software,
              scale: args.scale,
              duration: args.duration,
              keyNumbers: args.key_numbers,
            },
            method,
            source: threadId ? { kind: 'thread', id: threadId } : { kind: 'timeline', id: null },
          },
          { ownerUserId: tc.requesterUserId },
        );
        const href = `/p/${tc.project.id}/results/${result.id}`;
        return {
          result_id: result.id,
          link: `[${result.title}](${href})`,
          files: result.attachments.map((a) => ({ name: a.name, role: a.role, sha256: a.sha256 })),
          note: '已发布到课题的「成果」页，只在课题内可见。是否公开、是否标「已核对」由成员决定。',
        };
      } catch (err) {
        if (err instanceof ApiError) throw new ToolError(err.message, err.details);
        throw err;
      }
    },
  }),
];
