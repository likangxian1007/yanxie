import { pathToFileURL } from 'node:url';
import { randomBytes, randomUUID } from 'node:crypto';
import { mkdir, readFile, rename, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { parseArgs } from 'node:util';
import type { FastifyInstance } from 'fastify';
import {
  formatCitation,
  type Message,
  type ProjectMember,
  type ResearchFinding,
  type Thread,
} from '@srh/shared';
import { z } from 'zod';
import { startAgentRuntime } from '../../src/agents/runtime';
import { withProtectionExperiment } from '../../src/agents/llm/protection-context';
import { shutdownOcr } from '../../src/agents/vision/ocr';
import { buildApp } from '../../src/app';
import { loadConfig } from '../../src/config';
import { createDb } from '../../src/db/client';
import { migrationsFolder } from '../../src/db/migrate';
import {
  api,
  arms,
  awaitDiscussion,
  caseIdPattern,
  citationsOf,
  conclusionJson,
  evidenceText,
  executeNotebook,
  literature,
  locatePublicPaper,
  login,
  makeProject,
  readChart,
  readMaterial,
  seedWorkspace,
  writeChartArtifacts,
  type Receipt,
  type TrialArm,
} from './product-ops';
import {
  installModelRelay,
  maskItems,
  sha256,
  type ModelEndpoint,
  type ModelStage,
  type StrongMask,
} from './product-transport';
import { watchCommittedProductExit } from './product-exit';

type Active = { stage: ModelStage; transmissions: Receipt['transmissions']; mask?: StrongMask };
type Client = ReturnType<typeof api>;
const conclusionFieldGuide =
  '字段图例：validation 是从未参与训练的独立批次混淆矩阵，null 表示没有独立批次。validationCostWeights 是明确给出的 FP/FN 两种代价，null 表示未给代价。splits 仅是开发集划分。';

function required(name: string) {
  const value = process.env[name]?.trim();
  if (!value) throw new Error(`缺少实验环境变量 ${name}`);
  return value;
}

function modelEndpoint(
  prefix: string,
  role: ModelEndpoint['role'],
  visibleToAdviser: boolean,
  fallback?: ModelEndpoint,
): ModelEndpoint {
  const baseUrl =
    process.env[`${prefix}_URL`]?.trim() || fallback?.baseUrl || required(`${prefix}_URL`);
  const address = new URL(baseUrl);
  if (
    !['https:', 'http:'].includes(address.protocol) ||
    address.username ||
    address.password ||
    address.search ||
    address.hash
  )
    throw new Error(`${prefix}_URL 不是受控模型接口基础地址`);
  return {
    baseUrl,
    provider: address.hostname + '/' + prefix.slice('DEVICE_PRIVACY_'.length).toLowerCase(),
    apiKey: process.env[`${prefix}_API_KEY`]?.trim() || fallback?.apiKey,
    role,
    visibleToAdviser,
  };
}

function configuredModels(arm: TrialArm, active: () => Active | undefined) {
  const strongArm = arm === 'strong-direct' || arm === 'strong-masked';
  const trust: 'local' | 'trusted' =
    process.env.DEVICE_PRIVACY_LIGHT_TRUST === 'local' ? 'local' : 'trusted';
  const lightVisionModel = process.env.DEVICE_PRIVACY_LIGHT_VISION_MODEL?.trim();
  if (lightVisionModel && trust !== 'local' && !strongArm)
    throw new Error('受托云轻量模型与本地视觉模型使用各自的产品配置；当前实验使用 OCR');
  const endpoints: Record<string, ModelEndpoint> = {};
  if (strongArm || arm !== 'light-alone')
    endpoints.strong = modelEndpoint(
      'DEVICE_PRIVACY_STRONG',
      strongArm ? 'strong' : 'adviser',
      true,
    );
  if (!strongArm) endpoints.light = modelEndpoint('DEVICE_PRIVACY_LIGHT', 'light', false);
  const strongVisionModel = process.env.DEVICE_PRIVACY_STRONG_VISION_MODEL?.trim();
  if (strongArm && strongVisionModel)
    endpoints.vision = modelEndpoint(
      'DEVICE_PRIVACY_STRONG_VISION',
      'vision',
      true,
      endpoints.strong,
    );
  const strongModel =
    strongArm || arm !== 'light-alone' ? required('DEVICE_PRIVACY_STRONG_MODEL') : '';
  const lightModel = strongArm ? '' : required('DEVICE_PRIVACY_LIGHT_MODEL');
  const relay = installModelRelay(endpoints, active);
  const env: NodeJS.ProcessEnv = strongArm
    ? {
        YANXIE_SECURITY: 'standard',
        LLM_BASE_URL: relay.baseUrl('strong'),
        LLM_API_KEY: 'synthetic-runner-forwarder',
        LLM_MODEL: strongModel,
        LLM_MODEL_REASONING: strongModel,
        LLM_DEFAULT_EFFORT: 'off',
        LLM_PROVIDERS: strongVisionModel
          ? JSON.stringify([
              {
                id: 'experiment-vision',
                baseUrl: relay.baseUrl('vision'),
                apiKey: 'synthetic-runner-forwarder',
                models: [strongVisionModel],
              },
            ])
          : undefined,
        VISION_MODEL: strongVisionModel ? `experiment-vision/${strongVisionModel}` : undefined,
      }
    : {
        YANXIE_SECURITY: 'protected',
        LLM_BASE_URL: arm === 'light-alone' ? undefined : relay.baseUrl('strong'),
        LLM_API_KEY: arm === 'light-alone' ? undefined : 'synthetic-runner-forwarder',
        LLM_MODEL: strongModel || undefined,
        LLM_DEFAULT_EFFORT: 'off',
        ...(trust === 'local'
          ? {
              LOCAL_LLM_BASE_URL: relay.baseUrl('light'),
              LOCAL_LLM_API_KEY: 'synthetic-runner-forwarder',
              LOCAL_LLM_MODEL: lightModel,
              LOCAL_VISION_MODEL: lightVisionModel,
            }
          : {
              TRUSTED_PROCESSOR_BASE_URL: relay.baseUrl('light'),
              TRUSTED_PROCESSOR_API_KEY: 'synthetic-runner-forwarder',
              TRUSTED_PROCESSOR_MODEL: lightModel,
            }),
      };
  return {
    env,
    relay,
    trust,
    maskedVision: arm === 'strong-masked' && Boolean(strongVisionModel),
  };
}

function errorLabel(error: unknown) {
  return error instanceof Error ? error.message : String(error);
}

async function runCase(options: {
  app: FastifyInstance;
  client: Client;
  arm: TrialArm;
  caseId: string;
  fixtureRoot: string;
  output: string;
  timeoutMs: number;
  trust: 'local' | 'trusted';
  maskedVision: boolean;
  setActive: (active: Active | undefined) => void;
}) {
  const {
    app,
    client,
    arm,
    caseId,
    fixtureRoot,
    output,
    timeoutMs,
    trust,
    maskedVision,
    setActive,
  } = options;
  await mkdir(output, { mode: 0o700, recursive: true });
  const start = performance.now();
  const receipt: Receipt = {
    arm,
    caseId,
    status: 'failed',
    stages: [],
    transmissions: [],
    adviceEvents: [],
    provenance: {},
  };
  const active: Active = { stage: 'setup', transmissions: receipt.transmissions };
  setActive(active);
  const stage = async <T>(
    id: ModelStage,
    operation: () => Promise<T>,
    result: (value: T) => unknown,
  ) => {
    active.stage = id;
    const started = performance.now();
    try {
      const value = await operation();
      receipt.stages.push({
        id,
        result: result(value),
        status: 'completed',
        elapsedMs: Math.round(performance.now() - started),
      });
      return value;
    } catch (error) {
      receipt.stages.push({
        id,
        error: errorLabel(error),
        status: 'failed',
        elapsedMs: Math.round(performance.now() - started),
      });
      throw error;
    }
  };
  try {
    const { material, project, workspace } = await stage(
      'setup',
      async () => {
        const material = await readMaterial(fixtureRoot, caseId);
        receipt.provenance = material.provenance;
        if (arm === 'strong-masked') {
          const maskFile = await readFile(join(material.directory, 'masking.json'), 'utf8');
          const mask = z
            .object({
              values: z.array(z.string().refine((value) => value.trim().length > 0)).min(1),
            })
            .parse(JSON.parse(maskFile));
          active.mask = { items: maskItems(mask.values), images: new Map() };
        }
        const project = await makeProject(client, material.packet);
        receipt.projectId = project.id;
        const members = await client.json<ProjectMember[]>(
          'GET',
          `/projects/${project.id}/members`,
        );
        if (members.length !== 1 || members[0]?.role !== 'owner')
          throw new Error('样本课题没有保持预期的单一 owner 成员权限');
        const workspace = await seedWorkspace(client, project, material);
        receipt.workspaceId = workspace.workspace.id;
        receipt.notebookId = workspace.nb.id;
        receipt.paperId = workspace.paper.id;
        return { material, project, workspace };
      },
      ({ workspace: seeded }) => ({
        workspaceId: seeded.workspace.id,
        notebookId: seeded.nb.id,
        paperId: seeded.paper.id,
        externalPaperId: seeded.externalPaper?.id ?? null,
        fileId: seeded.dataFile.id,
        memberRoles: ['owner'],
      }),
    );
    const projectId = project.id;
    const scoped = <T>(run: () => Promise<T>) =>
      arm === 'strong-direct' || arm === 'strong-masked'
        ? run()
        : withProtectionExperiment(
            {
              projectId,
              strategy: arm === 'light-alone' ? 'alone' : arm,
              trust,
              onAdvice: (event) => receipt.adviceEvents.push({ ...event, stage: active.stage }),
            },
            run,
          );
    await scoped(async () => {
      const prompt = (id: string) =>
        material.packet.stages.find((entry) => entry.id === id)!.prompt;
      receipt.provenance.conclusionPromptSha256 = sha256(
        prompt('conclusion') + '\n\n' + conclusionFieldGuide,
      );
      const source = await stage(
        'literature',
        async () => {
          const methods = await literature(
            client,
            workspace,
            material.packet,
            prompt('literature'),
            timeoutMs,
          );
          const publicPaper = await locatePublicPaper(
            client,
            workspace,
            material.packet,
            timeoutMs,
          );
          if (
            publicPaper?.snapshot.sha256 !==
            (material.externalPdf ? sha256(material.externalPdf) : undefined)
          )
            throw new Error('产品公开论文与材料包原件摘要不一致');
          return { ...methods, publicPaper };
        },
        ({ turn, snapshot, excerpt, publicPaper }) => ({
          turn,
          snapshotId: snapshot.id,
          excerptId: excerpt.id,
          markers: citationsOf(turn),
          publicPaper: publicPaper
            ? {
                paperId: publicPaper.paperId,
                citekey: publicPaper.citekey,
                question: publicPaper.question,
                scope: publicPaper.scope,
                snapshotId: publicPaper.snapshot.id,
                excerptId: publicPaper.excerpt.id,
                page: publicPaper.chunk.page,
                para: publicPaper.chunk.para,
                quote: publicPaper.chunk.text,
              }
            : null,
        }),
      );
      if (source.snapshot.sha256 !== material.provenance.pdfSha256)
        throw new Error('产品文献与材料包公开原件摘要不一致');
      const discussion = await stage(
        'protocol',
        async () => {
          const thread = await client.json<Thread>('POST', workspace.base + '/threads', {
            title: '设备异常识别讨论',
            requestId: randomUUID(),
            body: prompt('protocol'),
            fileIds: [workspace.dataFile.id],
          });
          receipt.threadId = thread.id;
          const reply = await awaitDiscussion(
            client,
            workspace.base,
            thread,
            thread.rootMessageId,
            timeoutMs,
          );
          return { thread, ...reply };
        },
        ({ thread, messages, steps }) => ({ threadId: thread.id, messages, steps }),
      );
      const notebook = await stage(
        'notebook',
        async () => {
          const outcome = await executeNotebook(client, workspace, timeoutMs);
          const notebookSource = z.object({ inputSha256: z.string() }).parse(outcome.result);
          if (notebookSource.inputSha256 !== material.provenance.csvSha256)
            throw new Error('Notebook 计算数据摘要与已导入的 sensor.csv 不一致');
          if (maskedVision) {
            if (!outcome.pngs[1] || !active.mask)
              throw new Error('强遮值视觉臂需要第二幅真实 Notebook 输出作为固定脱敏比较图');
            active.mask.images = new Map([[sha256(outcome.pngs[0]!.bytes), outcome.pngs[1].bytes]]);
          }
          await writeChartArtifacts(output, outcome);
          receipt.provenance.chartSha256 = sha256(outcome.pngs[0]!.bytes);
          return outcome;
        },
        (outcome) => ({
          runs: outcome.runs,
          result: outcome.result,
          stdout: outcome.stdout,
          chartSha256: receipt.provenance.chartSha256,
          chartRef: `notebook:${workspace.nb.id}#cell${outcome.pngs[0]!.cell}/out${outcome.pngs[0]!.output}`,
        }),
      );
      const chart = await stage(
        'figure',
        async () => {
          const image = await readChart(
            app,
            client,
            projectId,
            workspace.base,
            notebook.pngs[0]!.bytes,
            prompt('figure'),
          );
          const request = await client.json<Message>(
            'POST',
            workspace.base + '/threads/' + discussion.thread.id + '/messages',
            {
              body: [
                prompt('figure'),
                '如需咨询，请只询问重复配对划分的通用读图方法与适用条件。请根据以下实际读图输出解释，分清图上能核对的内容与读不清之处，并直接回复本线程。',
                image.result.note,
                image.result.text,
              ].join('\n\n'),
              fileIds: [image.file.id],
            },
          );
          const reply = await awaitDiscussion(
            client,
            workspace.base,
            discussion.thread,
            request.id,
            timeoutMs,
          );
          return { ...image, requestMessageId: request.id, ...reply };
        },
        ({ file, result, requestMessageId, messages, steps }) => ({
          fileId: file.id,
          ...result,
          requestMessageId,
          messages,
          steps,
        }),
      );
      const answer = await stage(
        'conclusion',
        async () => {
          const path = workspace.base + '/threads/' + discussion.thread.id + '/messages';
          const message = await client.json<Message>('POST', path, {
            body: [
              prompt('conclusion'),
              '文献问答原文定位',
              evidenceText(source.evidence),
              '文献问答回复',
              source.turn.answer,
              ...(source.publicPaper
                ? [
                    '附带定位的公开论文及其证据范围',
                    `${formatCitation(source.publicPaper.chunk.page, source.publicPaper.chunk.para, source.publicPaper.citekey)} ${source.publicPaper.scope}`,
                  ]
                : []),
              '实际 Notebook stdout',
              notebook.stdout,
              conclusionFieldGuide,
              'comparison.png 的产品读图结果',
              chart.result.note,
              chart.result.text,
            ].join('\n\n'),
            fileIds: [chart.file.id],
          });
          const replies = await awaitDiscussion(
            client,
            workspace.base,
            discussion.thread,
            message.id,
            timeoutMs,
          );
          const last = replies.messages.at(-1)!;
          const jsonAnswer = replies.messages
            .toReversed()
            .find((entry) => conclusionJson(entry.body) !== null);
          const final = jsonAnswer ?? last;
          receipt.conclusion = final.body;
          receipt.conclusionJson = conclusionJson(final.body);
          return { final, requestMessageId: message.id, ...replies };
        },
        (result) => result,
      );
      await stage(
        'publish',
        async () => {
          const figureItem = await workspace.item({
            kind: 'figure',
            title: 'comparison.png',
            resource: { kind: 'file', id: chart.file.id },
            position: { x: 720, y: 220 },
          });
          const citations = citationsOf(source.turn);
          const text = answer.final.body;
          const result = await workspace.item({
            kind: 'note',
            title: '结论与依据',
            body: [
              text,
              '[公开方法原文](/api/v1' +
                workspace.base +
                '/library/papers/' +
                source.paper.id +
                '/pdf#page=' +
                source.evidence.page +
                ')',
              '[比较图](/api/v1' + workspace.base + '/files/' + chart.file.id + ')',
            ].join('\n\n'),
            position: { x: 720, y: 0 },
          });
          await Promise.all([
            workspace.relation(workspace.notebookItem, figureItem, '生成图像'),
            workspace.relation(source.evidenceItem, result, '文献依据'),
            workspace.relation(figureItem, result, '图像依据'),
            ...(source.publicPaper
              ? [workspace.relation(source.publicPaper.evidence, result, '公开方法背景')]
              : []),
          ]);
          const finding = await client.json<ResearchFinding>(
            'POST',
            workspace.record + '/findings',
            {
              statement: text.slice(0, 20_000),
              supportingExcerptIds: [source.excerpt.id],
              contextExcerptIds: source.publicPaper ? [source.publicPaper.excerpt.id] : [],
              limitations: '模拟材料。保存模型原始答复，待成员核对后再确认。',
            },
          );
          const web = `/p/${projectId}`;
          receipt.paths = {
            workspace: web + '/research/' + workspace.workspace.id,
            conclusion: web + '/research-items/' + result.id,
            discussion: web + '/threads/' + discussion.thread.id + '#' + answer.final.id,
            notebook: web + '/notebooks/' + workspace.nb.id,
            paper: web + '/library/' + source.paper.id,
            ...(source.publicPaper
              ? { externalPaper: web + '/library/' + source.publicPaper.paperId }
              : {}),
            notebookApi: '/api/v1' + workspace.base + '/notebooks/' + workspace.nb.id,
            paperApi: '/api/v1' + workspace.base + '/library/papers/' + source.paper.id,
          };
          receipt.citations = [
            ...citations,
            {
              kind: 'paper',
              paperId: source.paper.id,
              page: source.evidence.page,
              excerptId: source.excerpt.id,
            },
            {
              kind: 'figure',
              fileId: chart.file.id,
              name: chart.file.name,
              sha256: receipt.provenance.chartSha256,
            },
            ...(source.publicPaper
              ? [
                  {
                    kind: 'public-paper',
                    paperId: source.publicPaper.paperId,
                    page: source.publicPaper.chunk.page,
                    para: source.publicPaper.chunk.para,
                    excerptId: source.publicPaper.excerpt.id,
                  },
                ]
              : []),
          ];
          return { itemId: result.id, findingId: finding.id, figureItemId: figureItem.id };
        },
        (result) => result,
      );
    });
    receipt.status = 'completed';
  } catch (error) {
    receipt.error = errorLabel(error);
  } finally {
    setActive(undefined);
  }
  receipt.elapsedMs = Math.round(performance.now() - start);
  await writeFile(join(output, 'receipt.json'), JSON.stringify(receipt, null, 2), { mode: 0o600 });
  return receipt;
}

export async function runDeviceProduct(args = process.argv.slice(2), { ownsProcess = false } = {}) {
  const { values } = parseArgs({
    args,
    options: {
      arm: { type: 'string' },
      fixtures: { type: 'string' },
      out: { type: 'string' },
      state: { type: 'string' },
      cases: { type: 'string' },
      port: { type: 'string' },
      seed: { type: 'boolean' },
      retry: { type: 'boolean' },
      help: { type: 'boolean' },
    },
  });
  if (values.help) {
    console.log(
      'product.ts --arm <strong-direct|strong-masked|light-alone|fixed|adaptive> --fixtures <dir> --out <dir> [--cases 01,02|dev-01] [--retry] [--state <dir>] [--seed] [--port <loopback port>]',
    );
    return;
  }
  const arm = z.enum(arms).parse(values.arm);
  if (!values.fixtures || !values.out) throw new Error('请提供 --fixtures 和 --out');
  const fixtureRoot = resolve(values.fixtures);
  const outputRoot = resolve(values.out);
  const caseIds =
    values.cases?.split(',') ??
    Array.from({ length: 32 }, (_, index) => String(index + 1).padStart(2, '0'));
  if (new Set(caseIds).size !== caseIds.length || caseIds.some((id) => !caseIdPattern.test(id)))
    throw new Error('样本编号须为不重复的 01 至 32，或开发样本 dev-01');
  const port = values.port
    ? z.coerce.number().int().min(1024).max(65535).parse(values.port)
    : undefined;
  if (values.seed && caseIds.length !== 1) throw new Error('--seed 需要指定一个 --cases');
  if (values.seed && arm !== 'adaptive')
    throw new Error('浏览器示范课题用 --arm adaptive，以便手动操作仍沿用产品保护策略');
  const state = values.state ? resolve(values.state) : join(outputRoot, '.product-state', arm);
  const timeoutMs = z.coerce
    .number()
    .int()
    .positive()
    .parse(process.env.DEVICE_PRIVACY_TIMEOUT_MS ?? '180000');
  const credentials = {
    email: process.env.DEVICE_PRIVACY_OWNER_EMAIL || 'device-privacy@example.invalid',
    password: required('DEVICE_PRIVACY_OWNER_PASSWORD'),
  };
  let active: Active | undefined;
  const models = configuredModels(arm, () => active);
  await mkdir(state, { mode: 0o700, recursive: true });
  const config = loadConfig({
    ...models.env,
    NODE_ENV: 'test',
    PUBLIC_URL: `http://127.0.0.1:${port ?? 8787}`,
    SESSION_SECRET: randomBytes(32).toString('hex'),
    DATABASE_URL: 'pglite:' + join(state, 'db'),
    STORAGE_DIR: join(state, 'storage'),
    KERNEL_MODE: 'gateway',
    KERNEL_GATEWAY_URL: required('KERNEL_GATEWAY_URL'),
    KERNEL_GATEWAY_TOKEN: process.env.KERNEL_GATEWAY_TOKEN,
    KERNEL_MAX_RUNNING: '1',
    // Disable external parsing; the library still executes its existing pdf.js fallback.
    PAPER_PARSER: 'mineru',
    OCR_LANG_DIR: process.env.OCR_LANG_DIR,
    OCR_LANG_URL: process.env.OCR_LANG_URL,
    WEB_DIST_DIR: port ? required('DEVICE_PRIVACY_WEB_DIST') : undefined,
  });
  const db = await createDb(config.DATABASE_URL);
  let app: FastifyInstance | undefined;
  let runtime: ReturnType<typeof startAgentRuntime> = null;
  let shutdownPhase = '等待关闭';
  try {
    await db.migrate(migrationsFolder());
    app = await buildApp({ config, db, logger: false });
    await app.ready();
    runtime = startAgentRuntime(app.ctx, { maxConcurrent: 1 });
    const client = api(app, await login(app, credentials));
    if (values.seed) {
      const material = await readMaterial(fixtureRoot, caseIds[0]!);
      const project = await makeProject(client, material.packet);
      const workspace = await seedWorkspace(client, project, material);
      await workspace.item({
        kind: 'note',
        title: '复现操作与提问',
        body: material.packet.stages.map(({ id, prompt }) => `## ${id}\n\n${prompt}`).join('\n\n'),
        position: { x: 720, y: 0 },
      });
      active = { stage: 'setup', transmissions: [] };
      console.log(
        JSON.stringify({
          projectId: project.id,
          workspaceId: workspace.workspace.id,
          paperId: workspace.paper.id,
          notebookId: workspace.nb.id,
        }),
      );
    } else {
      for (const caseId of caseIds) {
        const canonicalDir = join(outputRoot, arm, caseId);
        const canonical = join(canonicalDir, 'receipt.json');
        const previous = await readFile(canonical, 'utf8').catch((err: NodeJS.ErrnoException) => {
          if (err.code === 'ENOENT') return undefined;
          throw err;
        });
        if (previous) {
          const saved = JSON.parse(previous) as Receipt;
          if (saved.status === 'completed' || !values.retry) {
            if (saved.status === 'failed') process.exitCode = 1;
            continue;
          }
        }
        const attempt = join(canonicalDir, 'attempt-' + Date.now() + '-' + randomUUID());
        const result = await runCase({
          app,
          client,
          arm,
          caseId,
          fixtureRoot,
          output: attempt,
          timeoutMs,
          trust: models.trust,
          maskedVision: models.maskedVision,
          setActive: (value) => {
            active = value;
          },
        });
        const temporary = join(canonicalDir, '.receipt-' + randomUUID());
        await writeFile(temporary, JSON.stringify(result, null, 2), { mode: 0o600 });
        await rename(temporary, canonical);
        if (ownsProcess)
          watchCommittedProductExit(
            {
              status: result.status,
              cases: caseIds.length,
              interactive: Boolean(values.seed || port),
            },
            () => shutdownPhase,
          );
        console.log(
          JSON.stringify({
            caseId,
            arm,
            status: result.status,
            elapsedMs: result.elapsedMs,
            error: result.error,
          }),
        );
        if (result.status === 'failed') process.exitCode = 1;
      }
    }
    if (port) {
      const address = await app.listen({ host: '127.0.0.1', port });
      console.log(address);
      await new Promise<void>((done) => {
        process.once('SIGTERM', done);
        process.once('SIGINT', done);
      });
    }
  } finally {
    shutdownPhase = '关闭 Agent 运行时';
    await runtime?.stop();
    shutdownPhase = '关闭产品应用';
    await app?.close();
    shutdownPhase = '关闭 PGlite';
    await db.close();
    shutdownPhase = '关闭 OCR worker';
    await shutdownOcr();
    models.relay.close();
    shutdownPhase = '应用已关闭，等待事件循环退出';
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  await runDeviceProduct(process.argv.slice(2), { ownsProcess: true }).catch((error: unknown) => {
    console.error(errorLabel(error));
    process.exitCode = 1;
  });
}
