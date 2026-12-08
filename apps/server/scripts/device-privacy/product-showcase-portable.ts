import { randomBytes } from 'node:crypto';
import {
  lstat,
  mkdir,
  mkdtemp,
  open,
  readFile,
  rename,
  rm,
  stat,
  unlink,
  writeFile,
} from 'node:fs/promises';
import { dirname, join } from 'node:path';
import type { FastifyInstance } from 'fastify';
import {
  RegisterInput,
  type EvidenceExcerpt,
  type FileObject,
  type Notebook,
  type Paper,
  type PaperImportResult,
  type Project,
  type ProjectMember,
  type ResearchItem,
  type ResearchRecord,
  type ResearchSnapshot,
  type ResearchSource,
} from '@srh/shared';
import { z } from 'zod';
import { buildApp } from '../../src/app';
import { loadConfig } from '../../src/config';
import { createDb } from '../../src/db/client';
import { migrationsFolder } from '../../src/db/migrate';
import { actualNotebookOutputs, api, login } from './product-ops';
import { sha256 } from './product-transport';

const hex = z.string().regex(/^[a-f0-9]{64}$/u);
const id = z.string().regex(/^[a-z]+_[A-Za-z0-9]+$/u);
const storedFile = z.strictObject({ sha256: hex, base64: z.string().min(1).max(12_000_000) });
const filenames = ['methods', 'paper', 'csv', 'notebook', 'png'] as const;
type AssetName = (typeof filenames)[number];
type AssetBytes = Record<AssetName, Buffer>;

export const portableCall = z.strictObject({
  id: z.number().int().positive(),
  stage: z.enum(['setup', 'literature', 'protocol', 'notebook', 'figure', 'conclusion', 'publish']),
  model: z.string().min(1).max(200),
  httpStatus: z.number().int().min(100).max(599).optional(),
  messages: z
    .array(
      z.strictObject({
        role: z.enum(['system', 'user', 'assistant']),
        content: z.string().max(40_000),
      }),
    )
    .max(25),
  responseText: z.string().max(40_000).optional(),
});
export type PortableCall = z.infer<typeof portableCall>;

const description = z.strictObject({
  receiptSha256: hex,
  originProjectId: id,
  originWorkspaceId: id,
  title: z.string().min(1).max(60),
  methodTitle: z.string().min(1).max(500),
  methodQuote: z.string().min(1).max(20_000),
  methodPage: z.number().int().positive(),
  publicPaperTitle: z.string().min(1).max(500),
  literatureAnswer: z.string().min(1).max(35_000),
  conclusion: z.string().min(1).max(50_000),
  adviser: z.array(portableCall).min(1).max(25),
});
type Description = z.infer<typeof description>;

const bundleSchema = z.strictObject({
  format: z.literal('srh-synthetic-device-showcase-v1'),
  arm: z.literal('adaptive'),
  caseId: z.literal('01'),
  sample: description,
  files: z.strictObject({
    methods: storedFile,
    paper: storedFile,
    csv: storedFile,
    notebook: storedFile,
    png: storedFile,
  }),
});

type NotebookExport = Parameters<typeof actualNotebookOutputs>[0];
type Client = ReturnType<typeof api>;
export type ShowcaseLinks = readonly (readonly [string, string])[];

function ensure(condition: unknown, message: string): asserts condition {
  if (!condition) throw new Error(message);
}

function checkNotebook(notebook: Buffer, csv: Buffer, png: Buffer) {
  const parsed = JSON.parse(notebook.toString('utf8')) as NotebookExport;
  const result = actualNotebookOutputs(parsed);
  const input = z.object({ inputSha256: hex }).parse(result?.result);
  ensure(input.inputSha256 === sha256(csv), '离线包的 Notebook 计算输入和 CSV 不符');
  ensure(result?.pngs[0]?.bytes.equals(png), '离线包的 Notebook 输出和原始 PNG 不符');
  return parsed;
}

/** File allowlist only. Neither a PGlite directory nor a raw product receipt enters the bundle. */
export async function exportShowcase(path: string, metadata: Description, assets: AssetBytes) {
  checkNotebook(assets.notebook, assets.csv, assets.png);
  const checked = bundleSchema.parse({
    format: 'srh-synthetic-device-showcase-v1',
    arm: 'adaptive',
    caseId: '01',
    sample: metadata,
    files: Object.fromEntries(
      filenames.map((name) => [
        name,
        { sha256: sha256(assets[name]), base64: assets[name].toString('base64') },
      ]),
    ),
  });
  const bytes = Buffer.from(JSON.stringify(checked, null, 2) + '\n');
  const digest = sha256(bytes);
  await writeFile(path, bytes, { mode: 0o600, flag: 'wx' });
  await writeFile(path + '.sha256', digest + '\n', { mode: 0o600, flag: 'wx' });
  return { path, sha256: digest, bytes: bytes.length, adviserCalls: checked.sample.adviser.length };
}

