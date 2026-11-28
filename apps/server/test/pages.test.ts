import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { eq } from 'drizzle-orm';
import type { Project } from '@srh/shared';
import { makeApp, setupProject, type Session, type TestApp } from './helpers';
import { agentSessions, projects, threads } from '../src/db/schema';
import { createProjectThread } from '../src/modules/threads/service';
import { createMessage } from '../src/modules/timeline/service';
import { pageTools } from '../src/agents/tools/pages';
import { messagingTools } from '../src/agents/tools/messaging';
import { toolsFor } from '../src/agents/tools/index';
import { ToolError, type ToolContext } from '../src/agents/tools/types';

let t: TestApp;
let project: Project;
let owner: Session;
let member: Session;
let tc: ToolContext;

const tool = (name: string) => {
  const def = [...pageTools, ...messagingTools].find((d) => d.name === name);
  if (!def) throw new Error(`no tool ${name}`);
  return (args: unknown) => def.run(tc, def.schema.parse(args));
};

beforeAll(async () => {
  t = await makeApp();
  const s = await setupProject(t.app, ['member']);
  project = s.project;
  owner = s.owner;
  member = s.others[0]!;
  const ctx = t.app.ctx;
  const ownerRef = { kind: 'user' as const, id: owner.user.id, name: owner.user.name };
  const root = await createMessage(ctx, {
    projectId: project.id,
    threadId: null,
    author: ownerRef,
    body: '做一个数据看板',
  });
  const { thread, sessionId } = await createProjectThread(ctx, {
    projectId: project.id,
    rootMessageId: root.id,
    title: '数据看板',
    workingForUserId: owner.user.id,
    actor: ownerRef,
  });
  const [threadRow] = await t.db.db.select().from(threads).where(eq(threads.id, thread.id));
  const [sessionRow] = await t.db.db
    .select()
    .from(agentSessions)
    .where(eq(agentSessions.id, sessionId));
  const [projectRow] = await t.db.db.select().from(projects).where(eq(projects.id, project.id));
  tc = {
    ctx,
    session: sessionRow!,
    project: projectRow!,
    thread: threadRow!,
    turnId: 'turn_test',
    actor: { kind: 'agent', id: sessionId, name: '研协' },
    requesterUserId: owner.user.id,
    visible: new Set(),
    setActivity: async () => {},
  };
}, 60_000);

afterAll(async () => {
  await t?.close();
});

