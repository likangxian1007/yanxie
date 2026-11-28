import { randomUUID } from 'node:crypto';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import type { DocumentMeta, PublishingSubmission, SubmissionSummary } from '@srh/shared';
import type { AppContext } from '../src/context';
import { manuscripts } from '../src/db/schema';
import { pdfToText } from '../src/modules/library/pdftext';
import { makeApp, setupProject, signup, type Session, type TestApp } from './helpers';
import { tinyPdf } from './library/util';

const onConvertDocument = vi.hoisted(() => vi.fn());
vi.mock('../src/modules/publishing/import-document', async () => {
  const [{ readDocument }, { tinyPdf }] = await Promise.all([
    import('../src/modules/documents/service'),
    import('./library/util'),
  ]);
  return {
    importDocumentSource: async (ctx: AppContext, projectId: string, docId: string) => {
      onConvertDocument(projectId, docId);
      const { meta, markdown } = await readDocument(ctx, projectId, docId);
      const text = [
        meta.title,
        ...markdown
          .split('\n')
          .map((line) => line.replace(/^#+\s+/u, '').trim())
          .filter(Boolean),
      ];
      return {
        title: meta.title,
        name: meta.title + '.pdf',
        bytes: tinyPdf([
          text.map((line, index) => ({ x: 72, y: 720 - index * 22, text: line, size: 11 })),
        ]),
      };
    },
  };
});

const submitted = '/api/v1/publishing/submissions';
const intake = (venue: string) => '/api/v1/publishing/venues/' + venue + '/intake';
const paper = {
  track: 'short',
  title: 'Bounded comparison of two token inventories',
  starting: {
    abstract: 'A controlled comparison of two token inventories on a fixed validation sample.',
    fields: { researchArea: 'Corpus evaluation' },
    anonymity: 'double',
    language: 'en',
  },
};
const streetAbstract =
  'The presentation compares three dated street maps with recordings of residents describing the same route.';
const streetPlan = 'Compare three dated maps and discuss changes with visitors.';

describe('首份投稿材料 HTTP 入口', () => {
  let t: TestApp;
  let dir: string;

  beforeAll(async () => {
    dir = await mkdtemp(join(tmpdir(), 'srh-intake-http-'));
    const storage = join(dir, 'storage');
    await mkdir(storage);
    const pdf = (text: string) => tinyPdf([[{ x: 72, y: 700, text, size: 13 }]]);
    await Promise.all([
      writeFile(join(dir, 'original.pdf'), pdf('Two token inventories were compared.')),
      writeFile(join(dir, 'changed.pdf'), pdf('A different sample was compared.')),
      writeFile(join(dir, 'empty.pdf'), Buffer.alloc(0)),
      writeFile(join(dir, 'spoof.pdf'), 'This file has no PDF structure or header.'),
      writeFile(join(dir, 'wrong-format.docx'), pdf('A PDF with the wrong name.')),
    ]);
    t = await makeApp({ STORAGE_DIR: storage });
  }, 60000);

  afterAll(async () => {
    await t?.close();
    if (dir) await rm(dir, { recursive: true, force: true });
  });

  function json(
    owner: Session | undefined,
    venue: string,
    metadata: Record<string, unknown>,
    key?: string,
  ) {
    return t.app.inject({
      method: 'POST',
      url: intake(venue),
      headers: {
        ...(owner ? { cookie: owner.cookie } : {}),
        ...(key ? { 'idempotency-key': key } : {}),
      },
      payload: metadata,
    });
  }

  async function multipart(
    owner: Session | undefined,
    venue: string,
    metadata: Record<string, unknown>,
    file: string,
    key?: string,
    filename = file,
  ) {
    const boundary = 'srh-intake-' + randomUUID();
    const bytes = await readFile(join(dir, file));
    return t.app.inject({
      method: 'POST',
      url: intake(venue),
      headers: {
        'content-type': 'multipart/form-data; boundary=' + boundary,
        ...(owner ? { cookie: owner.cookie } : {}),
        ...(key ? { 'idempotency-key': key } : {}),
      },
      payload: Buffer.concat([
        Buffer.from(
          '--' +
            boundary +
            '\r\nContent-Disposition: form-data; name="metadata"\r\n\r\n' +
            JSON.stringify(metadata) +
            '\r\n--' +
            boundary +
            '\r\nContent-Disposition: form-data; name="file"; filename="' +
            filename +
            '"\r\nContent-Type: application/octet-stream\r\n\r\n',
        ),
        bytes,
        Buffer.from('\r\n--' + boundary + '--\r\n'),
      ]),
    });
  }

  async function listing(owner: Session, venue?: string) {
    const response = await owner.req('GET', submitted + (venue ? '?venue=' + venue : ''));
    expect(response.statusCode, response.body).toBe(200);
    return response.json<SubmissionSummary[]>();
  }

  async function recordIds() {
    const rows = await t.db.db.select({ id: manuscripts.id }).from(manuscripts);
    return rows.map((row) => row.id).sort();
  }

  it('保存真实 PDF，可在会场恢复并读取原件，对其他作者隐藏', async () => {
    const owner = await signup(t.app);
    const stranger = await signup(t.app);
    const response = await multipart(owner, 'token-gesture', paper, 'original.pdf');
    expect(response.statusCode, response.body).toBe(201);
    const s = response.json<PublishingSubmission>();
    expect(s).toMatchObject({
      venue: 'token-gesture',
      stage: 'draft',
      presentation: 'full-paper',
      versions: [],
      draft: {
        title: paper.title,
        abstract: paper.starting.abstract,
        venueData: { track: 'short' },
      },
      files: { entries: [{ role: 'main', publish: false, asset: { name: 'original.pdf' } }] },
    });
    expect(s.manuscriptNumber).toBeUndefined();
    const detail = submitted + '/' + s.id;
    const restored = await owner.req('GET', detail);
    expect(restored.statusCode, restored.body).toBe(200);
    expect(restored.json<PublishingSubmission>()).toMatchObject({
      id: s.id,
      draft: { venueData: { fields: paper.starting.fields } },
    });
    const main = s.files!.entries[0]!.asset;
    const raw = await t.app.inject({
      url: detail + '/files/' + main.id,
      headers: { cookie: owner.cookie },
    });
    expect(raw.statusCode).toBe(200);
    expect(raw.rawPayload).toEqual(await readFile(join(dir, 'original.pdf')));
    expect(await listing(owner)).toEqual([]);
    expect(await listing(owner, 'token-gesture')).toEqual([
      expect.objectContaining({ id: s.id, stage: 'draft', title: paper.title }),
    ]);
    expect(await listing(stranger, 'token-gesture')).toEqual([]);
    expect((await stranger.req('GET', detail)).statusCode).toBe(404);
    expect((await stranger.req('GET', detail + '/files/' + main.id)).statusCode).toBe(404);
    expect(
      (await t.app.inject({ url: '/api/v1/publishing/venues/token-gesture/articles/' + s.id }))
        .statusCode,
    ).toBe(404);
  });

  it('拒绝匿名、无原件、空文件、伪造内容与刊会条件不符的请求', async () => {
    const owner = await signup(t.app);
    const before = await recordIds();
    expect((await multipart(undefined, 'token-gesture', paper, 'original.pdf')).statusCode).toBe(
      401,
    );
    expect((await json(owner, 'token-gesture', paper)).statusCode).toBe(422);
    for (const [metadata, file] of [
      [paper, 'empty.pdf'],
      [paper, 'spoof.pdf'],
      [paper, 'wrong-format.docx'],
      [{ ...paper, track: 'session' }, 'original.pdf'],
      [{ ...paper, starting: { ...paper.starting, language: 'zh' } }, 'original.pdf'],
      [{ ...paper, starting: { ...paper.starting, anonymity: 'open' } }, 'original.pdf'],
    ] as const) {
      const result = await multipart(owner, 'token-gesture', metadata, file);
      expect(result.statusCode, result.body).toBe(422);
    }
    expect(await recordIds()).toEqual(before);
    expect(await listing(owner, 'token-gesture')).toEqual([]);
  });

  it('同一作者并发重放首份材料只建一条记录，载荷改变返回冲突', async () => {
    const owner = await signup(t.app);
    const key = randomUUID();
    const before = await recordIds();
    const replay = () => multipart(owner, 'token-gesture', paper, 'original.pdf', key);
    const responses = await Promise.all([replay(), replay()]);
    const [first, second] = responses;
    expect(responses.map((response) => response.statusCode).sort((a, b) => a - b)).toEqual([
      200, 201,
    ]);
    const s = first.json<PublishingSubmission>();
    expect(second.json<PublishingSubmission>().id).toBe(s.id);
    const alteredFile = await multipart(
      owner,
      'token-gesture',
      paper,
      'changed.pdf',
      key,
      'original.pdf',
    );
    expect(alteredFile.statusCode, alteredFile.body).toBe(409);
    const alteredMetadata = await multipart(
      owner,
      'token-gesture',
      { ...paper, title: 'A different comparison' },
      'original.pdf',
      key,
    );
    expect(alteredMetadata.statusCode, alteredMetadata.body).toBe(409);
    expect(await recordIds()).toEqual([...before, s.id].sort());
    expect((await listing(owner, 'token-gesture')).map((entry) => entry.id)).toEqual([s.id]);
  });

  it('只复制授权文档，并拒绝同一投稿同时携带文档和文件', async () => {
    const { owner, project, others } = await setupProject(t.app, ['guest']);
    const outsider = await signup(t.app);
    const guest = others[0]!;
    const heading = 'Recorded token comparisons';
    const sourceExcerpt =
      'The document compares two token inventories on a fixed validation sample.';
    const docPath = '/projects/' + project.id + '/docs';
    const ready = await owner.req('POST', docPath, {
      title: heading,
      kind: 'doc',
      markdown: '## Fixed observations\n\n' + sourceExcerpt,
    });
    expect(ready.statusCode, ready.body).toBe(201);
    const doc = ready.json<DocumentMeta>();
    const metadata = {
      track: paper.track,
      starting: paper.starting,
      projectId: project.id,
      docId: doc.id,
    };
    onConvertDocument.mockClear();
    const before = await recordIds();
    const mixed = await multipart(owner, 'token-gesture', metadata, 'original.pdf');
    expect(mixed.statusCode, mixed.body).toBe(422);
    const withoutProject = await json(owner, 'token-gesture', { ...paper, docId: doc.id });
    expect(withoutProject.statusCode, withoutProject.body).toBe(422);
    for (const actor of [guest, outsider]) {
      const blocked = await json(actor, 'token-gesture', metadata);
      expect([403, 404], blocked.body).toContain(blocked.statusCode);
      expect(blocked.body).not.toContain(sourceExcerpt);
    }
    expect(onConvertDocument).not.toHaveBeenCalled();
    expect(await recordIds()).toEqual(before);
    const copied = await json(owner, 'token-gesture', metadata);
    expect(copied.statusCode, copied.body).toBe(201);
    expect(onConvertDocument).toHaveBeenCalledExactlyOnceWith(project.id, doc.id);
    const s = copied.json<PublishingSubmission>();
    expect(s.projectId).toBe(project.id);
    expect(s.draft.title).toBe(heading);
    expect(s.manuscriptNumber).toBeUndefined();
    expect(s.files?.entries).toEqual([
      expect.objectContaining({
        role: 'main',
        publish: false,
        asset: expect.objectContaining({ name: heading + '.pdf' }),
      }),
    ]);
    const main = s.files!.entries[0]!.asset;
    const detail = submitted + '/' + s.id;
    const mainPath = detail + '/files/' + main.id;
    const updatedText = 'Confidential source change after intake.';
    const update = await owner.req('POST', docPath + '/' + doc.id + '/edit', {
      op: 'append',
      markdown: updatedText,
    });
    expect(update.statusCode, update.body).toBe(200);
    const raw = await t.app.inject({ url: mainPath, headers: { cookie: owner.cookie } });
    expect(raw.statusCode, raw.body).toBe(200);
    expect(raw.headers['content-type']).toMatch(/^application\/pdf/u);
    expect(raw.headers['content-disposition']).toContain(encodeURIComponent(heading + '.pdf'));
    expect(raw.rawPayload).toEqual(
      await readFile(join(t.config.STORAGE_DIR, 'publishing', s.id, main.id)),
    );
    const { chunks } = await pdfToText(raw.rawPayload);
    expect(chunks).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ text: heading, page: 1 }),
        expect.objectContaining({ text: sourceExcerpt, page: 1 }),
      ]),
    );
    expect(chunks.map((chunk) => chunk.text).join(' ')).not.toContain(updatedText);
    for (const actor of [guest, outsider]) {
      expect((await actor.req('GET', detail)).statusCode).toBe(404);
      expect((await actor.req('GET', mainPath)).statusCode).toBe(404);
    }
    expect(
      (
        await t.app.inject({
          url: '/api/v1/publishing/venues/token-gesture/articles/' + s.id + '/assets/' + main.id,
        })
      ).statusCode,
    ).toBe(404);
    expect((await listing(owner, 'token-gesture')).map((entry) => entry.id)).toEqual([s.id]);
    expect(await listing(owner)).toEqual([]);
  });

  it('街谈的专题与海报须有具体材料，合格提案在年会入口可恢复', async () => {
    const author = await signup(t.app);
    const before = await recordIds();
    for (const [track, starting] of [
      ['session', { abstract: 'Too short', fields: { sessionPlan: streetPlan } }],
      ['session', { abstract: streetAbstract, fields: { sessionPlan: 'short' } }],
      ['poster', { abstract: streetAbstract, fields: { posterPlan: 'short' } }],
      ['poster', { abstract: 'Too short', fields: { posterPlan: streetPlan } }],
    ]) {
      const rejected = await json(author, 'street-history', { track, starting });
      expect(rejected.statusCode, rejected.body).toBe(422);
    }
    expect(await recordIds()).toEqual(before);

    const accepted: string[] = [];
    for (const [track, starting] of [
      [
        'session',
        {
          abstract: streetAbstract,
          fields: { sessionPlan: streetPlan },
          language: 'en',
        },
      ],
      [
        'session',
        {
          abstract: streetAbstract,
          program: {
            presentations: [
              {
                title: 'Placenames and local recollection',
                abstract: 'The talk compares dated maps with recollections along the route.',
                presenters: [author.user.name],
              },
            ],
          },
          language: 'en',
        },
      ],
      ['poster', { abstract: streetAbstract, fields: { posterPlan: streetPlan }, language: 'en' }],
    ]) {
      const valid = await json(author, 'street-history', {
        track,
        title: 'Street-name records and public recollection',
        starting,
      });
      expect(valid.statusCode, valid.body).toBe(201);
      const s = valid.json<PublishingSubmission>();
      expect(s.manuscriptNumber).toBeUndefined();
      expect(s.draft.language).toBe('en');
      expect(s.draft.venueData?.track).toBe(track);
      expect(s.presentation).toBe(track === 'session' ? 'talk' : 'poster');
      accepted.push(s.id);
    }
    expect((await listing(author, 'street-history')).map((entry) => entry.id).sort()).toEqual(
      accepted.sort(),
    );
    expect(await listing(author)).toEqual([]);
  });
});
