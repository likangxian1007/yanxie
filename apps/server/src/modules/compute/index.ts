import { createHmac } from 'node:crypto';
import { createReadStream, existsSync } from 'node:fs';
import { readdir, readFile, stat } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { and, eq, isNull } from 'drizzle-orm';
import type { FastifyRequest } from 'fastify';
import {
  ApiError,
  COMPUTE_ENV_LOCAL_ID,
  ComputeJobCreateInput,
  ComputeNodeCreateInput,
  ComputePolicy,
  SCIENCE_TEMPLATE_BENCHMARK,
  SCIENCE_TEMPLATE_SCRIPT,
  newId,
  type ComputeCloudStatus,
  type ComputeGatewayToken,
  type ScienceJobDetail,
  type ScienceJobsResponse,
  type ComputeDecisionsResponse,
  type ComputeJobDetail,
  type ComputeJobResponse,
  type ComputeJobsResponse,
  type ComputeNodeCreated,
  type ComputeNodesResponse,
  type ComputePolicyResponse,
  DesktopPairInput,
  type DesktopNodesResponse,
  type DesktopPairCode,
  type DesktopPairResult,
} from '@srh/shared';
import { computeNodes } from '../../db/schema';
import { hybridEnabled, localHealth, localNodeStats } from '../../agents/llm/hybrid';
import { parse } from '../../lib/http';
import { requireProject, requireUser } from '../auth/guard';
import type { ModuleDef } from '../types';
import {
  ComputeHub,
  envLocalNode,
  hashToken,
  newNodeToken,
  publicJob,
  type StoredJob,
} from './service';
import { desktopDownloadPlatform } from './desktop';
import { VultrProvisioner } from './provisioner';
import { ScienceManager, publicScience } from './science-jobs';
import { handleNodeSocket } from './ws';
import { HostManager } from './hosts';
import { registerHostRoutes } from './hosts-routes';

/**
 * 算力网络（docs/compute.md）：节点管理、调度决策日志、调度策略、白名单任务，以及节点 WebSocket。
 * COMPUTE_NODES_ENABLED 关闭时不注册任何路由（全部 404），混合 AI 只用 .env 本机模型。
 */
type IdParams = { id: string };

const NODE_FILE_CANDIDATES = [
  resolve(process.cwd(), 'tools/compute-node/index.mjs'),
  resolve(process.cwd(), '../../tools/compute-node/index.mjs'),
  resolve(dirname(fileURLToPath(import.meta.url)), '../../../../../tools/compute-node/index.mjs'),
];

