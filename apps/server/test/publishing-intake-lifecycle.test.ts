import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { PublishingAuthor, SubmissionSummary } from '@srh/shared';
import { manuscripts } from '../src/db/schema';
import { createSubmission, mutate, snapshot } from '../src/modules/publishing/service';
import { makeApp, signup, type Session, type TestApp } from './helpers';

const root = '/publishing/submissions';

describe('投稿材料建档和作者可见性', () => {
  let t: TestApp;

  beforeAll(async () => {
    t = await makeApp();
  }, 60000);

  afterAll(async () => {
    await t.close();
  });

  async function listing(actor: Session, venue?: string) {
    const result = await actor.req('GET', root + (venue ? '?venue=' + venue : ''));
    expect(result.statusCode, result.body).toBe(200);
    return result.json<SubmissionSummary[]>();
  }

  it('旧全站和刊会专属建稿入口不落库，明确给出对应材料入口', async () => {
    const author = await signup(t.app);
    const before = await t.db.db.select({ id: manuscripts.id }).from(manuscripts);
    for (const route of [
      root,
      '/publishing/venues/wall-acoustics/submissions',
      '/publishing/venues/limited-observations/submissions',
    ]) {
      const response = await author.req('POST', route, {
        venue: 'limited-observations',
        title: 'A mutable title only',
      });
      expect(response.statusCode, response.body).toBe(422);
      expect(response.json().error.details).toMatchObject({
        venue: 'wall-acoustics',
        href: '/submit/wall-acoustics',
        endpoint: '/publishing/venues/wall-acoustics/intake',
      });
    }
    const anon = await t.app.inject({
      method: 'POST',
      url: '/api/v1/publishing/venues/wall-acoustics/submissions',
      payload: {},
    });
    expect(anon.statusCode).toBe(401);
    expect(await t.db.db.select({ id: manuscripts.id }).from(manuscripts)).toEqual(before);
  });

  it('保存初始文件和稿件索引，只有该刊会的作者能发现未送审材料', async () => {
    const author = await signup(t.app);
    const collaborator = await signup(t.app);
    const stranger = await signup(t.app);
    const id = 'WA-' + randomUUID();
    const file = { id: 'a'.repeat(64), name: 'measurements.docx', bytes: 222 };
    const s = await createSubmission(
      t.app.ctx,
      author.user,
      'wall-acoustics',
      null,
      'direct',
      '关于夜间声级的实际测量',
      '',
      {
        canonical: true,
        manuscriptId: id,
        initialDraft: {
          abstract: '提供两个测点在同一时段的实际声级记录，并在附图中说明测点位置和边界条件。',
          fields: { instrumentCalibration: '该测量附前后校准记录。' },
          language: 'zh',
        },
        initialFiles: [{ asset: file, role: 'main', publish: false }],
      },
    );
    expect(s.id).toBe(id);
    expect(s.manuscriptNumber).toBeUndefined();
    const read = await author.req('GET', root + '/' + id);
    expect(read.statusCode, read.body).toBe(200);
    expect(read.json()).toMatchObject({
      id,
      stage: 'draft',
      draft: { venueData: { fields: { instrumentCalibration: '该测量附前后校准记录。' } } },
      files: { entries: [{ asset: file, role: 'main' }] },
    });
    const pending: PublishingAuthor = {
      ...s.authors[0]!,
      userId: null,
      email: collaborator.user.email,
      name: collaborator.user.name,
      contact: false,
      corresponding: false,
    };
    await mutate(t.db.db, id, author.user.id, s.revision, (record) => {
      record.pendingAuthors = [pending];
    });
    expect(await listing(collaborator, 'wall-acoustics')).toEqual([]);
    await mutate(t.db.db, id, author.user.id, null, (record) => {
      record.pendingAuthors![0]!.userId = collaborator.user.id;
    });
    expect(await listing(author)).toEqual([]);
    expect(await listing(collaborator)).toEqual([]);
    expect(await listing(stranger, 'wall-acoustics')).toEqual([]);
    expect((await stranger.req('GET', root + '/' + id)).statusCode).toBe(404);
    expect((await listing(author, 'wall-acoustics')).map(({ id }) => id)).toEqual([id]);
    expect((await listing(collaborator, 'wall-acoustics')).map(({ id }) => id)).toEqual([id]);
    expect(await listing(author, 'limited-observations')).toEqual([]);
  });

  it('已有历史稿由原地址续办，汇总收录有稿号或冻结稿件的历史记录', async () => {
    const author = await signup(t.app);
    const seed = (title: string, body = '') =>
      createSubmission(t.app.ctx, author.user, 'limited-observations', null, 'direct', title, body);
    const blank = await seed('旧稿的默认提纲');
    const material = await seed('旧稿的实测原文', '两间阅览室的夜间数据已按同一观测时段对照登记。');
    const numbered = await seed('保存过正式稿号');
    const frozen = await seed('在统一稿号上线前已送审');
    await mutate(t.db.db, numbered.id, author.user.id, numbered.revision, (record) => {
      record.stage = 'withdrawn';
      record.manuscriptNumber = 'LO-2026-0042';
    });
    await mutate(t.db.db, frozen.id, author.user.id, frozen.revision, (record) => {
      snapshot(record, 'submission', new Date());
      record.stage = 'revision';
    });
    expect(new Set((await listing(author)).map(({ id }) => id))).toEqual(
      new Set([numbered.id, frozen.id]),
    );
    expect(new Set((await listing(author, 'limited-observations')).map(({ id }) => id))).toEqual(
      new Set([numbered.id, material.id, frozen.id]),
    );
    const old = await author.req('GET', root + '/' + blank.id);
    expect(old.statusCode, old.body).toBe(200);
    expect(old.json()).toMatchObject({
      id: blank.id,
      venue: 'limited-observations',
      stage: 'draft',
    });
  });

  it('结构化议程作为实质提案进入会场列表，可恢复使用原语种和稿型', async () => {
    const author = await signup(t.app);
    const s = await createSubmission(
      t.app.ctx,
      author.user,
      'street-history',
      null,
      'direct',
      'Street museum oral histories',
      '',
      {
        canonical: true,
        track: 'poster',
        initialDraft: {
          language: 'en',
          abstract:
            'Visitors examine five documented interviews about the street museum and map the locations discussed.',
          program: { presenter: author.user.name },
        },
      },
    );
    expect(s.draft.language).toBe('en');
    expect(s.draft.venueData).toMatchObject({
      track: 'poster',
      program: { presenter: author.user.name },
    });
    expect(await listing(author)).toEqual([]);
    expect((await listing(author, 'street-history')).map(({ id }) => id)).toEqual([s.id]);
  });
});
