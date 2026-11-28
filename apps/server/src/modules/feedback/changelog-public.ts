import { EventEmitter } from 'node:events';
import type { FastifyInstance } from 'fastify';
import type { ChangelogEntry } from '@srh/shared';
import type { AppContext } from '../../context';
import { listChangelog } from './service';

/**
 * 更新日志的公开只读出口，给使用说明站（https://co.thinkloft.io/docs）用：
 *
 *   GET /public/changelog          已发布的条目（不含作者、关联工单和 PR 链接；草稿永远不出现）
 *   GET /public/changelog/stream   Server-Sent Events：管理员发布 / 修改 / 撤下条目时推一条 `changed`，
 *                                  页面收到后重新拉列表，所以说明站上的更新日志是实时的
 *
 * 免登录：更新日志本来就是对外公开的内容；只读、无参数、结果按 15 秒缓存，不放大任何权限。
 * 流连接数有上限（单进程内存计数），超过时回 503，页面会退回到定时刷新。
 */

/** 对外暴露的字段：只有公开内容 */
export interface PublicChangelogEntry {
  id: string;
  version: string;
  title: string;
  body: string;
  tags: ChangelogEntry['tags'];
  publishedAt: string;
  updatedAt: string;
}

export function toPublicEntry(e: ChangelogEntry): PublicChangelogEntry | null {
  if (!e.publishedAt) return null;
  return {
    id: e.id,
    version: e.version,
    title: e.title,
    body: e.body,
    tags: e.tags,
    publishedAt: e.publishedAt,
    updatedAt: e.updatedAt,
  };
}

const bus = new EventEmitter();
bus.setMaxListeners(0);

/** 写接口成功后调用：通知所有打开说明站的人重新拉取 */
export function notifyChangelogChanged(kind: 'created' | 'updated' | 'deleted', id: string): void {
  bus.emit('changed', { kind, id, at: new Date().toISOString() });
}

export const MAX_STREAMS = 500;
const HEARTBEAT_MS = 25_000;
let open = 0;

/** 测试用：当前打开的流数量 */
export function openStreams(): number {
  return open;
}

export function registerPublicChangelog(app: FastifyInstance, ctx: AppContext): void {
  // 停机时主动结束所有流，否则长连接会让优雅退出一直等下去（部署重启卡住）
  const streams = new Set<{ end: () => void }>();
  app.addHook('onClose', async () => {
    for (const s of streams) s.end();
    streams.clear();
  });

  app.get('/public/changelog', async (_req, reply) => {
    const rows = await listChangelog(ctx, false);
    reply.header('Cache-Control', 'public, max-age=15');
    return rows.map(toPublicEntry).filter((x): x is PublicChangelogEntry => !!x);
  });

  app.get('/public/changelog/stream', async (req, reply) => {
    if (open >= MAX_STREAMS) {
      reply.code(503).header('Retry-After', '60');
      return { error: { code: 'busy', message: '实时连接已满，请稍后再试' } };
    }
    reply.hijack();
    const res = reply.raw;
    res.writeHead(200, {
      'Content-Type': 'text/event-stream; charset=utf-8',
      'Cache-Control': 'no-cache, no-transform',
      Connection: 'keep-alive',
      // 让反向代理（nginx 等）别缓冲这条流
      'X-Accel-Buffering': 'no',
    });
    open += 1;
    const send = (event: string, data: unknown) => {
      res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
    };
    // 断线后浏览器 5 秒后重连
    res.write('retry: 5000\n\n');
    send('ready', { at: new Date().toISOString() });
    const onChange = (payload: unknown) => send('changed', payload);
    bus.on('changed', onChange);
    const beat = setInterval(() => res.write(`: ping ${Date.now()}\n\n`), HEARTBEAT_MS);
    beat.unref?.();
    let closed = false;
    const handle = { end: () => res.end() };
    streams.add(handle);
    const close = () => {
      if (closed) return;
      closed = true;
      open -= 1;
      clearInterval(beat);
      bus.off('changed', onChange);
      streams.delete(handle);
    };
    req.raw.on('close', close);
    res.on('close', close);
    res.on('error', close);
  });
}