async function readShowcase(path: string, expected: string) {
  const digest = hex.parse(expected.toLowerCase());
  const file = await stat(path);
  ensure(file.isFile() && file.size <= 32_000_000, '离线包必须为 32 MB 以内的 JSON 文件');
  const bytes = await readFile(path);
  ensure(sha256(bytes) === digest, '离线包 SHA-256 与授权摘要不符');
  const { sample, files } = bundleSchema.parse(JSON.parse(bytes.toString('utf8')));
  const assets = {} as AssetBytes;
  for (const name of filenames) {
    const asset = files[name];
    const decoded = Buffer.from(asset.base64, 'base64');
    ensure(
      decoded.toString('base64') === asset.base64 && sha256(decoded) === asset.sha256,
      `离线包材料校验失败：${name}`,
    );
    assets[name] = decoded;
  }
  ensure(
    [assets.paper, assets.methods].every((pdf) => pdf.subarray(0, 5).toString() === '%PDF-'),
    '离线文献必须为 PDF',
  );
  return {
    sample,
    assets,
    notebook: checkNotebook(assets.notebook, assets.csv, assets.png),
    digest,
  };
}

type Package = Awaited<ReturnType<typeof readShowcase>>;
type BuildOptions = { state: string; port?: number; webDist?: string };
export async function showcaseApp({ state, port, webDist }: BuildOptions, migrate = false) {
  const config = loadConfig({
    NODE_ENV: 'test',
    PUBLIC_URL: `http://127.0.0.1:${port ?? 18787}`,
    YANXIE_SECURITY: 'protected',
    SESSION_SECRET: randomBytes(32).toString('hex'),
    DATABASE_URL: 'pglite:' + join(state, 'db'),
    STORAGE_DIR: join(state, 'storage'),
    PAPER_PARSER: 'mineru',
    KERNEL_MODE: 'none',
    WEB_DIST_DIR: webDist,
  });
  const db = await createDb(config.DATABASE_URL);
  let app: FastifyInstance | undefined;
  try {
    if (migrate) await db.migrate(migrationsFolder());
    app = await buildApp({ config, db, logger: false });
    await app.ready();
  } catch (error) {
    await app?.close();
    await db.close();
    throw error;
  }
  const instance = app;
  return {
    app: instance,
    close: async () => {
      try {
        await instance.close();
      } finally {
        await db.close();
      }
    },
  };
}

export async function withShowcaseLock<T>(state: string, fn: () => Promise<T>) {
  const path = state + '.showcase.lock';
  const lock = await open(path, 'wx', 0o600).catch((error: NodeJS.ErrnoException) => {
    if (error.code === 'EEXIST') throw new Error('已有演示进程正在使用该状态');
    throw error;
  });
  try {
    return await fn();
  } finally {
    await lock.close();
    await unlink(path);
  }
}

const credentialsSchema = RegisterInput.pick({ email: true, password: true })
  .strict()
  .transform((account) => ({ ...account, email: account.email.toLowerCase() }));
type Credentials = z.infer<typeof credentialsSchema>;
const restoredSchema = z.strictObject({
  digest: hex,
  projectId: id,
  workspaceId: id,
  noteId: id,
  notebookId: id,
  pngId: id,
  email: z.email(),
});
type Restored = z.infer<typeof restoredSchema>;
const existence = async (path: string) =>
  lstat(path).catch((error: NodeJS.ErrnoException) => {
    if (error.code === 'ENOENT') return null;
    throw error;
  });

