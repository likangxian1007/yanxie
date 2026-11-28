import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { and, eq } from 'drizzle-orm';
import * as Y from 'yjs';
import WebSocket from 'ws';
import { HocuspocusProvider, HocuspocusProviderWebsocket } from '@hocuspocus/provider';
import type { AddressInfo } from 'node:net';
import type { DocumentContent, DocumentMeta, ProjectMember } from '@srh/shared';
import { collab } from '../../src/agents/tools/collab-port';
import { documents, projectMembers, reports } from '../../src/db/schema';
import { documentConnections } from '../../src/realtime/collab';
import { setupCollabApp, type CollabTestApp } from './helpers';

const P = 'prj_fix';
const base = `/api/v1/projects/${P}`;

let t: CollabTestApp;

type Method = 'GET' | 'POST' | 'PATCH' | 'DELETE';
async function req(user: string, method: Method, url: string, payload?: unknown) {
  return t.app.inject({
    method,
    url: url.startsWith('/api') ? url : `${base}${url}`,
    headers: t.as(user),
    ...(payload === undefined ? {} : { payload: payload as Record<string, unknown> }),
  });
}

const waitFor = async (check: () => boolean, ms = 5000) => {
  const start = Date.now();
  while (!check()) {
    if (Date.now() - start > ms) throw new Error('超时');
    await new Promise((r) => setTimeout(r, 25));
  }
};
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

beforeAll(async () => {
  t = await setupCollabApp();
  await t.seedUser('usr_o', '王老师');
  await t.seedUser('usr_a', '张三');
  await t.seedUser('usr_b', '李四');
  await t.seedUser('usr_g', '访客');
  await t.seedProject(P, 'usr_o');
  await t.addMember(P, 'usr_a', 'member');
  await t.addMember(P, 'usr_b', 'member');
  await t.addMember(P, 'usr_g', 'guest');
}, 60_000);

afterAll(async () => {
  await t?.close();
});

describe('关联个人线程', () => {
  it('实验接口与端口已移除，不接受个人线程关联', async () => {
    expect(
      (await req('usr_a', 'POST', '/experiments', { title: 'x', threadId: 'thr_pa' })).statusCode,
    ).toBe(404);
    expect(collab('experiments')).toBeUndefined();
  });
});

describe('组会汇报', () => {
  async function seedReport(id: string) {
    await t.db.db.insert(reports).values({
      id,
      projectId: P,
      title: `汇报 ${id}`,
      periodStart: new Date('2026-10-19T00:00:00Z'),
      periodEnd: new Date('2026-10-26T00:00:00Z'),
      content: '# 本周进展\n- 完成基线',
      createdBy: { kind: 'user', id: 'usr_a', name: '张三' },
    });
  }

  it('两人同时打开组会协作稿得到同一份文档', async () => {
    await seedReport('rpt_fix_doc');
    const results = await Promise.all([
      req('usr_a', 'POST', '/reports/rpt_fix_doc/document'),
      req('usr_b', 'POST', '/reports/rpt_fix_doc/document'),
    ]);
    expect(results.map((r) => r.statusCode)).toEqual([201, 201]);
    const docs = await t.db.db
      .select()
      .from(documents)
      .where(and(eq(documents.projectId, P), eq(documents.title, '汇报 rpt_fix_doc')));
    expect(docs).toHaveLength(1);
    const [report] = await t.db.db.select().from(reports).where(eq(reports.id, 'rpt_fix_doc'));
    expect(report?.documentId).toBe(docs[0]!.id);
    for (const result of results)
      expect(result.json()).toMatchObject({
        document: { id: docs[0]!.id },
        report: { documentId: docs[0]!.id },
      });
  });
});

// ---------------------------------------------------------------- 4 / 12. /collab 连接

