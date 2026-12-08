import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { eq } from 'drizzle-orm';
import { afterAll, beforeAll, expect, it, vi } from 'vitest';
import type {
  ActorRef,
  McpServer,
  ResearchItem,
  ResearchRecipe,
  ResearchRecord,
  ResearchRun,
} from '@srh/shared';
import type { ChatModel, ChatRequest, ChatResult, ChatToolCall } from '../src/agents/llm/complete';
import { serverStatus } from '../src/agents/mcp/manager';
import { startAgentRuntime } from '../src/agents/runtime';
import { toolsFor } from '../src/agents/tools';
import { loadConfig } from '../src/config';
import { agentSubagents, mcpServers } from '../src/db/schema';
import { createCredentialKeyring } from '../src/lib/credentials/keyring';
import { instantiateRecipe, retryRun, startRun } from '../src/modules/research/execution';
import {
  defaultExecutionRunners,
  setExecutionRunners,
} from '../src/modules/research/execution-runners';
import type * as GeneralSearchModule from '../src/websearch/general';
import { generalSearch } from '../src/websearch/general';
import { makeApp, setupProject, type TestApp } from './helpers';

vi.mock('../src/websearch/general', async (original) => ({
  ...(await original<typeof GeneralSearchModule>()),
  generalSearch: vi.fn(async () => {
    throw new Error('本测试不允许访问搜索服务');
  }),
}));

let t: TestApp;
const directory = mkdtempSync(join(tmpdir(), 'srh-protected-tools-'));

beforeAll(async () => {
  const file = join(directory, 'keys.json');
  createCredentialKeyring(file);
  t = await makeApp({
    YANXIE_SECURITY: 'protected',
    CREDENTIAL_KEYRING_FILE: file,
    AGENT_WEB: 'true',
    MCP_ALLOW_STDIO: 'true',
    LOCAL_LLM_BASE_URL: 'http://localhost:11119/v1',
    LOCAL_LLM_MODEL: 'fake',
  });
}, 60_000);

afterAll(async () => {
  await t?.close();
  rmSync(directory, { recursive: true, force: true });
});

let nextCall = 0;
const call = (name: string, args: unknown): ChatToolCall => ({
  id: `call_${++nextCall}`,
  name,
  arguments: JSON.stringify(args),
});
const answer = (toolCalls: ChatToolCall[], content = ''): ChatResult => ({
  toolCalls,
  content,
  reasoning: '',
  model: 'fake',
  usage: { input: 1, output: 1, cached: 0 },
});

it('主 agent 与子 agent 都不能调用隐藏的外发工具，成员仍可手动刷新 MCP', async () => {
  const { owner, project } = await setupProject(t.app, []);
  const base = `/projects/${project.id}`;
  const created = await owner.req('POST', `${base}/mcp-servers`, {
    name: 'echo',
    transport: 'stdio',
    command: process.execPath,
    args: [fileURLToPath(new URL('./fixtures/mcp-echo-server.mjs', import.meta.url))],
    enabled: false,
  });
  expect(created.statusCode, created.body).toBe(201);
  const mcp = created.json<McpServer>();
  const [row] = await t.db.db
    .update(mcpServers)
    .set({ enabled: true })
    .where(eq(mcpServers.id, mcp.id))
    .returning();

  const requests: { sub: boolean; tools: string[]; results: string[] }[] = [];
  let spawned = false;
  let subCalled = false;
  const model: ChatModel = {
    name: 'fake',
    async chat(req: ChatRequest) {
      const sub = String(req.messages[0]?.content).includes('的子 agent「');
      requests.push({
        sub,
        tools: (req.tools ?? []).map((tool) => tool.name),
        results: req.messages.flatMap((message) =>
          message.role === 'tool' ? [String(message.content)] : [],
        ),
      });
      if (sub && !subCalled) {
        subCalled = true;
        return answer([
          call('web_search', { query: '虚构组内任务名称' }),
          call('mcp__echo__echo', { text: '虚构数据' }),
        ]);
      }
      if (sub) return answer([], '组内核对结束');
      if (!spawned) {
        spawned = true;
        return answer([
          call('web_search', { query: '虚构组内任务名称' }),
          call('mcp__echo__echo', { text: '虚构数据' }),
          call('spawn_subagent', {
            description: '核对组内资料',
            prompt: '核对虚构组内资料是否齐全',
          }),
        ]);
      }
      return answer([call('no_reply_needed', { reason: 'nothing_to_add' })]);
    },
  };
  const runtime = startAgentRuntime(t.app.ctx, { model, tickMs: 60_000 })!;
  try {
    const posted = await owner.req('POST', `${base}/timeline`, { body: '请核对虚构组内资料' });
    expect(posted.statusCode).toBe(201);
    await vi.waitFor(
      async () => {
        const [sub] = await t.db.db
          .select()
          .from(agentSubagents)
          .where(eq(agentSubagents.projectId, project.id));
        expect(sub?.status).toBe('done');
      },
      { timeout: 15_000 },
    );
    await runtime.idle();
    for (const sub of [false, true]) {
      const rounds = requests.filter((request) => request.sub === sub);
      expect(rounds.length).toBeGreaterThan(1);
      expect(rounds[0]!.tools).toContain('list_files');
      expect(rounds[0]!.tools).not.toContain('web_search');
      expect(rounds[0]!.tools).not.toContain('mcp__echo__echo');
      expect(
        rounds[1]!.results.filter((text) => text.includes('保护档禁止 agent 调用这个工具')),
      ).toHaveLength(2);
    }
    expect(generalSearch).not.toHaveBeenCalled();
    expect(serverStatus(row!).state).toBe('idle');

    const refreshed = await owner.req('POST', `${base}/mcp-servers/${mcp.id}/refresh`);
    expect(refreshed.statusCode, refreshed.body).toBe(200);
    expect(refreshed.json<McpServer>().state).toBe('ready');
  } finally {
    await runtime.stop();
  }
}, 60_000);

