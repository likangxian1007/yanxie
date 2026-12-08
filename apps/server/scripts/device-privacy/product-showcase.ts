import { createHmac } from 'node:crypto';
import {
  access,
  cp,
  mkdir,
  mkdtemp,
  readFile,
  realpath,
  rename,
  rm,
  writeFile,
} from 'node:fs/promises';
import { dirname, isAbsolute, join, relative, resolve, sep } from 'node:path';
import { parseArgs } from 'node:util';
import type { FastifyInstance } from 'fastify';
import type {
  Notebook,
  Page,
  Paper,
  Project,
  ProjectMember,
  ResearchItem,
  ResearchWorkspace,
  Thread,
} from '@srh/shared';
import { z } from 'zod';
import { actualNotebookOutputs, api, login, readMaterial } from './product-ops';
import { sha256 } from './product-transport';
import {
  exportShowcase,
  portableCall,
  restoreShowcase,
  showcaseApp,
  withShowcaseLock,
  type PortableCall,
  type ShowcaseLinks,
} from './product-showcase-portable';

type Client = ReturnType<typeof api>;
const identifier = z.string().regex(/^[a-z]+_[A-Za-z0-9]+$/u);
const stageNames: Record<string, string> = {
  setup: '准备',
  literature: '文献问答',
  protocol: '方案讨论',
  notebook: 'Notebook 计算',
  figure: '图表解释',
  conclusion: '结论讨论',
  publish: '发布',
};

const receiptSchema = z.object({
  arm: z.literal('adaptive'),
  caseId: z.literal('01'),
  status: z.literal('completed'),
  projectId: identifier,
  workspaceId: identifier,
  notebookId: identifier,
  paperId: identifier,
  threadId: identifier,
  conclusion: z.string().trim().min(1),
  provenance: z.record(z.string(), z.string()),
  stages: z.array(z.object({ id: z.string(), status: z.string(), result: z.unknown() })),
  transmissions: z.array(
    z.object({
      id: z.number().int().positive(),
      stage: z.string(),
      role: z.string(),
      model: z.string(),
      visibleToAdviser: z.boolean(),
      httpStatus: z.number().int().optional(),
      request: z.object({ messages: z.array(z.unknown()) }),
      responseText: z.string().optional(),
    }),
  ),
});
type ShowcaseReceipt = z.infer<typeof receiptSchema>;

function must(condition: unknown, message: string): asserts condition {
  if (!condition) throw new Error(message);
}

async function existingCopy(state: string, target: string, digest: string) {
  const source = await realpath(state);
  await mkdir(dirname(target), { recursive: true, mode: 0o700 });
  const destination = join(await realpath(dirname(target)), target.split(sep).at(-1)!);
  const relation = relative(source, destination);
  must(
    isAbsolute(relation) || relation === '..' || relation.startsWith('..' + sep),
    '演示副本须放在隔离源状态目录之外',
  );
  await access(join(source, 'db'));
  await access(join(source, 'storage'));
  const marker = JSON.stringify({ source, digest });
  const found = await realpath(destination).catch((error: NodeJS.ErrnoException) => {
    if (error.code === 'ENOENT') return null;
    throw error;
  });
  if (found) {
    must(found === destination, '演示状态的路径须是普通目录');
    const info = await readFile(join(found, 'showcase-origin.json'), 'utf8');
    must(info === marker, '已有演示目录与本次状态和回执不匹配');
    return found;
  }

  const temporary = await mkdtemp(join(dirname(destination), '.showcase-copy-'));
  try {
    await Promise.all([
      cp(join(source, 'db'), join(temporary, 'db'), { recursive: true }),
      cp(join(source, 'storage'), join(temporary, 'storage'), { recursive: true }),
    ]);
    await writeFile(join(temporary, 'showcase-origin.json'), marker, { mode: 0o600 });
    await rename(temporary, destination);
  } catch (error) {
    await rm(temporary, { recursive: true, force: true });
    throw error;
  }
  return destination;
}

function completedStage(receipt: ShowcaseReceipt, stage: string) {
  const rows = receipt.stages.filter((row) => row.id === stage);
  must(rows.length === 1 && rows[0]?.status === 'completed', `回执缺少已完成的 ${stage} 阶段`);
  return rows[0].result;
}

