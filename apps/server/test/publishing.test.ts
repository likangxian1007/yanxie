import { createSubmission } from '../src/modules/publishing/service';
import { tinyPdf } from './library/util';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { eq } from 'drizzle-orm';
import type { PublishingAction, PublishingSubmission } from '@srh/shared';
import { makeApp, signup, setupProject, type Session, type TestApp } from './helpers';
import { manuscripts, pressJobs, pressReadings } from '../src/db/schema';
import * as llm from '../src/modules/collab-common/llm';
import * as metadata from '../src/modules/library/metadata';
import { setMailSenderForTests } from '../src/mail';
import { flushPublishing } from '../src/modules/publishing/pump';
import { publicPressPage } from '../src/modules/publishing/page';
import { decideFrozen, verifyEvidenceCitations } from '../src/modules/publishing/editorial';
import { DAY } from '../src/modules/publishing/service';

const body =
  'We observed two campus rooms each evening on five working days. One observer counted occupied chairs in both rooms at 18:00 in the same order. A held 6, 7, 8, 7 and 6 occupants. B held 2, 3, 4, 3 and 2. A had four more occupants on each observed evening. We draw no inference about other hours or rooms.';
const abstract =
  'Room A had four more occupants on each observed evening. Our comparison covers the five visits only.';
let t: TestApp, owner: Session, s: PublishingSubmission, now: Date;
let screening: 'send' | 'reject' = 'send',
  arb = false,
  failSeat = false,
  failMail = false;
let calls: Record<string, number> = {},
  dispatched: string[] = [];
