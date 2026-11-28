import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { eq } from 'drizzle-orm';
import { normalizeThreadLabel, type Project, type ThreadTidyProposal } from '@srh/shared';
import { makeApp, setupProject, type Session, type TestApp } from './helpers';
import { messages, threads } from '../src/db/schema';
import { createProjectThread } from '../src/modules/threads/service';
import { createMessage } from '../src/modules/timeline/service';
import { mergedLabel, proposeTidy } from '../src/modules/threads/tidy';

let t: TestApp;
let project: Project;
let owner: Session;
const COORD = { kind: 'agent' as const, id: 'agt_coord', name: '研协' };
const ids: Record<string, string> = {};

async function thread(
  title: string,
  label: string | null,
  opts: { idleDays?: number; bucket?: string } = {},
) {
  const ctx = t.app.ctx;
  const ref = { kind: 'user' as const, id: owner.user.id, name: owner.user.name };
  const root = await createMessage(ctx, {
    projectId: project.id,
    threadId: null,
    author: ref,
    body: title,
  });
  const res = await createProjectThread(ctx, {
    projectId: project.id,
    rootMessageId: root.id,
    title,
    label,
    workingForUserId: owner.user.id,
    actor: COORD,
  });
  await ctx.db.db
    .update(threads)
    .set({
      statusBucket: (opts.bucket ?? 'completed') as 'completed',
      lastActivityAt: new Date(Date.now() - (opts.idleDays ?? 0) * 86_400_000),
    })
    .where(eq(threads.id, res.thread.id));
  ids[title] = res.thread.id;
  return res.thread.id;
}

beforeAll(async () => {
  t = await makeApp();
  const s = await setupProject(t.app, ['member']);
  project = s.project;
  owner = s.owner;
  await thread('综述A', '文献', { idleDays: 5 });
  await thread('综述B', '文献调研');
  await thread('综述C', '文献调研/预印本');
  await thread('实验A', null);
  await thread('跑着的', '实验', { idleDays: 10, bucket: 'working' });
});
afterAll(async () => t?.close());

describe('标签规范化', () => {
  it('分级、去空白、清空', () => {
    expect(normalizeThreadLabel(' 文献 / 综述 ')).toBe('文献/综述');
    expect(normalizeThreadLabel('a//b/c/d')).toBe('a/b/c');
    expect(normalizeThreadLabel('  ')).toBeNull();
    expect(mergedLabel('文献调研/预印本', '文献调研', '文献')).toBe('文献/预印本');
    expect(mergedLabel('文献学', '文献', 'x')).toBeNull();
  });
});

describe('整理卡', () => {
  it('提议 → 成员确认后才生效；在跑的线程不能收起', async () => {
    const ctx = t.app.ctx;
    const res = await proposeTidy(ctx, project.id, COORD, {
      summary: '补 1 个标签，合并 1 组，收起 1 个',
      labels: [{ thread_id: ids['实验A']!, label: '实验', reason: '和已有实验归一类' }],
      merges: [{ from: '文献调研', to: '文献' }],
      resolve: [{ thread_id: ids['综述A']! }, { thread_id: ids['跑着的']! }],
    });
    expect(res.messageId).toBeTruthy();
    expect(res.changes).toHaveLength(4);
    expect(res.rejected.some((r) => r.thread_id === ids['跑着的'])).toBe(true);

    // 还没确认：什么都没改
    const [b] = await ctx.db.db.select().from(threads).where(eq(threads.id, ids['综述B']!));
    expect(b!.label).toBe('文献调研');

    // 跳过「综述C」那一项
    const cIndex = res.changes.findIndex((c) => c.threadId === ids['综述C']);
    const r = await owner.req('POST', `/projects/${project.id}/tidy/${res.messageId}`, {
      accept: true,
      skip: [cIndex],
    });
    expect(r.statusCode).toBe(200);
    const p = r.json<ThreadTidyProposal>();
    expect(p.state).toBe('applied');

    const rows = await ctx.db.db.select().from(threads).where(eq(threads.projectId, project.id));
    const by = new Map(rows.map((x) => [x.id, x]));
    expect(by.get(ids['综述B']!)!.label).toBe('文献');
    expect(by.get(ids['综述C']!)!.label).toBe('文献调研/预印本');
    expect(by.get(ids['实验A']!)!.label).toBe('实验');
    expect(by.get(ids['综述A']!)!.resolved).toBe(true);

    const [msg] = await ctx.db.db.select().from(messages).where(eq(messages.id, res.messageId!));
    expect((msg!.meta as { tidy: ThreadTidyProposal }).tidy.state).toBe('applied');

    // 处理过的卡不能再点
    const again = await owner.req('POST', `/projects/${project.id}/tidy/${res.messageId}`, {
      accept: true,
    });
    expect(again.statusCode).toBe(409);
  });

  it('没有可改的就不发卡', async () => {
    const res = await proposeTidy(t.app.ctx, project.id, COORD, {
      summary: '无',
      labels: [{ thread_id: ids['实验A']!, label: '实验' }],
    });
    expect(res.messageId).toBeNull();
  });

  it('点「整理」会唤醒协调者', async () => {
    const r = await owner.req('POST', `/projects/${project.id}/threads/tidy`, {});
    expect(r.statusCode).toBe(200);
  });
});