async function restoreResources(
  app: FastifyInstance,
  bundle: Package,
  credentials: Credentials,
  render: (calls: PortableCall[], links: ShowcaseLinks) => { body: string; count: number },
) {
  const { sample, assets, notebook, digest } = bundle;
  const owner = api(
    app,
    await login(app, {
      email: `import-owner-${randomBytes(8).toString('hex')}@example.invalid`,
      password: randomBytes(24).toString('hex'),
    }),
  );
  const project = await owner.json<Project>('POST', '/projects', {
    name: sample.title,
    description: '已完成的合成设备异常识别样例。依据、图表、计算与普通顾问记录来自同一已核验回执。',
    visibility: 'team',
  });
  const projectId = project.id;
  const base = `/projects/${projectId}`;
  const research = base + '/research';
  const papers = base + '/library/papers';
  const [record, method, paper, csv, png, nb] = await Promise.all([
    owner.json<ResearchRecord>('POST', research + '/workspaces', { title: sample.title }),
    owner.upload<PaperImportResult<Paper>>(
      papers,
      'methods.pdf',
      'application/pdf',
      assets.methods,
    ),
    owner.upload<PaperImportResult<Paper>>(
      papers,
      'pedregosa11a.pdf',
      'application/pdf',
      assets.paper,
    ),
    owner.upload<FileObject>(base + '/files', 'sensor.csv', 'text/csv', assets.csv),
    owner.upload<FileObject>(base + '/files', 'comparison.png', 'image/png', assets.png),
    owner.json<Notebook>('POST', base + '/notebooks', {
      title: '设备异常识别 · 执行版',
      ipynb: notebook,
    }),
  ]);
  const workspaceId = record.id;
  const recordPath = research + '/records/' + workspaceId;
  const web = `/p/${projectId}`;
  const source = await owner.json<ResearchSource>('POST', research + '/sources', {
    title: sample.methodTitle,
    kind: 'paper',
    resourceId: method.paper.id,
    recordId: workspaceId,
  });
  const snapshot = await owner.json<ResearchSnapshot>(
    'POST',
    research + '/sources/' + source.id + '/snapshots',
    {
      coverage: 'complete',
    },
  );
  ensure(snapshot.sha256 === sha256(assets.methods), '恢复后的方法说明快照校验失败');
  const excerpt = await owner.json<EvidenceExcerpt>('POST', recordPath + '/excerpts', {
    sourceId: source.id,
    snapshotId: snapshot.id,
    quote: sample.methodQuote,
    locator: { kind: 'pdf', page: sample.methodPage },
    origin: 'tool_result',
  });
  await owner.json('POST', recordPath + '/findings', {
    statement: sample.conclusion,
    supportingExcerptIds: [excerpt.id],
    limitations: '导入已完成合成任务的原始模型结论，供阅读与复核。',
  });
  const conclusion = await owner.json<ResearchItem>('POST', recordPath + '/items', {
    kind: 'note',
    title: '带引用的产品结论',
    body: [
      sample.conclusion,
      `[方法说明第 ${sample.methodPage} 页](/api/v1${papers}/${method.paper.id}/pdf#page=${sample.methodPage})`,
      `[原始比较图](/api/v1${base}/files/${png.id})`,
    ].join('\n\n'),
    position: { x: 360, y: 0 },
  });
  const answer = await owner.json<ResearchItem>('POST', recordPath + '/items', {
    kind: 'note',
    title: '已记录的原文问答',
    body: sample.literatureAnswer,
    position: { x: 0, y: 260 },
  });
  const links: ShowcaseLinks = [
    ['研究空间', web + '/research/' + workspaceId],
    ['公开论文', web + '/library/' + paper.paper.id],
    ['方法说明', web + '/library/' + method.paper.id],
    ['已记录的原文问答', web + '/research-items/' + answer.id],
    ['保留运行输出的 Notebook', web + '/notebooks/' + nb.id],
    ['Notebook 执行版下载', '/api/v1' + base + '/notebooks/' + nb.id + '/export?format=ipynb'],
    ['Notebook 离线阅读版', '/api/v1' + base + '/notebooks/' + nb.id + '/export?format=html'],
    ['Notebook 输出的 PNG', '/api/v1' + base + '/files/' + png.id],
    ['传感器材料 CSV', '/api/v1' + base + '/files/' + csv.id],
    ['带引用的产品结论', web + '/research-items/' + conclusion.id],
  ];
  const note = await owner.json<ResearchItem>('POST', recordPath + '/items', {
    kind: 'note',
    title: '普通顾问实际往来 · 样本 01',
    body: render(sample.adviser, links).body,
    position: { x: 0, y: 0 },
  });
  const cookie = await login(app, credentials);
  const invitation = await owner.json<{ token: string }>('POST', base + '/invites', {
    email: credentials.email,
    role: 'member',
  });
  const viewer = api(app, cookie);
  await viewer.json('POST', '/invites/' + invitation.token + '/accept');
  return restoredSchema.parse({
    digest,
    projectId,
    workspaceId,
    noteId: note.id,
    notebookId: nb.id,
    pngId: png.id,
    email: credentials.email,
  });
}