function quotePs(s: string) {
  return `'${s.replace(/'/gu, "''")}'`;
}
function quoteSh(s: string) {
  return `'${s.replace(/'/gu, `'\\''`)}'`;
}

export function installCommands(server: string, token: string) {
  const base = server.replace(/\/+$/u, '');
  const file = `${base}/api/v1/compute/node.mjs`;
  return {
    installCommand: `node tools/compute-node/index.mjs --server ${quoteSh(base)} --token ${quoteSh(token)}`,
    installCommands: {
      windows: `Invoke-WebRequest ${quotePs(file)} -OutFile srh-node.mjs; node srh-node.mjs --server ${quotePs(base)} --token ${quotePs(token)}`,
      linux: `curl -fsSL ${quoteSh(file)} -o srh-node.mjs && node srh-node.mjs --server ${quoteSh(base)} --token ${quoteSh(token)}`,
    },
  };
}

/** 网关配对令牌：节点用自己的令牌推出同一把密钥验签（tools/compute-node verifyGatewayToken） */
export function signGatewayToken(
  tokenHash: string,
  nodeId: string,
  userId: string,
  exp: number,
): string {
  const key = createHmac('sha256', tokenHash).update('srh-gateway-v1').digest();
  const sig = createHmac('sha256', key).update(`${nodeId}.${userId}.${exp}`).digest('base64url');
  return `gwt.${nodeId}.${userId}.${exp}.${sig}`;
}
const GATEWAY_TOKEN_TTL_MS = 12 * 3600_000;

/** 服务器上可下载的本机助手安装包：STORAGE_DIR/desktop/ 下的 .exe / .zip / .dmg / .pkg / .tar.gz */
async function desktopDownloads(storageDir: string): Promise<DesktopNodesResponse['downloads']> {
  const dir = join(storageDir, 'desktop');
  const names = await readdir(dir).catch(() => [] as string[]);
  const out: DesktopNodesResponse['downloads'] = [];
  for (const name of names.sort()) {
    const platform = desktopDownloadPlatform(name);
    if (!platform) continue;
    const st = await stat(join(dir, name)).catch(() => null);
    if (!st?.isFile()) continue;
    out.push({
      name,
      platform,
      size: st.size,
      url: `/api/v1/compute/desktop/download/${encodeURIComponent(name)}`,
    });
  }
  return out;
}

function bearer(req: FastifyRequest): string | null {
  const h = req.headers.authorization;
  const m = typeof h === 'string' ? /^Bearer\s+(\S+)$/iu.exec(h) : null;
  return m?.[1] ?? null;
}

export const computeModule: ModuleDef = {
  name: 'compute',
  owner: 'backend',
  register(app) {
    const ctx = app.ctx;
    if (!ctx.config.COMPUTE_NODES_ENABLED) return;
    const hub = new ComputeHub(ctx);
    const provisioner = new VultrProvisioner(hub);
    const science = new ScienceManager(hub, provisioner);
    provisioner.onDestroyed = (rowId, why) => science.instanceGone(rowId, why);
    hub.science = science;
    hub.provisioner = provisioner;
    const hosts = new HostManager(ctx);
    hub.hosts = hosts;
    provisioner.start();
    app.addHook('onClose', async () => {
      provisioner.close();
      hub.close();
    });
    const P = '/compute';

    async function ownNode(userId: string, id: string) {
      const [row] = await ctx.db.db
        .select()
        .from(computeNodes)
        .where(and(eq(computeNodes.id, id), isNull(computeNodes.revokedAt)));
      if (!row || row.userId !== userId) throw new ApiError('not_found', '算力节点不存在');
      return row;
    }

    // ---------------------------------------------------------------- 节点

    app.get(`${P}/nodes`, async (req): Promise<ComputeNodesResponse> => {
      const user = await requireUser(req);
      const nodes = (await hub.listRows(user.id)).map((r) => hub.view(r));
      if (hybridEnabled(ctx.config)) {
        const h = await localHealth(ctx.config);
        nodes.unshift(envLocalNode(ctx.config, h, localNodeStats()));
      }
      return { nodes, enabled: true };
    });

    app.post(`${P}/nodes`, async (req, reply): Promise<ComputeNodeCreated> => {
      const user = await requireUser(req);
      const input = parse(ComputeNodeCreateInput, req.body ?? {});
      if (input.projectId) await requireProject(req, input.projectId, 'write');
      const token = newNodeToken();
      const [row] = await ctx.db.db
        .insert(computeNodes)
        .values({
          id: newId('computeNode'),
          userId: user.id,
          projectId: input.projectId ?? null,
          name: input.name,
          tier: input.tier,
          tokenHash: hashToken(token),
        })
        .returning();
      reply.code(201);
      const server = ctx.config.COMPUTE_SERVER_URL.trim() || ctx.config.PUBLIC_URL;
      return { node: hub.view(row!), token, ...installCommands(server, token) };
    });

    app.delete<{ Params: IdParams }>(`${P}/nodes/:id`, async (req) => {
      const user = await requireUser(req);
      if (req.params.id === COMPUTE_ENV_LOCAL_ID)
        throw new ApiError('bad_request', '内置的本机模型来自服务器配置，不能删除');
      const row = await ownNode(user.id, req.params.id);
      await ctx.db.db
        .update(computeNodes)
        .set({ revokedAt: new Date() })
        .where(eq(computeNodes.id, row.id));
      const live = hub.live.get(row.id);
      if (live) {
        live.socket.close(4401, 'revoked');
        hub.disconnected(live, '令牌已吊销', { keepJobs: false });
      }
      return { ok: true };
    });

    // 节点程序本身（公开代码，不含任何密钥），供安装命令一条命令下载
    app.get(`${P}/node.mjs`, async (_req, reply) => {
      const file = NODE_FILE_CANDIDATES.find((f) => existsSync(f));
      if (!file) throw new ApiError('not_found', '服务器上没有节点程序文件');
      reply.header('content-type', 'text/javascript; charset=utf-8');
      return readFile(file, 'utf8');
    });

    // ---------------------------------------------------------------- 决策与策略

    app.get<{ Querystring: { limit?: string } }>(
      `${P}/decisions`,
      async (req): Promise<ComputeDecisionsResponse> => {
        const user = await requireUser(req);
        const n = Number(req.query.limit ?? 50);
        const limit = Number.isFinite(n) ? Math.min(Math.max(Math.trunc(n), 1), 500) : 50;
        return { decisions: hub.decisionsFor(user.id, limit) };
      },
    );

    app.get(`${P}/policy`, async (req): Promise<ComputePolicyResponse> => {
      const user = await requireUser(req);
      return { policy: await hub.policyView(user.id) };
    });

    app.put(`${P}/policy`, async (req): Promise<ComputePolicyResponse> => {
      const user = await requireUser(req);
      const p = parse(ComputePolicy, req.body ?? {});
      await hub.setPolicy(user.id, {
        preferLocal: p.preferLocal,
        allowCloudFallback: p.allowCloudFallback,
        maxCloudSpendPerDay: p.maxCloudSpendPerDay ?? null,
      });
      return { policy: await hub.policyView(user.id) };
    });

    // ---------------------------------------------------------------- 任务

    app.get(`${P}/jobs`, async (req): Promise<ComputeJobsResponse> => {
      const user = await requireUser(req);
      const jobs = [...hub.jobs.values()]
        .filter((j) => j.userId === user.id)
        .reverse()
        .slice(0, 100)
        .map(publicJob);
      return { jobs };
    });

    app.post(`${P}/jobs`, async (req, reply): Promise<ComputeJobResponse> => {
      const user = await requireUser(req);
      const input = parse(ComputeJobCreateInput, req.body ?? {});
      if (
        input.template === SCIENCE_TEMPLATE_SCRIPT ||
        input.template === SCIENCE_TEMPLATE_BENCHMARK
      )
        throw new ApiError(
          'validation_failed',
          '科研计算模板请用 POST /compute/science-jobs 或 /compute/nodes/:id/benchmark',
        );
      // 任务在节点机器上执行命令，只有节点的创建者能发起
      const mine = [...hub.live.values()].filter((n) => n.userId === user.id && n.info);
      let node;
      if (input.nodeId) {
        await ownNode(user.id, input.nodeId);
        node = mine.find((n) => n.id === input.nodeId);
        if (!node) throw new ApiError('conflict', '算力节点不在线');
      } else {
        node = mine.find((n) => n.info!.templates.some((t) => t.name === input.template));
        if (!node) throw new ApiError('conflict', '没有在线节点提供这个任务模板');
      }
      const tpl = node.info!.templates.find((t) => t.name === input.template);
      if (!tpl) throw new ApiError('validation_failed', '节点没有声明这个任务模板，已拒绝');
      const allowed = new Set((tpl.params ?? []).map((p) => p.name));
      const params: Record<string, string> = {};
      for (const [k, v] of Object.entries(input.params)) {
        if (!allowed.has(k))
          throw new ApiError('validation_failed', `参数 ${k} 不在模板白名单里，已拒绝`);
        const s = String(v);
        // eslint-disable-next-line no-control-regex
        if (s.length > 500 || /[\u0000-\u001f]/u.test(s))
          throw new ApiError('validation_failed', `参数 ${k} 的值不合法`);
        params[k] = s;
      }
      for (const p of tpl.params ?? [])
        if (p.required && !(p.name in params))
          throw new ApiError('validation_failed', `缺少参数 ${p.name}`);
      const job: StoredJob = {
        id: newId('computeJob'),
        userId: user.id,
        nodeId: node.id,
        nodeName: node.name,
        template: tpl.name,
        params,
        status: 'queued',
        exitCode: null,
        error: null,
        createdAt: new Date().toISOString(),
        startedAt: null,
        finishedAt: null,
        log: [],
      };
      hub.addJob(job);
      hub.jobLog(job, 'system', `发往节点「${node.name}」`);
      if (!hub.send(node, { type: 'job.start', jobId: job.id, template: tpl.name, params }))
        hub.finishJob(job, 'failed', null, '算力节点连接已关闭');
      reply.code(201);
      return { job: publicJob(job) };
    });

    async function myJob(req: FastifyRequest<{ Params: IdParams }>) {
      const user = await requireUser(req);
      const job = hub.jobs.get(req.params.id);
      if (!job || job.userId !== user.id) throw new ApiError('not_found', '任务不存在');
      return job;
    }

    app.get<{ Params: IdParams }>(`${P}/jobs/:id`, async (req): Promise<ComputeJobDetail> => {
      const job = await myJob(req);
      return {
        job: publicJob(job),
        log: job.log.map((l) => (l.stream === 'system' ? `[研协] ${l.text}` : l.text)).join('\n'),
      };
    });

    app.post<{ Params: IdParams }>(
      `${P}/jobs/:id/cancel`,
      async (req): Promise<ComputeJobResponse> => {
        const job = await myJob(req);
        if (job.status === 'queued' || job.status === 'running') {
          const node = hub.live.get(job.nodeId);
          if (node) hub.send(node, { type: 'job.cancel', jobId: job.id });
          hub.finishJob(job, 'cancelled', null, null);
          hub.jobLog(job, 'system', '已取消');
        }
        return { job: publicJob(job) };
      },
    );

    // ---------------------------------------------------------------- 科研计算任务（§5）

    async function myScience(req: FastifyRequest<{ Params: IdParams }>) {
      const user = await requireUser(req);
      const job = science.jobs.get(req.params.id);
      if (!job || job.userId !== user.id) throw new ApiError('not_found', '科研计算任务不存在');
      return job;
    }

    app.get(`${P}/science-jobs`, async (req): Promise<ScienceJobsResponse> => {
      const user = await requireUser(req);
      return {
        jobs: [...science.jobs.values()]
          .filter((j) => j.userId === user.id)
          .reverse()
          .slice(0, 100)
          .map(publicScience),
      };
    });

    app.post(`${P}/science-jobs`, async (req, reply) => {
      const user = await requireUser(req);
      const body = (req.body ?? {}) as { projectId?: unknown };
      const projectId =
        typeof body.projectId === 'string' && body.projectId ? body.projectId : null;
      if (projectId) await requireProject(req, projectId, 'write');
      const job = await science.create(req.body, {
        userId: user.id,
        actor: { kind: 'user', id: user.id, name: user.name },
        projectId,
      });
      reply.code(201);
      return { job: publicScience(job) };
    });

    app.get<{ Params: IdParams }>(
      `${P}/science-jobs/:id`,
      async (req): Promise<ScienceJobDetail> => {
        const job = await myScience(req);
        return { job: publicScience(job), log: science.logOf(job) };
      },
    );

    app.post<{ Params: IdParams }>(`${P}/science-jobs/:id/cancel`, async (req) => {
      const job = await myScience(req);
      await science.cancel(job);
      return { job: publicScience(job) };
    });

    app.get<{ Params: IdParams & { '*': string } }>(
      `${P}/science-jobs/:id/files/*`,
      async (req, reply) => {
        const job = await myScience(req);
        const data = job.fileData.get(req.params['*']);
        if (!data) throw new ApiError('not_found', '结果文件不存在');
        reply.header('content-type', 'application/octet-stream');
        reply.header(
          'content-disposition',
          `attachment; filename*=UTF-8''${encodeURIComponent(req.params['*'].split('/').pop()!)}`,
        );
        return data;
      },
    );

    // 基准测试：固定的 numpy / scipy 负载，结果存进节点信息，调度器据此估算速度
    app.post<{ Params: IdParams }>(`${P}/nodes/:id/benchmark`, async (req, reply) => {
      const user = await requireUser(req);
      await ownNode(user.id, req.params.id);
      const job = await science.create(
        {
          title: '基准测试',
          script: '# science-benchmark',
          nodeId: req.params.id,
          timeoutSec: 600,
        },
        {
          userId: user.id,
          actor: { kind: 'user', id: user.id, name: user.name },
          projectId: null,
          kind: 'benchmark',
        },
      );
      reply.code(201);
      return { job: publicScience(job) };
    });

    // ---------------------------------------------------------------- 云端按需开机（§6）

    app.get(`${P}/cloud`, async (req): Promise<ComputeCloudStatus> => {
      const user = await requireUser(req);
      if (provisioner.enabled()) await provisioner.refreshManual().catch(() => undefined);
      return provisioner.status(user.id, await hosts.hostIdsByCloud(user.id));
    });

    app.post<{ Params: IdParams }>(`${P}/cloud/instances/:id/destroy`, async (req) => {
      const user = await requireUser(req);
      const row = await provisioner.row(req.params.id);
      if (!row || row.userId !== user.id) throw new ApiError('not_found', '云主机记录不存在');
      await provisioner.destroy(row.id, '成员手动销毁');
      return { ok: true };
    });

    // 云主机 cloud-init 用一次性注册码换节点令牌（不需要登录；码用过即作废）
    app.post(`${P}/enroll`, async (req) => {
      const code = (req.body as { code?: unknown } | null)?.code;
      const got =
        typeof code === 'string' && code.length < 200 ? await provisioner.enroll(code) : null;
      if (!got) throw new ApiError('unauthorized', '注册码无效、已用过或已过期');
      return got;
    });

    // ---------------------------------------------------------------- 云主机与服务器（§8）

    registerHostRoutes(app, P, provisioner, hosts);

    // ---------------------------------------------------------------- 本机网关配对（§5.1）

    app.get<{ Querystring: { nodeId?: string } }>(
      `${P}/gateway/token`,
      async (req): Promise<ComputeGatewayToken> => {
        const user = await requireUser(req);
        const nodeId = req.query.nodeId ?? '';
        if (!nodeId) throw new ApiError('validation_failed', '缺少 nodeId');
        const row = await ownNode(user.id, nodeId);
        if (row.tier !== 'pc')
          throw new ApiError('validation_failed', '只有个人电脑节点有本机网关');
        const exp = Date.now() + GATEWAY_TOKEN_TTL_MS;
        return {
          nodeId: row.id,
          token: signGatewayToken(row.tokenHash, row.id, user.id, exp),
          expiresAt: new Date(exp).toISOString(),
        };
      },
    );

    // ---------------------------------------------------------------- 研协本机助手（docs/desktop-client.md）

    // 我的电脑：本机打开的能力（只读）、正在生效的授权、最近操作记录、可下载的安装包
    app.get(`${P}/desktop`, async (req): Promise<DesktopNodesResponse> => {
      const user = await requireUser(req);
      const rows = (await hub.listRows(user.id)).filter(
        (r) => r.userId === user.id && r.tier === 'pc',
      );
      return {
        nodes: rows.map((r) => hub.desktop.view(r)),
        downloads: await desktopDownloads(ctx.config.STORAGE_DIR),
      };
    });

    // 生成一次性配对码（10 分钟），在电脑上的本机助手里输入即绑定到本人账号
    app.post(`${P}/desktop/pair-codes`, async (req, reply): Promise<DesktopPairCode> => {
      const user = await requireUser(req);
      reply.code(201);
      return hub.desktop.createPairCode(user.id);
    });

    // 本机助手用配对码换节点令牌（不需要登录；码用过即作废，错误太多时全站暂停）
    app.post(`${P}/desktop/pair`, async (req, reply): Promise<DesktopPairResult> => {
      const input = parse(DesktopPairInput, req.body ?? {});
      const userId = hub.desktop.consumePairCode(input.code);
      if (!userId) throw new ApiError('unauthorized', '配对码无效、已用过或已过期');
      const token = newNodeToken();
      const name = input.name?.trim() || '我的电脑';
      const [row] = await ctx.db.db
        .insert(computeNodes)
        .values({
          id: newId('computeNode'),
          userId,
          projectId: null,
          name,
          tier: 'pc',
          tokenHash: hashToken(token),
        })
        .returning();
      reply.code(201);
      return { nodeId: row!.id, name: row!.name, token, userId };
    });

    // 网页上「立即收回」：收回某个会话（不传 sessionId = 全部）的电脑控制授权
    app.post<{ Params: IdParams }>(`${P}/desktop/:id/revoke`, async (req) => {
      const user = await requireUser(req);
      const row = await ownNode(user.id, req.params.id);
      const live = hub.live.get(row.id);
      if (!live) throw new ApiError('conflict', '这台电脑不在线');
      const sessionId = (req.body as { sessionId?: unknown } | null)?.sessionId;
      hub.desktop.revoke(live, typeof sessionId === 'string' && sessionId ? sessionId : undefined);
      return { ok: true };
    });

    app.get<{ Params: { name: string } }>(`${P}/desktop/download/:name`, async (req, reply) => {
      await requireUser(req);
      const file = (await desktopDownloads(ctx.config.STORAGE_DIR)).find(
        (d) => d.name === req.params.name,
      );
      if (!file) throw new ApiError('not_found', '服务器上没有这个安装包');
      reply.header('content-type', 'application/octet-stream');
      reply.header(
        'content-disposition',
        `attachment; filename*=UTF-8''${encodeURIComponent(file.name)}`,
      );
      return createReadStream(join(ctx.config.STORAGE_DIR, 'desktop', file.name));
    });

    // ---------------------------------------------------------------- 节点 WebSocket

    app.get(
      `${P}/ws`,
      {
        websocket: true,
        // 握手阶段鉴权：无效 / 已吊销的令牌直接 401，不升级连接
        preValidation: async (req, reply) => {
          const token = bearer(req);
          const row = token ? await hub.authenticate(token) : null;
          if (!row) {
            await reply
              .code(401)
              .send({ error: { code: 'unauthorized', message: '节点令牌无效或已吊销' } });
            return;
          }
          (req as FastifyRequest & { computeNode?: typeof row }).computeNode = row;
        },
      },
      (socket, req) => {
        const row = (req as FastifyRequest & { computeNode?: typeof computeNodes.$inferSelect })
          .computeNode;
        if (!row) {
          socket.close(4401, 'unauthorized');
          return;
        }
        handleNodeSocket(hub, socket, row);
      },
    );
  },
};
