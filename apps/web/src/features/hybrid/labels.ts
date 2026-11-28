import type { HybridTask } from '@srh/shared';
import { tr } from '@/lib/i18n';

/** 混合 AI / 算力调度共用的任务名 */
export function taskLabel(task: HybridTask): string {
  switch (task) {
    case 'doc-rewrite':
      return tr('文档润色 / 精简 / 扩写');
    case 'doc-translate':
      return tr('文档翻译');
    case 'doc-summary':
      return tr('文档总结 / 大纲');
    case 'doc-generate':
      return tr('文档续写 / 生成');
    case 'compact':
      return tr('对话上下文压缩');
    case 'report':
      return tr('组会汇报');
    case 'redact':
      return tr('隐私脱敏（识别敏感实体）');
    case 'pdf-translate':
      return tr('整篇 PDF 保版式翻译');
  }
}
