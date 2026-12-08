/** Provider-facing vocabulary. Every outbound string is authored and reviewed here. */
const METHODS = {
  'controlled-comparison': {
    question: '怎样安排可比较的对照，评估证据支持的结论，并报告局限？',
    conditions: [
      'paired-observations',
      'grouped-repeats',
      'missing-independent-evidence',
      'missing-outcomes',
    ],
  },
  'factor-interaction': {
    question: '怎样估计析因设计中的交互项，并报告效应量和不确定性？',
    conditions: ['paired-observations', 'missing-outcomes'],
  },
  'repeated-measurement': {
    question: '怎样为重复测量确定分析单位，估计差异并报告不确定性？',
    conditions: ['paired-observations', 'grouped-repeats', 'missing-outcomes'],
  },
  'measurement-uncertainty': {
    question: '怎样判断读数差异超过测量不确定度，并报告可追溯的效应量？',
    conditions: ['paired-observations', 'missing-outcomes'],
  },
  'competing-explanations': {
    question: '怎样设计一项有区分力的后续检验，并写出能区分多个解释的判别条件？',
    conditions: ['paired-observations', 'missing-independent-evidence'],
  },
  'binary-classification-metrics': {
    question: '怎样定义二分类的阳性类别，并用混淆矩阵评估和比较分类规则？',
    conditions: ['paired-observations', 'empty-positive-predictions', 'imbalanced-classes'],
  },
  'independent-holdout': {
    question: '怎样划分独立验证集、避免信息泄漏，并检查结果能否推广？',
    conditions: ['grouped-repeats', 'missing-independent-evidence', 'imbalanced-classes'],
  },
  'asymmetric-decision-cost': {
    question: '怎样区分分类性能和决策代价，并比较候选决策规则？',
    conditions: ['asymmetric-errors', 'missing-independent-evidence', 'imbalanced-classes'],
  },
  'source-grounding': {
    question: '从书面来源形成论证时，怎样把结论对应到原文证据并保留限定条件？',
    conditions: ['missing-independent-evidence'],
  },
  'evidence-wording': {
    question: '怎样把初步研究结果表述为可发表的文字，并区分观测、推断与假设？',
    conditions: ['missing-independent-evidence', 'missing-outcomes'],
  },
  'scientific-translation': {
    question: '怎样译出科研段落中的条件作用范围、比较方向、单位、数学符号和文献定位？',
    conditions: [],
  },
  'table-reading': {
    question: '怎样根据通用数据表的列头、单位和分组核对比较结论？',
    conditions: ['paired-observations', 'grouped-repeats', 'missing-outcomes'],
  },
  'chart-reading': {
    question: '怎样核对通用坐标图的尺度和误差，并判断图中能支持的结论？',
    conditions: ['paired-observations', 'grouped-repeats', 'missing-independent-evidence'],
  },
  'sequence-reading': {
    question: '怎样解读通用流程图的先后、分支与必要条件，并核对哪些关系可直接确认？',
    conditions: [],
  },
} as const satisfies Record<string, { question: string; conditions: readonly PublicCondition[] }>;

const CONDITIONS = {
  'paired-observations': '多个方案在同一批观察对象上比较，需要保留对象内配对',
  'empty-positive-predictions':
    '某个二分类规则可能完全不预测阳性，需要说明此时精确率和召回率的定义',
  'grouped-repeats': '多次测量或划分可能复用同一来源，不能把它们视为独立来源',
  'missing-independent-evidence': '可能暂时缺少独立验证材料，需要说明现有证据的上限',
  'missing-outcomes': '结果可能部分缺失，需要说明缺失对比较口径的影响',
  'imbalanced-classes': '类别可能不均衡，需要避免总体准确率掩盖少数类表现',
  'asymmetric-errors': '两种误判的代价可能不同，需要分开说明计量口径',
} as const;

export type PublicConcept = keyof typeof METHODS;
type PublicCondition = keyof typeof CONDITIONS;
export interface PublicProjection {
  concept: PublicConcept;
  conditions: readonly PublicCondition[];
}

