import { z } from 'zod';
import type { PublishingVenue } from './publishing';
import type { PublishingFileRole } from './publishing-packets';

export const PublishingAnonymity = z.enum(['single', 'double', 'open']);
export type PublishingAnonymity = z.infer<typeof PublishingAnonymity>;

export const PublishingProgramDraft = z.object({
  organizer: z.string().trim().max(180).optional(),
  chair: z.string().trim().max(180).optional(),
  presentations: z
    .array(
      z.object({
        title: z.string().trim().max(300),
        presenters: z.array(z.string().trim().max(180)).max(8),
        abstract: z.string().trim().max(3000),
      }),
    )
    .max(4)
    .optional(),
  presenter: z.string().trim().max(180).optional(),
});
export type PublishingProgramDraft = z.infer<typeof PublishingProgramDraft>;

export const PublishingVenueData = z.object({
  track: z.string().trim().min(1).max(60),
  anonymity: PublishingAnonymity,
  fields: z.record(
    z
      .string()
      .regex(/^[a-zA-Z][a-zA-Z0-9]*$/)
      .max(60),
    z.string().trim().max(5000),
  ),
  program: PublishingProgramDraft.optional(),
});
export type PublishingVenueData = z.infer<typeof PublishingVenueData>;

export const PublishingIntakeStart = PublishingVenueData.pick({
  fields: true,
  anonymity: true,
  program: true,
})
  .partial()
  .extend({
    abstract: z.string().trim().max(6000).optional(),
    language: z.enum(['zh', 'en']).optional(),
  })
  .strict();
export type PublishingIntakeStart = z.infer<typeof PublishingIntakeStart>;

export const PublishingIntakeInput = z
  .object({
    track: PublishingVenueData.shape.track,
    title: z.string().trim().max(500).optional(),
    projectId: z.string().trim().min(1).max(200).optional(),
    docId: z.string().trim().min(1).max(200).optional(),
    starting: PublishingIntakeStart.optional(),
  })
  .strict();
export type PublishingIntakeInput = z.infer<typeof PublishingIntakeInput>;

export interface PublishingProgram extends PublishingProgramDraft {
  batchId: string;
  label: string;
  timeZone: string;
  meetingAt: string;
  format: 'session' | 'poster' | 'talk';
  sessionTitle?: string;
}

type Phase = 'stage1' | 'stage2' | 'revision' | 'proof';
interface Rule {
  label: string;
  help: string;
  required: boolean;
  phase?: Phase;
  tracks?: string[];
  anonymity?: PublishingAnonymity;
}
export interface PublishingVenueField extends Rule {
  id: string;
}
export interface PublishingVenueFile extends Rule {
  id: PublishingFileRole;
  format: string;
}
export interface PublishingVenueProfile extends PublishingVenue {
  legacyId: string;
  tracks: { id: string; label: string; description: string }[];
  anonymity: { id: PublishingAnonymity; label: string }[];
  fields: PublishingVenueField[];
  files: PublishingVenueFile[];
  checkpoints: string[];
  reviewSeats: { id: string; brief: string }[];
}

const single = { id: 'single', label: '单盲 / Single anonymous' } as const;
const double = { id: 'double', label: '双匿名 / Double anonymous' } as const;
const field = (
  id: string,
  label: string,
  help: string,
  rule: Partial<Omit<PublishingVenueField, 'id' | 'label' | 'help'>> = {},
): PublishingVenueField => ({ id, label, help, required: true, ...rule });
const file = (
  id: PublishingFileRole,
  label: string,
  format: string,
  help: string,
  rule: Partial<Omit<PublishingVenueFile, 'id' | 'label' | 'format' | 'help'>> = {},
): PublishingVenueFile => ({ id, label, format, help, required: true, ...rule });