const root = '/publishing/submissions';
const path = () => root + '/' + s.id;
const loc = () => '/api/v1/publishing/venues/' + s.venue + '/articles/' + s.id;
async function refresh() {
  const res = await owner.req('GET', path());
  expect(res.statusCode).toBe(200);
  s = res.json();
}
async function action(which: PublishingAction, text = '', actor = owner, expected = 200) {
  const res = await actor.req('POST', path() + '/actions', {
    baseVersion: s.revision,
    action: which,
    text,
  });
  expect(res.statusCode, res.body).toBe(expected);
  if (expected === 200) s = res.json();
  return res;
}
async function edit(fields: Partial<PublishingSubmission['draft']>, actor = owner, expected = 200) {
  const res = await actor.req('PUT', path() + '/draft', {
    baseVersion: s.revision,
    draft: { ...s.draft, ...fields },
  });
  expect(res.statusCode, res.body).toBe(expected);
  if (expected === 200) s = res.json();
}
async function start(
  venue = 'contexts-counterarguments',
  mode: 'direct' | 'rolling' = 'direct',
  projectId?: string,
) {
  // These records predate the venue-specific portals and keep their original rules.
  s = await createSubmission(
    t.app.ctx,
    owner.user,
    venue,
    projectId ?? null,
    mode,
    'Five evenings in two rooms',
    '',
  );
  await edit({
    body,
    abstract,
    language: 'en',
    methods: ['observational'],
    supplements: [
      { title: 'Private counting sheet', text: 'restricted note', publish: false },
      { title: 'Summary', text: 'public table', publish: true },
    ],
  });
  await action('approve-roster');
}
async function tick(date: Date) {
  now = date;
  await flushPublishing(t.app.ctx, t.app.log, now);
  await refresh();
}
async function toResponse() {
  await action('submit');
  now = new Date(s.dueAt!);
  await tick(now);
  expect(s.stage).toBe('reviewing');
  const due = new Date(s.dueAt!);
  expect(due.getTime() - now.getTime()).toBe(DAY);
  await tick(new Date(due.getTime() - 1));
  expect(s.reviews).toHaveLength(0);
  await tick(due);
  expect(s.stage).toBe('response');
  expect(s.reviews).toHaveLength(3);
}
describe('模拟出版', () => {
  beforeAll(async () => {
    t = await makeApp({ RESEND_API_KEY: 'isolated-test-sender' });
  }, 60000);
  afterAll(async () => {
    await t.close();
  });
  beforeEach(async () => {
    await t.db.db.delete(manuscripts);
    owner = await signup(t.app, 'Test author');
    screening = 'send';
    arb = false;
    failSeat = false;
    failMail = false;
    calls = {};
    dispatched = [];
    setMailSenderForTests((msg) => {
      if (failMail) throw new Error('Temporary test delivery failure');
      dispatched.push(msg.subject);
    });
    vi.spyOn(llm, 'completeText').mockImplementation(async (_ctx, input) => {
      const p = JSON.parse(input.user);
      expect(input.user).not.toContain(owner.user.email);
      const key = p.seat ?? p.phase ?? 'screen';
      calls[key] = (calls[key] ?? 0) + 1;
      if (p.acceptedVersion)
        return JSON.stringify({
          consistent: false,
          field: 'body',
          quote: 'different central finding',
          reason: 'The proposed proof replaces the reviewed finding.',
        });
      if (p.proposed) {
        return JSON.stringify({
          claimId: p.claims.find((item: { text: string }) =>
            item.text.startsWith('A had four more'),
          ).id,
          sourceId: 0,
          verdict: 'supports',
          reason: 'All five paired differences are four.',
        });
      }
      if (p.seat) {
        expect(p).not.toHaveProperty('reviews');
        return JSON.stringify({
          version: p.version,
          claim: 'Five evenings only',
          ...(p.citationTask
            ? {
                citations: [
                  {
                    index: 0,
                    claimQuote: '[1]',
                    sourceQuote: 'All five paired differences are four.',
                    verdict: 'supports',
                    reason: 'The described difference holds on every recorded evening.',
                  },
                ],
              }
            : {}),
          findings: [
            {
              field: 'body',
              quote:
                failSeat && p.seat === 'method' ? 'invented text' : 'We observed two campus rooms',
              effect: 'Scope matters',
              request: 'Clarify scope',
              severity: 'question',
            },
          ],
          recommendation: p.response ? 'accept' : 'minor',
          score: p.response ? 5 : 3,
          confidence: 4,
          reason: 'Comparison is bounded by the five visits.',
        });
      }
      if (p.phase)
        return JSON.stringify({
          version: p.version,
          verdict: 'accept',
          blockers: [],
          letter: 'The paired records support the stated difference across five visits.',
          dispute:
            arb && p.allowArbitration
              ? 'Does repeated seating affect the descriptive contrast?'
              : '',
          presentation: 'talk',
        });
      return JSON.stringify({
        verdict: screening,
        reason: 'The dated observations can be checked.',
        claims: ['Five-evening contrast'],
        assignments: ['scope', 'method', 'evidence'],
      });
    });
  });
  afterEach(async () => {
    setMailSenderForTests(null);
    vi.restoreAllMocks();
  });

  it('独立引文复核从脚注或书目信息重新定位实质主张，证据不足时保留 uncertain', async () => {
    await start();
    const draft = {
      ...s.draft,
      body: '[^1]\nNo separate foliation index is available.\nOnly the recto names May. The verso has no date.',
      references: [
        {
          title: 'Ledger',
          authors: 'Archive',
          year: '2026',
          doi: '',
          locator: '7r–7v',
          excerpt: '7r begins with May. 7v carries four strings without a date.',
        },
      ],
    };
    const v = {
      number: 1,
      kind: 'submission' as const,
      createdAt: now?.toISOString() ?? new Date().toISOString(),
      draft,
      authors: [],
    };
    const proposed = {
      index: 0,
      claimQuote: '[^1]',
      sourceQuote: '7r begins with May.',
      reason: 'The recto names the month.',
      verdict: 'supports' as const,
    };
    const model = vi.mocked(llm.completeText);
    model.mockImplementationOnce(async (_ctx, input) => {
      const packet = JSON.parse(input.user);
      expect(Object.keys(packet).sort()).toEqual(['claims', 'language', 'proposed', 'source']);
      expect(input.user).not.toContain('Private counting sheet');
      expect(packet.proposed).toEqual({ reason: proposed.reason, verdict: 'supports' });
      expect(packet.claims.map((c: { text: string }) => c.text)).not.toContain('[^1]');
      return JSON.stringify({
        claimId: packet.claims.find((c: { text: string }) => c.text === 'Only the recto names May.')
          .id,
        sourceId: 0,
        sourceSpan: '7r begins with May.',
        verdict: 'supports',
        reason: 'The dated cell on the recto names May.',
      });
    });
    const fixed = await verifyEvidenceCitations(t.app.ctx, s, v, [proposed]);
    expect(fixed[0]).toMatchObject({
      claimQuote: 'Only the recto names May.',
      sourceQuote: '7r begins with May.',
      verdict: 'supports',
    });
    const n = model.mock.calls.length;
    expect(await verifyEvidenceCitations(t.app.ctx, s, v, [proposed])).toEqual(fixed);
    expect(model).toHaveBeenCalledTimes(n);
    model
      .mockResolvedValueOnce(
        JSON.stringify({
          claimId: null,
          sourceId: null,
          verdict: 'supports',
          reason: 'Missing references.',
        }),
      )
      .mockResolvedValueOnce(
        JSON.stringify({
          claimId: null,
          sourceId: null,
          verdict: 'uncertain',
          reason: 'Neither excerpt states the year.',
        }),
      );
    const uncertain = await verifyEvidenceCitations(t.app.ctx, s, v, [
      { ...proposed, reason: 'The entry is dated 1901.' },
    ]);
    expect(uncertain[0]).toMatchObject({ claimQuote: '', sourceQuote: '', verdict: 'uncertain' });
  });
  it('只有证据席的一条语义复核进入真实送审记录，其他席位保持独立', async () => {
    await start();
    await edit({
      body: body + ' [1]',
      references: [
        {
          title: 'Room log',
          authors: 'Observatory',
          year: '2026',
          doi: '',
          locator: 'page 1, five evenings',
          excerpt: 'All five paired differences are four.',
        },
      ],
    });
    await toResponse();
    expect(s.reviews.filter((r) => r.citations?.length).map((r) => r.seat)).toEqual(['evidence']);
    expect(s.reviews.find((r) => r.seat === 'evidence')?.citations?.[0]).toMatchObject({
      claimQuote: 'A had four more occupants on each observed evening.',
      sourceQuote: 'All five paired differences are four.',
      verdict: 'supports',
    });
    expect(
      vi.mocked(llm.completeText).mock.calls.filter(([, input]) => JSON.parse(input.user).proposed),
    ).toHaveLength(1);
  });
  it('主席须定位尚存的障碍，无法定位时重试而不发布无依据的退修决定', async () => {
    await start();
    await action('submit');
    const base = {
      version: 1,
      verdict: 'minor',
      letter: 'The author must clarify the count before publication.',
      dispute: '',
      presentation: 'article',
    };
    const issue = {
      field: 'body',
      quote: 'We observed two campus rooms',
      consequence: 'The unit changes which denominator the reported difference uses.',
      requiresReview: 'The author must choose the unit and verify the comparison.',
    };
    const model = vi.mocked(llm.completeText);
    const judge = (id: string) => decideFrozen(t.app.ctx, s, id, [], 'decision', '', false);
    model
      .mockResolvedValueOnce(JSON.stringify({ ...base, blockers: [] }))
      .mockResolvedValueOnce(JSON.stringify({ ...base, blockers: [issue] }));
    const fixed = await judge('repair-empty');
    expect(fixed.verdict).toBe('minor');
    expect(fixed.blockers[0]?.quote).toBe(issue.quote);
    model
      .mockResolvedValueOnce(
        JSON.stringify({ ...base, blockers: [{ ...issue, quote: 'invented passage' }] }),
      )
      .mockResolvedValueOnce(JSON.stringify({ ...base, verdict: 'accept', blockers: [] }));
    expect((await judge('repair-quote')).verdict).toBe('accept');
    model
      .mockResolvedValueOnce(JSON.stringify({ ...base, verdict: 'accept', blockers: [issue] }))
      .mockResolvedValueOnce(JSON.stringify({ ...base, blockers: [] }));
    await expect(judge('failed-decision')).rejects.toThrow('substantive blocker');
  });
  it('适配其他栏目的稿件由联系人决定是否另投，推荐时不自动创建稿件', async () => {
    await start();
    await action('submit');
    vi.mocked(llm.completeText).mockResolvedValueOnce(
      JSON.stringify({
        verdict: 'transfer',
        suggestedVenue: 'modest-results',
        reason: 'The bounded study reports empirical measurements.',
        claims: ['A five-evening comparison'],
        assignments: ['field', 'methods', 'sources'],
      }),
    );
    await tick(new Date(s.dueAt!));
    expect(s.stage).toBe('transfer_offered');
    expect(s.letters.at(-1)).toMatchObject({
      suggestedVenue: 'modest-results',
      subject: 'Recommendation to transfer',
    });
    expect((await owner.req('GET', root)).json()).toHaveLength(1);
    await action('resubmit');
    expect(s.stage).toBe('draft');
  });
  it('首次正式提交分配年度连续稿号，退回修改保留原稿号', async () => {
    await start('nonobvious-conference');
    expect(s.manuscriptNumber).toBeUndefined();
    await action('submit', '', owner, 422);
    await action('register-abstract');
    await action('submit');
    const number = s.manuscriptNumber!;
    expect(number).toMatch(/^NOQ-\d{4}-\d{4,}$/);
    expect(s.letters.at(-1)?.body).toContain(number);
    expect((await owner.req('GET', root)).json()[0].manuscriptNumber).toBe(number);
    await action('withdraw');
    await action('resubmit');
    await action('register-abstract');
    await action('approve-roster');
    await action('submit');
    expect(s.manuscriptNumber).toBe(number);
    await start('nonobvious-conference');
    await action('register-abstract');
    await action('submit');
    expect(Number(s.manuscriptNumber!.split('-').at(-1))).toBe(
      Number(number.split('-').at(-1)) + 1,
    );
  });
  it('核对正文 PDF 的可读性、匿名和内容版本，并缓存逐字定位的差异', async () => {
    await start();
    async function upload(lines: string[]) {
      const bytes = tinyPdf([lines.map((text, i) => ({ x: 40, y: 735 - 20 * i, size: 10, text }))]);
      const b = 'pubPdfBoundary';
      const res = await t.app.inject({
        method: 'POST',
        url: '/api/v1' + path() + '/assets?slot=main&baseVersion=' + s.revision,
        headers: { cookie: owner.cookie, 'content-type': 'multipart/form-data; boundary=' + b },
        payload: Buffer.concat([
          Buffer.from(
            '--' +
              b +
              '\r\nContent-Disposition: form-data; name="file"; filename="manuscript.pdf"\r\nContent-Type: application/pdf\r\n\r\n',
          ),
          bytes,
          Buffer.from('\r\n--' + b + '--\r\n'),
        ]),
      });
      expect(res.statusCode, res.body).toBe(200);
      s = res.json();
    }
    await upload(['By: ' + owner.user.name, owner.user.email]);
    expect((await owner.req('POST', path() + '/preflight', {})).json().issues).toContainEqual(
      expect.objectContaining({ field: 'mainFile' }),
    );
    await upload(['A separate paper about glacial retreat.']);
    vi.mocked(llm.completeText).mockResolvedValueOnce(
      JSON.stringify({
        sameManuscript: false,
        quote: 'glacial retreat',
        reason: 'The PDF reports glacier change instead of room measurements.',
      }),
    );
    await action('submit', '', owner, 422);
    const count = vi.mocked(llm.completeText).mock.calls.length;
    const report = (await owner.req('POST', path() + '/preflight', {})).json();
    expect(report.issues).toContainEqual(
      expect.objectContaining({ field: 'mainFile', message: expect.stringContaining('glacier') }),
    );
    expect(vi.mocked(llm.completeText)).toHaveBeenCalledTimes(count);
    await upload(body.match(/.{1,72}(?:\s|$)/g)!.map((line) => line.trim()));
    await action('submit');
    expect(s.stage).toBe('screening');
  });
  it('附件字节按稿件及终稿授权下载，撤下后公开下载立即关闭', async () => {
    await start();
    const b = 'attachmentBoundary';
    const payload =
      '--' +
      b +
      '\r\nContent-Disposition: form-data; name="file"; filename="counts.csv"\r\nContent-Type: text/csv\r\n\r\nday,A,B\n1,6,2\r\n--' +
      b +
      '--\r\n';
    const upload = await t.app.inject({
      method: 'POST',
      url: '/api/v1' + path() + '/assets?slot=1&baseVersion=' + s.revision,
      headers: { cookie: owner.cookie, 'content-type': 'multipart/form-data; boundary=' + b },
      payload,
    });
    expect(upload.statusCode, upload.body).toBe(200);
    s = upload.json();
    const id = s.draft.supplements[1]!.file!.id;
    const privateUrl = path() + '/assets/' + id;
    const publicUrl = loc() + '/assets/' + id;
    expect((await owner.req('GET', privateUrl)).body).toContain('day,A,B');
    expect((await t.app.inject({ url: publicUrl })).statusCode).toBe(404);
    await toResponse();
    await action('respond', 'This table gives paired counts.');
    await tick(new Date(s.dueAt!));
    await action('prepare-proof');
    await action('approve-proof');
    await action('publish');
    const file = await t.app.inject({ url: publicUrl });
    expect(file.body).toContain('1,6,2');
    expect(file.headers['content-disposition']).toContain('attachment');
    const shell = '<html><head><title>研协</title></head></html>';
    const metadata = await publicPressPage(t.app.ctx, shell, '/press/' + s.venue + '/' + s.id);
    expect(metadata.status).toBe(200);
    expect(metadata.html).toContain('citation_title');
    expect(metadata.html).not.toContain(owner.user.email);
    await action('withdraw');
    expect((await t.app.inject({ url: publicUrl })).statusCode).toBe(404);
  });
  it('期刊冻结送审稿、逐点修回、复核校样，只公开已确认的内容', async () => {
    await start();
    await toResponse();
    const first = s.versions[0]!.draft.body;
    await edit({ body: body + ' The sensitivity check used only the same five visits.' });
    await action('respond', 'The claim is confined to the five visits.');
    expect(s.versions.map((v) => v.kind)).toEqual(['submission', 'revision']);
    expect(s.versions[0]!.draft.body).toBe(first);
    await tick(new Date(s.dueAt!));
    expect(s.stage).toBe('accepted');
    expect(s.reviews.slice(3).every((r) => r.version === 2)).toBe(true);
    expect((await t.app.inject({ url: loc() })).statusCode).toBe(404);
    const accepted = s.draft.body;
    await edit({ body: accepted + ' A different central finding replaces this study.' });
    await action('prepare-proof', '', owner, 422);
    await edit({ body: accepted });
    await action('prepare-proof');
    await action('publish', '', owner, 409);
    await action('approve-proof');
    await edit({ poster: 'Revised approved poster' });
    expect(s.stage).toBe('accepted');
    await action('prepare-proof');
    await action('approve-proof');
    await action('publish');
    const page = await t.app.inject({ url: loc() });
    expect(page.statusCode).toBe(200);
    expect(page.json().supplements).toEqual([{ title: 'Summary', text: 'public table' }]);
    expect(page.body).not.toContain('restricted note');
    expect(page.body).not.toContain(owner.user.email);
    expect(page.json()).not.toHaveProperty('letters');
    await action('withdraw');
    expect((await t.app.inject({ url: loc() })).statusCode).toBe(404);
  });
  it('会议登记、锁定全文、rebuttal、改分、专项仲裁与滚动会议裁决', async () => {
    await start('nonobvious-conference', 'rolling');
    await action('submit', '', owner, 422);
    await action('register-abstract');
    await toResponse();
    await edit({ body: 'replacement' }, owner, 409);
    await action('respond', 'The observations measure room totals.');
    arb = true;
    await tick(new Date(s.dueAt!));
    expect(s.stage).toBe('reassessing');
    expect(s.letters.at(-1)!.subject).toContain('Specialist');
    await tick(new Date(s.dueAt!));
    expect(s.stage).toBe('rolling_ready');
    expect(s.versions).toHaveLength(1);
    expect(s.reviews.slice(3).map((r) => r.score)).toEqual([5, 5, 5, 5]);
    expect(calls.specialist).toBe(1);
    expect(calls.method).toBe(2);
    await action('commit');
    await tick(new Date(s.dueAt!));
    expect(s.stage).toBe('accepted');
  });
  it('摘要退稿可重投，论坛程序委员决定展示类型', async () => {
    await start('second-look-forum');
    screening = 'reject';
    await action('submit');
    await tick(new Date(s.dueAt!));
    expect(s.stage).toBe('rejected');
    await action('resubmit');
    screening = 'send';
    await action('approve-roster');
    await action('submit');
    await tick(new Date(s.dueAt!));
    expect(s.stage).toBe('reviewing');
    await tick(new Date(s.dueAt!));
    expect(s.presentation).toBe('talk');
    expect(s.stage).toBe('accepted');
  });
  it('引文定位失败重跑单席、投递故障重试，作者不会因此被拒', async () => {
    await start();
    failMail = true;
    await action('submit');
    await tick(new Date(s.dueAt!));
    expect(dispatched).toHaveLength(0);
    failSeat = true;
    failMail = false;
    await tick(new Date(s.dueAt!));
    expect(s.stage).toBe('reviewing');
    expect(calls.method).toBe(2);
    expect(dispatched.length).toBeGreaterThan(0);
    const cached = await t.db.db.select().from(pressReadings);
    expect(cached.some((row) => row.id.endsWith(':method'))).toBe(false);
    failSeat = false;
    await tick(new Date(now.getTime() + 121000));
    expect(s.stage).toBe('response');
    expect(calls.method).toBe(3);
    expect(calls.evidence).toBe(1);
  });
  it('合著邀请绑定邮箱、稿件级权限、改署名和终稿逐人确认', async () => {
    const { project, owner: lead } = await setupProject(t.app, []);
    owner = lead;
    const co = await signup(t.app, 'External colleague');
    const outsider = await signup(t.app, 'Third party');
    await start('contexts-counterarguments', 'direct', project.id);
    const author = {
      ...s.authors[0]!,
      name: co.user.name,
      email: co.user.email,
      contact: false,
      corresponding: true,
      equalFirst: true,
    };
    const authors = await owner.req('PUT', path() + '/authors', {
      baseVersion: s.revision,
      authors: [author, { ...s.authors[0]!, equalFirst: true }],
    });
    expect(authors.statusCode).toBe(200);
    s = authors.json();
    await action('submit', '', owner, 409);
    const [inv] = (
      await t.db.db.select().from(pressJobs).where(eq(pressJobs.manuscriptId, s.id))
    ).filter((j) => j.payload.path);
    const invitation = inv!.payload.path! + '/accept';
    expect((await outsider.req('POST', invitation)).statusCode).toBe(404);
    expect((await co.req('GET', path())).statusCode).toBe(404);
    expect((await co.req('POST', invitation)).statusCode).toBe(200);
    await refresh();
    await action('approve-change', '', co);
    expect(s.authors[0]!.userId).toBe(co.user.id);
    expect((await co.req('GET', '/projects/' + project.id)).statusCode).toBeGreaterThanOrEqual(403);
    expect((await co.req('POST', invitation)).statusCode).toBe(404);
    await action('submit', '', co, 403);
    await toResponse();
    await action('respond', 'The five paired visits are the unit.');
    await tick(new Date(s.dueAt!));
    await action('prepare-proof');
    await action('approve-proof');
    await action('publish', '', owner, 409);
    await action('approve-proof', '', co);
    await action('publish');
    expect(s.stage).toBe('published');
  });
  it('预检查署名、引文与页码，校验版本冲突，允许无 DOI 档案', async () => {
    await start();
    const original = s.revision;
    const ref = {
      title: 'Ledger',
      authors: 'Archive',
      year: '1901',
      locator: 'B-31 folio 7r',
      doi: '',
      excerpt: 'received',
    };
    await edit({
      body: body + '\nBy ' + owner.user.name + '\nSee Figure 9 [2]',
      references: [ref],
    });
    const errors = (await owner.req('POST', path() + '/preflight')).json();
    expect(errors.issues.length).toBeGreaterThan(2);
    expect(
      (await owner.req('PUT', path() + '/draft', { baseVersion: original, draft: s.draft }))
        .statusCode,
    ).toBe(409);
    await edit({ body: body + ' [1]' });
    const ok = (await owner.req('POST', path() + '/preflight')).json();
    expect(ok.issues).toHaveLength(0);
    expect(ok.references[0]).toMatchObject({ metadata: 'unverified', source: 'located' });
    vi.spyOn(metadata, 'crossrefMeta').mockResolvedValue({
      ...metadata.emptyMeta(),
      title: 'Another article',
      year: 2001,
      authors: [],
    });
    await edit({ references: [{ ...ref, doi: '10.1234/incorrect' }] });
    await action('submit', '', owner, 422);
  });
});
