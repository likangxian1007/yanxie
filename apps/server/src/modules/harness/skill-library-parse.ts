import {
  SkillCategory,
  SkillDiscipline,
  SkillStage,
  type SkillExample,
  type SkillMeta,
} from '@srh/shared';

/**
 * 内置 skill 库的源文件解析（apps/server/skill-library/<category>/<slug>.md，格式见同目录 README.md）。
 * 构建脚本 scripts/build-skill-library.ts 用它生成 skill-library.generated.json；测试用它校验两者一致。
 */
export interface LibrarySkill {
  slug: string;
  name: string;
  nameEn: string;
  summary: string;
  summaryEn: string;
  description: string;
  category: SkillCategory;
  group: string;
  disciplines: SkillMeta['disciplines'];
  stages: SkillMeta['stages'];
  version: number;
  userOnly: boolean;
  credit: string | null;
  /** agent 读的流程正文（不含使用案例） */
  body: string;
  examples: SkillExample[];
}

const REQUIRED = [
  'slug',
  'name',
  'nameEn',
  'summary',
  'summaryEn',
  'description',
  'category',
  'group',
  'disciplines',
  'stages',
  'version',
] as const;

const SECTIONS = ['## 什么时候用', '## 步骤', '## 产出物', '## 检查清单', '## 常见坑'];
const EXAMPLES_HEADING = /^## 使用案例\s*$/mu;