export const publishingVenueProfiles: PublishingVenueProfile[] = [
  {
    id: 'wall-acoustics',
    legacyId: 'limited-observations',
    name: '隔墙有声',
    language: 'zh',
    kind: 'journal',
    code: 'WA',
    ruleVersion: '2',
    brief: '建筑与邻里空间的现场声学实测、噪声调查及其可复核记录。',
    template: '## 测量问题\n\n## 测点与测量条件\n\n## 仪器与校准\n\n## 结果与不确定性\n',
    tracks: [
      { id: 'measurement', label: '现场实测', description: '报告可定位的现场声学测量和边界条件。' },
    ],
    anonymity: [single],
    fields: [
      field('samplingLocations', '测点与现场条件', '说明各测点的编号、相对位置、距离和环境条件。'),
      field(
        'instrumentCalibration',
        '仪器与校准',
        '填写仪器型号、校准器与前后校准记录，或说明可核验的校准方式。',
      ),
      field('measurementPeriod', '测量时段', '说明日期、时区、起止时间、每次观测时长及采样间隔。'),
      field('soundLevels', '声级数据与计权', '说明 dB 指标、计权和原始记录中可定位的表列。'),
    ],
    files: [
      file('main', '正文 Word', 'DOCX', '单盲审查，正文保留作者与署名。'),
      file('plate', '测点示意图', 'PDF / PNG / JPEG', '图中编号应与声级表和测量条件一致。'),
      file(
        'measurement',
        '声级记录',
        'CSV / TSV / XLSX / PDF',
        '包括测点、时间戳、指标、计权和原始记录或提取说明。',
      ),
      file('permission', '公开授权', 'PDF / DOCX', '涉及第三方图件或场地资料时附授权或使用依据。', {
        required: false,
      }),
    ],
    checkpoints: ['中文 Word 初审', '仪器、测点与声级记录复核', '逐点修回', '署名校样'],
    reviewSeats: [
      {
        id: 'site-acoustics',
        brief:
          'A building acoustician checks geometry, receiver/source positions and influential field conditions.',
      },
      {
        id: 'instrumentation',
        brief:
          'A metrologist checks instrument calibration, frequency/time weighting and the reporting period.',
      },
      {
        id: 'evidence',
        brief:
          'A quantitative reviewer checks traceability of the sound-level measurements, uncertainty and scope of inference.',
      },
    ],
  },
  {
    id: 'archival-evidence',
    legacyId: 'field-and-folio',
    name: '有卷为凭',
    language: 'zh',
    kind: 'journal',
    code: 'AE',
    ruleVersion: '2',
    brief: '档案文献辑录、文本考订与来源可追溯的史料研究。',
    template: '## 档案来源\n\n## 整理或考订说明\n\n## 例证与结论\n',
    tracks: [
      { id: 'edition', label: '档案辑录', description: '说明选录标准、转录原则及档案异文。' },
      {
        id: 'textual-study',
        label: '文本考订',
        description: '提交有档号、版本和逐处例证的文本考证。',
      },
    ],
    anonymity: [double],
    fields: [
      field(
        'archiveLocator',
        '馆藏、档号与卷页',
        '为关键材料填写馆藏机构、全宗或档号，及卷、页、件或影像编号。',
      ),
      field(
        'accessAndRights',
        '调阅及发布权限',
        '区分可调阅、只供复核和获准随文发布的材料，并记录许可或使用依据。',
      ),
      field('transcription', '辑录与转录原则', '记录不辨字、补字、删节、异文和底本选择。', {
        tracks: ['edition'],
      }),
      field('textualVariants', '版本比较与异文', '说明各版本关系与关键异文在卷页或例证中的位置。', {
        tracks: ['textual-study'],
      }),
    ],
    files: [
      file(
        'main',
        '匿名主稿',
        'PDF / DOCX / TeX',
        '移去作者、单位和可识别的致谢，保留档号和卷页。',
      ),
      file('title-page', '独立署名页', 'PDF / DOCX', '供编辑部登记作者、单位与通讯作者。'),
      file(
        'evidence',
        '档案例证或转录',
        'PDF / DOCX / PNG / JPEG',
        '仅共享允许进入同行评审的影像、转录或可定位例证。',
      ),
      file(
        'permission',
        '授权或调阅凭据',
        'PDF / DOCX',
        '档案影像拟公开时提交使用许可，凭据由编辑查看。',
        { required: false },
      ),
    ],
    checkpoints: ['双匿名初审', '核对档号、卷页和调阅权限', '文献学评审', '录用稿与获准发布材料'],
    reviewSeats: [
      {
        id: 'provenance',
        brief:
          'An archivist checks provenance, custody, finding aids, folio locators and archival access constraints.',
      },
      {
        id: 'textual-scholarship',
        brief:
          'A textual scholar checks edition witnesses, diplomatic transcription, readings and editorial interventions.',
      },
      {
        id: 'evidence',
        brief:
          'A historian checks the argument against accurately delimited archives and alternative interpretations.',
      },
    ],
  },
  {
    id: 'subject-to-recall',
    legacyId: 'modest-results',
    name: 'Subject to Recall',
    language: 'en',
    kind: 'journal',
    code: 'STR',
    ruleVersion: '2',
    brief: 'Direct replications and Registered Reports evaluated against a frozen protocol.',
    template: '## Target and question\n\n## Design and analysis\n\n## Materials and access\n',
    tracks: [
      {
        id: 'replication',
        label: 'Direct replication',
        description:
          'Submit the completed replication, original target, methods and comparative results.',
      },
      {
        id: 'registered-report',
        label: 'Registered Report',
        description:
          'Submit the protocol for in-principle acceptance, then file Stage 2 under the same manuscript number.',
      },
    ],
    anonymity: [double, single],
    fields: [
      field(
        'replicationTarget',
        'Target study and claims',
        'Identify the original study, precise outcome, effect, or claim being replicated.',
      ),
      field(
        'designAnalysis',
        'Design and analysis',
        'Document the estimation or decision rule, exclusion criteria and the sampling or stopping rule.',
      ),
      field(
        'materialsAvailability',
        'Materials and access',
        'Identify the source, access terms and location of materials and methods.',
      ),
      field(
        'results',
        'Results and comparison',
        'Report results, uncertainty and comparison with the original result.',
        { tracks: ['replication'] },
      ),
      field(
        'preDataDeclaration',
        'Stage 1 data status',
        'Explain what has been collected and which outcome data remain unseen or uncollected.',
        { tracks: ['registered-report'], phase: 'stage1' },
      ),
      field(
        'deviations',
        'Protocol deviations',
        'List each deviation, its timing and justification, or explicitly record that none occurred.',
        { tracks: ['registered-report'], phase: 'stage2' },
      ),
      field(
        'results',
        'Stage 2 results',
        'Report planned outcomes, uncertainty and distinguish exploratory results.',
        { tracks: ['registered-report'], phase: 'stage2' },
      ),
      field(
        'stage2Materials',
        'Stage 2 data, code and materials',
        'Point to the research materials or document restrictions and available verification routes.',
        { tracks: ['registered-report'], phase: 'stage2' },
      ),
    ],
    files: [
      file(
        'main',
        'Manuscript or protocol',
        'PDF / DOCX / TeX / ZIP',
        'Upload the protocol, completed replication or Stage 2 report.',
      ),
      file(
        'title-page',
        'Separate title page',
        'PDF / DOCX',
        'Provide author information for double anonymous review.',
        { anonymity: 'double' },
      ),
      file(
        'evidence',
        'Data, code or material record',
        'PDF / CSV / TSV / XLSX / ZIP',
        'Describe how readers can access or verify the materials, including lawful restrictions.',
        { required: false },
      ),
    ],
    checkpoints: [
      'Choose an anonymity option',
      'Design-focused Stage 1 review',
      'In-principle acceptance',
      'Same-number Stage 2 checks protocol deviations and evidence',
    ],
    reviewSeats: [
      {
        id: 'replication-design',
        brief:
          'A replication specialist checks fidelity to the target and whether the design can separate informative outcomes.',
      },
      {
        id: 'statistics',
        brief:
          'A statistician checks sample/precision justification, analysis, exclusions, inference and stage-appropriate claims.',
      },
      {
        id: 'evidence',
        brief:
          'A methods reviewer checks access and reproducibility. At Stage 2 audit deviations against the approved protocol and do not use the direction of results as an acceptance criterion.',
      },
    ],
  },
  {
    id: 'spare-comma',
    legacyId: 'contexts-counterarguments',
    name: 'The Spare Comma',
    language: 'en',
    kind: 'journal',
    code: 'TSC',
    ruleVersion: '2',
    brief:
      'Literary and cultural criticism grounded in close reading and documented textual editions.',
    template: '## Argument\n\n## Editions and passages\n\n## Readings\n\n## Endnotes\n',
    tracks: [
      {
        id: 'article',
        label: 'Research article',
        description: 'An article grounded in primary texts and documented interpretations.',
      },
    ],
    anonymity: [double],
    fields: [
      field(
        'editions',
        'Editions and textual witnesses',
        'Identify editors, edition or archival witnesses and exact locators for quoted passages.',
      ),
      field(
        'endnotes',
        'Endnotes',
        'Describe the note style and how it connects passages to the editions or sources in the manuscript.',
      ),
      field(
        'imageRights',
        'Illustrations and rights',
        'Identify rights holders and permissions, fair-use basis, or the absence of figures.',
      ),
    ],
    files: [
      file(
        'main',
        'Anonymous manuscript',
        'PDF / DOCX / TeX / ZIP',
        'Keep author identity separate. Use an editable DOCX or TeX source for revisions and production.',
      ),
      file(
        'title-page',
        'Separate title page',
        'PDF / DOCX',
        'List bylines, affiliations, contact and acknowledgments for the editorial office.',
      ),
      file(
        'permission',
        'Image permission',
        'PDF / DOCX',
        'Supply approval or a documented basis for any third-party illustration used.',
        { required: false },
      ),
    ],
    checkpoints: [
      'Anonymous first manuscript and separate title page',
      'Peer review of passages and interpretations',
      'Editable revision',
      'Rights clearance and author proof',
    ],
    reviewSeats: [
      {
        id: 'close-reading',
        brief: 'A literary scholar examines the accuracy, nuance and support for close readings.',
      },
      {
        id: 'scholarly-context',
        brief:
          'A field specialist checks the original interpretive intervention, context and plausible rivals.',
      },
      {
        id: 'evidence',
        brief:
          'A textual editor checks attribution, edition and endnote precision, illustration source and rights.',
      },
    ],
  },
  {
    id: 'token-gesture',
    legacyId: 'nonobvious-conference',
    name: 'Token Gesture',
    language: 'en',
    kind: 'conference',
    code: 'TG',
    ruleVersion: '2',
    brief:
      'English long and short papers in language technology and adjacent research, reviewed in recurring rounds.',
    template: '## Research question\n\n## Approach\n\n## Findings\n\n## Limitations\n',
    tracks: [
      {
        id: 'long',
        label: 'Long paper',
        description: 'Full study: up to 8 pages of main text, up to 9 in the camera-ready.',
      },
      {
        id: 'short',
        label: 'Short paper',
        description:
          'Focused contribution: up to 4 pages of main text, up to 5 in the camera-ready.',
      },
    ],
    anonymity: [double],
    fields: [
      field(
        'researchArea',
        'Research area',
        'Enter the primary research area used to assign independent reviewers.',
      ),
      field(
        'responsibleResearch',
        'Responsible research statement',
        'Describe data, consent, licenses, risks and reproducibility where applicable. State limits or explain inapplicable items.',
      ),
      field(
        'mainTextPages',
        'Main text page count',
        'Enter the number of main text pages in a searchable PDF. Count pages shared with main text. Export References or Appendix as a standalone section heading.',
      ),
    ],
    files: [
      file(
        'main',
        'Full-paper PDF',
        'PDF',
        'Anonymize the review version; restore the author list and affiliations for the camera-ready.',
      ),
      file(
        'supplement',
        'Anonymous resources',
        'ZIP / PDF / CSV / TSV',
        'Optionally supply a permitted anonymous sample of code or data.',
        { required: false },
      ),
    ],
    checkpoints: [
      'Full paper with title and abstract',
      'Three independent reviews',
      'Official comments and updated assessments',
      'Meta-review',
      'Commit a reviewed version during the commitment window',
      'Decision, camera-ready and program',
    ],
    reviewSeats: [
      {
        id: 'contribution',
        brief:
          'An area specialist assesses the contribution and prior work appropriate to the short or long track.',
      },
      {
        id: 'method',
        brief:
          'A methods reviewer checks baselines, splits, protocols, the appropriateness of evaluation and alternative explanations.',
      },
      {
        id: 'evidence',
        brief:
          'A reproducibility reviewer checks data handling, limitations, measurements and responsible research disclosures.',
      },
    ],
  },
  {
    id: 'street-history',
    legacyId: 'second-look-forum',
    name: '街谈巷史',
    language: 'both',
    kind: 'forum',
    code: 'SH',
    ruleVersion: '2',
    brief: '面向公众的城市、社区与公共史专题及个人海报提案。',
    template:
      '## 提案主题 / Proposal\n\n## 材料与公众关联 / Sources and audience\n\n## 现场呈现 / Presentation plan\n',
    tracks: [
      {
        id: 'session',
        label: '专题 / Session',
        description: '组织者提交含主席、分报告与发言人的完整专题。',
      },
      {
        id: 'poster',
        label: '个人海报 / Individual poster',
        description: '一名报告人提交已有史料与现场海报构想。',
      },
    ],
    anonymity: [{ id: 'open', label: '署名提案 / Named proposal' }],
    fields: [
      field(
        'publicAbstract',
        '议程短摘要 / Program summary',
        '供公众议程使用。说明对象、论点及现场内容，中文 120 字或英文 50 词以内。',
      ),
      field(
        'sourcesAndAudience',
        '材料及公众关联 / Sources and audience',
        '说明已有来源、公众参与方式及适用的呈现语言。',
      ),
      field('sessionPlan', '时段与组织安排 / Session plan', '说明各报告、主持和讨论的安排。', {
        tracks: ['session'],
      }),
      field('posterPlan', '海报构想 / Poster plan', '概述海报结构和现场交流方式。', {
        tracks: ['poster'],
      }),
    ],
    files: [
      file(
        'evidence',
        '供委员会复核的材料 / Supporting material',
        'PDF / DOCX / PNG / JPEG',
        '可附已经获得复核许可的材料。',
        { required: false },
      ),
      file(
        'poster',
        '公开海报 / Public poster',
        'PDF / PNG / JPEG',
        '海报入选后上传允许公开展示的最终版本。',
        { required: false, tracks: ['poster'], phase: 'proof' },
      ),
    ],
    checkpoints: [
      '专题或个人海报提案',
      '三位程序委员独立评议',
      '提案决定',
      '核对议程校样，发布专题或海报',
    ],
    reviewSeats: [
      {
        id: 'materials',
        brief:
          'A public historian checks the feasibility, adequacy and accessibility of existing evidence.',
      },
      {
        id: 'programme',
        brief:
          'A program committee member checks thematic coherence, presenter roles and contribution to the program.',
      },
      {
        id: 'presentation',
        brief:
          'A practitioner checks accessibility, audience and fit for the requested session or personal poster format.',
      },
    ],
  },
];

