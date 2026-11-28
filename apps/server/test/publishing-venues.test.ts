import { createSubmission } from '../src/modules/publishing/service';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  publishingVenueBatch,
  publishingVenueProfile,
  type PublishedArticle,
  type PublishingAction,
  type PublishingFileRole,
  type PublishingSubmission,
  type PublishingVenueData,
} from '@srh/shared';
import * as llm from '../src/modules/collab-common/llm';
import * as files from '../src/modules/publishing/publication-files';
import { flushPublishing } from '../src/modules/publishing/pump';
import { setMailSenderForTests } from '../src/mail';
import { makeApp, signup, type Session, type TestApp } from './helpers';
import { tinyPdf } from './library/util';

const base = '/publishing';
const instant = '2026-11-24T12:00:00.000Z';
const privateText = 'UNAPPROVED_WORKING_COPY';
const approvedSource = '档案明确记载五次定位相同的现场观察。';
const reviewZh =
  '经作者核准的研究记录：两间阅览室在五天同一时段出现稳定的差异。本页列出这五天的观测及其适用范围。';
const reviewEn =
  'An approved record of repeated visits shows a consistent difference between the two rooms over five evenings.';
const docxFixture = Buffer.concat([Buffer.from([80, 75, 3, 4]), Buffer.from('docx fixture')]);
let app: TestApp;
let owner: Session;
let s: PublishingSubmission;
let calls: {
  seat?: string;
  phase?: string;
  version: number;
  brief?: string;
  stagePolicy?: string;
  acceptedProtocol?: { version: number };
}[];

const route = () => base + '/submissions/' + s.id;
const publicRoute = () => '/api/v1' + base + '/venues/' + s.venue + '/articles/' + s.id;
const pdf = (text: string) => tinyPdf([[{ x: 80, y: 680, size: 13, text }]]);

async function start(venue: string, track?: string) {
  s = await createSubmission(
    app.app.ctx,
    owner.user,
    venue,
    null,
    'direct',
    'Five-evening records',
    '',
    {
      canonical: true,
      track,
    },
  );
  const profile = publishingVenueProfile(venue)!;
  const fields = Object.fromEntries(
    profile.fields
      .filter(
        (field) =>
          (!field.tracks || field.tracks.includes(s.draft.venueData!.track)) &&
          field.phase !== 'stage2',
      )
      .map((field) => [
        field.id,
        '可定位的五次同一时段记录 / Traceable records from five repeat visits',
      ]),
  );
  if (venue === 'token-gesture') fields.mainTextPages = '1';
  if (venue === 'street-history')
    fields.publicAbstract = '五个傍晚的阅览室观察，以及可供公众讨论的问题。';
  const zh = profile.language !== 'en';
  await edit({
    body: privateText,
    abstract: zh ? reviewZh : reviewEn,
    references: ['archival-evidence', 'spare-comma'].includes(venue)
      ? [
          {
            title: 'Evening register',
            authors: 'Local Archive',
            year: '1971',
            locator: 'Box 1, folio 2r',
            doi: '',
            excerpt: 'PRIVATE_EXCERPT',
          },
        ]
      : [],
    venueData: { ...s.draft.venueData!, fields },
  });
  await act('approve-roster');
}

async function changeData(patch: Partial<PublishingVenueData>) {
  await edit({ venueData: { ...s.draft.venueData!, ...patch } });
}

async function edit(patch: Partial<PublishingSubmission['draft']>) {
  const response = await owner.req('PUT', route() + '/draft', {
    baseVersion: s.revision,
    draft: { ...s.draft, ...patch },
  });
  expect(response.statusCode, response.body).toBe(200);
  s = response.json();
}

async function act(action: PublishingAction, input: Record<string, unknown> = {}, status = 200) {
  const response = await owner.req('POST', route() + '/actions', {
    action,
    baseVersion: s.revision,
    ...input,
  });
  expect(response.statusCode, response.body).toBe(status);
  if (status === 200) s = response.json();
  return response;
}

async function upload(role: PublishingFileRole, name: string, data: Buffer, status = 200) {
  const boundary = 'srh-editorial-flow-fixture';
  const response = await app.app.inject({
    method: 'POST',
    url: '/api/v1' + route() + '/files?baseVersion=' + s.revision + '&role=' + role,
    headers: { cookie: owner.cookie, 'content-type': 'multipart/form-data; boundary=' + boundary },
    payload: Buffer.concat([
      Buffer.from(
        '--' +
          boundary +
          '\r\nContent-Disposition: form-data; name="file"; filename="' +
          name +
          '"\r\nContent-Type: application/octet-stream\r\n\r\n',
      ),
      data,
      Buffer.from('\r\n--' + boundary + '--\r\n'),
    ]),
  });
  expect(response.statusCode, response.body).toBe(status);
  if (status === 200) s = response.json();
}