describe('/collab 连接随权限变化断开', () => {
  let url = '';
  const opened: { close(): void }[] = [];

  beforeAll(async () => {
    await t.app.listen({ port: 0, host: '127.0.0.1' });
    const { port } = t.app.server.address() as AddressInfo;
    url = `ws://127.0.0.1:${port}/collab`;
  }, 30_000);

  afterAll(() => {
    for (const c of opened) c.close();
  });

  function connect(docId: string, user: string) {
    const doc = new Y.Doc();
    const socket = new HocuspocusProviderWebsocket({
      url: `${url}/${docId}?testUser=${user}`,
      WebSocketPolyfill: WebSocket,
    } as ConstructorParameters<typeof HocuspocusProviderWebsocket>[0]);
    const provider = new HocuspocusProvider({
      websocketProvider: socket,
      name: docId,
      document: doc,
      token: 'cookie',
    });
    provider.attach();
    const synced = new Promise<void>((resolve) => {
      if (provider.isSynced) resolve();
      provider.on('synced', () => resolve());
    });
    const handle = {
      doc,
      synced,
      close() {
        provider.destroy();
        socket.destroy();
      },
    };
    opened.push(handle);
    return handle;
  }

  async function createDoc(title: string): Promise<DocumentMeta> {
    const res = await req('usr_o', 'POST', '/docs', { title, kind: 'latex', markdown: 'x' });
    expect(res.statusCode, res.body).toBe(201);
    return res.json<DocumentMeta>();
  }

  const read = async (docId: string) =>
    (await req('usr_o', 'GET', `/docs/${docId}/markdown`)).json<DocumentContent>().markdown;

  const writableConns = (docId: string, userId: string) =>
    documentConnections(t.app.ctx, docId).filter((c) => c.userId === userId && !c.readOnly);

  it('文档归档后断开在线编辑者，之后的编辑不再写进文档', async () => {
    const meta = await createDoc('归档测试');
    const a = connect(meta.id, 'usr_a');
    await a.synced;
    expect(writableConns(meta.id, 'usr_a')).toHaveLength(1);

    const res = await req('usr_a', 'PATCH', `/docs/${meta.id}`, { archived: true });
    expect(res.statusCode, res.body).toBe(200);
    await waitFor(() => writableConns(meta.id, 'usr_a').length === 0);

    a.doc.getText('source').insert(0, '归档后的编辑');
    await sleep(400);
    expect(await read(meta.id)).not.toContain('归档后的编辑');
  }, 15_000);

  it('成员被移出：断开他的连接，编辑不再生效', async () => {
    await t.seedUser('usr_kick', '被移出的人');
    await t.addMember(P, 'usr_kick', 'member');
    const meta = await createDoc('移出测试');
    const k = connect(meta.id, 'usr_kick');
    await k.synced;
    expect(writableConns(meta.id, 'usr_kick')).toHaveLength(1);

    await t.db.db
      .delete(projectMembers)
      .where(and(eq(projectMembers.projectId, P), eq(projectMembers.userId, 'usr_kick')));
    await t.app.ctx.bus.publish({
      projectId: P,
      type: 'member.removed',
      payload: { userId: 'usr_kick' },
      actor: { kind: 'user', id: 'usr_o', name: '王老师' },
    });
    await waitFor(() => writableConns(meta.id, 'usr_kick').length === 0);

    k.doc.getText('source').insert(0, '移出后的编辑');
    await sleep(400);
    expect(await read(meta.id)).not.toContain('移出后的编辑');
  }, 15_000);

  it('角色降为访客：断开后重连只读', async () => {
    const meta = await createDoc('降级测试');
    const b = connect(meta.id, 'usr_b');
    await b.synced;
    expect(writableConns(meta.id, 'usr_b')).toHaveLength(1);

    await t.db.db
      .update(projectMembers)
      .set({ role: 'guest' })
      .where(and(eq(projectMembers.projectId, P), eq(projectMembers.userId, 'usr_b')));
    const member: ProjectMember = {
      projectId: P,
      user: {
        id: 'usr_b',
        name: '李四',
        email: 'usr_b@example.com',
        avatarColor: 0,
        avatarUrl: null,
      },
      role: 'guest',
      joinedAt: new Date().toISOString(),
    };
    await t.app.ctx.bus.publish({
      projectId: P,
      type: 'member.updated',
      payload: member,
      actor: { kind: 'user', id: 'usr_o', name: '王老师' },
    });
    await waitFor(() => writableConns(meta.id, 'usr_b').length === 0);

    b.doc.getText('source').insert(0, '降级后的编辑');
    await sleep(400);
    expect(await read(meta.id)).not.toContain('降级后的编辑');

    // 恢复角色，免得影响其他用例
    await t.db.db
      .update(projectMembers)
      .set({ role: 'member' })
      .where(and(eq(projectMembers.projectId, P), eq(projectMembers.userId, 'usr_b')));
  }, 15_000);
});
