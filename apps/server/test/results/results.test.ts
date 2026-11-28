import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { and, eq } from 'drizzle-orm';
import type {
  Message,
  Page,
  Project,
  PublicResult,
  ResearchItem,
  ResearchResult,
} from '@srh/shared';
import { agentSessions, projects, threads, users } from '../../src/db/schema';
import { toolsFor } from '../../src/agents/tools/index';
import { resultTools } from '../../src/agents/tools/results';
import { ToolError, type ToolContext } from '../../src/agents/tools/types';
import { storeConversationFile, writeProjectFile } from '../../src/modules/files/service';
import { saveArtifact } from '../../src/modules/research/artifacts';
import { createProjectThread } from '../../src/modules/threads/service';
import { makeApp, sessionFor, setupProject, signup, type Session, type TestApp } from '../helpers';

/** 研究成果卡（API.md §2.29）：发布、快照不可变、核对、公开链接、精选、agent 工具。 */
let t: TestApp;
let project: Project;
let owner: Session;
let member: Session;
let advisor: Session;
let guest: Session;
let outsider: Session;

const P = () => `/projects/${project.id}`;
// 1×1 PNG
const PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==',
  'base64',
);
const ownerActor = () => ({ kind: 'user' as const, id: owner.user.id, name: owner.user.name });

async function put(path: string, data: Buffer | string, mime?: string) {
  return (await writeProjectFile(t.app.ctx, ownerActor(), project.id, path, data, mime)).file;
}

async function publish(s: Session, body: object) {
  const res = await s.req('POST', `${P()}/results`, body);
  return res;
}

const anon = (url: string) => t.app.inject({ method: 'GET', url: `/api/v1${url}` });

beforeAll(async () => {
  t = await makeApp();
  const setup = await setupProject(t.app, ['member', 'advisor', 'guest']);
  project = setup.project;
  owner = setup.owner;
  [member, advisor, guest] = setup.others as [Session, Session, Session];
  outsider = await signup(t.app, '路人');
  await put('results/fig1.png', PNG, 'image/png');
  await put('results/metrics.csv', 'model,f1\nTCN,0.87\n', 'text/csv');
  await put('results/config.yaml', 'lr: 0.001\nepochs: 40\n');
}, 60_000);

afterAll(async () => {
  await t?.close();
}, 60_000);