async function share(role: PublishingFileRole) {
  const response = await owner.req('PUT', route() + '/files', {
    baseVersion: s.revision,
    entries: s.files!.entries.map((entry) => ({
      id: entry.asset.id,
      publish: entry.role === role,
    })),
  });
  expect(response.statusCode, response.body).toBe(200);
  s = response.json();
}

async function preview(approve = true) {
  const response = await owner.req('POST', route() + '/packet', { baseVersion: s.revision });
  expect(response.statusCode, response.body).toBe(200);
  s = response.json();
  if (!approve) return;
  const confirmed = await owner.req('POST', route() + '/packet/approve', {
    baseVersion: s.revision,
    fingerprint: s.files!.packet!.fingerprint,
  });
  expect(confirmed.statusCode, confirmed.body).toBe(200);
  s = confirmed.json();
}

async function tick(at = s.dueAt!) {
  const now = new Date(at);
  vi.setSystemTime(now);
  await flushPublishing(app.app.ctx, app.app.log, now);
  const response = await owner.req('GET', route());
  expect(response.statusCode, response.body).toBe(200);
  s = response.json();
}

async function journalReview(expectedStage: 'accepted' | 'in_principle' = 'accepted') {
  await tick();
  expect(s.stage).toBe('reviewing');
  await tick();
  expect(s.stage).toBe('response');
  await act('respond', { text: 'We clarified the material already submitted in the frozen file.' });
  await tick();
  expect(s.stage).toBe(expectedStage);
}

async function publish(): Promise<PublishedArticle> {
  await preview();
  await act('prepare-proof');
  expect(s.versions.at(-1)?.packet?.purpose).toBe('proof');
  await act('publish', {}, 409);
  await act('approve-proof');
  await act('publish');
  const response = await app.app.inject({ url: publicRoute() });
  expect(response.statusCode, response.body).toBe(200);
  return response.json();
}