function parseFrontmatter(src: string, file: string): { fm: Record<string, string>; rest: string } {
  const m = /^---\r?\n([\s\S]*?)\r?\n---\r?\n?/u.exec(src);
  if (!m) throw new Error(`${file}: 缺少 frontmatter`);
  const fm: Record<string, string> = {};
  for (const raw of m[1]!.split(/\r?\n/u)) {
    const line = raw.replace(/\s+#\s.*$/u, '').trimEnd();
    if (!line.trim()) continue;
    const i = line.indexOf(':');
    if (i <= 0) throw new Error(`${file}: frontmatter 行无法解析：${raw}`);
    const key = line.slice(0, i).trim();
    let value = line.slice(i + 1).trim();
    if (/^(['"]).*\1$/u.test(value)) value = value.slice(1, -1);
    fm[key] = value;
  }
  return { fm, rest: src.slice(m[0].length) };
}

function list(value: string): string[] {
  const v = value.trim();
  const inner = v.startsWith('[') && v.endsWith(']') ? v.slice(1, -1) : v;
  return inner
    .split(/[,，]/u)
    .map((s) => s.trim())
    .filter(Boolean);
}

function parseExamples(text: string, file: string): SkillExample[] {
  const parts = text.split(/^### /mu).slice(1);
  return parts.map((part) => {
    const nl = part.indexOf('\n');
    const title = (nl < 0 ? part : part.slice(0, nl)).trim();
    const block = nl < 0 ? '' : part.slice(nl + 1);
    const said = /\*\*你说\*\*[：:]\s*([\s\S]*?)(?=\n\*\*产出\*\*)/u.exec(block);
    const out = /\*\*产出\*\*[：:]\s*([\s\S]*)$/u.exec(block);
    if (!said || !out) throw new Error(`${file}: 案例「${title}」缺少 **你说** 或 **产出**`);
    return {
      title,
      prompt: said[1]!.trim(),
      output: out[1]!.replace(/\n-{3,}\s*$/u, '').trim(),
    };
  });
}

export function parseSkillMarkdown(src: string, file = 'skill.md'): LibrarySkill {
  const text = src.replace(/\r\n/gu, '\n');
  const { fm, rest } = parseFrontmatter(text, file);
  for (const k of REQUIRED) if (!fm[k]) throw new Error(`${file}: frontmatter 缺少 ${k}`);

  const category = SkillCategory.safeParse(fm.category);
  if (!category.success) throw new Error(`${file}: 未知分类 ${fm.category}`);
  const disciplines = list(fm.disciplines!).map((d) => {
    const r = SkillDiscipline.safeParse(d);
    if (!r.success) throw new Error(`${file}: 未知学科 ${d}`);
    return r.data;
  });
  const stages = list(fm.stages!).map((d) => {
    const r = SkillStage.safeParse(d);
    if (!r.success) throw new Error(`${file}: 未知阶段 ${d}`);
    return r.data;
  });
  const version = Number(fm.version);
  if (!Number.isInteger(version) || version < 1) throw new Error(`${file}: version 必须是正整数`);
  if (!/^[a-z0-9][a-z0-9-]{0,39}$/u.test(fm.slug!)) throw new Error(`${file}: slug 不合法`);

  const ex = EXAMPLES_HEADING.exec(rest);
  if (!ex) throw new Error(`${file}: 缺少「## 使用案例」`);
  const body = rest.slice(0, ex.index).trim();
  for (const s of SECTIONS)
    if (!body.includes(`${s}\n`) && !body.includes(`${s} `))
      throw new Error(`${file}: 正文缺少小节 ${s}`);
  const examples = parseExamples(rest.slice(ex.index + ex[0].length), file);
  if (examples.length === 0) throw new Error(`${file}: 至少要有一个使用案例`);

  return {
    slug: fm.slug!,
    name: fm.name!,
    nameEn: fm.nameEn!,
    summary: fm.summary!,
    summaryEn: fm.summaryEn!,
    description: fm.description!,
    category: category.data,
    group: fm.group!,
    disciplines,
    stages,
    version,
    userOnly: fm.userOnly === 'true',
    credit: fm.credit?.trim() ? fm.credit.trim() : null,
    body,
    examples,
  };
}

/** 分类展示顺序（也是生成文件里的排序） */
export const CATEGORY_ORDER: SkillCategory[] = SkillCategory.options;

/** 分类中文名（agent 的目录索引里用） */
export const CATEGORY_LABEL_ZH: Record<SkillCategory, string> = {
  workflow: '研究流程',
  literature: '文献',
  data: '实验与数据分析',
  compute: '理工计算',
  life: '生命医学',
  social: '社会科学',
  humanities: '人文',
  writing: '写作与投稿',
  presenting: '汇报与答辩',
  lab: '课题组管理',
};

/** 每个分类下子类的展示顺序；源文件里的 group 必须在其中 */
export const GROUP_ORDER: Record<SkillCategory, string[]> = {
  workflow: ['选题与构思', '研究设计', '推进与复盘'],
  literature: ['检索与获取', '阅读与拆解', '综述与整合', '管理与引用'],
  data: ['实验设计', '数据处理', '统计推断', '可视化与报告'],
  compute: ['机器学习实验', '算法与代码', '数值仿真', '计算资源'],
  life: ['临床与流行病学', '实验室', '组学与生信', '伦理与规范'],
  social: ['定量 · 因果识别', '定量 · 问卷与测量', '定性 · 资料收集', '定性 · 分析'],
  humanities: ['史料与文献', '文本与阐释', '论证与写作'],
  writing: ['论文写作', '语言与规范', '投稿与发表', '申请书与学位论文'],
  presenting: ['组会', '学术报告', '答辩'],
  lab: ['组内规范', '知识沉淀', '人员与协作'],
};

export function sortLibrary(skills: LibrarySkill[]): LibrarySkill[] {
  const rank = new Map(CATEGORY_ORDER.map((c, i) => [c, i]));
  const groupRank = (s: LibrarySkill) => {
    const i = GROUP_ORDER[s.category].indexOf(s.group);
    return i < 0 ? 99 : i;
  };
  return [...skills].sort(
    (a, b) =>
      rank.get(a.category)! - rank.get(b.category)! ||
      groupRank(a) - groupRank(b) ||
      a.slug.localeCompare(b.slug),
  );
}