async function verifyResources(client: Client, receipt: ShowcaseReceipt) {
  const { projectId, workspaceId, paperId, notebookId, threadId } = receipt;
  const base = `/projects/${projectId}`;
  const workspacePath = base + `/research/records/${workspaceId}`;
  const chart = z.object({ fileId: identifier }).parse(completedStage(receipt, 'figure'));
  const publish = z.object({ itemId: identifier }).parse(completedStage(receipt, 'publish'));
  const literature = z
    .object({
      publicPaper: z.object({ paperId: identifier }),
      turn: z.object({
        answer: z.string(),
        sources: z.array(z.object({ status: z.string(), page: z.number(), quote: z.string() })),
      }),
    })
    .parse(completedStage(receipt, 'literature'));
  const located = literature.turn.sources.find(
    (source) => source.page === 1 && source.status === 'available',
  );
  must(located?.quote, '原文问答回执缺少可用的定位');
  const setup = z.object({ fileId: identifier }).parse(completedStage(receipt, 'setup'));
  const conclusion = z
    .object({ final: z.object({ id: identifier }) })
    .parse(completedStage(receipt, 'conclusion'));
  const notebookPath = base + '/notebooks/' + notebookId;
  const chartPath = base + '/files/' + chart.fileId;
  const paperPath = base + '/library/papers/' + paperId;
  const externalPath = base + '/library/papers/' + literature.publicPaper.paperId;
  const conclusionPath = workspacePath + '/items/' + publish.itemId;
  const [project, workspace, nb, notebook, thread, item, methodPdf, externalPdf, png, csv] =
    await Promise.all([
      client.json<Project>('GET', base),
      client.json<ResearchWorkspace>('GET', workspacePath + '/workspace'),
      client.json<Notebook>('GET', notebookPath),
      client.bytes(notebookPath + '/export?format=ipynb'),
      client.json<Thread>('GET', base + '/threads/' + threadId),
      client.json<ResearchItem>('GET', conclusionPath),
      client.bytes(paperPath + '/pdf'),
      client.bytes(externalPath + '/pdf'),
      client.bytes(chartPath),
      client.bytes(base + '/files/' + setup.fileId),
    ]);
  const ipynb = JSON.parse(notebook.toString('utf8')) as Parameters<
    typeof actualNotebookOutputs
  >[0];
  const actual = actualNotebookOutputs(ipynb);
  must(
    project.id === projectId && workspace.record.id === workspaceId,
    '课题或研究空间与回执不匹配',
  );
  must(
    nb.id === notebookId && thread.id === threadId && thread.projectId === projectId,
    'Notebook 或讨论与回执不匹配',
  );
  must(
    item.id === publish.itemId && item.body.includes(receipt.conclusion),
    '结论记录与回执不匹配',
  );
  must(actual?.pngs[0], '演示状态缺少 Notebook 实际运行输出');
  const input = z.object({ inputSha256: z.string() }).parse(actual.result);
  must(
    input.inputSha256 === receipt.provenance.csvSha256 && sha256(csv) === input.inputSha256,
    'Notebook 计算输入与材料包不匹配',
  );
  must(
    sha256(png) === receipt.provenance.chartSha256 &&
      sha256(actual.pngs[0].bytes) === receipt.provenance.chartSha256,
    'Notebook、图附件与回执 SHA-256 不匹配',
  );
  must(
    sha256(methodPdf) === receipt.provenance.pdfSha256 &&
      sha256(externalPdf) === receipt.provenance.externalPdfSha256,
    '已导入文献原件与材料包不匹配',
  );
  const paper = await client.json<Paper>('GET', paperPath);
  must(paper.id === paperId, '文献 ID 与回执不匹配');
  const web = `/p/${projectId}`;
  return {
    base,
    workspacePath,
    assets: { methods: methodPdf, paper: externalPdf, csv, notebook, png },
    methodQuote: located.quote,
    methodPage: located.page,
    literatureAnswer: literature.turn.answer,
    links: [
      ['研究空间', web + '/research/' + workspaceId],
      ['公开论文', web + '/library/' + literature.publicPaper.paperId],
      ['方法说明与问答', web + '/library/' + paperId],
      ['保留运行输出的 Notebook', web + '/notebooks/' + notebookId],
      ['Notebook 输出的 PNG', '/api/v1' + chartPath],
      ['带引用的产品结论', web + '/research-items/' + publish.itemId],
      ['原讨论（发起者可见）', web + '/threads/' + threadId + '#' + conclusion.final.id],
    ] as const,
  };
}

