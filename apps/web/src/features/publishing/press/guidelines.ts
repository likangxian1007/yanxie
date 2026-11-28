import type {
  PublishingVenueField,
  PublishingVenueFile,
  PublishingVenueProfile,
} from '@srh/shared';
import type { Edition } from './catalogue';

const trackZh: Record<string, [string, string]> = {
  replication: ['直接复现', '提交已完成的复现、目标研究、方法和对照结果。'],
  'registered-report': ['注册报告', '先提交方案申请原则性接收，再以同一稿号提交第二阶段。'],
  article: ['研究论文', '基于一手文本和可追溯版本提出解释。'],
  long: ['长文', '完整研究。正文初稿最多 8 页，终稿最多 9 页。'],
  short: ['短文', '聚焦单一研究贡献。正文初稿最多 4 页，终稿最多 5 页。'],
};

const trackEn: Record<string, [string, string]> = {
  measurement: [
    'Field measurement',
    'Report traceable in-situ measurements and the conditions behind them.',
  ],
  edition: ['Document edition', 'Explain selection, transcription and how variants are recorded.'],
  'textual-study': [
    'Source criticism',
    'Support the argument with shelfmarks, editions and pinpointed examples.',
  ],
  session: [
    'Thematic session',
    'The organizer submits a complete panel with a chair, talks and named presenters.',
  ],
  poster: [
    'Individual poster',
    'One presenter proposes a poster grounded in sources already available.',
  ],
};

const fieldEn: Record<string, [string, string]> = {
  samplingLocations: [
    'Measurement locations and conditions',
    'Identify each point, its relative position and distance, and its environmental conditions.',
  ],
  instrumentCalibration: [
    'Instruments and calibration',
    'Identify the equipment and calibrator. Supply calibration records or a verifiable method.',
  ],
  measurementPeriod: [
    'Measurement period',
    'Give the date, time zone, start and end, recording duration and sampling interval.',
  ],
  soundLevels: [
    'Sound levels and weighting',
    'Identify the dB metrics, weighting and the corresponding columns in the source data.',
  ],
  archiveLocator: [
    'Repository, shelfmark and folio',
    'Identify the repository, record group or shelfmark, and the folio, item or image number.',
  ],
  accessAndRights: [
    'Access and publication rights',
    'Distinguish research access, reviewer access and permission to publish. Document the basis for each.',
  ],
  transcription: [
    'Transcription principles',
    'Document illegible characters, supplied text, omissions, variants and the choice of base text.',
  ],
  textualVariants: [
    'Comparisons and variants',
    'Explain the relationship between versions and locate significant variants in the cited records.',
  ],
  publicAbstract: [
    'Program summary',
    'Describe the topic, argument and proposed presentation in at most 50 English words or 120 Chinese characters.',
  ],
  sourcesAndAudience: [
    'Sources and audience',
    'Identify existing sources, ways for the public to take part and the working language.',
  ],
  sessionPlan: [
    'Session plan',
    'Describe the order and timing of the talks and discussion, including the chair.',
  ],
  posterPlan: [
    'Poster plan',
    'Describe the poster’s structure and how the presenter will engage visitors.',
  ],
};

const fieldZh: Record<string, [string, string]> = {
  replicationTarget: ['目标研究与主张', '标明拟复现的研究及其具体指标、效应或主张。'],
  designAnalysis: ['设计与分析', '交代估计或判定规则、排除标准与采样或停止规则。'],
  materialsAvailability: ['材料可用性', '注明材料和方法的来源、获取条件及位置。'],
  results: ['结果与比较', '报告估计值和不确定性，比较目标研究的结果。'],
  'results-stage2': ['第二阶段结果', '报告计划内结果及不确定性，将探索性分析单列。'],
  preDataDeclaration: [
    '第一阶段数据状态',
    '交代已经收集的材料，并指出哪些结果数据尚未查看或收集。',
  ],
  deviations: ['方案偏差', '列明偏差、发生时间及理由，或说明没有偏差。'],
  stage2Materials: ['第二阶段的数据、代码和材料', '给出可访问的位置，或说明限制和可供核验的途径。'],
  editions: ['所用版本与文本见证', '注明编者、版本或档案载体及所引段落的准确位置。'],
  endnotes: ['尾注', '说明注释格式及如何把文内引文对应到版本与出处。'],
  imageRights: ['插图及权利', '说明版权方、许可或使用依据，或明确无插图。'],
  researchArea: ['研究方向', '选报最相关的领域，以便分配独立审稿人。'],
  responsibleResearch: ['负责任研究声明', '在适用时说明数据、知情同意、授权、风险及可复现性。'],
  mainTextPages: ['正文页数', '填报 PDF 正文页数，参考文献及附录另计。'],
};