describe('发布与快照', () => {
  let result: ResearchResult;

  it('成员发布：主图、附件、方法依据引用的文件都固定成快照', async () => {
    const res = await publish(member, {
      title: '小样本异常检测基线',
      prompt: '在 12 台机组数据上对比 TCN 和 IsolationForest，给出 F1',
      caption: '(a) 两种方法的 F1；(b) TCN 的阈值曲线',
      figure: { path: 'results/fig1.png' },
      attachments: [{ path: 'results/metrics.csv', label: '指标表' }],
      meta: { software: 'PyTorch 2.5', scale: '12 台机组', duration: '14 分钟', keyNumbers: '' },
      method: {
        baseModel: { text: 'TCN' },
        paramSource: { text: '网格搜索', file: { path: 'results/config.yaml' } },
        rationale: { text: '' },
      },
    });
    expect(res.statusCode, res.body).toBe(201);
    result = res.json<ResearchResult>();
    expect(result.id).toMatch(/^res_/u);
    expect(result.figure).toBe(0);
    expect(result.attachments.map((a) => [a.role, a.name, a.label])).toEqual([
      ['figure', 'fig1.png', 'fig1.png'],
      ['file', 'metrics.csv', '指标表'],
      ['method', 'config.yaml', 'config.yaml'],
    ]);
    expect(result.attachments.every((a) => /^[0-9a-f]{64}$/u.test(a.sha256))).toBe(true);
    expect(result.meta).toEqual({
      software: 'PyTorch 2.5',
      scale: '12 台机组',
      duration: '14 分钟',
    });
    // 空的方法项不保存
    expect(Object.keys(result.method)).toEqual(['baseModel', 'paramSource']);
    expect(result.method.paramSource).toEqual({ text: '网格搜索', attachment: 2 });
    expect(result.visibility).toBe('project');
    expect(result.publicSlug).toBeNull();
    expect(result.checked).toBeNull();
    expect(result.source).toEqual({ kind: 'manual', id: null, title: null });

    const events = await t.app.ctx.bus.listSince(project.id, 0, 1000);
    expect(events.some((e) => e.type === 'result.created')).toBe(true);
  });

  it('原文件被覆盖后，卡片仍读发布时的快照', async () => {
    await put('results/metrics.csv', 'model,f1\nTCN,0.99\n', 'text/csv');
    const res = await member.req('GET', `${P()}/results/${result.id}/files/1`);
    expect(res.statusCode).toBe(200);
    expect(res.body).toContain('0.87');
    expect(res.headers['x-content-type-options']).toBe('nosniff');
    expect(String(res.headers['content-security-policy'])).toContain('sandbox');
    const img = await member.req('GET', `${P()}/results/${result.id}/files/0`);
    expect(img.headers['content-type']).toBe('image/png');
    expect(String(img.headers['content-disposition'])).toMatch(/^inline/u);
    const dl = await member.req('GET', `${P()}/results/${result.id}/files/0?download=1`);
    expect(String(dl.headers['content-disposition'])).toMatch(/^attachment/u);
  });

  it('列表分页、访客可看不可发', async () => {
    const list = await guest.req('GET', `${P()}/results?limit=1`);
    expect(list.statusCode).toBe(200);
    const page = list.json<Page<ResearchResult>>();
    expect(page.items).toHaveLength(1);
    expect((await publish(guest, { title: 'x' })).statusCode).toBe(403);
  });

  it('非成员 404、未登录 401', async () => {
    expect((await outsider.req('GET', `${P()}/results`)).statusCode).toBe(404);
    expect((await anon(`${P()}/results`)).statusCode).toBe(401);
  });

  it('参数错误 422，文件不存在 404，主图不是图片 422', async () => {
    expect((await publish(member, { title: '' })).statusCode).toBe(422);
    expect(
      (await publish(member, { title: 'a', figure: { path: 'a.png', fileId: 'fil_x' } }))
        .statusCode,
    ).toBe(422);
    expect((await publish(member, { title: 'a', figure: { path: 'nope.png' } })).statusCode).toBe(
      404,
    );
    expect(
      (await publish(member, { title: 'a', figure: { path: 'results/metrics.csv' } })).statusCode,
    ).toBe(422);
    // 失败的发布不留下快照或记录
    const page = (await member.req('GET', `${P()}/results`)).json<Page<ResearchResult>>();
    expect(page.items).toHaveLength(1);
  });

  it('改文字要带 baseVersion；内容变了清掉「已核对」', async () => {
    const checked = await advisor.req('POST', `${P()}/results/${result.id}/check`, {
      checked: true,
    });
    expect(checked.statusCode).toBe(200);
    const c = checked.json<ResearchResult>();
    expect(c.checked?.by.name).toBe('王老师');
    expect(c.contentHash).toBe(result.contentHash);

    const stale = await member.req('PATCH', `${P()}/results/${result.id}`, {
      baseVersion: result.version,
      caption: '新图注',
    });
    expect(stale.statusCode).toBe(409);

    const ok = await member.req('PATCH', `${P()}/results/${result.id}`, {
      baseVersion: c.version,
      caption: '(a) 两种方法的 F1',
    });
    expect(ok.statusCode, ok.body).toBe(200);
    result = ok.json<ResearchResult>();
    expect(result.caption).toBe('(a) 两种方法的 F1');
    expect(result.checked).toBeNull();
    expect(result.contentHash).not.toBe(c.contentHash);
    expect((await member.req('PATCH', `${P()}/results/${result.id}`, {})).statusCode).toBe(422);
  });

  it('公开链接：只有 manage 能开；免登录可读，不含内部信息', async () => {
    expect(
      (
        await member.req('POST', `${P()}/results/${result.id}/visibility`, {
          visibility: 'public',
        })
      ).statusCode,
    ).toBe(403);
    const pub = await advisor.req('POST', `${P()}/results/${result.id}/visibility`, {
      visibility: 'public',
    });
    expect(pub.statusCode).toBe(200);
    result = pub.json<ResearchResult>();
    const slug = result.publicSlug!;
    expect(slug).toMatch(/^[A-Za-z0-9_-]{6,32}$/u);

    const one = await anon(`/public/results/${slug}`);
    expect(one.statusCode).toBe(200);
    const body = one.json<PublicResult>();
    expect(body.title).toBe('小样本异常检测基线');
    expect(body.projectName).toBe('图对比学习');
    expect(JSON.stringify(body)).not.toContain(member.user.id);
    expect(JSON.stringify(body)).not.toContain(project.id);
    expect(body.attachments.every((a) => a.origin === '')).toBe(true);
    // 公开内容不带成员姓名、邮箱、项目 id 或课题内路径
    const raw = JSON.stringify(body);
    for (const s of [owner, member, advisor])
      for (const v of [s.user.id, s.user.email, s.user.name]) expect(raw).not.toContain(v);
    expect(raw).not.toContain('results/fig1.png');
    expect(Object.keys(body)).not.toContain('createdBy');
    expect(Object.keys(body)).not.toContain('source');
    const file = await anon(`/public/results/${slug}/files/0`);
    expect(file.statusCode).toBe(200);
    expect(file.headers['content-type']).toBe('image/png');
    expect((await anon(`/public/results/${slug}/files/9`)).statusCode).toBe(404);

    // 未上精选：官网列表里没有
    expect((await anon('/public/results')).json<PublicResult[]>()).toEqual([]);

    // 改回课题内：公开链接立刻失效，再公开沿用同一个短码
    await advisor.req('POST', `${P()}/results/${result.id}/visibility`, {
      visibility: 'project',
    });
    expect((await anon(`/public/results/${slug}`)).statusCode).toBe(404);
    expect((await anon(`/public/results/${slug}/files/0`)).statusCode).toBe(404);
    const again = await owner.req('POST', `${P()}/results/${result.id}/visibility`, {
      visibility: 'public',
    });
    expect(again.json<ResearchResult>().publicSlug).toBe(slug);
  });

  it('上精选只有平台管理员能做，只对公开的成果生效', async () => {
    const slug = result.publicSlug!;
    expect(
      (await owner.req('PUT', `/admin/results/${slug}/featured`, { featured: true })).statusCode,
    ).toBe(403);
    const s = await signup(t.app, '管理员');
    await t.db.db.update(users).set({ isAdmin: true }).where(eq(users.id, s.user.id));
    const admin = sessionFor(t.app, { ...s.user, isAdmin: true }, s.cookie);
    const res = await admin.req('PUT', `/admin/results/${slug}/featured`, { featured: true });
    expect(res.statusCode, res.body).toBe(200);
    const featured = (await anon('/public/results')).json<PublicResult[]>();
    expect(featured.map((r) => r.slug)).toEqual([slug]);
    expect((await anon('/public/results')).headers['cache-control']).toContain('public');

    // 改回课题内后，官网不再显示；精选标记本身保留
    await owner.req('POST', `${P()}/results/${result.id}/visibility`, { visibility: 'project' });
    expect((await anon('/public/results')).json<PublicResult[]>()).toEqual([]);
    expect(
      (await admin.req('PUT', `/admin/results/${slug}/featured`, { featured: false })).statusCode,
    ).toBe(404);
  });

  it('删除：发布人本人或 manage；其他成员 403', async () => {
    const other = await publish(owner, { title: '负责人发的' });
    expect(other.statusCode).toBe(201);
    const id = other.json<ResearchResult>().id;
    expect((await member.req('DELETE', `${P()}/results/${id}`)).statusCode).toBe(403);
    expect((await advisor.req('DELETE', `${P()}/results/${id}`)).statusCode).toBe(204);
    expect((await member.req('GET', `${P()}/results/${id}`)).statusCode).toBe(404);
    expect((await member.req('DELETE', `${P()}/results/${result.id}`)).statusCode).toBe(204);
    expect((await member.req('GET', `${P()}/results/bad`)).statusCode).toBe(404);
  });
});

