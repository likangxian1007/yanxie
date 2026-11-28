import {
  publishingVenueProfile,
  type PublicationSummary,
  type PublishingVenue,
  type PublishingVenueBatch,
  type PublishingVenueProfile,
} from '@srh/shared';

export type Section =
  'home' | 'authors' | 'contents' | 'posters' | 'program' | 'abstracts' | 'about' | 'archives';
export type Lang = 'en' | 'zh';
export type Translate = (chinese: string, english: string) => string;
export interface Edition {
  profile: PublishingVenueProfile;
  venue: PublishingVenue;
  tx: Translate;
  lang: Lang;
  section: Section;
  meeting?: {
    batch: PublishingVenueBatch;
    otherBatches: string[];
    intake: PublishingVenueBatch | undefined;
    hasOpened: boolean;
    acceptsNew: boolean;
    acceptsCommitment: boolean;
  };
  articles: PublicationSummary[];
  pending: boolean;
  error: string;
  retry: () => void;
  href: (section: Section, query?: Record<string, string>) => string;
  submit: (route?: string, type?: string) => string;
}

export const identity: Record<
  string,
  {
    className: string;
    name: readonly [string, string];
    field: readonly [string, string];
    headline: readonly [string, string];
    call: readonly [string, string];
  }
> = {
  'wall-acoustics': {
    className: 'acoustics',
    name: ['隔墙有声', 'Through the Wall'],
    field: ['建筑与环境声学期刊', 'Journal of building and environmental acoustics'],
    headline: ['楼板另一侧', 'On the Other Side of the Floor'],
    call: [
      '关注楼板撞击声、设备振动和夜间背景噪声。欢迎提交可复核的现场测量与控制实验，附测点布置、记录时段与仪器校准信息。',
      'We invite field measurements and control experiments on floor impact noise, equipment vibration and night-time background sound. Document receiver locations, recording periods and instrument calibration.',
    ],
  },
  'archival-evidence': {
    className: 'archives',
    name: ['有卷为凭', 'The Archival Record'],
    field: ['地方档案辑考', 'Studies in local archives'],
    headline: ['账簿边角里的地方史', 'Local History in the Margins of the Ledger'],
    call: [
      '一笔赊账、一处地名或一行被划掉的户名，可能改变我们对一条街或一门生意的理解。欢迎从账册、契约与地方公文出发的辑录、考订与研究。',
      'An entry on credit, a place name or a crossed-out household can change what we know about a street or a trade. We welcome transcriptions, source notes and studies of ledgers, contracts and local administration.',
    ],
  },
  'subject-to-recall': {
    className: 'recall',
    name: ['Subject to Recall', 'Subject to Recall'],
    field: ['实验学习与记忆期刊', 'Journal of experimental learning and memory'],
    headline: ['隔了一段时间，还记得什么？', 'What Survived the Delay?'],
    call: [
      '征集有关遗忘、提取和干扰的实验报告、直接复现和注册报告。请说明保持间隔、提取线索、排除规则和效应估计。',
      'We invite experiments, direct replications and Registered Reports on forgetting, retrieval and interference. Document the retention interval, retrieval cues, exclusion rules and effect estimates.',
    ],
  },
  'spare-comma': {
    className: 'comma',
    name: ['The Spare Comma', 'The Spare Comma'],
    field: ['英语文本与版本研究', 'Studies in English texts and editions'],
    headline: ['标点的问题', 'A Matter of Punctuation'],
    call: [
      '当一个逗号在另一版里消失，句法、节奏和意义会怎样改变？欢迎能定位到具体版本与页叶的校勘、版本论证和短札。',
      'What happens to syntax, rhythm or meaning when a comma disappears between editions? Send us collation, editorial arguments and short notes anchored to identifiable witnesses.',
    ],
  },
  'token-gesture': {
    className: 'token',
    name: ['Token Gesture', 'Token Gesture'],
    field: ['计算语言学大会', 'Conference on Computational Linguistics'],
    headline: ['分词器把边界划在哪？', 'Where the Tokenizer Draws the Line'],
    call: [
      '本届关注切分决策如何改变语言模型行为、跨语言结果与评价结论。征集有对照、有误差分析的计算语言学长文与短文。',
      'This edition examines how segmentation choices change language model behaviour, cross-lingual results and evaluation. We welcome long and short papers with appropriate comparisons and error analysis.',
    ],
  },
  'street-history': {
    className: 'street',
    name: ['街谈巷史', 'Streets in the Record'],
    field: ['公共史年会', 'Public History Annual Meeting'],
    headline: ['这条路以前叫什么？', 'What Did This Street Use to Be Called?'],
    call: [
      '从地图、路牌、地方档案和口述史出发，讨论地名背后的迁徙、劳动与公共记忆。可提议一组互有关联的专题报告，也可单独申报海报。',
      'Use maps, street signs, local archives and oral histories to examine the migration, labour and memory behind place names. Propose a panel of related talks or an individual poster.',
    ],
  },
};