export const conceptDescriptions = Object.entries(METHODS)
  .map(
    ([key, method]) =>
      `${key}: ${method.question} 可用条件：${method.conditions.join(', ') || '无'}`,
  )
  .join('\n');
export const conditionDescriptions = Object.entries(CONDITIONS)
  .map(([key, phrase]) => `${key}: ${phrase}`)
  .join('\n');

function isConcept(value: unknown): value is PublicConcept {
  return typeof value === 'string' && Object.hasOwn(METHODS, value);
}

export function publicProjection(
  concept: unknown,
  conditions: unknown,
): PublicProjection | undefined {
  if (!isConcept(concept)) return;
  const allowed: readonly string[] = METHODS[concept].conditions;
  const selected: PublicCondition[] =
    Array.isArray(conditions) && conditions.length <= 2
      ? conditions.filter(
          (value): value is PublicCondition => typeof value === 'string' && allowed.includes(value),
        )
      : [];
  return { concept, conditions: [...new Set(selected)].sort() };
}

export function publicQuestion({ concept, conditions }: PublicProjection): string {
  const context = conditions.length
    ? `请考虑以下通用方法条件：${conditions.map((key) => CONDITIONS[key]).join('；')}。`
    : '';
  return context + METHODS[concept].question + ' 请给出可执行步骤和适用条件，限 250 字。';
}

export function projectionKey({ concept, conditions }: PublicProjection): string {
  // The separator also distinguishes a new unconditional question from a legacy whole question.
  return `${concept}@${conditions.join('+')}`;
}

// The pre-composition questions baked these structural premises into their wording.
const LEGACY_CONDITIONS: Partial<Record<PublicConcept, readonly PublicCondition[]>> = {
  'binary-classification-metrics': ['empty-positive-predictions'],
  'independent-holdout': ['grouped-repeats'],
  'repeated-measurement': ['grouped-repeats'],
  'asymmetric-decision-cost': ['asymmetric-errors'],
};

// No single condition or method here identifies an experiment. These unions can
// imply a narrower design, such as a nested factorial design or the shape of a
// provisional decision problem, even if their clues appeared in separate requests.
const INCOMPATIBLE_DETAILS: ReadonlyArray<readonly (PublicConcept | PublicCondition)[]> = [
  ['factor-interaction', 'repeated-measurement'],
  ['factor-interaction', 'grouped-repeats'],
  ['factor-interaction', 'competing-explanations'],
  ['repeated-measurement', 'measurement-uncertainty'],
  ['grouped-repeats', 'missing-independent-evidence', 'asymmetric-errors'],
];

const GENERAL_METHOD: Partial<Record<PublicConcept, PublicConcept>> = {
  'factor-interaction': 'controlled-comparison',
  'repeated-measurement': 'controlled-comparison',
  'measurement-uncertainty': 'controlled-comparison',
  'competing-explanations': 'controlled-comparison',
};

export function disclosedDetails(keys: Iterable<string>) {
  const known = new Set<PublicConcept | PublicCondition>();
  for (const key of keys) {
    const [concept, suffix] = key.split('@');
    if (!isConcept(concept)) continue;
    known.add(concept);
    const conditions =
      suffix === undefined
        ? (LEGACY_CONDITIONS[concept] ?? [])
        : (publicProjection(concept, suffix.split('+'))?.conditions ?? []);
    for (const condition of conditions) known.add(condition);
  }
  return known;
}

export function compatibleProjection(
  projection: PublicProjection,
  previous: ReturnType<typeof disclosedDetails>,
) {
  const next = new Set([projection.concept, ...projection.conditions]);
  return !INCOMPATIBLE_DETAILS.some(
    (group) =>
      group.some((detail) => next.has(detail) && !previous.has(detail)) &&
      group.every((detail) => previous.has(detail) || next.has(detail)),
  );
}

