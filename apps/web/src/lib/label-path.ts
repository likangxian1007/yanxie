import { labelColor, labelColorIndex, type LabelColor } from './label-colors';

/** 嵌套标签的分隔符：「文献/综述」是「文献」下的子标签 */
export const LABEL_SEP = '/';

/** 标签的顶级段：「文献/综述」→「文献」；没有标签为 '' */
export function labelRoot(label: string | null | undefined): string {
  const s = label?.trim() ?? '';
  if (!s) return '';
  return s.split(LABEL_SEP)[0]?.trim() ?? '';
}

/** 标签的末段（叶子名）：「文献/综述」→「综述」 */
export function labelLeaf(label: string | null | undefined): string {
  const parts = (label ?? '')
    .split(LABEL_SEP)
    .map((p) => p.trim())
    .filter(Boolean);
  return parts[parts.length - 1] ?? '';
}

/** 标签颜色按顶级段取：同一顶级下的子标签同色，改子标签名不变色 */
export function labelTreeColor(label: string | null | undefined): LabelColor {
  return labelColor(labelRoot(label));
}

/** 色板序号（Badge 的 color）；按顶级段取，没有标签为 undefined */
export function labelTreeColorIndex(label: string | null | undefined): number | undefined {
  return labelColorIndex(labelRoot(label)) ?? undefined;
}