export function publishingVenueProfile(id: string, ruleVersion?: string) {
  return publishingVenueProfiles.find(
    (profile) => profile.id === id && (!ruleVersion || profile.ruleVersion === ruleVersion),
  );
}

export interface PublishingVenueBatch {
  id: string;
  label: string;
  timeZone: string;
  opensAt: string;
  submissionDueAt: string;
  reviewsAt: string;
  responseDueAt?: string;
  metaReviewAt?: string;
  commitOpensAt?: string;
  commitDueAt?: string;
  decisionAt: string;
  finalDueAt: string;
  meetingAt: string;
}

function batch(venue: string, year: number, month: number): PublishingVenueBatch | undefined {
  const token = venue === 'token-gesture';
  if (!token && venue !== 'street-history') return;
  const monthStart = new Date(Date.UTC(year, month, 1));
  const monthName = monthStart.toISOString().slice(0, 7);
  const local = (offset: number, day: number) =>
    new Date(Date.UTC(year, month + offset, day, token ? 12 : -8)).toISOString();
  return {
    id: (token ? 'TG-' : 'SH-') + monthName,
    label: token ? monthName + ' Rolling Review' : monthName + ' 届专题与海报',
    timeZone: token ? 'UTC−12 (AoE)' : 'Asia/Shanghai (UTC+08:00)',
    opensAt: local(0, 1),
    submissionDueAt: local(0, 26),
    reviewsAt: local(1, token ? 2 : 15),
    ...(token
      ? {
          responseDueAt: local(1, 8),
          metaReviewAt: local(1, 12),
          commitOpensAt: local(1, 12),
          commitDueAt: local(1, 17),
        }
      : {}),
    decisionAt: local(1, token ? 22 : 15),
    finalDueAt: local(1, 27),
    meetingAt: local(2, 5),
  };
}

export function publishingVenueBatches(id: string, now = new Date()) {
  return [-2, -1, 0, 1, 2, 3]
    .map((offset) => batch(id, now.getUTCFullYear(), now.getUTCMonth() + offset))
    .filter((value): value is PublishingVenueBatch => !!value);
}

export function publishingVenueBatch(id: string, batchId: string | undefined) {
  const match = batchId?.match(/^(?:TG|SH)-(\d{4})-(0[1-9]|1[0-2])$/u);
  if (!match) return;
  const result = batch(id, Number(match[1]), Number(match[2]) - 1);
  return result?.id === batchId ? result : undefined;
}

export function publishingVenueWindow(id: string, now = new Date()) {
  const instant = now.toISOString();
  const batches = publishingVenueBatches(id, now);
  return {
    current: batches.find((round) => round.opensAt <= instant && instant < round.submissionDueAt),
    next: batches.find((round) => round.opensAt > instant),
  };
}
