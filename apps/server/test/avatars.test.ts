import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { AVATAR_PRESET_IDS, type User } from '@srh/shared';
import { avatarDir } from '../src/modules/avatars/service';
import { makeApp, signup, type Session, type TestApp } from './helpers';

/** 用户头像：预置头像、上传图片、恢复首字母（API.md §2.1） */
let t: TestApp;

beforeAll(async () => {
  t = await makeApp();
}, 60_000);

afterAll(async () => {
  await t?.close();
});

const PNG_1PX = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==',
  'base64',
);

function multipart(file: Buffer, filename = 'a.png', field = 'file') {
  const boundary = '----srhavatar';
  const body = Buffer.concat([
    Buffer.from(
      `--${boundary}\r\nContent-Disposition: form-data; name="${field}"; filename="${filename}"\r\nContent-Type: image/png\r\n\r\n`,
    ),
    file,
    Buffer.from(`\r\n--${boundary}--\r\n`),
  ]);
  return { body, contentType: `multipart/form-data; boundary=${boundary}` };
}

async function upload(s: Session, file: Buffer, filename?: string) {
  const { body, contentType } = multipart(file, filename);
  return t.app.inject({
    method: 'POST',
    url: '/api/v1/auth/me/avatar',
    payload: body,
    headers: { cookie: s.cookie, 'content-type': contentType },
  });
}

describe('avatars', () => {
  it('new users get a preset avatar; PATCH picks another preset, null restores initials', async () => {
    const s = await signup(t.app, '头像甲');
    expect(s.user.avatarUrl).toMatch(/^preset:/u);
    const id = AVATAR_PRESET_IDS.at(-1)!;
    const res = await s.req('PATCH', '/auth/me', { avatarUrl: `preset:${id}` });
    expect(res.statusCode).toBe(200);
    expect(res.json<User>().avatarUrl).toBe(`preset:${id}`);

    expect((await s.req('PATCH', '/auth/me', { avatarUrl: 'preset:nope-01' })).statusCode).toBe(
      422,
    );
    expect(
      (await s.req('PATCH', '/auth/me', { avatarUrl: 'https://evil.example/a.png' })).statusCode,
    ).toBe(422);
    expect(
      (await s.req('PATCH', '/auth/me', { avatarUrl: 'upload:aaaaaaaaaaaaaaaaaaaaaaaa.png' }))
        .statusCode,
    ).toBe(422);

    const reset = await s.req('PATCH', '/auth/me', { avatarUrl: null });
    expect(reset.json<User>().avatarUrl).toBeNull();
  });

  it('upload stores the image, serves it publicly, and removes the old file on change', async () => {
    const s = await signup(t.app, '头像乙');
    const res = await upload(s, PNG_1PX);
    expect(res.statusCode).toBe(200);
    const ref = res.json<User>().avatarUrl!;
    expect(ref).toMatch(/^upload:[a-f0-9]{24}\.png$/u);
    const file = ref.slice('upload:'.length);
    expect(existsSync(join(avatarDir(t.app.ctx), file))).toBe(true);

    const got = await t.app.inject({ method: 'GET', url: `/api/v1/avatars/${file}` });
    expect(got.statusCode).toBe(200);
    expect(got.headers['content-type']).toBe('image/png');
    expect(got.headers['cache-control']).toContain('immutable');
    expect(got.rawPayload.equals(PNG_1PX)).toBe(true);

    // 传回当前上传值 = 不变
    const same = await s.req('PATCH', '/auth/me', { avatarUrl: ref, name: '头像乙改' });
    expect(same.json<User>()).toMatchObject({ avatarUrl: ref, name: '头像乙改' });

    // 换成预置头像后旧文件被删
    await s.req('PATCH', '/auth/me', { avatarUrl: `preset:${AVATAR_PRESET_IDS[0]}` });
    expect(existsSync(join(avatarDir(t.app.ctx), file))).toBe(false);
    expect((await t.app.inject({ method: 'GET', url: `/api/v1/avatars/${file}` })).statusCode).toBe(
      404,
    );
  });

  it('rejects non-images, path tricks and anonymous uploads', async () => {
    const s = await signup(t.app, '头像丙');
    const bad = await upload(s, Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"/>'), 'a.svg');
    expect(bad.statusCode).toBe(400);
    expect(
      (await t.app.inject({ method: 'GET', url: '/api/v1/avatars/..%2F..%2Fx.png' })).statusCode,
    ).toBe(404);
    const { body, contentType } = multipart(PNG_1PX);
    const anon = await t.app.inject({
      method: 'POST',
      url: '/api/v1/auth/me/avatar',
      payload: body,
      headers: { 'content-type': contentType },
    });
    expect(anon.statusCode).toBe(401);
  });
});
