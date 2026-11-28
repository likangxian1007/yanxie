import {
  publishingVenue,
  publishingVenueProfiles,
  type PublishingStage,
  type PublishingIntakeStart,
  type PublishingProgramDraft,
} from '@srh/shared';

export const authorOffices = {
  'wall-acoustics': {
    name: '隔墙有声',
    mark: '声',
    office: '在线投稿与查稿',
    lang: 'zh',
    kind: 'wall',
    queues: ['未完成投稿', '正在处理', '待修回或核样', '归档稿件'],
    tracks: [
      { id: 'measurement', name: '声学实测', note: '校准记录、测点布置和可回查的声级数据。' },
    ],
  },
  'archival-evidence': {
    name: '有卷为凭',
    mark: '卷',
    office: '来稿卷宗',
    lang: 'zh',
    kind: 'archive',
    queues: ['待立卷', '流转中', '发还作者', '归档卷宗'],
    tracks: [
      { id: 'edition', name: '史料整理', note: '逐页著录、影像与转写、馆藏与图权说明。' },
      { id: 'textual-study', name: '档案考证', note: '从可定位的档案记录出发，逐条交代证据。' },
    ],
  },
  'subject-to-recall': {
    name: 'Subject to Recall',
    mark: 'Sr',
    office: 'Author Main Menu',
    lang: 'en',
    kind: 'recall',
    queues: [
      'Incomplete Submissions',
      'Submissions Being Processed',
      'Action Required',
      'Completed Submissions',
    ],
    tracks: [
      {
        id: 'replication',
        name: 'Direct Replication',
        note: 'Identify the original study and document what was repeated.',
      },
      {
        id: 'registered-report',
        name: 'Registered Report',
        note: 'Submit the protocol for in-principle acceptance before submitting results.',
      },
    ],
  },
  'spare-comma': {
    name: 'The Spare Comma',
    mark: ',',
    office: 'Author Dashboard',
    lang: 'en',
    kind: 'comma',
    queues: [
      'Unsubmitted Manuscripts',
      'Submitted Manuscripts',
      'Manuscripts with Decisions',
      'Archived Manuscripts',
    ],
    tracks: [
      {
        id: 'article',
        name: 'Research Article',
        note: 'Upload the anonymous main document and a separate title page. Identify your edition and notes.',
      },
    ],
  },
  'token-gesture': {
    name: 'Token Gesture',
    mark: 'TG',
    office: 'Author Console',
    lang: 'en',
    kind: 'token',
    queues: ['Unsubmitted', 'Active reviews', 'Author tasks', 'Completed'],
    tracks: [
      {
        id: 'long',
        name: 'Long Paper',
        note: 'Submit a full study with a reproducible evaluation.',
      },
      {
        id: 'short',
        name: 'Short Paper',
        note: 'Submit a compact study with a focused result and evidence.',
      },
    ],
  },
  'street-history': {
    name: '街谈巷史',
    mark: '巷',
    office: '年会提案系统',
    lang: 'zh',
    kind: 'street',
    queues: ['未完成', '委员会处理中', '待修改或核对议程', '已归档'],
    tracks: [
      { id: 'session', name: '专题整场', note: '由组织者提交，填写主持人和各分报告人。' },
      { id: 'poster', name: '个人海报', note: '由展示者本人提交，核对图版与展示材料。' },
    ],
  },
} as const;

export type AuthorVenueId = keyof typeof authorOffices;
export type AuthorOffice = (typeof authorOffices)[AuthorVenueId];
export const authorVenue = (id: string): AuthorVenueId | undefined =>
  Object.hasOwn(authorOffices, id) ? (id as AuthorVenueId) : undefined;
export function legacyAuthorVenue(id: string) {
  const successor = publishingVenueProfiles.find((profile) => profile.legacyId === id);
  return successor ? authorVenue(successor.id) : undefined;
}

export const officeText = (office: AuthorOffice, chinese: string, english: string) =>
  office.lang === 'zh' ? chinese : english;

export function publishingVenueName(id: string) {
  const canonical = authorVenue(id);
  return canonical ? authorOffices[canonical].name : (publishingVenue(id)?.name ?? id);
}

export function authorVenueHref(venue: AuthorVenueId, tail = '', source?: URLSearchParams) {
  const params = new URLSearchParams();
  const project = source?.get('projectId');
  const document = source?.get('docId');
  if (project) {
    params.set('projectId', project);
    if (document) params.set('docId', document);
  }
  const track = source?.get('type');
  if (track) params.set('type', track);
  return '/submit/' + venue + tail + (params.size ? '?' + params : '');
}