describe('研究空间产物', () => {
  it('能把研究空间的固定产物发布成成果，按产物快照固定', async () => {
    const record = await owner.req('POST', `${P()}/research/workspaces`, { title: '阈值实验' });
    expect(record.statusCode, record.body).toBe(201);
    const recordId = record.json<{ id: string }>().id;
    const item = await owner.req('POST', `${P()}/research/records/${recordId}/items`, {
      kind: 'note',
      title: '阈值曲线',
      body: '图',
    });
    expect(item.statusCode, item.body).toBe(201);
    const artifact = await saveArtifact(t.app.ctx, ownerActor(), project.id, recordId, {
      itemId: item.json<ResearchItem>().id,
      kind: 'figure',
      mime: 'image/png',
      bytes: PNG,
      summary: '阈值曲线',
      origin: 'member_report',
      requestKey: 'results-test-artifact',
    });
    const res = await publish(owner, {
      title: '阈值曲线',
      figure: { artifactId: artifact.id },
      source: { kind: 'research', id: recordId },
    });
    expect(res.statusCode, res.body).toBe(201);
    const r = res.json<ResearchResult>();
    expect(r.attachments[0]).toMatchObject({
      name: '阈值曲线.png',
      sha256: artifact.hash,
      origin: artifact.id,
    });
    expect(r.source.kind).toBe('research');
    expect(
      (await publish(owner, { title: 'x', figure: { artifactId: 'rart_nope' } })).statusCode,
    ).toBe(404);
  });
});

