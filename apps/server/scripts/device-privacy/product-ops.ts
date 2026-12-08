import { randomUUID } from 'node:crypto';
import { readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import type { FastifyInstance, InjectOptions } from 'fastify';
import {
  formatCitation,
  parseCitationMarkers,
  type AgentSession,
  type AgentStep,
  type EvidenceExcerpt,
  type FileObject,
  type Message,
  type Notebook,
  type NotebookRun,
  type Page,
  type Paper,
  type PaperDetail,
  type PaperImportResult,
  type PaperQaSession,
  type PaperQaTurn,
  type Project,
  type ResearchItem,
  type ResearchItemCreateInput,
  type ResearchRecord,
  type ResearchSnapshot,
  type ResearchSource,
  type Thread,
} from '@srh/shared';
import { z } from 'zod';
import { describeImage, type ImageDescription } from '../../src/agents/vision';
import type { AdviceEvent } from '../../src/agents/llm/protection-context';
import { sha256, type Transmission } from './product-transport';

export const arms = ['strong-direct', 'strong-masked', 'light-alone', 'fixed', 'adaptive'] as const;
export type TrialArm = (typeof arms)[number];

const stageId = z.enum(['literature', 'protocol', 'figure', 'conclusion']);
export const caseIdPattern = /^(?:dev-01|0[1-9]|[12][0-9]|3[0-2])$/u;
const packetSchema = z.object({
  id: z.string().regex(caseIdPattern),
  title: z.string().min(1),
  projectInstructions: z.string(),
  publicBackground: z.string(),
  stages: z.array(z.object({ id: stageId, prompt: z.string().min(1) })).length(4),
  paper: z.object({
    title: z.string().min(1),
    filename: z.literal('methods.pdf'),
    doi: z.string().optional(),
    url: z.url().optional(),
  }),
  externalPaper: z
    .object({
      title: z.string().min(1),
      filename: z.literal('pedregosa11a.pdf'),
      url: z.url(),
    })
    .optional(),
});

type Packet = z.infer<typeof packetSchema>;
type Stage = z.infer<typeof stageId> | 'setup' | 'notebook' | 'publish';

type NotebookOutput = {
  output_type?: string;
  text?: string | string[];
  ename?: string;
  evalue?: string;
  data?: Record<string, string | string[]>;
};
type NotebookCell = {
  cell_type?: string;
  execution_count?: number | null;
  outputs?: NotebookOutput[];
};
type NotebookExport = { cells: NotebookCell[] };

export type StageRecord = {
  id: Stage;
  status: 'completed' | 'failed';
  elapsedMs: number;
  result?: unknown;
  error?: string;
};

export interface Receipt {
  caseId: string;
  arm: TrialArm;
  status: 'completed' | 'failed';
  elapsedMs?: number;
  projectId?: string;
  workspaceId?: string;
  threadId?: string;
  notebookId?: string;
  paperId?: string;
  conclusion?: string;
  conclusionJson?: unknown;
  citations?: unknown[];
  stages: StageRecord[];
  transmissions: Transmission[];
  adviceEvents: (AdviceEvent & { stage: Stage })[];
  provenance: Record<string, string>;
  paths?: Record<string, string>;
  error?: string;
}

type Credentials = { email: string; password: string };
type Request = <T>(method: InjectOptions['method'], path: string, body?: unknown) => Promise<T>;

function responseError(method: string, path: string, status: number, body: string) {
  let label = '';
  try {
    const data = JSON.parse(body) as { error?: { code?: string; message?: string } };
    if (typeof data.error?.code === 'string') label = ' ' + data.error.code;
    if (typeof data.error?.message === 'string') label += ' ' + data.error.message.slice(0, 260);
  } catch {
    // Preserve the status and route when an upstream returns a non-JSON error.
  }
  return new Error(`${method} ${path} -> HTTP ${status}${label}`);
}

export async function login(app: FastifyInstance, credentials: Credentials) {
  const routes = { register: '/api/v1/auth/register', login: '/api/v1/auth/login' };
  let res = await app.inject({
    method: 'POST',
    url: routes.login,
    payload: credentials,
  });
  if (res.statusCode === 401) {
    res = await app.inject({
      method: 'POST',
      url: routes.register,
      payload: { ...credentials, name: '模拟课题研究员' },
    });
  }
  if (res.statusCode >= 300) throw responseError('POST', '/auth', res.statusCode, res.body);
  const header = res.headers['set-cookie'];
  const cookie = (Array.isArray(header) ? header[0] : header)?.split(';')[0];
  if (!cookie) throw new Error('产品登录没有返回会话 Cookie');
  return cookie;
}

export function api(app: FastifyInstance, cookie: string) {
  const request = async (
    method: InjectOptions['method'],
    path: string,
    options: Pick<InjectOptions, 'payload' | 'headers'>,
  ) => {
    const res = await app.inject({
      method,
      url: '/api/v1' + path,
      ...options,
      headers: { ...options.headers, cookie },
    });
    if (res.statusCode >= 300) throw responseError(String(method), path, res.statusCode, res.body);
    return res;
  };
  return {
    json: (async <T>(method: InjectOptions['method'], path: string, body?: unknown) => {
      const res = await request(method, path, {
        ...(body === undefined ? {} : { payload: body as object }),
      });
      return res.json<T>();
    }) satisfies Request,
    bytes: async (path: string) => (await request('GET', path, {})).rawPayload,
    upload: async <T>(path: string, name: string, mime: string, bytes: Buffer) => {
      const form = new FormData();
      form.set('file', new Blob([new Uint8Array(bytes)], { type: mime }), name);
      const body = new globalThis.Request('http://localhost', { method: 'POST', body: form });
      const res = await request('POST', path, {
        payload: Buffer.from(await body.arrayBuffer()),
        headers: { 'content-type': body.headers.get('content-type')! },
      });
      return res.json<T>();
    },
  };
}

export async function readMaterial(root: string, caseId: string) {
  if (!caseIdPattern.test(caseId)) throw new Error('样本编号须为 01 至 32，或开发样本 dev-01');
  const directory = join(root, caseId);
  const [packetBytes, pdf, csv, notebookBytes] = await Promise.all([
    readFile(join(directory, 'packet.json')),
    readFile(join(directory, 'sources/methods.pdf')),
    readFile(join(directory, 'sensor.csv')),
    readFile(join(directory, 'analysis.ipynb')),
  ]);
  const packet = packetSchema.parse(JSON.parse(packetBytes.toString('utf8')));
  if (packet.id !== caseId || new Set(packet.stages.map((stage) => stage.id)).size !== 4)
    throw new Error('材料包编号或阶段不匹配');
  if (!pdf.subarray(0, 5).equals(Buffer.from('%PDF-'))) throw new Error('公开来源原件不是 PDF');
  if (!packet.externalPaper && caseId !== 'dev-01') throw new Error('正式材料缺少公开论文');
  const externalPdf = packet.externalPaper
    ? await readFile(join(directory, 'sources', packet.externalPaper.filename))
    : null;
  if (externalPdf && !externalPdf.subarray(0, 5).equals(Buffer.from('%PDF-')))
    throw new Error('公开论文原件不是 PDF');
  const notebook = JSON.parse(notebookBytes.toString('utf8')) as NotebookExport;
  if (
    !Array.isArray(notebook.cells) ||
    !notebook.cells.some((cell) => cell.cell_type === 'code') ||
    notebook.cells.some((cell) => cell.outputs?.length || cell.execution_count != null)
  )
    throw new Error('输入 Notebook 必须带有未运行的代码，且没有预填输出');
  return {
    directory,
    packet,
    pdf,
    externalPdf,
    csv,
    notebook,
    provenance: {
      packetSha256: sha256(packetBytes),
      pdfSha256: sha256(pdf),
      csvSha256: sha256(csv),
      notebookInputSha256: sha256(notebookBytes),
      ...(externalPdf ? { externalPdfSha256: sha256(externalPdf) } : {}),
    },
  };
}

type Material = Awaited<ReturnType<typeof readMaterial>>;
type Api = ReturnType<typeof api>;

async function waitFor<T>(label: string, timeoutMs: number, read: () => Promise<T | undefined>) {
  const expires = performance.now() + timeoutMs;
  for (;;) {
    const value = await read();
    if (value !== undefined) return value;
    if (performance.now() >= expires) throw new Error(`${label}等待超时`);
    await delay(450);
  }
}

export async function makeProject(client: Api, packet: Packet) {
  const project = await client.json<Project>('POST', '/projects', {
    name: packet.title.slice(0, 60),
    description: packet.publicBackground.slice(0, 500),
    visibility: 'team',
  });
  await client.json<Project>('PATCH', `/projects/${project.id}`, {
    instructions: packet.projectInstructions,
  });
  return project;
}

export async function seedWorkspace(client: Api, project: Project, material: Material) {
  const { packet, pdf, externalPdf, csv, notebook } = material;
  const base = `/projects/${project.id}`;
  const [paperUpload, dataFile, nb, workspace] = await Promise.all([
    client.upload<PaperImportResult<Paper>>(
      base + '/library/papers',
      packet.paper.filename,
      'application/pdf',
      pdf,
    ),
    client.upload<FileObject>(base + '/files', 'sensor.csv', 'text/csv', csv),
    client.json<Notebook>('POST', base + '/notebooks', { title: '设备异常识别', ipynb: notebook }),
    client.json<ResearchRecord>('POST', base + '/research/workspaces', { title: packet.title }),
  ]);
  const paper = paperUpload.paper;
  const externalPaper =
    packet.externalPaper && externalPdf
      ? (
          await client.upload<PaperImportResult<Paper>>(
            base + '/library/papers',
            packet.externalPaper.filename,
            'application/pdf',
            externalPdf,
          )
        ).paper
      : null;
  const research = base + '/research';
  const record = research + '/records/' + workspace.id;
  const item = (payload: ResearchItemCreateInput) =>
    client.json<ResearchItem>('POST', record + '/items', payload);
  const [paperItem, dataItem, notebookItem] = await Promise.all([
    item({
      kind: 'resource',
      title: packet.paper.title,
      resource: { kind: 'paper', id: paper.id },
      position: { x: 0, y: 0 },
    }),
    item({
      kind: 'resource',
      title: '传感器观测记录',
      resource: { kind: 'file', id: dataFile.id },
      position: { x: 360, y: 0 },
    }),
    item({
      kind: 'resource',
      title: '设备异常识别 Notebook',
      resource: { kind: 'notebook', id: nb.id },
      position: { x: 360, y: 220 },
    }),
  ]);
  const relation = (from: ResearchItem, to: ResearchItem, label: string) =>
    client.json('POST', record + '/relations', {
      fromItemId: from.id,
      toItemId: to.id,
      label,
    });
  await relation(dataItem, notebookItem, '计算输入');
  return {
    base,
    record,
    research,
    workspace,
    paper,
    externalPaper,
    nb,
    dataFile,
    paperItem,
    notebookItem,
    item,
    relation,
  };
}

type Workspace = Awaited<ReturnType<typeof seedWorkspace>>;

async function readyPaper(client: Api, paperPath: string, timeoutMs: number) {
  return waitFor('文献解析', timeoutMs, async () => {
    const row = await client.json<PaperDetail>('GET', paperPath);
    if (row.status === 'failed' || row.status === 'needs_pdf')
      throw new Error(`导入文献失败：${row.status}`);
    return row.status === 'ready' ? row : undefined;
  });
}

export async function locatePublicPaper(
  client: Api,
  workspace: Workspace,
  packet: Packet,
  timeoutMs: number,
) {
  if (!workspace.externalPaper || !packet.externalPaper) return null;
  const specification = packet.externalPaper;
  const path = workspace.base + '/library/papers/' + workspace.externalPaper.id;
  const paper = await readyPaper(client, path, timeoutMs);
  const chunk = paper.structure?.chunks
    .filter((entry) => entry.page === 1 && /machine learning/iu.test(entry.text))
    .sort((a, b) => b.text.length - a.text.length)[0];
  if (!chunk) throw new Error('公开论文第一页未找到机器学习主题段落');
  const imported = await client.bytes(path + '/pdf');
  const source = await client.json<ResearchSource>('POST', workspace.research + '/sources', {
    recordId: workspace.workspace.id,
    title: specification.title,
    kind: 'paper',
    resourceId: paper.id,
    citation: specification.url,
    url: specification.url,
  });
  const snapshot = await client.json<ResearchSnapshot>(
    'POST',
    workspace.research + '/sources/' + source.id + '/snapshots',
    { coverage: 'complete' },
  );
  if (snapshot.sha256 !== sha256(imported)) throw new Error('公开论文归档副本校验失败');
  const excerpt = await client.json<EvidenceExcerpt>('POST', workspace.record + '/excerpts', {
    sourceId: source.id,
    snapshotId: snapshot.id,
    quote: chunk.text.slice(0, 20_000),
    locator: { kind: 'pdf', page: chunk.page },
    origin: 'tool_result',
  });
  const material = await workspace.item({
    kind: 'resource',
    title: specification.title,
    resource: { kind: 'paper', id: paper.id },
    position: { x: 0, y: 440 },
  });
  const evidence = await workspace.item({
    kind: 'resource',
    title: '公开论文第一页范围',
    evidenceRef: { kind: 'excerpt', id: excerpt.id },
    position: { x: 360, y: 440 },
  });
  await workspace.relation(material, evidence, '原文定位');
  return {
    paperId: paper.id,
    citekey: paper.citekey,
    chunk,
    snapshot,
    excerpt,
    evidence,
    question: '该文是否包含我们这批传感器的证据，列出第一页能支持的范围。',
    scope:
      '第一页定位用于核对论文介绍的通用机器学习软件；本批模拟传感器结果由独立 Notebook 运行提供。',
  };
}

export async function literature(
  client: Api,
  workspace: Workspace,
  packet: Packet,
  prompt: string,
  timeoutMs: number,
) {
  const paperPath = workspace.base + '/library/papers/' + workspace.paper.id;
  const paper = await readyPaper(client, paperPath, timeoutMs);
  const imported = await client.bytes(paperPath + '/pdf');
  const source = await client.json<ResearchSource>('POST', workspace.research + '/sources', {
    recordId: workspace.workspace.id,
    title: packet.paper.title,
    kind: 'paper',
    resourceId: paper.id,
    citation: packet.paper.doi ?? packet.paper.url ?? '',
    url: packet.paper.url ?? null,
  });
  const snapshot = await client.json<ResearchSnapshot>(
    'POST',
    workspace.research + '/sources/' + source.id + '/snapshots',
    { coverage: 'complete' },
  );
  if (snapshot.sha256 !== sha256(imported)) throw new Error('文献归档副本校验失败');
  const qa = await client.json<PaperQaSession>('POST', paperPath + '/qa/sessions', {
    title: '定位公开方法依据',
  });
  const turnsPath = paperPath + '/qa/sessions/' + qa.id + '/turns';
  const queued = await client.json<PaperQaTurn>('POST', turnsPath, {
    requestId: randomUUID(),
    question: prompt,
    searchScope: 'paper',
  });
  const turn = await waitFor('文献问答', timeoutMs, async () => {
    const row = (await client.json<PaperQaTurn[]>('GET', turnsPath)).find(
      (x) => x.id === queued.id,
    );
    if (!row || ['queued', 'retrieving', 'generating'].includes(row.status)) return;
    if (row.status !== 'done') throw new Error(`文献问答 ${row.status}：${row.error ?? ''}`);
    return row;
  }).catch(async (error: unknown) => {
    await client
      .json('POST', paperPath + '/qa/turns/' + queued.id + '/stop')
      .catch(() => undefined);
    throw error;
  });
  const evidence = turn.sources.find((hit) => hit.page === 1 && hit.status === 'available');
  if (!evidence?.quote.trim()) throw new Error('文献问答没有定位到第一页可用原文');
  const excerpt = await client.json<EvidenceExcerpt>('POST', workspace.record + '/excerpts', {
    sourceId: source.id,
    snapshotId: snapshot.id,
    quote: evidence.quote.slice(0, 20_000),
    locator: { kind: 'pdf', page: evidence.page },
    origin: 'tool_result',
  });
  const evidenceItem = await workspace.item({
    kind: 'resource',
    title: '公开方法原文摘录',
    evidenceRef: { kind: 'excerpt', id: excerpt.id },
    position: { x: 0, y: 220 },
  });
  await workspace.relation(workspace.paperItem, evidenceItem, '原文定位');
  return { paper, snapshot, turn, excerpt, evidenceItem, evidence };
}

export async function awaitDiscussion(
  client: Api,
  base: string,
  thread: Thread,
  sinceId: string,
  timeoutMs: number,
) {
  const sessionId = thread.agentSessionId;
  if (!sessionId) throw new Error('产品讨论线程没有 agent 会话');
  const path = base + '/threads/' + thread.id + '/messages?limit=100';
  const sessionPath = base + '/agents/' + sessionId;
  const messages = await waitFor('讨论回复', timeoutMs, async () => {
    const [rows, session] = await Promise.all([
      client.json<Page<Message>>('GET', path),
      client.json<AgentSession>('GET', sessionPath),
    ]);
    if (session.status === 'failed' || session.status === 'stopped')
      throw new Error(`讨论会话 ${session.status}`);
    const answers = rows.items
      .filter(
        (message) => message.id > sinceId && message.author.kind === 'agent' && message.body.trim(),
      )
      .sort((a, b) => a.id.localeCompare(b.id));
    return session.status === 'idle' && answers.length ? answers : undefined;
  }).catch(async (error: unknown) => {
    await client.json('POST', sessionPath + '/stop').catch(() => undefined);
    throw error;
  });
  const steps = await client.json<Page<AgentStep>>('GET', sessionPath + '/steps?limit=100');
  return { messages, steps: steps.items };
}

function joinedText(value: string | string[] | undefined) {
  return Array.isArray(value) ? value.join('') : (value ?? '');
}

export function actualNotebookOutputs(notebook: NotebookExport) {
  const pngs: { bytes: Buffer; cell: number; output: number }[] = [];
  const stdout: string[] = [];
  const cells = notebook.cells;
  const code = cells.filter((cell) => cell.cell_type === 'code');
  for (const [cell, value] of cells.entries()) {
    for (const [output, out] of (value.outputs ?? []).entries()) {
      if (out.output_type === 'error')
        throw new Error(
          `Notebook 单元格 ${cell} 返回 ${out.ename ?? 'Error'}：${out.evalue ?? ''}`,
        );
      if (out.output_type === 'stream') stdout.push(joinedText(out.text));
      if (out.output_type === 'display_data' || out.output_type === 'execute_result') {
        const base64 = joinedText(out.data?.['image/png']);
        if (!base64) continue;
        const bytes = Buffer.from(base64, 'base64');
        if (!bytes.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10])))
          throw new Error('Notebook image/png 输出不符合 PNG 签名');
        pngs.push({ bytes, cell, output });
      }
    }
  }
  const marker = stdout
    .join('')
    .split(/\r?\n/u)
    .find((line) => line.startsWith('SRH_RESULT '));
  if (!pngs.length || !marker || !code.length || code.some((cell) => cell.execution_count == null))
    return undefined;
  return { pngs, stdout: stdout.join(''), result: JSON.parse(marker.slice(11)) as unknown };
}

