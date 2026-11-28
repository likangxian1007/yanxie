import { afterAll, beforeAll, expect, it } from 'vitest';
import { toolsFor } from '../src/agents/tools';
import { makeApp, setupProject, type Session, type TestApp } from './helpers';
let t: TestApp;
let owner: Session;
let pid: string;
beforeAll(async () => {
  t = await makeApp();
  const project = await setupProject(t.app);
  owner = project.owner;
  pid = project.project.id;
}, 60000);
afterAll(() => t.close());
it('实验、日志、云电脑 API 和 AI 工具移除，独立 Notebook 仍可创建', async () => {
  for (const path of ['/experiments', '/experiment-logs/elg_old', '/desktop', '/desktop/start'])
    expect(
      (
        await owner.req(
          path.endsWith('/start') ? 'POST' : 'GET',
          `/projects/${pid}${path}`,
          path.endsWith('/start') ? {} : undefined,
        )
      ).statusCode,
    ).toBe(404);
  for (const role of ['coordinator', 'thread', 'personal'] as const)
    expect(
      toolsFor(t.app.ctx, role).some(
        (tool) => tool.name.includes('experiment') || tool.name.startsWith('computer_'),
      ),
    ).toBe(false);
  expect(
    (await owner.req('POST', `/projects/${pid}/notebooks`, { title: '独立 Notebook' })).statusCode,
  ).toBe(201);
  expect(
    (await owner.req('POST', `/projects/${pid}/notebooks`, { experimentId: 'exp_old' })).statusCode,
  ).toBe(422);
});
it('旧研究方法字段仅兼容接收，返回空数组', async () => {
  const res = await owner.req('PATCH', `/projects/${pid}`, {
    preferredResearchMethods: ['computational'],
  });
  expect(res.statusCode).toBe(200);
  expect(res.json().preferredResearchMethods).toEqual([]);
});

it('旧方案、任务和正式审阅的读写入口、消息跟进和 Agent 工具已移除', async () => {
  for (const path of [
    '/plans/official',
    '/plans/explorations',
    '/plans/basis',
    '/plans/memory',
    '/plans/proposals',
    '/boards',
    '/cards/crd_old',
    '/columns/col_old',
    '/todos',
    '/reviews',
    '/reviews/rev_old/verdict',
    '/messages/msg_old/follow-up',
    '/reports/rpt_old/todos',
    '/reports/rpt_old/plan-items',
  ]) {
    for (const method of ['GET', 'POST', 'PATCH', 'DELETE'] as const)
      expect(
        (await owner.req(method, `/projects/${pid}${path}`)).statusCode,
        method + ' ' + path,
      ).toBe(404);
  }
  for (const role of ['coordinator', 'thread', 'personal'] as const) {
    const names = toolsFor(t.app.ctx, role).map((tool) => tool.name);
    for (const name of ['request_review', 'create_card', 'update_card', 'create_todo'])
      expect(names).not.toContain(name);
  }
  expect(
    (
      await owner.req('POST', `/projects/${pid}/claims`, {
        resourceKind: 'card',
        resourceRef: 'crd_old',
        intent: '旧卡片',
        mode: 'exclusive',
      })
    ).statusCode,
  ).toBe(422);
});