async function verifyRestored(client: Client, state: Restored, bundle: Package) {
  const base = '/projects/' + state.projectId;
  const apiPath = base + '/research/items/' + state.noteId;
  const [note, png, notebook, members] = await Promise.all([
    client.json<ResearchItem>('GET', apiPath),
    client.bytes(base + '/files/' + state.pngId),
    client.bytes(base + '/notebooks/' + state.notebookId + '/export?format=ipynb'),
    client.json<ProjectMember[]>('GET', base + '/members'),
  ]);
  ensure(
    note.recordId === state.workspaceId && note.title === '普通顾问实际往来 · 样本 01',
    '原样例顾问笔记不可用',
  );
  ensure(
    note.body.includes('/notebooks/' + state.notebookId) &&
      note.body.includes('/files/' + state.pngId),
    '顾问笔记的计算或图像链接不一致',
  );
  ensure(
    members.some((member) => member.role === 'member' && member.user.email === state.email),
    '当前演示账户不是项目普通成员',
  );
  ensure(png.equals(bundle.assets.png), '恢复后的图像与原始 PNG 不同');
  checkNotebook(notebook, bundle.assets.csv, png);
  return { note, apiPath, pngSha256: sha256(png) };
}

export async function restoreShowcase(options: {
  path: string;
  sha256: string;
  state: string;
  accountFile?: string;
  port?: number;
  webDist?: string;
  render: Parameters<typeof restoreResources>[3];
  serve: (app: FastifyInstance, port?: number) => Promise<string | undefined>;
  wait: () => Promise<void>;
}) {
  const bundle = await readShowcase(options.path, options.sha256);
  const { state, port, webDist } = options;
  await mkdir(dirname(state), { recursive: true, mode: 0o700 });
  await withShowcaseLock(state, async () => {
    const info = await existence(state);
    ensure(!info || info.isDirectory(), '演示目标必须是普通目录');
    const marker = join(state, 'offline-showcase.json');
    const accountFile = options.accountFile ?? state + '.login.json';
    const supplied =
      process.env.DEVICE_PRIVACY_DEMO_EMAIL || process.env.DEVICE_PRIVACY_DEMO_PASSWORD;
    const credentials = supplied
      ? credentialsSchema.parse({
          email: process.env.DEVICE_PRIVACY_DEMO_EMAIL,
          password: process.env.DEVICE_PRIVACY_DEMO_PASSWORD,
        })
      : info
        ? credentialsSchema.parse(JSON.parse(await readFile(accountFile, 'utf8')))
        : {
            email: 'device-privacy-demo@example.invalid',
            password: randomBytes(22).toString('base64url'),
          };
    let restored: Restored;
    if (info) {
      restored = restoredSchema.parse(JSON.parse(await readFile(marker, 'utf8')));
      ensure(
        restored.digest === bundle.digest && restored.email === credentials.email,
        '此演示目录对应另一离线包或账户',
      );
    } else {
      if (!supplied)
        ensure(!(await existence(accountFile)), '演示账户文件已存在，请使用新的 --account-file');
      const tmp = await mkdtemp(join(dirname(state), '.offline-showcase-'));
      let writtenAccount = false;
      try {
        const instance = await showcaseApp({ state: tmp }, true);
        try {
          restored = await restoreResources(instance.app, bundle, credentials, options.render);
          await verifyRestored(
            api(instance.app, await login(instance.app, credentials)),
            restored,
            bundle,
          );
        } finally {
          await instance.close();
        }
        await writeFile(join(tmp, 'offline-showcase.json'), JSON.stringify(restored), {
          mode: 0o600,
        });
        if (!supplied) {
          await writeFile(accountFile, JSON.stringify(credentials, null, 2) + '\n', {
            mode: 0o600,
            flag: 'wx',
          });
          writtenAccount = true;
        }
        await rename(tmp, state);
      } catch (error) {
        await rm(tmp, { recursive: true, force: true });
        if (writtenAccount) await unlink(accountFile);
        throw error;
      }
    }
    const instance = await showcaseApp({ state, port, webDist });
    try {
      const cookie = await login(instance.app, credentials);
      const evidence = await verifyRestored(api(instance.app, cookie), restored, bundle);
      const address = await options.serve(instance.app, port);
      const productPath = `/p/${restored.projectId}/research-items/${restored.noteId}`;
      if (address) {
        const live = await fetch(address + '/api/v1' + evidence.apiPath, { headers: { cookie } });
        ensure(
          live.ok && ((await live.json()) as ResearchItem).id === restored.noteId,
          '通过 HTTP 未能打开恢复后的顾问笔记',
        );
        if (webDist) {
          const page = await fetch(address + productPath);
          ensure(
            page.ok && page.headers.get('content-type')?.includes('text/html'),
            '恢复后的研协网页未返回 HTML',
          );
        }
      }
      console.log(
        JSON.stringify({
          ...restored,
          productPath,
          memberVerified: true,
          adviserCalls: bundle.sample.adviser.length,
          pngSha256: evidence.pngSha256,
          ...(!supplied ? { accountFile } : {}),
          ...(address && webDist ? { url: address + productPath } : {}),
        }),
      );
      if (address) await options.wait();
    } finally {
      await instance.close();
    }
  });
}