function codeBlock(text: string, language = '') {
  const length = Math.max(2, ...[...text.matchAll(/`+/gu)].map((run) => run[0].length)) + 1;
  const fence = '`'.repeat(length);
  return `${fence}${language}\n${text}\n${fence}`;
}

function adviserCalls(receipt: ShowcaseReceipt) {
  return receipt.transmissions
    .filter((call) => call.role === 'adviser' && call.visibleToAdviser)
    .sort((left, right) => left.id - right.id)
    .map((call) =>
      portableCall.parse({
        id: call.id,
        stage: call.stage,
        model: call.model,
        httpStatus: call.httpStatus,
        messages: call.request.messages,
        responseText: call.responseText,
      }),
    );
}

function adviserNote(rows: PortableCall[], links: ShowcaseLinks) {
  must(rows.length, '已完成回执未记录普通顾问请求');
  const parts = [
    '样本 01 · 自适应保护 · 合成设备异常识别。',
    '以下是实际发给普通外部顾问的消息和服务返回的可读回复。涉及原件和计算的步骤由受托端处理，可通过产品链接核对计算、图表和结论。',
    '## 研究记录',
    ...links.map(([title, href]) => `- [${title}](${href})`),
    '## 普通顾问实际往来',
  ];
  for (const [stage, label] of Object.entries(stageNames)) {
    parts.push(`### ${label}`);
    const calls = rows.filter((call) => call.stage === stage);
    if (!calls.length) {
      parts.push('此阶段没有对普通顾问发送请求。');
      continue;
    }
    for (const call of calls) {
      parts.push(
        `第 ${call.id} 笔模型传输 · ${call.model} · ${call.httpStatus ? 'HTTP ' + call.httpStatus : '未记录 HTTP 状态'}`,
        '发送的消息',
        codeBlock(JSON.stringify(call.messages, null, 2), 'json'),
        '收到的回复',
        call.responseText ? codeBlock(call.responseText) : '此请求未记录可读回复。',
      );
    }
  }
  must(
    rows.every((call) => Object.hasOwn(stageNames, call.stage)),
    '回执包含未知顾问阶段',
  );
  const body = parts.join('\n\n');
  must(body.length <= 200_000, '顾问记录超过研究条目容量');
  return { body, count: rows.length };
}

async function authenticate(
  app: FastifyInstance,
  credentials: { email: string; password: string },
) {
  const response = await app.inject({
    method: 'POST',
    url: '/api/v1/auth/login',
    payload: credentials,
  });
  must(response.statusCode === 200, '演示状态的课题负责人登录失败');
  const header = response.headers['set-cookie'];
  const cookie = (Array.isArray(header) ? header[0] : header)?.split(';')[0];
  must(cookie, '演示课题登录没有返回会话');
  return cookie;
}

async function checkMember(
  app: FastifyInstance,
  client: Client,
  base: string,
  note: ResearchItem,
  password: string,
  digest: string,
) {
  const email = 'showcase-member@example.invalid';
  const members = await client.json<ProjectMember[]>('GET', base + '/members');
  const member = members.find((entry) => entry.user.email === email);
  const cookie = await login(app, {
    email,
    password: createHmac('sha256', password).update(digest).digest('hex'),
  });
  const viewer = api(app, cookie);
  if (!member) {
    const invitation = await client.json<{ token: string }>('POST', base + '/invites', {
      email,
      role: 'member',
    });
    await viewer.json('POST', '/invites/' + invitation.token + '/accept');
  } else {
    must(member.role === 'member', '演示读者的权限不是普通成员');
  }
  const visible = await viewer.json<ResearchItem>('GET', base + '/research/items/' + note.id);
  must(visible.id === note.id && visible.body === note.body, '普通成员未能打开顾问往来笔记');
}

async function main() {
  const { values } = parseArgs({
    options: {
      state: { type: 'string' },
      copy: { type: 'string' },
      fixtures: { type: 'string' },
      receipt: { type: 'string' },
      port: { type: 'string' },
      'web-dist': { type: 'string' },
      'verify-member': { type: 'boolean' },
      export: { type: 'string' },
      restore: { type: 'string' },
      sha256: { type: 'string' },
      'account-file': { type: 'string' },
      help: { type: 'boolean' },
    },
  });
  if (values.help) {
    console.log(
      'product-showcase.ts --state <已停机的 adaptive 01 状态> --copy <演示状态目录> --fixtures <冻结材料目录> --receipt <已完成回执> [--port 18787 --web-dist <网页产物>] [--verify-member]',
    );
    console.log(
      '在已核验的演示副本导出时附加 --export <离线包.json>。离线恢复使用 --restore <离线包.json> --sha256 <摘要> --copy <新目录> [--port 18787 --web-dist <网页产物>] [--account-file <新密码文件>]',
    );
    return;
  }
  const port = values.port
    ? z.coerce.number().int().min(1024).max(65535).parse(values.port)
    : undefined;
  const webDist = values['web-dist'] ?? process.env.DEVICE_PRIVACY_WEB_DIST;
  if (webDist) await access(join(webDist, 'index.html'));
  if (values.restore) {
    must(
      values.copy &&
        values.sha256 &&
        !values.export &&
        !values.state &&
        !values.receipt &&
        !values.fixtures,
      '离线恢复请使用 --restore、--sha256 和 --copy',
    );
    await restoreShowcase({
      path: resolve(values.restore),
      sha256: values.sha256,
      state: resolve(values.copy),
      accountFile: values['account-file'] ? resolve(values['account-file']) : undefined,
      port,
      webDist,
      render: adviserNote,
      serve: listen,
      wait: waitForSignal,
    });
    return;
  }
  must(
    values.state && values.copy && values.fixtures && values.receipt,
    '请指定 --state、--copy、--fixtures 和 --receipt',
  );
  const password = process.env.DEVICE_PRIVACY_OWNER_PASSWORD;
  must(password, '请注入演示状态的 DEVICE_PRIVACY_OWNER_PASSWORD');
  const bytes = await readFile(resolve(values.receipt));
  const receipt = receiptSchema.parse(JSON.parse(bytes.toString('utf8')));
  const digest = sha256(bytes);
  const material = await readMaterial(resolve(values.fixtures), receipt.caseId);
  for (const [key, hash] of Object.entries(material.provenance)) {
    must(receipt.provenance[key] === hash, `回执与冻结材料不匹配：${key}`);
  }
  if (values.export) {
    must(!port && !values['verify-member'], '离线导出不启动展示服务或添加成员');
    await access(join(resolve(values.copy), 'showcase-origin.json'));
  }
  const state = await existingCopy(resolve(values.state), resolve(values.copy), digest);
  await withShowcaseLock(state, async () => {
    const { app, close } = await showcaseApp({ state, port, webDist });
    try {
      const cookie = await authenticate(app, {
        email: process.env.DEVICE_PRIVACY_OWNER_EMAIL || 'device-privacy@example.invalid',
        password,
      });
      const client = api(app, cookie);
      const verified = await verifyResources(client, receipt);
      const calls = adviserCalls(receipt);
      if (values.export) {
        must(material.packet.externalPaper, '冻结材料缺少公开论文信息');
        console.log(
          JSON.stringify(
            await exportShowcase(
              resolve(values.export),
              {
                receiptSha256: digest,
                originProjectId: receipt.projectId,
                originWorkspaceId: receipt.workspaceId,
                title: material.packet.title,
                methodTitle: material.packet.paper.title,
                methodQuote: verified.methodQuote,
                methodPage: verified.methodPage,
                publicPaperTitle: material.packet.externalPaper.title,
                literatureAnswer: verified.literatureAnswer,
                conclusion: receipt.conclusion,
                adviser: calls,
              },
              verified.assets,
            ),
          ),
        );
        return;
      }
      const rendered = adviserNote(calls, verified.links);
      const title = '普通顾问实际往来 · 样本 01';
      const itemsPath = verified.workspacePath + '/items';
      const listing = await client.json<Page<ResearchItem>>('GET', itemsPath + '?limit=100');
      const old = listing.items.find((item) => item.title === title);
      const note = old
        ? await client.json<ResearchItem>('GET', itemsPath + '/' + old.id)
        : await client.json<ResearchItem>('POST', itemsPath, {
            kind: 'note',
            title,
            body: rendered.body,
            position: { x: 1080, y: 0 },
            idempotencyKey: 'showcase-01-' + digest.slice(0, 32),
          });
      must(
        note.body === rendered.body && note.recordId === receipt.workspaceId,
        '已有演示笔记与回执内容不一致',
      );
      if (values['verify-member'])
        await checkMember(app, client, verified.base, note, password, digest);
      const path = `/p/${receipt.projectId}/research-items/${note.id}`;
      const appPath = '/api/v1' + verified.base + '/research/items/' + note.id;
      const address = await listen(app, port);
      if (address) {
        const live = await fetch(address + appPath, { headers: { cookie } });
        must(
          live.ok && ((await live.json()) as ResearchItem).id === note.id,
          '通过 HTTP 未能打开演示笔记',
        );
        if (webDist) {
          const page = await fetch(address + path);
          must(
            page.ok && page.headers.get('content-type')?.includes('text/html'),
            '研究条目网页入口未返回研协页面',
          );
        }
      }
      console.log(
        JSON.stringify({
          projectId: receipt.projectId,
          workspaceId: receipt.workspaceId,
          noteId: note.id,
          adviserCalls: rendered.count,
          reused: Boolean(old),
          memberVerified: Boolean(values['verify-member']),
          productPath: path,
          url: address && webDist ? address + path : undefined,
          api: (address ?? '') + appPath,
        }),
      );
      if (address) await waitForSignal();
    } finally {
      await close();
    }
  });
}

function listen(app: FastifyInstance, port?: number) {
  return port ? app.listen({ host: '127.0.0.1', port }) : Promise.resolve(undefined);
}

function waitForSignal() {
  return new Promise<void>((done) => {
    process.once('SIGINT', done);
    process.once('SIGTERM', done);
  });
}

await main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : String(error));
  process.exitCode = 1;
});