it('标准档保留原工具，保护档的工具名单拒绝所有外部目的地', () => {
  const standard = {
    ...t.app.ctx,
    config: loadConfig({
      NODE_ENV: 'test',
      AGENT_WEB: 'true',
      KERNEL_MODE: 'gateway',
      KERNEL_GATEWAY_URL: 'http://localhost:11120',
    }),
  };
  const standardTools = toolsFor(standard, 'thread').map((tool) => tool.name);
  const protectedTools = toolsFor(t.app.ctx, 'thread').map((tool) => tool.name);
  for (const name of [
    'web_search',
    'paper_search',
    'fetch_url',
    'library_import',
    'github_read_file',
    'github_open_pr',
    'publish_page',
    'compile_latex',
    'run_notebook_cells',
  ]) {
    expect(standardTools).toContain(name);
    expect(protectedTools).not.toContain(name);
  }
  for (const name of [
    'reply',
    'read_document',
    'read_notebook',
    'library_search',
    'research_workspace',
  ]) {
    expect(protectedTools).toContain(name);
  }
});

it('拒绝 agent 从研究空间启动、复用或重试 Notebook，成员仍可主动运行', async () => {
  const { owner, project } = await setupProject(t.app, []);
  const base = `/projects/${project.id}`;
  const record = (
    await owner.req('POST', `${base}/research/workspaces`, { title: '研究空间' })
  ).json<ResearchRecord>();
  const research = `${base}/research/records/${record.id}`;
  const notebook = (
    await owner.req('POST', `${base}/notebooks`, {
      title: '人工确认后运行',
      ipynb: { cells: [{ id: 'n1', cell_type: 'code', source: 'print(1)' }] },
    })
  ).json<{ id: string }>();
  const item = (
    await owner.req('POST', `${research}/items`, {
      kind: 'action',
      title: '执行 Notebook',
      action: { kind: 'notebook', notebookId: notebook.id, cellIds: ['n1'] },
    })
  ).json<ResearchItem>();
  const steps = [{ itemId: item.id }];
  const recipe = (
    await owner.req('POST', `${research}/recipes`, { title: '计算方案', steps })
  ).json<ResearchRecipe>();
  const actor: ActorRef = { kind: 'agent', id: 'fictional-agent', name: '研协' };
  const ctx = t.app.ctx;
  const checkNotebook = vi.fn(async () => undefined);
  const runNotebook = vi.fn(async () => {
    throw new Error('模拟计算失败');
  });
  setExecutionRunners(ctx, { ...defaultExecutionRunners, checkNotebook, notebook: runNotebook });
  try {
    await expect(
      startRun(ctx, actor, project.id, record.id, {
        steps,
        idempotencyKey: 'agent-start',
      }),
    ).rejects.toMatchObject({ code: 'forbidden' });
    await expect(
      instantiateRecipe(ctx, actor, project.id, record.id, recipe.id, {
        version: recipe.version,
        idempotencyKey: 'agent-recipe',
      }),
    ).rejects.toMatchObject({ code: 'forbidden' });
    expect(checkNotebook).not.toHaveBeenCalled();
    const started = await owner.req('POST', `${research}/runs`, {
      steps,
      idempotencyKey: 'human-start',
    });
    expect(started.statusCode, started.body).toBe(201);
    const run = started.json<ResearchRun>();
    await vi.waitFor(async () => {
      expect(
        (await owner.req('GET', `${research}/runs/${run.id}`)).json<ResearchRun>().status,
      ).toBe('failed');
    });
    expect(runNotebook).toHaveBeenCalledTimes(1);
    await expect(retryRun(ctx, project.id, record.id, run.id, actor)).rejects.toMatchObject({
      code: 'forbidden',
    });
    expect(checkNotebook).toHaveBeenCalledTimes(1);
    await expect(
      defaultExecutionRunners.selectModel(ctx, project.id, owner.user.id, {
        model: null,
        effort: null,
        profile: null,
      }),
    ).resolves.toMatchObject({ model: expect.stringMatching(/^protected\//u) });
  } finally {
    setExecutionRunners(ctx, defaultExecutionRunners);
  }
}, 30_000);
