import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { setupCollabApp, type CollabTestApp } from './helpers';

const P = 'prj_hooks';
let t: CollabTestApp;

beforeAll(async () => {
  t = await setupCollabApp();
  await t.seedUser('usr_owner', '王老师');
  await t.seedProject(P, 'usr_owner');
}, 60_000);

afterAll(async () => {
  await t?.close();
});

describe('后端接口对接', () => {
  it('协作写接口拒绝跨站来源，同源放行', async () => {
    const url = `/api/v1/projects/${P}/docs`;
    const bad = await t.app.inject({
      method: 'POST',
      url,
      headers: { ...t.as('usr_owner'), origin: 'https://evil.example' },
      payload: { title: '跨站' },
    });
    expect(bad.statusCode).toBe(403);
    const crossSite = await t.app.inject({
      method: 'POST',
      url,
      headers: { ...t.as('usr_owner'), 'sec-fetch-site': 'cross-site' },
      payload: { title: '跨站 2' },
    });
    expect(crossSite.statusCode).toBe(403);
    const ok = await t.app.inject({
      method: 'POST',
      url,
      headers: t.as('usr_owner'),
      payload: { title: '正常' },
    });
    expect(ok.statusCode).toBe(201);
  });
});