const fileEn: Record<string, [string, string]> = {
  'wall-acoustics:main': [
    'Manuscript',
    'Single-anonymous review. Keep the byline on the manuscript.',
  ],
  plate: [
    'Measurement site diagram',
    'Match the measurement point IDs to the sound-level log and the conditions described in the manuscript.',
  ],
  measurement: [
    'Sound-level log',
    'Include measurement points, timestamps, metrics, weighting and source records or extraction notes.',
  ],
  'archival-evidence:main': [
    'Anonymous manuscript',
    'Remove identifying information and retain shelfmarks and folio references.',
  ],
  'title-page': [
    'Separate title page',
    'List the authors, affiliations and corresponding author for the editorial office.',
  ],
  evidence: [
    'Evidence file',
    'Provide source images, transcriptions or other materials only when permitted for peer review.',
  ],
  poster: ['Public poster', 'If accepted, upload the final version cleared for public display.'],
  permission: [
    'Permissions',
    'Supply permissions or access records when needed for the materials used.',
  ],
};

const fileZh: Record<string, [string, string]> = {
  'subject-to-recall:main': ['正文或注册方案', '上传第一阶段方案、完整的复现报告或第二阶段报告。'],
  'spare-comma:main': ['匿名主稿', '作者信息单列。修回与出版时提交可编辑的 DOCX 或 TeX。'],
  'token-gesture:main': ['全文 PDF', '送审稿应匿名。录用后恢复作者及机构署名。'],
  'title-page': ['独立署名页', '另附署名、单位与联系方式，供编辑部登记。'],
  evidence: ['数据、代码或材料记录', '说明访问路径、许可限制及可核验的途径。'],
  permission: ['插图与材料授权', '使用第三方材料时附许可或使用依据。'],
  supplement: ['匿名补充材料', '可附获准用于匿名评审的代码样例或数据。'],
};

function localized(
  rule: { label: string; help: string },
  override: [string, string] | undefined,
  lang: Edition['lang'],
) {
  const parts = rule.label.split(' / ');
  return {
    name: override?.[0] ?? parts[lang === 'en' ? parts.length - 1 : 0] ?? rule.label,
    description: override?.[1] ?? rule.help,
  };
}

export function trackText(
  track: PublishingVenueProfile['tracks'][number],
  e: Pick<Edition, 'lang'>,
) {
  return localized(
    { label: track.label, help: track.description },
    (e.lang === 'en' ? trackEn : trackZh)[track.id],
    e.lang,
  );
}

export function fieldText(rule: PublishingVenueField, e: Edition) {
  const key = rule.id === 'results' && rule.phase ? rule.id + '-' + rule.phase : rule.id;
  const dictionary = e.lang === 'en' ? fieldEn : fieldZh;
  return localized(rule, dictionary[key], e.lang);
}

export function fileText(rule: PublishingVenueFile, e: Edition) {
  const dictionary = e.lang === 'en' ? fileEn : fileZh;
  const key = e.profile.id + ':' + rule.id;
  const override =
    e.lang === 'en' && e.profile.language === 'en'
      ? undefined
      : e.lang === 'zh' && e.profile.language !== 'en'
        ? undefined
        : (dictionary[key] ?? dictionary[rule.id]);
  return localized(rule, override, e.lang);
}
