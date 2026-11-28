import { z } from 'zod';
import {
  PublishingVenueData,
  publishingVenueProfile,
  type PublishingProgram,
} from './publishing-venues';
import type {
  PublishingFileEntry,
  PublishingFileRole,
  PublishingFileSet,
  PublishingPacket,
} from './publishing-packets';

export const PublishingMethod = z.enum([
  'experimental',
  'observational',
  'qualitative',
  'historical',
  'theoretical',
  'synthesis',
]);
export type PublishingMethod = z.infer<typeof PublishingMethod>;
export const publishingMethods: Record<PublishingMethod, string> = {
  experimental: '实验、工程与计算',
  observational: '调查与观察',
  qualitative: '访谈与田野',
  historical: '史料与文本',
  theoretical: '理论与推导',
  synthesis: '文献综述',
};
export interface PublishingVenue {
  id: string;
  name: string;
  language: 'zh' | 'en' | 'both';
  kind: 'journal' | 'conference' | 'forum';
  brief: string;
  template: string;
  code: string;
  ruleVersion: string;
}
export const publishingVenues: PublishingVenue[] = [
  {
    id: 'limited-observations',
    name: '有限观察',
    language: 'zh',
    kind: 'journal',
    code: 'LO',
    brief: '自然观察、工程实测、小样本调查与负结果。',
    template: '## 研究问题\n\n## 条件与方法\n\n## 观察结果\n\n## 适用范围\n\n',
    ruleVersion: '1',
  },
  {
    id: 'field-and-folio',
    name: '田野与故纸',
    language: 'zh',
    kind: 'journal',
    code: 'FF',
    brief: '口述史、民族志、档案辨析与文本细读。',
    template: '## 问题与语境\n\n## 材料与版本\n\n## 分析\n\n## 不同解释\n\n',
    ruleVersion: '1',
  },
  {
    id: 'modest-results',
    name: 'Journal of Modest Results',
    language: 'en',
    kind: 'journal',
    code: 'JMR',
    brief: 'Measurements, replication and informative null results.',
    template:
      '## Question\n\n## Methods\n\n## Results\n\n## Limitations\n\n## Material availability\n\n',
    ruleVersion: '1',
  },
  {
    id: 'contexts-counterarguments',
    name: 'Contexts & Counterarguments',
    language: 'en',
    kind: 'journal',
    code: 'CCA',
    brief: 'Interpretation, social theory, comparison and counterexamples.',
    template: '## Question\n\n## Sources and assumptions\n\n## Argument\n\n## Counterarguments\n\n',
    ruleVersion: '1',
  },
  {
    id: 'nonobvious-conference',
    name: '非显然问题国际会议',
    language: 'both',
    kind: 'conference',
    code: 'NOQ',
    brief: '跨学科全文、作者答辩与海报。',
    template:
      '## Question / 问题\n\n## Approach / 方法\n\n## Findings / 发现\n\n## Scope / 边界\n\n',
    ruleVersion: '1',
  },
  {
    id: 'second-look-forum',
    name: '再议论坛',
    language: 'both',
    kind: 'forum',
    code: 'SLF',
    brief: '以已有材料申请专题报告或海报展示。',
    template:
      '## 专题问题 / Question\n\n## 已有材料 / Materials\n\n## 初步发现 / Findings\n\n## 展示安排 / Presentation\n\n',
    ruleVersion: '1',
  },
];
export function publishingVenue(id: string) {
  return publishingVenueProfile(id) ?? publishingVenues.find((v) => v.id === id);
}
export const creditRoles = [
  'Conceptualization',
  'Data curation',
  'Formal analysis',
  'Funding acquisition',
  'Investigation',
  'Methodology',
  'Project administration',
  'Resources',
  'Software',
  'Supervision',
  'Validation',
  'Visualization',
  'Writing – original draft',
  'Writing – review & editing',
] as const;
const short = z.string().trim().max(500);
const reference = z.object({
  title: short,
  authors: short,
  year: z.string().max(20),
  locator: short,
  doi: z.string().max(180),
  excerpt: z.string().max(5000),
});
const asset = z.object({
  id: z.string().regex(/^[a-f0-9]{64}$/),
  name: z.string().trim().min(1).max(180),
  bytes: z
    .number()
    .int()
    .positive()
    .max(12 * 1024 * 1024),
});
export type PublishingAsset = z.infer<typeof asset>;
const supplement = z.object({
  file: asset.optional(),
  title: short,
  text: z.string().max(24000),
  publish: z.boolean(),
});
export const PublishingDraft = z.object({
  venueData: PublishingVenueData.optional(),
  mainFile: asset.optional(),
  title: short,
  abstract: z.string().max(6000),
  secondaryAbstract: z.string().max(6000).optional(),
  body: z.string().max(90000),
  methods: z.array(PublishingMethod).min(1).max(6),
  language: z.enum(['zh', 'en']),
  references: z.array(reference).max(80),
  supplements: z.array(supplement).max(12),
  poster: z.string().max(14000),
});
export type PublishingDraft = z.infer<typeof PublishingDraft>;
export const PublishingAuthorInput = z.object({
  email: z
    .email()
    .max(254)
    .transform((s) => s.trim().toLowerCase()),
  name: short.min(1),
  affiliations: z.array(short).max(8),
  roles: z.array(z.enum(creditRoles)).max(14),
  equalFirst: z.boolean(),
  corresponding: z.boolean(),
  contact: z.boolean(),
});
export type PublishingAuthorInput = z.infer<typeof PublishingAuthorInput>;
export interface PublishingAuthor extends PublishingAuthorInput {
  userId: string | null;
  approved: boolean;
  proofApproved: boolean;
}
export const publishingStages = [
  'draft',
  'screening',
  'reviewing',
  'response',
  'reassessing',
  'revision',
  'rolling_ready',
  'transfer_offered',
  'accepted',
  'proof',
  'published',
  'rejected',
  'withdrawn',
  'in_principle',
] as const;
export type PublishingStage = (typeof publishingStages)[number];
export interface PublishingIssue {
  field: string;
  level: 'error' | 'warning';
  message: string;
}
export interface CitationCheck {
  index: number;
  metadata: 'matched' | 'mismatch' | 'unverified';
  source: 'located' | 'unverified';
  note: string;
}
export interface PublishingVersion {
  packet?: PublishingPacket;
  fileEntries?: PublishingFileEntry[];
  editorial?: { ruleVersion?: string; rrStage?: 1 | 2; batchId?: string };
  number: number;
  kind: 'submission' | 'revision' | 'proof';
  citationChecks?: CitationCheck[];
  draft: PublishingDraft;
  authors: PublishingAuthorInput[];
  createdAt: string;
}
export interface ReviewFinding {
  field: string;
  quote: string;
  effect: string;
  request: string;
  severity: 'major' | 'minor' | 'question';
}
export interface CitationAssessment {
  index: number;
  claimQuote: string;
  sourceQuote: string;
  verdict: 'supports' | 'contradicts' | 'uncertain';
  reason: string;
}
export interface PublishingReview {
  citations?: CitationAssessment[];
  seat: string;
  version: number;
  claim: string;
  findings: ReviewFinding[];
  recommendation: 'accept' | 'minor' | 'major' | 'reject';
  score: number;
  confidence: number;
  reason: string;
}
export interface PublishingLetter {
  signature?: string;
  suggestedVenue?: string;
  delivery?: 'pending' | 'retrying' | 'sent';
  id: string;
  subject: string;
  body: string;
  createdAt: string;
  version: number;
}
export interface PublishingEditorial {
  contract: '2';
  ruleVersion?: string;
  rrStage?: 1 | 2;
  batchId?: string;
  reviewedVersion?: number;
  committedVersion?: number;
  acceptedProtocolVersion?: number;
  acceptedVersion?: number;
  comments: { version: number; seat: string; text: string; createdAt: string }[];
  reviewUpdates: {
    version: number;
    seat: string;
    previous: PublishingReview;
    reason: string;
    createdAt: string;
  }[];
  metaReviews: { version: number; text: string; createdAt: string }[];
}
export interface PublishingSubmission {
  intakeFingerprint?: string;
  editorial?: PublishingEditorial;
  files?: PublishingFileSet;
  manuscriptNumber?: string;
  id: string;
  projectId: string | null;
  venue: string;
  revision: number;
  stage: PublishingStage;
  draft: PublishingDraft;
  authors: PublishingAuthor[];
  pendingAuthors: PublishingAuthor[] | null;
  rosterApprovals: string[];
  authorHistory?: { at: string; before: string[]; after: string[]; confirmations: string[] }[];
  versions: PublishingVersion[];
  reviews: PublishingReview[];
  letters: PublishingLetter[];
  references: CitationCheck[];
  response: string;
  responses: { version: number; text: string; newEvidence?: string; at: string }[];
  dueAt: string | null;
  mode: 'direct' | 'rolling';
  presentation: 'article' | 'full-paper' | 'poster' | 'talk';
  abstractRegistered: boolean;
  registeredAbstract?: { title: string; text: string; registeredAt: string };
}
export interface PublishedArticle {
  program?: PublishingProgram;
  manuscriptNumber?: string;
  mainFile?: PublishingAsset;
  id: string;
  venue: string;
  title: string;
  abstract: string;
  secondaryAbstract?: string;
  body: string;
  methods: PublishingMethod[];
  authors: Omit<PublishingAuthorInput, 'email' | 'contact'>[];
  references: Omit<PublishingDraft['references'][number], 'excerpt'>[];
  supplements: { title: string; text: string; file?: PublishingAsset; role?: PublishingFileRole }[];
  poster: string;
  publishedAt: string;
  issue: string;
  presentation: PublishingSubmission['presentation'];
}
export type PublicationSummary = Pick<
  PublishedArticle,
  | 'id'
  | 'manuscriptNumber'
  | 'venue'
  | 'title'
  | 'abstract'
  | 'publishedAt'
  | 'issue'
  | 'presentation'
  | 'authors'
  | 'methods'
  | 'program'
