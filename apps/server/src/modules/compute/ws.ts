import { eq } from 'drizzle-orm';
import type { WebSocket } from 'ws';
import { ComputeNodeMsg, type ComputeHelloMsg } from '@srh/shared';
import { computeNodes, type ComputeNodeInfo } from '../../db/schema';
import { HEARTBEAT_MS, type ComputeHub, type LiveNode } from './service';

/**
 * 节点连接（协议 v1，docs/compute.md §2）。令牌已在握手阶段验过。
 * 连上后 10 秒内必须发 hello，之后每 5 秒 heartbeat；同一节点再次连接会顶掉旧连接。
 */
const HELLO_TIMEOUT_MS = 10_000;
/** last_seen_at 最多每分钟写一次库 */
const PERSIST_MS = 60_000;

type NodeRow = typeof computeNodes.$inferSelect;

export function helloInfo(m: ComputeHelloMsg): ComputeNodeInfo {
  return {
    agentVersion: m.agentVersion,
    os: m.os,
    hardware: {
      cpu: m.hardware.cpu,
      cores: m.hardware.cores,
      memoryGb: m.hardware.memoryGb,
      gpus: m.hardware.gpus.map((g) => ({
        vendor: g.vendor,
        name: g.name,
        memoryGb: g.memoryGb ?? null,
      })),
      npu: m.hardware.npu ?? null,
    },
    devices: m.devices,
    services: m.services.map((s) => ({
      kind: s.kind,
      model: s.model ?? null,
      device: s.device ?? null,
    })),
    executors: m.executors,
    labels: m.labels,
    templates: m.templates.map((t) => ({
      name: t.name,
      ...(t.description ? { description: t.description } : {}),
      params: t.params.map((p) => (typeof p === 'string' ? { name: p } : p)),
    })),
    python: m.python
      ? {
          version: m.python.version,
          numpy: m.python.numpy ?? null,
          scipy: m.python.scipy ?? null,
          blas: m.python.blas ?? null,
          mkl: m.python.mkl,
        }
      : null,
    science: m.science
      ? {
          allowScripts: m.science.allowScripts,
          maxCores: m.science.maxCores ?? null,
          pricePerHourUsd: m.science.pricePerHourUsd ?? null,
          cloudInstanceId: m.science.cloudInstanceId ?? null,
        }
      : null,
    desktop: m.desktop
      ? { platform: m.desktop.platform, capabilities: { ...m.desktop.capabilities } }
      : null,
  };
}

export function handleNodeSocket(hub: ComputeHub, socket: WebSocket, row: NodeRow) {
  const now = Date.now();
  const node: LiveNode = {
    id: row.id,
    userId: row.userId,
    projectId: row.projectId,
    name: row.name,
    tier: row.tier,
    socket,
    info: null,
    connectedAt: now,
    lastSeenAt: now,
    lastPersistAt: 0,
    load: null,
    nodeQueue: 0,
    nodeRunning: 0,
    inflight: new Map(),
    coolUntil: 0,
    client: null,
    onBattery: null,
  };
  const old = hub.live.get(row.id);
  if (old) {
    old.socket.close(4409, 'replaced by a newer connection');
    hub.disconnected(old, '被新的连接顶替');
  }
  hub.live.set(row.id, node);

  const helloTimer = setTimeout(() => {
    if (!node.info) socket.close(4400, 'hello expected');
  }, HELLO_TIMEOUT_MS);
  helloTimer.unref();

  const persist = (force = false) => {
    if (!force && Date.now() - node.lastPersistAt < PERSIST_MS) return;
    node.lastPersistAt = Date.now();
    void hub.ctx.db.db
      .update(computeNodes)
      .set({
        lastSeenAt: new Date(node.lastSeenAt),
        ...(force && node.info ? { info: node.info } : {}),
      })
      .where(eq(computeNodes.id, node.id))
      .catch((err: unknown) => console.error('[compute] 写节点状态失败', (err as Error).message));
  };

  socket.on('message', (raw) => {
    if (hub.live.get(node.id) !== node) return;
    node.lastSeenAt = Date.now();
    let msg: ComputeNodeMsg;
    try {
      const parsed = ComputeNodeMsg.safeParse(JSON.parse(String(raw)));
      if (!parsed.success) return;
      msg = parsed.data;
    } catch {
      return;
    }
    switch (msg.type) {
      case 'hello': {
        // 基准测试结果跨重连保留（hello 里没有）
        node.info = { ...helloInfo(msg), benchmark: row.info?.benchmark ?? null };
        clearTimeout(helloTimer);
        hub.desktop.onHello(node);
        hub.send(node, {
          type: 'welcome',
          nodeId: node.id,
          name: node.name,
          heartbeatMs: HEARTBEAT_MS,
        });
        persist(true);
        hub.reattachJobs(node, msg.runningJobs);
        for (const fn of hub.readyListeners) fn(node);
        return;
      }
      case 'heartbeat': {
        node.load = {
          cpu: msg.load.cpu ?? null,
          memory: msg.load.memory ?? null,
          gpu: msg.load.gpu.map((g) => ({ util: g.util ?? null, memUsedGb: g.memUsed ?? null })),
          npu: msg.load.npu ?? null,
        };
        node.nodeQueue = msg.queue;
        node.nodeRunning = msg.running;
        node.onBattery = msg.onBattery ?? null;
        hub.send(node, { type: 'heartbeat.ack' });
        persist();
        return;
      }
      case 'infer.chunk':
        node.inflight.get(msg.id)?.chunk(msg.data);
        return;
      case 'infer.done':
        node.inflight.get(msg.id)?.done(msg.response);
        return;
      case 'infer.error':
        node.inflight.get(msg.id)?.error(msg.message, msg.status);
        return;
      case 'job.log': {
        const job = hub.jobs.get(msg.jobId);
        if (job?.nodeId === node.id) hub.jobLog(job, msg.stream, msg.text);
        return;
      }
      case 'job.result': {
        const job = hub.jobs.get(msg.jobId);
        if (job?.nodeId !== node.id) return;
        const { type: _t, jobId: _j, ...result } = msg;
        job.result = result;
        if (msg.benchmark && node.info) {
          node.info.benchmark = {
            at: new Date().toISOString(),
            score: msg.benchmark.score,
            singleScore: msg.benchmark.singleScore,
            seconds: msg.benchmark.seconds,
            threads: msg.benchmark.threads,
            numpy: msg.benchmark.numpy ?? null,
            blas: msg.benchmark.blas ?? null,
          };
          persist(true);
        }
        return;
      }
      case 'job.status': {
        const job = hub.jobs.get(msg.jobId);
        if (job?.nodeId !== node.id) return;
        if (msg.status === 'running') {
          if (job.status === 'queued') {
            job.status = 'running';
            job.startedAt = new Date().toISOString();
          }
        } else hub.finishJob(job, msg.status, msg.exitCode ?? null, msg.error ?? null);
        return;
      }
      case 'cu.result':
        hub.desktop.onResult(node, msg);
        return;
      case 'desk.state':
        hub.desktop.onState(node, msg);
        return;
      case 'desk.audit':
        hub.desktop.onAudit(node, msg);
        return;
    }
  });

  socket.on('close', () => {
    clearTimeout(helloTimer);
    hub.disconnected(node, '连接关闭');
  });
  socket.on('error', () => undefined);
}