describe('独立刊会的投稿和出版', () => {
  beforeAll(async () => {
    app = await makeApp({ RESEND_API_KEY: 'isolated-test-sender' });
  }, 60000);
  afterAll(async () => {
    await app.close();
  });
  beforeEach(async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date(instant));
    owner = await signup(app.app, 'Lin On-site');
    calls = [];
    setMailSenderForTests((message) => {
      expect(message.subject + message.text).not.toContain('模拟');
    });
    vi.spyOn(files, 'buildReviewPacket').mockImplementation(async (_ctx, state) => {
      return {
        fingerprint: files.packetFingerprint(state),
        purpose: files.packetPurpose(state),
        pdf: { id: 'a'.repeat(64), name: 'approved.pdf', bytes: 100 },
        text:
          state.venue === 'archival-evidence'
            ? reviewZh + '\n' + approvedSource
            : state.draft.language === 'zh'
              ? reviewZh
              : reviewEn,
        pages: 1,
      };
    });
    vi.spyOn(llm, 'completeText').mockImplementation(async (_ctx, input) => {
      const record = JSON.parse(input.user);
      calls.push(record);
      expect(input.user).not.toContain(privateText);
      expect(input.user).not.toContain('PRIVATE_EXCERPT');
      expect(input.user).not.toContain(owner.user.email);
      if (record.proposed)
        return JSON.stringify({
          claimId: 0,
          sourceId: 0,
          verdict: 'supports',
          reason: 'The located entries cover the recorded visits.',
        });
      if (record.seat) {
        const addressed = record.officialComments?.length > 0;
        return JSON.stringify({
          version: record.version,
          claim: 'The submission concerns five bounded visits.',
          findings: [
            {
              field: 'body',
              quote: '@body:0',
              effect: 'Bounds the evidence.',
              request: 'Maintain the scope.',
              severity: 'minor',
            },
          ],
          recommendation: 'accept',
          score: addressed ? 5 : 4,
          confidence: 4,
          reason: addressed
            ? 'The reply resolved the remaining concern.'
            : 'The evidence fits the claim.',
          ...(record.citationTask
            ? {
                citations: [
                  {
                    index: 1,
                    claimQuote: '@body:0',
                    sourceQuote: '@source.1:0',
                    verdict: 'supports',
                    reason: 'The archived evidence covers exactly five visits.',
                  },
                ],
              }
            : {}),
        });
      }
      if (record.phase)
        return JSON.stringify({
          version: record.version,
          verdict: 'accept',
          blockers: [],
          letter: 'The evidence supports the scope and the requested format.',
          dispute: '',
          presentation: 'talk',
        });
      return JSON.stringify({
        verdict: 'send',
        reason: 'The material is ready for expert review.',
        claims: ['Five visits.'],
        assignments: ['Research contribution', 'Research design', 'Research evidence'],
      });
    });
  });
  afterEach(() => {
    setMailSenderForTests(null);
    vi.restoreAllMocks();
    vi.useRealTimers();
  });

  it('历史草稿须由投稿联系人显式采纳新规则，稿件资源 ID 保持稳定', async () => {
    const retired = await owner.req('POST', base + '/submissions', {
      venue: 'limited-observations',
    });
    expect(retired.statusCode).toBe(422);
    expect(retired.json().error.details.href).toBe('/submit/wall-acoustics');
    s = await createSubmission(
      app.app.ctx,
      owner.user,
      'limited-observations',
      null,
      'direct',
      '历史草稿',
      '实际记录的五个观测日期和两个站点，已经将备注与测量时间逐项对应。',
    );
    expect(s.editorial).toBeUndefined();
    const oldId = s.id;
    const stranger = await signup(app.app, 'Another author');
    const blocked = await stranger.req('POST', route() + '/adopt-venue', {
      baseVersion: s.revision,
    });
    expect(blocked.statusCode).toBe(404);
    const migrated = await owner.req('POST', route() + '/adopt-venue', { baseVersion: s.revision });
    expect(migrated.statusCode, migrated.body).toBe(200);
    s = migrated.json();
    expect(s.id).toBe(oldId);
    expect(s.venue).toBe('wall-acoustics');
    expect(s.draft.title).toBe('历史草稿');
    expect(s.editorial?.contract).toBe('2');
    const list = await owner.req('GET', base + '/submissions?venue=wall-acoustics');
    expect(list.json()).toEqual([expect.objectContaining({ id: oldId, venue: 'wall-acoustics' })]);
    const legacyEndpoint = await owner.req('POST', base + '/submissions', {
      venue: 'wall-acoustics',
    });
    expect(legacyEndpoint.statusCode).toBe(422);
  });

  it('隔墙有声要求单盲 Word、测点图、校准说明和声级记录', async () => {
    const unauthorized = await app.app.inject({
      method: 'POST',
      url: '/api/v1' + base + '/venues/wall-acoustics/submissions',
      payload: {},
    });
    expect(unauthorized.statusCode).toBe(401);
    await start('wall-acoustics');
    expect(s.draft.venueData!.anonymity).toBe('single');
    await upload('main', 'observations.pdf', pdf('observations'), 422);
    await upload('main', 'observations.docx', docxFixture);
    await upload('plate', 'positions.pdf', pdf('locations'));
    const missing = await act('submit', {}, 422);
    expect(missing.json().error.details.issues).toEqual(
      expect.arrayContaining([expect.objectContaining({ field: 'files.measurement' })]),
    );
    await upload('measurement', 'sound.csv', Buffer.from('station,LAeq\nA,35'));
    await preview(false);
    await act('submit', {}, 422);
    await preview();
    const confirmed = s.files!.packet!.approvedAt;
    await edit({});
    expect(s.files!.packet?.approvedAt).toBe(confirmed);
    await edit({ title: 'Updated sound-level observations' });
    expect(s.files!.packet).toBeUndefined();
    await act('submit', {}, 422);
    await preview();
    await act('submit');
    await journalReview();
    expect(new Set(calls.filter((call) => call.seat).map((call) => call.seat))).toEqual(
      new Set(['site-acoustics', 'instrumentation', 'evidence']),
    );
    expect(s.versions[0]?.draft.body).toBe(reviewZh);
    expect(s.versions[0]?.fileEntries).toHaveLength(3);
    expect((await publish()).body).toBe(reviewZh);
  });

  it('有卷为凭隔离署名与许可件，并在公开档案影像前要求授权', async () => {
    await start('archival-evidence', 'edition');
    await edit({
      references: [
        ...s.draft.references,
        { ...s.draft.references[0]!, title: 'Approved archive excerpt', excerpt: approvedSource },
      ],
    });
    await upload('main', 'edition.pdf', pdf('Anonymous edition'));
    await upload('evidence', 'folio.pdf', pdf('Archival witness'));
    await preview();
    const missing = await act('submit', {}, 422);
    expect(missing.json().error.details.issues).toEqual(
      expect.arrayContaining([expect.objectContaining({ field: 'files.title-page' })]),
    );
    await upload('title-page', 'title-page.pdf', pdf('CONFIDENTIAL_AUTHOR_PAGE'));
    await preview();
    await act('submit');
    await journalReview();
    expect(s.reviews.find((review) => review.seat === 'evidence')?.citations?.[0]).toMatchObject({
      index: 1,
      sourceQuote: approvedSource,
      verdict: 'supports',
    });
    await share('evidence');
    await preview();
    const permission = await act('prepare-proof', {}, 422);
    expect(permission.json().error.details.issues).toEqual(
      expect.arrayContaining([expect.objectContaining({ field: 'files.permission' })]),
    );
    await upload('permission', 'rights.pdf', pdf('PRIVATE_PERMISSION_RECORD'));
    const article = await publish();
    expect(article.supplements.map(({ title }) => title)).toEqual(['folio.pdf']);
    expect(JSON.stringify(article)).not.toContain('title-page.pdf');
    expect(JSON.stringify(article)).not.toContain('rights.pdf');
    expect(new Set(calls.filter((call) => call.seat).map((call) => call.seat))).toEqual(
      new Set(['provenance', 'textual-scholarship', 'evidence']),
    );
  });

  it('Subject to Recall 原则录用冻结协议，经同一稿号送审实际偏离和结果', async () => {
    await start('subject-to-recall', 'registered-report');
    await changeData({ anonymity: 'single' });
    await upload('main', 'registered-protocol.pdf', pdf('Registered protocol'));
    await preview();
    await act('submit');
    const number = s.manuscriptNumber;
    await journalReview('in_principle');
    const protocol = s.editorial!.acceptedProtocolVersion;
    expect(protocol).toBe(2);
    await act('prepare-proof', {}, 409);
    await upload('main', 'complete-report.pdf', pdf('Stage 2 measured outcomes'));
    await preview();
    const incomplete = await act('submit', {}, 422);
    expect(incomplete.json().error.details.issues).toEqual(
      expect.arrayContaining([expect.objectContaining({ field: 'venueData.fields.deviations' })]),
    );
    await changeData({
      fields: {
        ...s.draft.venueData!.fields,
        deviations: 'No deviations from the approved protocol.',
        results: 'Five observations produced precise bounded estimates.',
        stage2Materials: 'The approved deposit contains the analysis and data.',
      },
    });
    await preview();
    await act('submit');
    expect(s.manuscriptNumber).toBe(number);
    expect(s.versions.at(-1)?.editorial?.rrStage).toBe(2);
    expect(
      s.versions.find((version) => version.number === protocol)?.fileEntries?.[0]?.asset.name,
    ).toBe('registered-protocol.pdf');
    await journalReview();
    expect(
      calls.some(
        (call) =>
          call.acceptedProtocol?.version === protocol && call.stagePolicy?.includes('Stage 2'),
      ),
    ).toBe(true);
    expect((await publish()).manuscriptNumber).toBe(number);
  });

  it('The Spare Comma lets an anonymous PDF enter review and requires editable revisions', async () => {
    await start('spare-comma', 'article');
    await upload('main', 'first.pdf', pdf('First anonymous article'));
    await upload('title-page', 'author-file.pdf', pdf('PRIVATE_AUTHOR_FILE'));
    await preview();
    await act('submit');
    await tick();
    await tick();
    expect(s.stage).toBe('response');
    const blocked = await act(
      'respond',
      { text: 'Detailed explanation of textual witnesses.' },
      422,
    );
    expect(blocked.json().error.details.issues).toEqual(
      expect.arrayContaining([expect.objectContaining({ field: 'files.main' })]),
    );
    await upload('main', 'revision.docx', docxFixture);
    await preview();
    await act('respond', { text: 'Detailed explanation of textual witnesses.' });
    await tick();
    expect(s.stage).toBe('accepted');
    expect((await publish()).venue).toBe('spare-comma');
    expect(new Set(calls.filter((call) => call.seat).map((call) => call.seat))).toEqual(
      new Set(['close-reading', 'scholarly-context', 'evidence']),
    );
  });

  it('Token Gesture 以固定批次评审，保留正式评论、改分、综合评审与明确承诺版本', async () => {
    await start('token-gesture', 'short');
    await act('register-abstract', {}, 422);
    await upload('main', 'short-paper.pdf', pdf('One-page manuscript'));
    await preview();
    vi.setSystemTime(new Date('2026-11-26T12:00:00.000Z'));
    await act('submit', {}, 409);
    vi.setSystemTime(new Date(instant));
    await act('submit');
    const batch = publishingVenueBatch(s.venue, s.editorial!.batchId)!;
    await tick();
    expect(Date.parse(s.dueAt!) - Date.now()).toBe(24 * 3600000);
    await tick();
    expect(s.stage).toBe('response');
    expect(s.reviews).toHaveLength(3);
    await act('official-comment', {
      seat: 'method',
      text: 'The manuscript already describes the observation methods.',
    });
    vi.setSystemTime(new Date(batch.responseDueAt!));
    await act('official-comment', { seat: 'method', text: 'Filed after the window.' }, 409);
    await tick(batch.metaReviewAt!);
    expect(s.stage).toBe('rolling_ready');
    expect(s.editorial?.metaReviews[0]?.version).toBe(1);
    expect(s.editorial?.reviewUpdates[0]?.previous.score).toBe(4);
    expect(s.reviews.find((review) => review.seat === 'method')?.score).toBe(5);
    await act('commit', { reviewedVersion: 2, batchId: batch.id }, 422);
    await act('commit', { reviewedVersion: 1, batchId: batch.id });
    expect(s.letters.at(-1)).toMatchObject({
      subject: 'Conference commitment receipt',
      signature: 'Token Gesture · ' + batch.id + ' · Program Committee',
      version: 1,
    });
    expect(s.letters.at(-1)?.body).toContain(s.manuscriptNumber!);
    expect(Date.parse(s.dueAt!) - Date.now()).toBe(24 * 3600000);
    await tick();
    expect(s.stage).toBe('accepted');
    const article = await publish();
    expect(article.program).toMatchObject({
      batchId: batch.id,
      format: 'talk',
      meetingAt: batch.meetingAt,
    });
  });

  it('错过承诺后保留稿号、作者材料和旧评阅轮次，改投下一开放批次', async () => {
    await start('token-gesture', 'long');
    await upload('main', 'round-one.pdf', pdf('Paper carried into the next round'));
    await preview();
    await act('submit');
    const number = s.manuscriptNumber;
    const batch = publishingVenueBatch(s.venue, s.editorial!.batchId)!;
    await tick();
    await tick();
    await act('close-response');
    await tick();
    expect(s.stage).toBe('rolling_ready');
    vi.setSystemTime(new Date(batch.commitDueAt!));
    await act('commit', { reviewedVersion: 1, batchId: batch.id }, 409);
    await act('resubmit');
    expect(s.versions[0]?.editorial?.batchId).toBe(batch.id);
    expect(s.files?.entries[0]?.asset.name).toBe('round-one.pdf');
    expect(s.editorial?.metaReviews[0]?.version).toBe(1);
    await act('approve-roster');
    await preview();
    await act('submit');
    expect(s.editorial?.batchId).toBe('TG-2026-12');
    expect(s.manuscriptNumber).toBe(number);
  });

  it('街谈巷史以三位程序委员私下评议，确认后公开议程及分报告', async () => {
    await start('street-history', 'session');
    await changeData({
      program: {
        organizer: owner.user.name,
        chair: owner.user.name,
        presentations: [
          { title: '证据范围', presenters: [owner.user.name], abstract: '说明对社区的观察范围。' },
          {
            title: '公众参与',
            presenters: [owner.user.name],
            abstract: '组织可直接参与的现场讨论。',
          },
        ],
      },
    });
    await preview();
    await act('submit');
    const receipt = s.letters.at(-1)!;
    expect(receipt.subject).toBe('提案收讫');
    expect(receipt.body).toContain('专题提案');
    expect(receipt.signature).toContain('程序委员会');
    await tick();
    await tick();
    expect(s.stage).toBe('accepted');
    expect(s.reviews).toEqual([]);
    expect(new Set(calls.filter((call) => call.seat).map((call) => call.seat))).toEqual(
      new Set(['materials', 'programme', 'presentation']),
    );
    await act('official-comment', { seat: 'materials', text: 'Request the PC score.' }, 409);
    const article = await publish();
    expect(article.body).toBe(s.draft.venueData?.fields.publicAbstract);
    expect(article.program).toMatchObject({
      format: 'session',
      organizer: owner.user.name,
      chair: owner.user.name,
    });
    expect(article.program?.presentations).toHaveLength(2);
    expect(JSON.stringify(article)).not.toContain('sessionPlan');
  });
});