> & { hasPoster?: boolean };
export type SubmissionSummary = Pick<
  PublishingSubmission,
  'id' | 'manuscriptNumber' | 'venue' | 'stage' | 'dueAt'
> & {
  title: string;
  editorial?: Pick<PublishingEditorial, 'batchId' | 'rrStage' | 'reviewedVersion'>;
};
export const PublishingAction = z.enum([
  'register-abstract',
  'approve-roster',
  'submit',
  'respond',
  'prepare-proof',
  'approve-proof',
  'publish',
  'withdraw',
  'resubmit',
  'commit',
  'approve-change',
  'cancel-change',
  'official-comment',
  'close-response',
]);
export type PublishingAction = z.infer<typeof PublishingAction>;

export function publicationCitations(
  venue: PublishingVenue,
  article: PublishedArticle,
  pdf?: string,
): [string, string][] {
  const tags: [string, string][] = [
    ['citation_title', article.title],
    ['citation_publication_date', article.publishedAt.slice(0, 10).replaceAll('-', '/')],
    [venue.kind === 'journal' ? 'citation_journal_title' : 'citation_conference_title', venue.name],
    ...article.authors.map((author): [string, string] => ['citation_author', author.name]),
  ];
  if (venue.kind === 'journal') tags.push(['citation_issue', article.issue]);
  if (pdf) tags.push(['citation_pdf_url', pdf]);
  return tags;
}
