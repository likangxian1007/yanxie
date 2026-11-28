import multipart from '@fastify/multipart';
import type { FastifyInstance, FastifyRequest } from 'fastify';
import { z } from 'zod';
import {
  ApiError,
  ComputeHostCreateInput,
  ComputeHostUpdateInput,
  ComputeRentInput,
  type ComputeCatalog,
  type ComputeCloudInstance,
  type ComputeHostCheck,
  type ComputeHostsResponse,
  type ComputeFilesResponse,
  type ComputeHostStats,
  type ComputePlanOffer,
  type ComputeSshKey,
} from '@srh/shared';
import { parse } from '../../lib/http';
import { isAllowedOrigin } from '../../realtime/access';
import { requireInteractiveUser, requireUser } from '../auth/guard';
import { SshError, UPLOAD_MAX_BYTES, type HostManager } from './hosts';
import {
  RentError,
  hourlyOf,
  isIntelPlan,
  view as cloudView,
  type VultrProvisioner,
} from './provisioner';

/**
 * 云主机与服务器的路由（docs/compute.md §8）：可租规格、租用、租用历史、我的服务器、
 * 运行状态、SFTP 文件、浏览器终端（WebSocket）、研协 SSH 密钥。全部要求网页登录会话。
 */
type IdParams = { id: string };

const TERMINAL_IDLE_MS = 30 * 60_000;
const TERMINALS_PER_USER = 4;

function family(id: string): ComputePlanOffer['family'] {
  return id.startsWith('vhf-') ? 'vhf' : id.startsWith('vhp-') ? 'vhp' : 'vc2';
}

/** SSH 错误给成员看（409），其他错误照常抛 */
function sshErr(err: unknown): never {
  if (err instanceof SshError) throw new ApiError('conflict', err.message);
  throw err;
}

const ActionInput = z.object({ action: z.enum(['reboot', 'halt', 'start']) });
const PathInput = z.object({ path: z.string().min(1).max(4096) });

