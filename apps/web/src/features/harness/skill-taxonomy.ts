import type { Skill, SkillCategory, SkillDiscipline, SkillStage } from '@srh/shared';
import { getLang, tr, trServer } from '@/lib/i18n';

/**
 * Skill 库的分类、学科、阶段的显示名与顺序（服务端源文件见 apps/server/skill-library/README.md）。
 * 子类（group）是中文原文，显示时走 tr。
 */
export const CATEGORY_ORDER: SkillCategory[] = [
  'workflow',
  'literature',
  'data',
  'compute',
  'life',
  'social',
  'humanities',
  'writing',
  'presenting',
  'lab',
];

export const CATEGORY_LABEL: Record<SkillCategory, string> = {
  workflow: tr('研究流程'),
  literature: tr('文献'),
  data: tr('实验与数据分析'),
  compute: tr('理工计算'),
  life: tr('生命医学'),
  social: tr('社会科学'),
  humanities: tr('人文'),
  writing: tr('写作与投稿'),
  presenting: tr('汇报与答辩'),
  lab: tr('课题组管理'),
};

export const DISCIPLINE_ORDER: SkillDiscipline[] = [
  'general',
  'cs',
  'eng',
  'life',
  'social',
  'econ',
  'humanities',
];

export const DISCIPLINE_LABEL: Record<SkillDiscipline, string> = {
  general: tr('通用'),
  cs: tr('计算机与 AI'),
  eng: tr('理工'),
  life: tr('生命医学'),
  social: tr('社会科学'),
  econ: tr('经济管理'),
  humanities: tr('人文'),
};

export const STAGE_ORDER: SkillStage[] = [
  'idea',
  'literature',
  'design',
  'execute',
  'analyze',
  'write',
  'publish',
  'present',
  'manage',
];

export const STAGE_LABEL: Record<SkillStage, string> = {
  idea: tr('选题'),
  literature: tr('文献'),
  design: tr('设计'),
  execute: tr('实施'),
  analyze: tr('分析'),
  write: tr('写作'),
  publish: tr('投稿'),
  present: tr('汇报'),
  manage: tr('管理'),
};

/** 子类原文 → 显示名（中文界面原样，英文界面查字典） */
export const GROUP_LABEL: Record<string, string> = {
  选题与构思: tr('选题与构思'),
  研究设计: tr('研究设计'),
  推进与复盘: tr('推进与复盘'),
  检索与获取: tr('检索与获取'),
  阅读与拆解: tr('阅读与拆解'),
  综述与整合: tr('综述与整合'),
  管理与引用: tr('管理与引用'),
  实验设计: tr('实验设计'),
  数据处理: tr('数据处理'),
  统计推断: tr('统计推断'),
  可视化与报告: tr('可视化与报告'),
  机器学习实验: tr('机器学习实验'),
  算法与代码: tr('算法与代码'),
  数值仿真: tr('数值仿真'),
  计算资源: tr('计算资源'),
  临床与流行病学: tr('临床与流行病学'),
  实验室: tr('实验室'),
  组学与生信: tr('组学与生信'),
  伦理与规范: tr('伦理与规范'),
  '定量 · 因果识别': tr('定量 · 因果识别'),
  '定量 · 问卷与测量': tr('定量 · 问卷与测量'),
  '定性 · 资料收集': tr('定性 · 资料收集'),
  '定性 · 分析': tr('定性 · 分析'),
  史料与文献: tr('史料与文献'),
  文本与阐释: tr('文本与阐释'),
  论证与写作: tr('论证与写作'),
  论文写作: tr('论文写作'),
  语言与规范: tr('语言与规范'),
  投稿与发表: tr('投稿与发表'),
  申请书与学位论文: tr('申请书与学位论文'),
  组会: tr('组会'),
  学术报告: tr('学术报告'),
  答辩: tr('答辩'),
  组内规范: tr('组内规范'),
  知识沉淀: tr('知识沉淀'),
  人员与协作: tr('人员与协作'),
};

export function groupLabel(group: string): string {
  return GROUP_LABEL[group] ?? group;
}

/** 内置 skill 与组内方法（项目 / 个人作用域）分开：组内方法在库里单独成栏 */
export function isGroupMethod(s: Pick<Skill, 'scope'>): boolean {
  return s.scope !== 'builtin';
}

/** 显示名：英文界面优先用内置 skill 自带的英文名 */
export function skillName(s: Pick<Skill, 'name' | 'nameEn'>): string {
  return getLang() === 'en' && s.nameEn ? s.nameEn : trServer(s.name);
}

/** 一句话用途：没有 summary 的（老的自建 skill）用描述兜底 */
export function skillSummary(s: Pick<Skill, 'meta' | 'description' | 'summaryEn'>): string {
  if (getLang() === 'en' && s.summaryEn) return s.summaryEn;
  return trServer(s.meta?.summary || s.description);
}

/** 搜索用的文本：名字、slug、英文名、用途、触发描述、子类 */
export function skillHaystack(s: Skill): string {
  return [
    s.slug,
    s.name,
    s.nameEn ?? '',
    s.meta?.summary ?? '',
    s.summaryEn ?? '',
    s.description,
    s.meta?.group ?? '',
  ]
    .join(' ')
    .toLowerCase();
}

/** 多个词（空格分隔）都要命中；名字命中的排前面 */
export function searchLibrary(list: Skill[], query: string): Skill[] {
  const words = query.trim().toLowerCase().split(/\s+/u).filter(Boolean);
  if (!words.length) return list;
  return list
    .map((s, i) => {
      const hay = skillHaystack(s);
      if (!words.every((w) => hay.includes(w))) return null;
      const name = `${s.slug} ${s.name} ${s.nameEn ?? ''}`.toLowerCase();
      const rank = words.every((w) => name.includes(w)) ? 0 : 1;
      return { s, i, rank };
    })
    .filter((x): x is { s: Skill; i: number; rank: number } => x !== null)
    .sort((a, b) => a.rank - b.rank || a.i - b.i)
    .map((x) => x.s);
}
