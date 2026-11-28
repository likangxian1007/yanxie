import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { eq } from 'drizzle-orm';
import { users } from '../src/db/schema';
import { openStreams } from '../src/modules/feedback/changelog-public';
import { makeApp, sessionFor, signup, type Session, type TestApp } from './helpers';

/** 使用说明站读的公开更新日志：免登录、只给已发布条目、不泄露作者与工单；写操作后 SSE 推送 changed */
describe('公开更新日志', () => {
  let t: TestApp;
  let admin: Session;
  let base = '';

  beforeAll(async () => {
    t = await makeApp();
    const s = await signup(t.app, '管理员');
    await t.db.db.update(users).set({ isAdmin: true }).where(eq(users.id, s.user.id));
    admin = sessionFor(t.app, { ...s.user, isAdmin: true }, s.cookie);
    base = await t.app.listen({ port: 0, host: '127.0.0.1' });
  }, 60_000);
  afterAll(async () => t.close());

  it('免登录读取，只含已发布条目与公开字段', async () => {
    const tk = (
      await admin.req('POST', '/feedback/tickets', { kind: 'idea', title: '内部工单标题' })
    ).json<{ no: number }>();
    await admin.req('POST', '/changelog', {
      version: 'v-draft',
      title: '草稿',
      body: '还没发布',
      tags: ['feature'],
      publish: false,
    });
    await admin.req('POST', '/changelog', {
      version: 'v1.0.0',
      title: '已发布',
      body: '- 上线了',
      tags: ['feature'],
      ticketNos: [tk.no],
      publish: true,
    });
    const res = await t.app.inject({ method: 'GET', url: '/api/v1/public/changelog' });
    expect(res.statusCode).toBe(200);
    expect(res.headers['cache-control']).toContain('max-age');
    const list = res.json<Record<string, unknown>[]>();
    expect(list.map((x) => x.version)).toEqual(['v1.0.0']);
    expect(list[0]).not.toHaveProperty('author');
    expect(list[0]).not.toHaveProperty('tickets');
    expect(JSON.stringify(list)).not.toContain('内部工单标题');
    expect(list[0]?.publishedAt).toBeTruthy();
  });

  it('写操作后流里收到 changed', async () => {
    const ctrl = new AbortController();
    const res = await fetch(`${base}/api/v1/public/changelog/stream`, { signal: ctrl.signal });
    expect(res.status).toBe(200);
    expect(res.headers.get('content-type')).toContain('text/event-stream');
    const reader = res.body!.getReader();
    const dec = new TextDecoder();
    let buf = '';
    const until = async (needle: string) => {
      const deadline = Date.now() + 5000;
      while (!buf.includes(needle)) {
        if (Date.now() > deadline) throw new Error(`没收到 ${needle}：${buf}`);
        const { value, done } = await reader.read();
        if (done) throw new Error('流提前结束');
        buf += dec.decode(value, { stream: true });
      }
    };
    await until('event: ready');
    expect(openStreams()).toBeGreaterThan(0);
    const created = (
      await admin.req('POST', '/changelog', {
        version: 'v1.1.0',
        title: '实时',
        body: 'x',
        tags: ['fix'],
        publish: true,
      })
    ).json<{ id: string }>();
    await until('event: changed');
    expect(buf).toContain(created.id);
    ctrl.abort();
    await reader.cancel().catch(() => undefined);
  });
});
