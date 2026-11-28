import {
  type PublishingStage,
  type PublishingMethod,
  type PublishingVenue,
  type PublishingSubmission,
  publishingMethods,
} from '@srh/shared';
import { tr, getLang } from '@/lib/i18n';

export const stageName: Record<PublishingStage, string> = {
  draft: tr('准备稿件'),
  transfer_offered: tr('建议转刊'),
  screening: tr('编辑初筛'),
  reviewing: tr('外审中'),
  response: tr('等待作者回复'),
  reassessing: tr('评审复议'),
  revision: tr('等待修回'),
  rolling_ready: tr('滚动评审已完成'),
  accepted: tr('已录用'),
  in_principle: tr('原则性录用，待提交第二阶段'),
  proof: tr('校样确认中'),
  published: tr('已发表'),
  rejected: tr('已退稿'),
  withdrawn: tr('已撤回'),
};
const methodEn: Record<PublishingMethod, string> = {
  experimental: 'Experimental & computational',
  observational: 'Survey & observation',
  qualitative: 'Interviews & fieldwork',
  historical: 'Historical & textual',
  theoretical: 'Theory & derivation',
  synthesis: 'Literature synthesis',
};
export const methodName = (m: PublishingMethod) =>
  getLang() === 'en' ? methodEn[m] : publishingMethods[m];
export const kindName = (v: PublishingVenue) =>
  v.kind === 'journal' ? tr('期刊') : v.kind === 'conference' ? tr('会议') : tr('论坛');
export const languageName = (language: PublishingVenue['language']) =>
  language === 'zh' ? tr('中文') : language === 'en' ? tr('英文') : tr('中文或英文');
export const presentationName = (p: PublishingSubmission['presentation']) =>
  ({
    article: tr('期刊文章'),
    'full-paper': tr('会议长文'),
    poster: tr('海报'),
    talk: tr('专题报告'),
  })[p];
export const venueGuide: Record<string, { scope: string; criteria: string; flow: string }> = {
  'limited-observations': {
    scope: tr('刊载边界清楚的观察、工程实测与有信息量的小样本结果。'),
    criteria: tr('交代测量条件、样本来源、误差与结果可推广的范围。'),
    flow: tr('编辑初筛、匿名外审、作者回信与修回。'),
  },
  'field-and-folio': {
    scope: tr('围绕口述史、田野材料、档案与文本展开有出处的细读。'),
    criteria: tr('引文需定位到材料或版本，说明研究者的位置，并讨论相抵触的解释。'),
    flow: tr('编辑先看材料与题目是否契合，再由独立评审阅读全文。'),
  },
  'modest-results': {
    scope: tr('征集可复核的测量、复现研究与零结果。'),
    criteria: tr('交代检验能力、不确定度、复现条件及材料可用性。'),
    flow: tr('英文投稿，评审关注结论的边界与验证路径。'),
  },
  'contexts-counterarguments': {
    scope: tr('关注社会理论、历史解释、比较研究与反例。'),
    criteria: tr('明确语境、概念与材料，回应最有力的反驳。'),
    flow: tr('英文投稿，作者在修回时可坚持原论点并说明理由。'),
  },
  'nonobvious-conference': {
    scope: tr('征集中英文跨学科长文，安排匿名评议、作者答辩和展示。'),
    criteria: tr('说明问题为何值得研究，并提交可供评审定位的发现与限制。'),
    flow: tr('先登记摘要，再提交全文。可采用直接投稿或滚动评审后承诺投稿。'),
  },
  'second-look-forum': {
    scope: tr('征集对既有材料的重新分析，以及适合讨论的专题报告和海报。'),
    criteria: tr('标明材料来历、已有工作、重新分析的结果与展示计划。'),
    flow: tr('从材料和摘要出发，按编辑来信准备专题报告或海报。'),
  },
};

export function displayManuscriptNumber(
  s: Pick<PublishingSubmission, 'id' | 'stage' | 'manuscriptNumber'>,
) {
  if (s.manuscriptNumber) return s.manuscriptNumber;
  const short = s.id.replace(/^[a-z]+-/i, '').slice(0, 8);
  return s.stage === 'draft'
    ? tr('未完成 {code}', { code: short })
    : tr('稿件 {code}', { code: short });
}

export function manuscriptFieldName(field: string) {
  const [name, index] = field.split('.');
  const labels: Record<string, string> = {
    title: tr('标题'),
    abstract: tr('摘要'),
    secondaryAbstract: tr('英文摘要'),
    body: tr('正文'),
    methods: tr('研究方法'),
    language: tr('稿件语言'),
    authors: tr('作者'),
    poster: tr('展示海报'),
    mainFile: tr('稿件原件'),
    references: tr('参考文献'),
    supplements: tr('补充材料'),
  };
  const label = labels[name ?? ''] ?? field;
  return index && /^\d+$/.test(index) ? label + ' [' + (Number(index) + 1) + ']' : label;
}