export function visual(id: string) {
  return identity[publishingVenueProfile(id)?.id ?? id];
}

export function editionName(profile: PublishingVenueProfile, t: Translate) {
  const design = visual(profile.id);
  return design ? t(...design.name) : profile.name;
}

export function sectionName(s: Section, e: Pick<Edition, 'profile' | 'tx'>) {
  const { profile: v, tx: t } = e;
  switch (s) {
    case 'home':
      return t('首页', 'Home');
    case 'authors':
      return v.kind === 'journal'
        ? t('投稿须知', 'Author guidelines')
        : v.kind === 'conference'
          ? t('征稿启事', 'Call for papers')
          : t('征集提案', 'Call for proposals');
    case 'contents':
      return v.kind === 'journal' ? t('刊期目录', 'Issues') : t('论文集', 'Proceedings');
    case 'program':
      return t('会议日程', 'Program');
    case 'abstracts':
      return t('摘要集', 'Abstract book');
    case 'posters':
      return t('海报展', 'Poster gallery');
    case 'about':
      return v.kind === 'journal'
        ? t('办刊宗旨', 'Aims and scope')
        : t('关于会议', 'About the meeting');
    case 'archives':
      return t('历史馆藏', 'Historical holdings');
  }
}

export function sections(v: PublishingVenueProfile): Section[] {
  if (v.kind === 'conference') return ['home', 'authors', 'program', 'contents', 'about'];
  if (v.kind === 'forum') return ['home', 'program', 'abstracts', 'posters', 'authors'];
  if (v.id === 'archival-evidence') return ['home', 'about', 'contents', 'archives', 'authors'];
  if (v.id === 'subject-to-recall') return ['home', 'about', 'authors', 'contents'];
  return ['home', 'contents', 'about', 'authors'];
}

export function issueLabel(issue: string, lang: Lang) {
  const match = /^(\d{4})\s*·\s*(\d{1,2})$/.exec(issue);
  if (!match) return issue;
  const month = Number(match[2]);
  if (month < 1 || month > 12) return issue;
  if (lang === 'zh') return match[1] + ' 年第 ' + month + ' 期';
  return new Intl.DateTimeFormat('en', { month: 'long', year: 'numeric', timeZone: 'UTC' }).format(
    new Date(Date.UTC(Number(match[1]), month - 1, 1)),
  );
}

export function articleCategory(a: Pick<PublicationSummary, 'methods'>, e: Edition) {
  const t = e.tx;
  const categories = {
    experimental: t('实验研究', 'Experimental research'),
    observational: t('观察研究', 'Observational study'),
    qualitative: t('田野研究', 'Field research'),
    historical: t('史料与文本', 'Archives and texts'),
    theoretical: t('理论研究', 'Theory and interpretation'),
    synthesis: t('文献综述', 'Review article'),
  };
  return a.methods?.[0] ? categories[a.methods[0]] : t('研究论文', 'Research article');
}

export function sourceIntent(params: URLSearchParams) {
  const docId = params.get('docId');
  const projectId = params.get('projectId');
  return docId && projectId && /^[\w-]{1,128}$/.test(docId) && /^[\w-]{1,128}$/.test(projectId)
    ? { projectId, docId }
    : {};
}

export function withQuery(path: string, params: Record<string, string | undefined>) {
  const next = new URLSearchParams();
  for (const [key, value] of Object.entries(params)) {
    if (value) next.set(key, value);
  }
  return next.size ? path + '?' + next : path;
}

export function publicArticlePath(venue: string, id: string) {
  return '/press/' + encodeURIComponent(venue) + '/' + encodeURIComponent(id);
}

function intlZone(timeZone: string) {
  return /AoE|UTC[−-]12/.test(timeZone) ? 'Etc/GMT+12' : timeZone.split(' ')[0];
}

export function calendarDate(value: string, lang: Lang, timeZone: string) {
  return new Intl.DateTimeFormat(lang === 'zh' ? 'zh-CN' : 'en', {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
    timeZone: intlZone(timeZone),
  }).format(new Date(value));
}

export function calendarDeadline(value: string, lang: Lang, timeZone: string) {
  return new Intl.DateTimeFormat(lang === 'zh' ? 'zh-CN' : 'en', {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
    timeZone: intlZone(timeZone),
  }).format(new Date(value));
}

export function calendarZone(timeZone: string, t: Translate) {
  return intlZone(timeZone) === 'Etc/GMT+12'
    ? t('全球最晚时区（UTC−12）', 'Anywhere on Earth (UTC−12)')
    : intlZone(timeZone) === 'Asia/Shanghai'
      ? t('北京时间（UTC+8）', 'Beijing time (UTC+8)')
      : timeZone;
}