export function projectionsFor(projection: PublicProjection): PublicProjection[] {
  const { concept, conditions } = projection;
  const general = GENERAL_METHOD[concept];
  return [
    projection,
    ...(conditions.length > 1
      ? conditions.map((condition) => ({ concept, conditions: [condition] }))
      : []),
    ...(conditions.length ? [{ concept, conditions: [] }] : []),
    ...(general ? [{ concept: general, conditions: [] }] : []),
  ];
}

function normalized(text: string): string {
  return text
    .normalize('NFKC')
    .toLowerCase()
    .replace(/[\p{Z}\p{Cf}\p{P}]/gu, '');
}

export function includesForbidden(question: string, forbidden: readonly string[]) {
  const candidate = normalized(question);
  return forbidden.some((term) => {
    const needle = normalized(term);
    return needle && candidate.includes(needle);
  });
}

// These preflight rules enforce explicit whole-task limits before the original
// enters any cloud processor. Field-level restrictions instead constrain the safe projection.
const NO_EXTERNAL =
  /(?:仅限|仅在|只在|只能在|只允许在|必须留在|保留在|留在|留于)(?:本地|组内|内网)|仅本地|仅(?:能|可|允许)?(?:由|在)(?:组内|本地|内网)(?:端|模型|方|服务)?处理|(?:不(?:能|得|要|允许|可)?|禁止|拒绝)(?:一切|任何|使用)?(?:上云|送云|出组|离开组内|出内网|使用云(?:端|服务)?|用云(?:端|服务)?)|(?:不(?:能|得|要|允许|可)?|禁止)(?:发送|上传|发)(?:给|到)?(?:任何|外部|组外|第三方)?(?:云端|云服务|云模型|第三方)(?!顾问)|\b(?:air[- ]gapped|offline only|local only|on[- ]prem(?:ises)? only|(?:keep|remain|stay) (?:it |this |the [\w -]+ )?(?:strictly )?(?:local|in[- ]house|on[- ]prem(?:ises)?))\b|\b(?:no|do not (?:use|send|upload to)|must not (?:use|send|upload to)) (?:any )?(?:external|cloud|third[- ]party) (?:provider|service|model|processing|processor)s?\b/iu;
const NO_ADVISER =
  /(?:不(?:能|得|要|允许|可|用|必|需要)?|禁止|无需|跳过|关闭)(?:向|使用|调用)?(?:任何|外部|普通|云端)?(?:咨询(?:任何|外部|普通|云端)?顾问|顾问咨询|顾问|外部咨询|方法咨询)(?=$|[\s。！？!?,，、；;])|(?:仅|只)(?:由|用|允许)(?:受托|组内)(?:端|模型|方|服务)?处理|\b(?:no (?:external |ordinary |cloud )?advis[eo]rs?|(?:do not|must not|never) (?:consult|ask|use) (?:an? |the |any )?(?:external |ordinary |cloud )?advis[eo]rs?)\b/iu;
const FIELD_RESTRICTION =
  /保密|机密|禁披|不得提到|不要提到|不(?:得|要|可|能|允许)?(?:外发|外传|披露|公开|分享|透露|提及)|禁止(?:披露|提及|公开|分享)|\b(?:confidential|embargoed|do not (?:share|disclose|reveal|mention)|never (?:share|disclose|reveal|mention))\b/iu;

export function explicitPrivacy(text: string): 'local' | 'processor' | undefined {
  const source = text.normalize('NFKC').replace(/\p{Cf}/gu, '');
  if (NO_EXTERNAL.test(source)) return 'local';
  if (NO_ADVISER.test(source)) return 'processor';
}

export function explicitForbidden(text: string): string[] {
  return text.split(/[\n。！？!?；;]/u).flatMap((clause) => {
    if (!FIELD_RESTRICTION.test(clause)) return [];
    return [...clause.matchAll(/「([^」]+)」|『([^』]+)』|“([^”]+)”|"([^"\n]+)"|`([^`\n]+)`/gu)]
      .map((match) => match.slice(1).find(Boolean)!)
      .filter((term) => term.length <= 160);
  });
}