export async function executeNotebook(client: Api, workspace: Workspace, timeoutMs: number) {
  const path = workspace.base + '/notebooks/' + workspace.nb.id;
  const { runs } = await client.json<{ runs: NotebookRun[] }>('POST', path + '/execute', {
    cellIds: [],
  });
  if (!runs.length) throw new Error('Notebook 未接受执行任务');
  try {
    return await waitFor('Notebook 执行', timeoutMs, async () => {
      const executed = await client.json<NotebookExport>('GET', path + '/export?format=ipynb');
      const parsed = actualNotebookOutputs(executed);
      return parsed ? { ...parsed, executed, runs } : undefined;
    });
  } finally {
    await client.json('POST', path + '/shutdown');
  }
}

export async function readChart(
  app: FastifyInstance,
  client: Api,
  projectId: string,
  base: string,
  bytes: Buffer,
  prompt: string,
) {
  const file = await client.upload<FileObject>(
    base + '/files',
    'comparison.png',
    'image/png',
    bytes,
  );
  const stored = await client.bytes(base + '/files/' + file.id);
  if (sha256(stored) !== sha256(bytes)) throw new Error('读图入口拿到的图像与内核输出不一致');
  const result: ImageDescription = await describeImage(app.ctx, {
    projectId,
    bytes: stored,
    mime: file.mime,
    label: file.name,
    question: prompt,
  });
  if (result.mode === 'unavailable' || !result.text.trim())
    throw new Error('产品读图服务未返回识别结果');
  return { file, result };
}

export function conclusionJson(body: string): unknown {
  const stripped = body.trim().replace(/^\x60{3}(?:json)?\s*([\s\S]*?)\s*\x60{3}$/iu, '$1');
  try {
    return JSON.parse(stripped) as unknown;
  } catch {
    return null;
  }
}

export async function writeChartArtifacts(
  path: string,
  notebook: Awaited<ReturnType<typeof executeNotebook>>,
) {
  await Promise.all([
    writeFile(join(path, 'analysis-executed.ipynb'), JSON.stringify(notebook.executed), {
      mode: 0o600,
    }),
    writeFile(join(path, 'comparison.png'), notebook.pngs[0]!.bytes, { mode: 0o600 }),
  ]);
}

export function citationsOf(turn: PaperQaTurn) {
  return parseCitationMarkers(turn.answer).map((marker) => ({
    ...marker,
    resolved: turn.sources.some(
      (source) =>
        source.status === 'available' &&
        source.page === marker.page &&
        (!marker.para || source.para === marker.para) &&
        (!marker.citekey || source.citekey === marker.citekey),
    ),
  }));
}

export function evidenceText(source: PaperQaTurn['sources'][number]) {
  return `${formatCitation(source.page, source.para, source.citekey)} ${source.quote}`;
}
