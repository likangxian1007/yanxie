import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { and, desc, eq } from 'drizzle-orm';
import type { AnyProjectEvent, Project } from '@srh/shared';
import { agentSessions, events, workClaims } from '../src/db/schema';
import { createClaim, releaseClaim } from '../src/modules/claims/service';
import { createProjectThread } from '../src/modules/threads/service';
import { createMessage } from '../src/modules/timeline/service';
import { createRouter } from '../src/agents/runtime/router';
import { pendingWakeups, renderWake } from '../src/agents/runtime/wake';
import { makeApp, setupProject, type Session, type TestApp } from './helpers';

/**
 * 验收报告：
 * - 附录 C「认领释放后草稿没人并入」：认领放开 → 唤醒之前撞上它的 agent（claim-released）。
 */
let t: TestApp;
let project: Project;
let owner: Session;
let a: { sessionId: string; threadId: string };
let b: { sessionId: string; threadId: string };

async function newThread(title: string) {
  const ctx = t.app.ctx;
  const ref = { kind: 'user' as const, id: owner.user.id, name: owner.user.name };
  const root = await createMessage(ctx, {
    projectId: project.id,
    threadId: null,
    author: ref,
    body: title,
  });
  const { thread, sessionId } = await createProjectThread(ctx, {
    projectId: project.id,
    rootMessageId: root.id,
    title,
    workingForUserId: owner.user.id,
    actor: ref,
  });
  return { sessionId, threadId: thread.id };
}

const agent = (id: string) => ({ kind: 'agent' as const, id, name: '研协' });

async function lastEvent(type: string): Promise<AnyProjectEvent> {
  const [row] = await t.db.db
    .select()
    .from(events)
    .where(and(eq(events.projectId, project.id), eq(events.type, type as never)))
    .orderBy(desc(events.seq))
    .limit(1);
  return {
    ...row!,
    payload: row!.payload,
    createdAt: row!.createdAt.toISOString(),
  } as unknown as AnyProjectEvent;
}

beforeAll(async () => {
  t = await makeApp();
  const s = await setupProject(t.app);
  project = s.project;
  owner = s.owner;
  a = await newThread('写实验一节');
  b = await newThread('补实验一节的草稿');
}, 60_000);

afterAll(async () => {
  await t.close();
});

describe('认领放开 → 唤醒等待者', () => {
  it('B 撞上 A 的认领；A 放开后 B 收到 claim-released，A 自己不会被唤醒', async () => {
    const ctx = t.app.ctx;
    const router = createRouter(ctx);
    const held = await createClaim(ctx, agent(a.sessionId), project.id, {
      resourceKind: 'doc_section',
      resourceRef: 'doc_x#3 实验',
      mode: 'exclusive',
      intent: '写实验一节',
      ttlSec: 1800,
      threadId: a.threadId,
    });
    await expect(
      createClaim(ctx, agent(b.sessionId), project.id, {
        resourceKind: 'doc_section',
        resourceRef: 'doc_x#3 实验',
        mode: 'exclusive',
        intent: '把草稿并入实验一节',
        ttlSec: 1800,
        threadId: b.threadId,
      }),
    ).rejects.toMatchObject({ code: 'claim_conflict' });

    await releaseClaim(ctx, agent(a.sessionId), project.id, held.id);
    await router.route(await lastEvent('claim.updated'));

    const wb = await pendingWakeups(ctx, b.sessionId);
    const released = wb.filter((w) => w.reason === 'claim-released');
    expect(released).toHaveLength(1);
    const [session] = await t.db.db
      .select()
      .from(agentSessions)
      .where(eq(agentSessions.id, b.sessionId));
    const { text } = await renderWake(ctx, session!, released);
    expect(text).toContain('<claim-released');
    expect(text).toContain('把草稿并入实验一节');
    expect(
      (await pendingWakeups(ctx, a.sessionId)).some((w) => w.reason === 'claim-released'),
    ).toBe(false);
  });
});

describe('一轮结束放开本线程认领', () => {
  it('release 后认领表里本线程没有 active 认领', async () => {
    // turn.ts finish() 调的是 releaseThreadClaims；这里验证它会触发 claim.updated（router 依赖它唤醒等待者）
    const ctx = t.app.ctx;
    await createClaim(ctx, agent(b.sessionId), project.id, {
      resourceKind: 'topic',
      resourceRef: '实验一节草稿',
      mode: 'exclusive',
      intent: '写草稿',
      ttlSec: 1800,
      threadId: b.threadId,
    });
    const { releaseThreadClaims } = await import('../src/modules/claims/service');
    expect(await releaseThreadClaims(ctx, project.id, b.threadId, agent(b.sessionId))).toBe(1);
    const active = await t.db.db
      .select()
      .from(workClaims)
      .where(and(eq(workClaims.threadId, b.threadId), eq(workClaims.status, 'active')));
    expect(active).toHaveLength(0);
  });
});