describe('交互页面', () => {
  let pageId = '';

  it('线程 agent 能看到页面工具', () => {
    const names = toolsFor(t.app.ctx, 'thread').map((d) => d.name);
    expect(names).toEqual(expect.arrayContaining(['publish_page', 'list_pages', 'read_page']));
  });

  it('发布第 1 版，片段会补成完整文档', async () => {
    const r = (await tool('publish_page')({
      title: '实验看板',
      html: '<h1>hi</h1><script>document.title="x"</script>',
      description: '准确率对比',
    })) as { page_id: string; version: number; created: boolean };
    expect(r.created).toBe(true);
    expect(r.version).toBe(1);
    pageId = r.page_id;
    expect(pageId).toMatch(/^pg_/u);
    const res = await member.req('GET', `/projects/${project.id}/pages/${pageId}/versions/1`);
    expect(res.statusCode).toBe(200);
    const html = res.json<{ html: string }>().html;
    expect(html).toMatch(/^<!doctype html>/u);
    expect(html).toContain('name="viewport"');
    expect(html).toContain('<h1>hi</h1>');
  });

  it('同一页面再次发布是新版本，旧版本保留', async () => {
    const r = (await tool('publish_page')({
      title: '实验看板',
      html: '<!doctype html><html><body>v2</body></html>',
      page_id: pageId,
      note: '加了图',
    })) as { version: number; created: boolean };
    expect(r).toMatchObject({ version: 2, created: false });
    const d = await member.req('GET', `/projects/${project.id}/pages/${pageId}`);
    const detail = d.json<{
      latestVersion: number;
      versions: { version: number; note: string }[];
    }>();
    expect(detail.latestVersion).toBe(2);
    expect(detail.versions.map((v) => v.version)).toEqual([2, 1]);
    expect(detail.versions[0]!.note).toBe('加了图');
    const v1 = await member.req('GET', `/projects/${project.id}/pages/${pageId}/versions/1`);
    expect(v1.json<{ html: string }>().html).toContain('<h1>hi</h1>');
  });

  it('直接打开整页带 CSP sandbox（不同源，拿不到登录态）', async () => {
    const res = await member.req('GET', `/projects/${project.id}/pages/${pageId}/raw`);
    expect(res.statusCode).toBe(200);
    expect(String(res.headers['content-type'])).toContain('text/html');
    const csp = String(res.headers['content-security-policy']);
    expect(csp).toMatch(/^sandbox /u);
    expect(csp).not.toContain('allow-same-origin');
    expect(res.body).toContain('v2');
  });

  it('reply 附上页面后进产出库，带线程名和版本；不存在的页面被拒绝', async () => {
    await expect(
      tool('reply')({ body: '看板好了', outputs: [{ kind: 'page', ref: 'pg_nope', title: 'x' }] }),
    ).rejects.toBeInstanceOf(ToolError);
    await tool('reply')({
      body: '看板好了',
      outputs: [{ kind: 'page', ref: pageId, title: '实验看板' }],
    });
    const res = await member.req('GET', `/projects/${project.id}/outputs?kind=page`);
    expect(res.statusCode).toBe(200);
    const items = res.json<{ items: { ref: string; threadTitle: string; pageVersion: number }[] }>()
      .items;
    expect(items).toHaveLength(1);
    expect(items[0]).toMatchObject({ ref: pageId, threadTitle: '数据看板', pageVersion: 2 });
  });

  it('课题外的人看不到页面', async () => {
    const res = await t.app.inject({
      method: 'GET',
      url: `/api/v1/projects/${project.id}/pages/${pageId}/raw`,
    });
    expect([401, 404]).toContain(res.statusCode);
  });

  it('超过大小上限会报错', async () => {
    await expect(
      tool('publish_page')({ title: '太大', html: 'x'.repeat(600 * 1024) }),
    ).rejects.toBeInstanceOf(ToolError);
  });

  it('分享问卷：免登录打开、访客提交、成员看汇总与 CSV、关闭后链接失效', async () => {
    const r = (await tool('publish_page')({
      title: '满意度问卷',
      html: '<!doctype html><html><head><title>q</title></head><body><form>Q1</form></body></html>',
      share: true,
    })) as { page_id: string; share_url: string };
    expect(r.share_url).toMatch(/\/api\/v1\/public\/pages\/[\w-]{16,}$/u);
    const token = r.share_url.split('/').pop()!;
    const pub = await t.app.inject({ method: 'GET', url: `/api/v1/public/pages/${token}` });
    expect(pub.statusCode).toBe(200);
    expect(String(pub.headers['content-security-policy'])).not.toContain('allow-same-origin');
    expect(pub.body).toContain('window.srh');
    expect(pub.body.indexOf('window.srh')).toBeLessThan(pub.body.indexOf('<title>'));

    const submit = (body: string) =>
      t.app.inject({
        method: 'POST',
        url: `/api/v1/public/pages/${token}/submissions`,
        headers: { 'content-type': 'text/plain;charset=utf-8', origin: 'null' },
        payload: body,
      });
    const ok = await submit(JSON.stringify({ data: { 满意度: '5', 建议: 'a,"b"' } }));
    expect(ok.statusCode).toBe(201);
    expect(ok.headers['access-control-allow-origin']).toBe('*');
    expect((await submit('[1,2]')).statusCode).toBe(400);
    expect((await submit(JSON.stringify({ data: { x: 'y'.repeat(20 * 1024) } }))).statusCode).toBe(
      400,
    );

    await member.req('POST', `/projects/${project.id}/pages/${r.page_id}/submissions`, {
      满意度: '4',
    });
    const list = await member.req('GET', `/projects/${project.id}/pages/${r.page_id}/submissions`);
    const items = list.json<{ items: { source: string }[] }>().items;
    expect(items.map((i) => i.source)).toEqual(['member', 'public']);
    const csv = await member.req(
      'GET',
      `/projects/${project.id}/pages/${r.page_id}/submissions?format=csv`,
    );
    expect(csv.body).toContain('满意度');
    expect(csv.body).toContain('"a,""b"""');
    const d = await member.req('GET', `/projects/${project.id}/pages/${r.page_id}`);
    expect(d.json<{ submissionCount: number }>().submissionCount).toBe(2);

    const off = await member.req('POST', `/projects/${project.id}/pages/${r.page_id}/share`, {
      action: 'disable',
    });
    expect(off.json<{ shareToken: string | null }>().shareToken).toBeNull();
    const gone = await t.app.inject({ method: 'GET', url: `/api/v1/public/pages/${token}` });
    expect(gone.statusCode).toBe(404);
    expect((await submit('{"a":1}')).statusCode).toBe(404);
  });

  it('访客提交限频', async () => {
    const r = (await tool('publish_page')({ title: '限频', html: '<p>x</p>', share: true })) as {
      share_url: string;
    };
    const token = r.share_url.split('/').pop()!;
    let last = 0;
    for (let i = 0; i < 21; i++) {
      const res = await t.app.inject({
        method: 'POST',
        url: `/api/v1/public/pages/${token}/submissions`,
        headers: { 'content-type': 'application/json' },
        payload: { data: { i } },
      });
      last = res.statusCode;
    }
    expect(last).toBe(429);
  });
});