export function authorManuscriptHref(s: {
  id: string;
  venue: string;
  stage?: PublishingStage;
  manuscriptNumber?: string;
}) {
  const venue = authorVenue(s.venue);
  const id = encodeURIComponent(s.id);
  const intake = s.stage === 'draft' && !s.manuscriptNumber;
  return venue
    ? authorVenueHref(venue, (intake ? '/intake/' : '/manuscripts/') + id)
    : '/publishing/submissions/' + id;
}

const phases: Record<string, [zh: string, en: string]> = {
  draft: ['未完成投稿', 'Incomplete submission'],
  screening: ['编辑初筛', 'Editorial screening'],
  reviewing: ['评阅中', 'Under review'],
  response: ['待作者答复', 'Awaiting author response'],
  reassessing: ['评阅复议', 'Reassessment'],
  revision: ['待修回', 'Revision requested'],
  rolling_ready: ['评审轮次已完成', 'Reviews complete'],
  transfer_offered: ['建议转刊', 'Transfer offered'],
  in_principle: ['原则性录用', 'In-principle acceptance · Stage 2 due'],
  accepted: ['已录用', 'Accepted'],
  proof: ['校样待核', 'Proof approval'],
  published: ['已发布', 'Published'],
  rejected: ['未录用', 'Declined'],
  withdrawn: ['已撤回', 'Withdrawn'],
};

export function officeStage(office: AuthorOffice, stage: PublishingStage) {
  if (office.kind === 'street') {
    if (stage === 'proof') return '议程与展示校样待核';
    if (stage === 'reviewing' || stage === 'screening') return '程序委员会审议';
    if (stage === 'accepted') return '提案入选';
  }
  if (office.kind === 'archive') {
    if (stage === 'draft') return '未立卷';
    if (stage === 'reviewing') return '匿名审读';
  }
  if (office.kind === 'comma' && stage === 'reviewing') return 'Awaiting reviewer reports';
  if (office.kind === 'token' && stage === 'response') return 'Author discussion';
  return phases[stage]?.[office.lang === 'zh' ? 0 : 1] ?? stage;
}

export const authorQueueIndex = (stage: PublishingStage) => {
  if (stage === 'draft') return 0;
  if (
    ['revision', 'response', 'rolling_ready', 'in_principle', 'accepted', 'proof'].includes(stage)
  )
    return 2;
  if (['published', 'rejected', 'withdrawn', 'transfer_offered'].includes(stage)) return 3;
  return 1;
};

export type StartingAuthorDraft = PublishingIntakeStart & { title?: string };

function compactProgram(program: PublishingProgramDraft | undefined) {
  if (!program) return undefined;
  const organizer = program.organizer?.trim();
  const chair = program.chair?.trim();
  const presenter = program.presenter?.trim();
  const presentations = program.presentations
    ?.map((item) => ({
      title: item.title.trim(),
      presenters: item.presenters.map((name) => name.trim()).filter(Boolean),
      abstract: item.abstract.trim(),
    }))
    .filter((item) => item.title || item.presenters.length || item.abstract);
  return organizer || chair || presenter || presentations?.length
    ? {
        organizer: organizer || undefined,
        chair: chair || undefined,
        presenter: presenter || undefined,
        presentations: presentations?.length ? presentations : undefined,
      }
    : undefined;
}

export function submissionStartingFields({
  abstract,
  fields,
  anonymity,
  program,
  language,
}: StartingAuthorDraft) {
  const filledFields = Object.fromEntries(
    Object.entries(fields ?? {})
      .map(([key, value]) => [key, value.trim()])
      .filter(([, value]) => value),
  );
  const filledProgram = compactProgram(program);
  return abstract?.trim() ||
    Object.keys(filledFields).length ||
    anonymity ||
    filledProgram ||
    language
    ? {
        abstract: abstract?.trim() || undefined,
        fields: Object.keys(filledFields).length ? filledFields : undefined,
        anonymity,
        program: filledProgram,
        language,
      }
    : undefined;
}

export function venueDate(venue: AuthorVenueId, instant: string) {
  if (venue !== 'token-gesture')
    return new Date(instant).toLocaleString('zh-CN', {
      timeZone: 'Asia/Shanghai',
      dateStyle: 'medium',
      timeStyle: 'short',
    });
  const aoe = new Date(Date.parse(instant) - 12 * 60 * 60 * 1000);
  return aoe.toLocaleString('en', { timeZone: 'UTC', dateStyle: 'medium', timeStyle: 'short' });
}