export function registerHostRoutes(
  app: FastifyInstance,
  P: string,
  provisioner: VultrProvisioner,
  hosts: HostManager,
) {
  provisioner.onManualReady = (rowId) => hosts.cloudReady(rowId);

  async function ownCloud(userId: string, id: string) {
    const row = await provisioner.row(id);
    if (!row || row.userId !== userId) throw new ApiError('not_found', '云主机记录不存在');
    return row;
  }

  // ---------------------------------------------------------------- 可租规格

  app.get(`${P}/catalog`, async (req): Promise<ComputeCatalog> => {
    const user = await requireUser(req);
    const disabled = provisioner.disabledReason();
    let plans: ComputePlanOffer[] = [];
    let regions: ComputeCatalog['regions'] = [];
    let error: string | null = null;
    if (provisioner.hub.ctx.config.VULTR_API_KEY) {
      try {
        const [ps, rs] = await Promise.all([provisioner.plans(), provisioner.regions()]);
        plans = ps
          // 只有 IPv6 的套餐（*-v6）很多校园网连不上，不列
          .filter(
            (p) => isIntelPlan(p.id) && !p.id.endsWith('-v6') && (p.locations?.length ?? 1) > 0,
          )
          .map((p) => ({
            id: p.id,
            provider: 'vultr' as const,
            family: family(p.id),
            vcpus: p.vcpu_count,
            ramMb: p.ram,
            diskGb: p.disk ?? 0,
            bandwidthGb: p.bandwidth ?? 0,
            monthlyUsd: p.monthly_cost,
            hourlyUsd: hourlyOf(p),
            locations: p.locations ?? [],
          }))
          .sort((a, b) => a.hourlyUsd - b.hourlyUsd || a.vcpus - b.vcpus);
        const used = new Set(plans.flatMap((p) => p.locations));
        regions = rs
          .filter((r) => used.has(r.id))
          .map((r) => ({ id: r.id, city: r.city, country: r.country, continent: r.continent }));
      } catch (err) {
        error = `读取 Vultr 套餐失败：${(err as Error).message.slice(0, 200)}`;
      }
    }
    const active = (await provisioner.activeRows()).length;
    const blocked = await provisioner.rentBlockedReason();
    void user;
    return {
      providers: [
        {
          id: 'vultr',
          status: disabled ? 'disabled' : 'available',
          reason: disabled,
        },
        { id: 'paratera', status: 'pending', reason: '还没有接入密钥' },
        { id: 'school', status: 'ssh', reason: '在「我的服务器」里用 SSH 添加登录节点' },
      ],
      plans,
      regions,
      error,
      budgetPerDayUsd: provisioner.config.COMPUTE_CLOUD_BUDGET_USD_PER_DAY,
      spentTodayUsd: await provisioner.spentToday(),
      maxInstances: provisioner.config.COMPUTE_CLOUD_MAX_INSTANCES,
      activeInstances: active,
      canRent: !blocked && !error,
      rentBlockedReason: blocked ?? error,
    };
  });

  app.post(`${P}/cloud/rent`, async (req, reply) => {
    const user = await requireUser(req);
    const input = parse(ComputeRentInput, req.body);
    const key = await hosts.sshKey(user.id);
    let row;
    try {
      row = await provisioner.rent(user.id, input, key.publicKey);
    } catch (err) {
      if (err instanceof RentError) throw new ApiError('conflict', err.message);
      throw new ApiError('conflict', `开机失败：${(err as Error).message.slice(0, 300)}`);
    }
    const host = await hosts.createForCloud(user.id, row);
    reply.code(201);
    return { instance: cloudView(row, host.id), hostId: host.id };
  });

  app.get(`${P}/cloud/history`, async (req): Promise<{ instances: ComputeCloudInstance[] }> => {
    const user = await requireUser(req);
    const ids = await hosts.hostIdsByCloud(user.id);
    const rows = await provisioner.history(user.id);
    return { instances: rows.map((r) => cloudView(r, ids.get(r.id) ?? null)) };
  });

  app.post<{ Params: IdParams }>(`${P}/cloud/instances/:id/action`, async (req) => {
    const user = await requireUser(req);
    const { action } = parse(ActionInput, req.body);
    const row = await ownCloud(user.id, req.params.id);
    if (!row.manual) throw new ApiError('conflict', '自动开机的实例由调度器管理，只能销毁');
    try {
      await provisioner.action(row.id, action);
    } catch (err) {
      if (err instanceof RentError) throw new ApiError('conflict', err.message);
      throw new ApiError('conflict', (err as Error).message.slice(0, 300));
    }
    return { ok: true };
  });

  // ---------------------------------------------------------------- 研协 SSH 密钥

  app.get(`${P}/ssh-key`, async (req): Promise<ComputeSshKey> => {
    const user = await requireUser(req);
    return hosts.sshKey(user.id);
  });

  app.post(`${P}/ssh-key/rotate`, async (req): Promise<ComputeSshKey> => {
    const user = await requireUser(req);
    return hosts.rotateKey(user.id);
  });

  // ---------------------------------------------------------------- 主机

  app.get(`${P}/hosts`, async (req): Promise<ComputeHostsResponse> => {
    const user = await requireUser(req);
    if (provisioner.enabled()) await provisioner.refreshManual().catch(() => undefined);
    return { hosts: await hosts.list(user.id) };
  });

  app.post(`${P}/hosts`, async (req, reply) => {
    const user = await requireUser(req);
    const input = parse(ComputeHostCreateInput, req.body);
    const row = await hosts.create(user.id, input);
    reply.code(201);
    return { host: await hosts.view(row) };
  });

  app.patch<{ Params: IdParams }>(`${P}/hosts/:id`, async (req) => {
    const user = await requireUser(req);
    const input = parse(ComputeHostUpdateInput, req.body);
    const row = await hosts.update(user.id, req.params.id, input);
    if (row.kind === 'vultr' && row.cloudInstanceId) {
      if (input.autoDestroyHours !== undefined)
        await provisioner.setAutoDestroy(row.cloudInstanceId, Number(input.autoDestroyHours));
      if (input.name !== undefined) await provisioner.setLabel(row.cloudInstanceId, input.name);
    }
    return { host: await hosts.view(row) };
  });

  app.delete<{ Params: IdParams }>(`${P}/hosts/:id`, async (req) => {
    const user = await requireUser(req);
    await hosts.remove(user.id, req.params.id);
    return { ok: true };
  });

  app.post<{ Params: IdParams }>(`${P}/hosts/:id/check`, async (req): Promise<ComputeHostCheck> => {
    const user = await requireUser(req);
    return hosts.check(user.id, req.params.id);
  });

  app.get<{ Params: IdParams }>(`${P}/hosts/:id/stats`, async (req): Promise<ComputeHostStats> => {
    const user = await requireUser(req);
    return hosts.stats(user.id, req.params.id).catch(sshErr);
  });

  // ---------------------------------------------------------------- 文件（SFTP）

  app.get<{ Params: IdParams; Querystring: { path?: string } }>(
    `${P}/hosts/:id/files`,
    async (req): Promise<ComputeFilesResponse> => {
      const user = await requireUser(req);
      return hosts.listFiles(user.id, req.params.id, req.query.path).catch(sshErr);
    },
  );

  app.get<{ Params: IdParams; Querystring: { path?: string } }>(
    `${P}/hosts/:id/files/download`,
    async (req, reply) => {
      const user = await requireUser(req);
      const path = req.query.path ?? '';
      if (!path) throw new ApiError('validation_failed', '缺少 path');
      const got = await hosts.download(user.id, req.params.id, path).catch(sshErr);
      reply
        .header('content-type', 'application/octet-stream')
        .header('content-length', String(got.size))
        .header(
          'content-disposition',
          `attachment; filename*=UTF-8''${encodeURIComponent(got.name)}`,
        )
        .header('cache-control', 'no-store');
      return reply.send(got.stream);
    },
  );

  app.post<{ Params: IdParams }>(`${P}/hosts/:id/files/mkdir`, async (req) => {
    const user = await requireUser(req);
    const { path } = parse(PathInput, req.body);
    return { path: await hosts.mkdir(user.id, req.params.id, path).catch(sshErr) };
  });

  app.post<{ Params: IdParams }>(`${P}/hosts/:id/files/delete`, async (req) => {
    const user = await requireUser(req);
    const { path } = parse(PathInput, req.body);
    await hosts.remove1(user.id, req.params.id, path).catch(sshErr);
    return { ok: true };
  });

  // multipart 只在这个封装上下文里生效
  void app.register(async (api) => {
    await api.register(multipart, {
      limits: { fileSize: UPLOAD_MAX_BYTES, files: 1, fields: 2, fieldSize: 4096 },
    });
    api.post<{ Params: IdParams; Querystring: { path?: string } }>(
      `${P}/hosts/:id/files/upload`,
      async (req, reply) => {
        const user = await requireUser(req);
        if (!req.isMultipart())
          throw new ApiError('bad_request', '请用 multipart/form-data 上传文件');
        const part = await req.file();
        if (!part) throw new ApiError('bad_request', '缺少 file 字段');
        let path: string;
        try {
          path = await hosts.upload(
            user.id,
            req.params.id,
            req.query.path ?? '',
            part.filename,
            part.file,
          );
        } catch (err) {
          part.file.resume();
          if ((err as { code?: string }).code === 'FST_REQ_FILE_TOO_LARGE')
            throw new ApiError('payload_too_large', '单个文件不能超过 200 MB');
          sshErr(err);
        }
        if (part.file.truncated) throw new ApiError('payload_too_large', '单个文件不能超过 200 MB');
        reply.code(201);
        return { path };
      },
    );
  });

  // ---------------------------------------------------------------- 终端（WebSocket）

  const terminals = new Map<string, number>();

  app.get<{ Params: IdParams; Querystring: { cols?: string; rows?: string } }>(
    `${P}/hosts/:id/terminal`,
    {
      websocket: true,
      preValidation: async (req, reply) => {
        try {
          // WebSocket 握手是 GET，requireUser 不查来源；这里显式拒绝跨站页面发起的终端连接
          if (!isAllowedOrigin(req, provisioner.hub.ctx.config.PUBLIC_URL))
            throw new ApiError('forbidden', '请求来源不被允许');
          // 终端只给网页登录会话，不接受 API 令牌
          const user = await requireInteractiveUser(req);
          const row = await hosts.own(user.id, (req.params as IdParams).id);
          (req as FastifyRequest & { terminalHost?: typeof row }).terminalHost = row;
        } catch (err) {
          const e = err as ApiError;
          await reply
            .code(e.status ?? 401)
            .send({ error: { code: e.code ?? 'unauthorized', message: e.message } });
        }
      },
    },
    (socket, req) => {
      const row = (
        req as FastifyRequest & { terminalHost?: Awaited<ReturnType<HostManager['own']>> }
      ).terminalHost;
      if (!row) {
        socket.close(4401, 'unauthorized');
        return;
      }
      const send = (m: object) => {
        if (socket.readyState === socket.OPEN) socket.send(JSON.stringify(m));
      };
      const n = terminals.get(row.userId) ?? 0;
      if (n >= TERMINALS_PER_USER) {
        send({ type: 'error', message: `同时最多打开 ${TERMINALS_PER_USER} 个终端` });
        socket.close(4429, 'too many');
        return;
      }
      terminals.set(row.userId, n + 1);
      const q = req.query as { cols?: string; rows?: string };
      const size = {
        cols: Math.min(400, Math.max(20, Number(q.cols) || 100)),
        rows: Math.min(200, Math.max(5, Number(q.rows) || 30)),
      };
      let closed = false;
      let idle: NodeJS.Timeout | null = null;
      let session: Awaited<ReturnType<HostManager['shell']>> | null = null;
      const finish = (why?: string) => {
        if (closed) return;
        closed = true;
        terminals.set(row.userId, Math.max(0, (terminals.get(row.userId) ?? 1) - 1));
        if (idle) clearTimeout(idle);
        if (why) send({ type: 'closed', message: why });
        session?.conn.client.end();
        if (socket.readyState === socket.OPEN) socket.close(1000, 'bye');
      };
      const touch = () => {
        if (idle) clearTimeout(idle);
        idle = setTimeout(() => finish('30 分钟没有操作，终端已断开'), TERMINAL_IDLE_MS);
        idle.unref();
      };
      touch();
      // 连接建立前就到的输入先排队
      const pending: string[] = [];
      socket.on('message', (raw: Buffer, isBinary: boolean) => {
        touch();
        if (isBinary) {
          const s = raw.toString('utf8');
          if (session) session.stream.write(s);
          else pending.push(s);
          return;
        }
        let msg: { type?: string; data?: string; cols?: number; rows?: number };
        try {
          msg = JSON.parse(raw.toString('utf8')) as typeof msg;
        } catch {
          return;
        }
        if (msg.type === 'input' && typeof msg.data === 'string') {
          if (session) session.stream.write(msg.data);
          else pending.push(msg.data);
        } else if (msg.type === 'resize' && session) {
          const cols = Math.min(400, Math.max(20, Number(msg.cols) || size.cols));
          const rows = Math.min(200, Math.max(5, Number(msg.rows) || size.rows));
          session.stream.setWindow(rows, cols, 0, 0);
        }
      });
      socket.on('close', () => finish());
      socket.on('error', () => finish());
      send({ type: 'status', state: 'connecting' });
      hosts
        .shell(row, size)
        .then((s) => {
          if (closed) {
            s.conn.client.end();
            return;
          }
          session = s;
          send({ type: 'status', state: 'ready', fingerprint: s.conn.fingerprint });
          for (const p of pending.splice(0)) s.stream.write(p);
          s.stream.on('data', (d: Buffer) => {
            if (socket.readyState === socket.OPEN) socket.send(d, { binary: true });
          });
          s.stream.stderr.on('data', (d: Buffer) => {
            if (socket.readyState === socket.OPEN) socket.send(d, { binary: true });
          });
          s.stream.on('close', () => finish('会话已结束'));
          s.conn.client.on('error', (err) => finish(`连接断开：${err.message}`));
        })
        .catch((err: unknown) => {
          send({
            type: 'error',
            message: err instanceof SshError ? err.message : (err as Error).message,
          });
          finish();
        });
    },
  );
}