describe('publish_result 工具', () => {
  async function toolCtx(withThread: boolean, requester: string | null): Promise<ToolContext> {
    const [projectRow] = await t.db.db.select().from(projects).where(eq(projects.id, project.id));
    if (!withThread) {
      const [session] = await t.db.db
        .select()
        .from(agentSessions)
        .where(and(eq(agentSessions.projectId, project.id), eq(agentSessions.role, 'coordinator')));
      return {
        ctx: t.app.ctx,
        session: session!,
        project: projectRow!,
        thread: null,
        turnId: 'turn_test',
        actor: { kind: 'agent', id: session!.id, name: '研协' },
        requesterUserId: requester,
        visible: new Set(),
        setActivity: async () => {},
      };
    }
    const root = (
      await owner.req('POST', `${P()}/timeline`, { body: '跑一下基线' })
    ).json<Message>();
    const { thread, sessionId } = await createProjectThread(t.app.ctx, {
      projectId: project.id,
      rootMessageId: root.id,
      title: '基线实验',
      workingForUserId: owner.user.id,
      actor: { kind: 'agent', id: 'agt_coord', name: '研协' },
    });
    const [threadRow] = await t.db.db.select().from(threads).where(eq(threads.id, thread.id));
    const [session] = await t.db.db
      .select()
      .from(agentSessions)
      .where(eq(agentSessions.id, sessionId));
    return {
      ctx: t.app.ctx,
      session: session!,
      project: projectRow!,
      thread: threadRow!,
      turnId: 'turn_test',
      actor: { kind: 'agent', id: sessionId, name: '研协' },
      requesterUserId: requester,
      visible: new Set(),
      setActivity: async () => {},
    };
  }

  const tool = resultTools[0]!;
  const run = (tc: ToolContext, args: Record<string, unknown>) =>
    tool.run(tc, tool.schema.parse(args) as never) as Promise<Record<string, unknown>>;

  // 「成果」暂时隐藏（PR #147）：publish_result 不再注册，恢复时去掉 skip
  it.skip('只给协调者和线程 agent，个人会话没有', () => {
    expect(toolsFor(t.app.ctx, 'coordinator').some((d) => d.name === 'publish_result')).toBe(true);
    expect(toolsFor(t.app.ctx, 'thread').some((d) => d.name === 'publish_result')).toBe(true);
    expect(toolsFor(t.app.ctx, 'personal').some((d) => d.name === 'publish_result')).toBe(false);
  });

  it('线程 agent 发布：来源记成本线程，发布人记成请求人', async () => {
    const tc = await toolCtx(true, member.user.id);
    const out = await run(tc, {
      title: '线程里的结果',
      prompt: '跑一下基线',
      caption: '(a) F1',
      figure: 'results/fig1.png',
      attachments: [{ file: 'results/metrics.csv' }],
      key_numbers: 'F1 0.87',
      method: { base_model: { text: 'TCN' }, values: { file: 'results/config.yaml' } },
    });
    expect(out.link).toMatch(/^\[线程里的结果\]\(\/p\/prj_/u);
    const r = (
      await member.req('GET', `${P()}/results/${String(out.result_id)}`)
    ).json<ResearchResult>();
    expect(r.source).toEqual({ kind: 'thread', id: tc.thread!.id, title: '基线实验' });
    expect(r.createdBy.kind).toBe('agent');
    expect(r.meta.keyNumbers).toBe('F1 0.87');
    expect(r.method.values).toEqual({ text: '', attachment: 2 });
    // 发布人可以删除 agent 代发的卡片
    expect((await member.req('DELETE', `${P()}/results/${r.id}`)).statusCode).toBe(204);
  });

  it('不是成员发起的一轮不能发布；文件不存在给出原因', async () => {
    const tc = await toolCtx(false, null);
    await expect(run(tc, { title: 'x', prompt: '', caption: '' })).rejects.toBeInstanceOf(
      ToolError,
    );
    const tc2 = await toolCtx(false, owner.user.id);
    await expect(
      run(tc2, { title: 'x', prompt: '', caption: '', figure: 'missing.png' }),
    ).rejects.toThrow(/不存在/u);
    const ok = await run(tc2, { title: '协调者发的', prompt: '', caption: '' });
    const r = (
      await owner.req('GET', `${P()}/results/${String(ok.result_id)}`)
    ).json<ResearchResult>();
    expect(r.source.kind).toBe('timeline');
  });
});

describe('边界', () => {
  it('个人空间的文件读不到；SVG 附件不内联', async () => {
    const mine = await storeConversationFile(
      t.app.ctx,
      project.id,
      member.user.id,
      { kind: 'user', id: member.user.id, name: member.user.name },
      'secret.png',
      PNG,
      'image/png',
    );
    const res = await publish(member, {
      title: '个人文件',
      prompt: '',
      caption: '',
      figure: { fileId: mine.id },
      source: { kind: 'manual' },
    });
    expect(res.statusCode).toBe(404);

    await put('results/plot.svg', '<svg xmlns="http://www.w3.org/2000/svg"/>', 'image/svg+xml');
    const ok = await publish(owner, {
      title: 'SVG',
      prompt: '',
      caption: '',
      attachments: [{ path: 'results/plot.svg' }],
      source: { kind: 'manual' },
    });
    expect(ok.statusCode).toBe(201);
    const r = ok.json<ResearchResult>();
    const file = await owner.req('GET', `${P()}/results/${r.id}/files/0`);
    expect(file.statusCode).toBe(200);
    expect(String(file.headers['content-disposition'])).toMatch(/^attachment/u);
    expect(file.headers['x-content-type-options']).toBe('nosniff');
  });
});
