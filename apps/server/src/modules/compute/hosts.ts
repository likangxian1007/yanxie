import { createCipheriv, createDecipheriv, createHash, hkdfSync, randomBytes } from 'node:crypto';
import { lookup } from 'node:dns/promises';
import { isIP } from 'node:net';
import { posix } from 'node:path';
import type { Readable } from 'node:stream';
import { and, desc, eq, inArray } from 'drizzle-orm';
import ssh2 from 'ssh2';
import type { z } from 'zod';
import type { ClientChannel, ConnectConfig, FileEntryWithStats, SFTPWrapper } from 'ssh2';
import {
  ApiError,
  newId,
  type ComputeHostCreateInput,
  type ComputeFileEntry,
  type ComputeHost,
  type ComputeHostInfo,
  type ComputeHostStats,
  type ComputeHostUpdateInput,
  type ComputeSshKey,
} from '@srh/shared';
import { computeCloudInstances, computeHosts, computeUserKeys } from '../../db/schema';
import type { AppContext } from '../../context';
import { view as cloudView } from './provisioner';

/**
 * 云主机与服务器（docs/compute.md §8）：成员添加的 SSH 服务器（学校算力 / Slurm 登录节点、
 * 自有服务器）和「可租规格」租来的 Vultr 实例，统一用 SSH 管理：测试连接、读运行状态、
 * SFTP 浏览 / 上传 / 下载、浏览器终端。
 *
 * - 密码 / 私钥用 AES-256-GCM 加密（密钥由 SESSION_SECRET 派生）后只存服务端，接口永远不返回。
 * - 每个成员一把研协密钥（ed25519），租用时写进实例；也可以把公钥加到学校服务器上免密登录。
 * - 第一次连上时记下主机指纹，之后指纹不一致就拒绝连接（防中间人），可在设置里重置。
 * - 默认拒绝内网 / 本机地址（COMPUTE_SSH_ALLOW_PRIVATE 可放开）。
 */

type HostRow = typeof computeHosts.$inferSelect;
type ComputeHostCreateParsed = z.output<typeof ComputeHostCreateInput>;
type CloudRow = typeof computeCloudInstances.$inferSelect;

const { Client, utils } = ssh2;

const CONNECT_TIMEOUT_MS = 12_000;
const EXEC_TIMEOUT_MS = 20_000;
export const UPLOAD_MAX_BYTES = 200 * 1024 * 1024;
const LIST_MAX = 2000;

// ------------------------------------------------------------------ 加密

function keyFrom(secret: string): Buffer {
  return Buffer.from(hkdfSync('sha256', secret, 'srh-compute', 'compute-host-secret-v1', 32));
}

export function encryptSecret(secret: string, plain: string): string {
  const iv = randomBytes(12);
  const c = createCipheriv('aes-256-gcm', keyFrom(secret), iv);
  const enc = Buffer.concat([c.update(plain, 'utf8'), c.final()]);
  return `v1.${iv.toString('base64url')}.${c.getAuthTag().toString('base64url')}.${enc.toString('base64url')}`;
}

export function decryptSecret(secret: string, blob: string): string {
  const [v, iv, tag, enc] = blob.split('.');
  if (v !== 'v1' || !iv || !tag || !enc) throw new Error('密文格式不对');
  const d = createDecipheriv('aes-256-gcm', keyFrom(secret), Buffer.from(iv, 'base64url'));
  d.setAuthTag(Buffer.from(tag, 'base64url'));
  return Buffer.concat([d.update(Buffer.from(enc, 'base64url')), d.final()]).toString('utf8');
}

export function sshFingerprint(publicKey: string): string {
  const b64 = publicKey.trim().split(/\s+/u)[1] ?? '';
  const h = createHash('sha256').update(Buffer.from(b64, 'base64')).digest('base64');
  return `SHA256:${h.replace(/=+$/u, '')}`;
}

// ------------------------------------------------------------------ 地址检查

/** 内网、本机、链路本地、组播等地址（默认不让 SSH 连） */
export function isPrivateAddress(ip: string): boolean {
  if (isIP(ip) === 4) {
    const [a = 0, b = 0] = ip.split('.').map(Number);
    return (
      a === 0 ||
      a === 10 ||
      a === 127 ||
      (a === 100 && b >= 64 && b <= 127) ||
      (a === 169 && b === 254) ||
      (a === 172 && b >= 16 && b <= 31) ||
      (a === 192 && b === 168) ||
      a >= 224
    );
  }
  const s = ip.toLowerCase();
  if (s === '::' || s === '::1') return true;
  if (s.startsWith('::ffff:')) return isPrivateAddress(s.slice(7));
  return /^(fc|fd|fe8|fe9|fea|feb|ff)/u.test(s);
}

// ------------------------------------------------------------------ SSH 基础

export class SshError extends Error {}

function friendly(err: unknown): string {
  const e = err as { level?: string; code?: string; message?: string };
  const m = e.message ?? String(err);
  if (e.level === 'client-authentication' || /authentication methods failed/iu.test(m))
    return '认证失败：用户名、密码或密钥不对（如果用研协密钥，先把公钥加到服务器的 ~/.ssh/authorized_keys）';
  if (e.code === 'ECONNREFUSED') return '连接被拒绝：端口没开 SSH，或防火墙拦了';
  if (e.code === 'ENOTFOUND' || e.code === 'EAI_AGAIN') return '找不到这个主机名';
  if (e.code === 'EHOSTUNREACH' || e.code === 'ENETUNREACH') return '网络不通：主机不可达';
  if (/timed out/iu.test(m) || e.code === 'ETIMEDOUT')
    return '连接超时：地址不对、没开机，或需要先连校园网 / VPN';
  if (/host key/iu.test(m)) return m;
  return m.slice(0, 300);
}

interface Conn {
  client: InstanceType<typeof Client>;
  fingerprint: string;
}

export class HostManager {
  /** 测试里放开内网地址（假 SSH 服务器在 127.0.0.1） */
  allowPrivate: boolean;

  constructor(readonly ctx: AppContext) {
    this.allowPrivate = ctx.config.COMPUTE_SSH_ALLOW_PRIVATE;
  }

  get db() {
    return this.ctx.db.db;
  }

  private get secret() {
    return this.ctx.config.SESSION_SECRET;
  }

  // ---------------------------------------------------------------- 研协密钥

  private async keyRow(userId: string) {
    const [row] = await this.db
      .select()
      .from(computeUserKeys)
      .where(eq(computeUserKeys.userId, userId));
    if (row) return row;
    const pair = utils.generateKeyPairSync('ed25519', { comment: `srh-${userId.slice(-8)}` });
    const [made] = await this.db
      .insert(computeUserKeys)
      .values({
        userId,
        publicKey: pair.public.trim(),
        privateEnc: encryptSecret(this.secret, pair.private),
      })
      .onConflictDoNothing()
      .returning();
    if (made) return made;
    const [again] = await this.db
      .select()
      .from(computeUserKeys)
      .where(eq(computeUserKeys.userId, userId));
    return again!;
  }

  async sshKey(userId: string): Promise<ComputeSshKey> {
    const row = await this.keyRow(userId);
    return {
      publicKey: row.publicKey,
      fingerprint: sshFingerprint(row.publicKey),
      createdAt: row.createdAt.toISOString(),
    };
  }

  /** 换一把新的研协密钥（旧公钥要从服务器上删掉的话需要成员自己删） */
  async rotateKey(userId: string): Promise<ComputeSshKey> {
    await this.db.delete(computeUserKeys).where(eq(computeUserKeys.userId, userId));
    return this.sshKey(userId);
  }

  // ---------------------------------------------------------------- 记录

  async rows(userId: string): Promise<HostRow[]> {
    return this.db
      .select()
      .from(computeHosts)
      .where(eq(computeHosts.userId, userId))
      .orderBy(desc(computeHosts.createdAt));
  }

  async own(userId: string, id: string): Promise<HostRow> {
    const [row] = await this.db.select().from(computeHosts).where(eq(computeHosts.id, id));
    if (!row || row.userId !== userId) throw new ApiError('not_found', '主机不存在');
    return row;
  }

  private async clouds(ids: string[]): Promise<Map<string, CloudRow>> {
    if (!ids.length) return new Map();
    const rows = await this.db
      .select()
      .from(computeCloudInstances)
      .where(inArray(computeCloudInstances.id, ids));
    return new Map(rows.map((r) => [r.id, r]));
  }

  async view(row: HostRow, cloud?: CloudRow | null): Promise<ComputeHost> {
    const c =
      cloud === undefined && row.cloudInstanceId
        ? ((await this.clouds([row.cloudInstanceId])).get(row.cloudInstanceId) ?? null)
        : (cloud ?? null);
    return {
      id: row.id,
      kind: row.kind,
      category: row.category,
      name: row.name,
      host: row.host,
      port: row.port,
      username: row.username,
      authType: row.authType,
      hasSecret: !!row.secretEnc,
      hostKeySha256: row.hostKeySha256,
      info: row.info ?? null,
      lastCheckAt: row.lastCheckAt?.toISOString() ?? null,
      lastCheckOk: row.lastCheckOk,
      lastCheckMessage: row.lastCheckMessage,
      cloud: c ? cloudView(c, row.id) : null,
      createdAt: row.createdAt.toISOString(),
    };
  }

  async list(userId: string): Promise<ComputeHost[]> {
    const rows = await this.rows(userId);
    const clouds = await this.clouds(
      rows.map((r) => r.cloudInstanceId).filter((x): x is string => !!x),
    );
    const out: ComputeHost[] = [];
    for (const r of rows) {
      const c = r.cloudInstanceId ? (clouds.get(r.cloudInstanceId) ?? null) : null;
      // 销毁了的云主机不再作为主机出现（在「租用历史」里）
      if (r.kind === 'vultr' && (!c || c.status === 'destroyed' || c.status === 'failed')) continue;
      out.push(await this.view(r, c));
    }
    return out;
  }

  /** 云主机 id → 主机 id（「租用中」列表跳转终端用） */
  async hostIdsByCloud(userId: string): Promise<Map<string, string>> {
    const rows = await this.rows(userId);
    return new Map(
      rows.filter((r) => r.cloudInstanceId).map((r) => [r.cloudInstanceId!, r.id] as const),
    );
  }

  async create(userId: string, input: ComputeHostCreateParsed) {
    if (input.authType !== 'srh-key' && !input.secret?.trim())
      throw new ApiError(
        'validation_failed',
        input.authType === 'password' ? '请填写密码' : '请粘贴私钥',
      );
    if (input.authType === 'private-key' && !/PRIVATE KEY-----/u.test(input.secret ?? ''))
      throw new ApiError(
        'validation_failed',
        '私钥格式不对：应以 -----BEGIN … PRIVATE KEY----- 开头',
      );
    const id = newId('computeHost');
    const [row] = await this.db
      .insert(computeHosts)
      .values({
        id,
        userId,
        kind: 'ssh',
        category: input.category ?? 'server',
        name: input.name,
        host: input.host,
        port: Number(input.port ?? 22),
        username: input.username,
        authType: (input.authType ?? 'srh-key') as HostRow['authType'],
        secretEnc:
          input.authType !== 'srh-key' && input.secret
            ? encryptSecret(this.secret, input.secret)
            : null,
      })
      .returning();
    return row!;
  }

  /** 租用的云主机对应的主机记录（IP 就绪后补上） */
  async createForCloud(userId: string, cloud: CloudRow): Promise<HostRow> {
    const [row] = await this.db
      .insert(computeHosts)
      .values({
        id: newId('computeHost'),
        userId,
        kind: 'vultr',
        category: 'cloud',
        name: cloud.label ?? cloud.plan,
        host: cloud.mainIp,
        port: 22,
        username: 'root',
        authType: 'srh-key',
        cloudInstanceId: cloud.id,
      })
      .returning();
    return row!;
  }

  async cloudReady(cloudId: string) {
    const [c] = await this.db
      .select()
      .from(computeCloudInstances)
      .where(eq(computeCloudInstances.id, cloudId));
    if (!c?.mainIp) return;
    await this.db
      .update(computeHosts)
      .set({ host: c.mainIp, updatedAt: new Date() })
      .where(and(eq(computeHosts.cloudInstanceId, cloudId), eq(computeHosts.kind, 'vultr')));
  }

  async update(userId: string, id: string, input: ComputeHostUpdateInput) {
    const row = await this.own(userId, id);
    const patch: Partial<HostRow> = { updatedAt: new Date() };
    if (input.name !== undefined) patch.name = input.name;
    if (row.kind === 'ssh') {
      if (input.category !== undefined) patch.category = input.category;
      if (input.host !== undefined && input.host !== row.host) {
        patch.host = input.host;
        patch.hostKeySha256 = null;
      }
      if (input.port !== undefined) patch.port = Number(input.port);
      if (input.username !== undefined) patch.username = input.username;
      if (input.authType !== undefined) {
        patch.authType = input.authType;
        if (input.authType === 'srh-key') patch.secretEnc = null;
      }
      if (input.secret?.trim()) patch.secretEnc = encryptSecret(this.secret, input.secret);
      const auth = patch.authType ?? row.authType;
      if (auth !== 'srh-key' && !(patch.secretEnc ?? row.secretEnc))
        throw new ApiError('validation_failed', auth === 'password' ? '请填写密码' : '请粘贴私钥');
    }
    if (input.resetHostKey) patch.hostKeySha256 = null;
    await this.db.update(computeHosts).set(patch).where(eq(computeHosts.id, id));
    return this.own(userId, id);
  }

  async remove(userId: string, id: string) {
    const row = await this.own(userId, id);
    if (row.kind === 'vultr') throw new ApiError('conflict', '租用的云主机请在「租用中」里销毁');
    await this.db.delete(computeHosts).where(eq(computeHosts.id, id));
  }

  async removeForCloud(cloudId: string) {
    await this.db
      .delete(computeHosts)
      .where(and(eq(computeHosts.cloudInstanceId, cloudId), eq(computeHosts.kind, 'vultr')));
  }

  // ---------------------------------------------------------------- 连接

  private async resolveTarget(host: string): Promise<string> {
    let ip = host.replace(/^\[|\]$/gu, '');
    if (!isIP(ip)) {
      try {
        ip = (await lookup(ip)).address;
      } catch {
        throw new SshError('找不到这个主机名');
      }
    }
    if (!this.allowPrivate && isPrivateAddress(ip))
      throw new SshError(
        '不能连接内网或本机地址。学校内网服务器请通过校园网可达的公网地址或跳板机接入',
      );
    return ip;
  }

  async connect(row: HostRow): Promise<Conn> {
    if (!row.host) throw new SshError('云主机还在开机，还没有 IP 地址');
    const target = await this.resolveTarget(row.host);
    const cfg: ConnectConfig = {
      host: target,
      port: row.port,
      username: row.username,
      readyTimeout: CONNECT_TIMEOUT_MS,
      keepaliveInterval: 15_000,
      keepaliveCountMax: 4,
    };
    if (row.authType === 'srh-key') {
      const k = await this.keyRow(row.userId);
      cfg.privateKey = decryptSecret(this.secret, k.privateEnc);
    } else if (row.secretEnc) {
      const s = decryptSecret(this.secret, row.secretEnc);
      if (row.authType === 'password') cfg.password = s;
      else cfg.privateKey = s;
    }
    let seen = '';
    cfg.hostVerifier = (key: Buffer) => {
      seen = `SHA256:${createHash('sha256').update(key).digest('base64').replace(/=+$/u, '')}`;
      return !row.hostKeySha256 || row.hostKeySha256 === seen;
    };
    const client = new Client();
    await new Promise<void>((resolve, reject) => {
      client.once('ready', () => resolve());
      client.once('error', (err) => {
        if (row.hostKeySha256 && seen && seen !== row.hostKeySha256)
          reject(
            new SshError(
              '主机指纹和上次不一样，已拒绝连接（可能重装了系统，也可能被人冒充）。确认安全后在设置里重置指纹',
            ),
          );
        else reject(new SshError(friendly(err)));
      });
      client.connect(cfg);
    });
    if (!row.hostKeySha256 && seen) {
      await this.db
        .update(computeHosts)
        .set({ hostKeySha256: seen })
        .where(eq(computeHosts.id, row.id));
      row.hostKeySha256 = seen;
    }
    return { client, fingerprint: seen };
  }

  async with<T>(row: HostRow, fn: (c: Conn) => Promise<T>): Promise<T> {
    const c = await this.connect(row);
    try {
      return await fn(c);
    } finally {
      c.client.end();
    }
  }

  exec(c: Conn, cmd: string): Promise<{ code: number | null; out: string; err: string }> {
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(new SshError('命令执行超时')), EXEC_TIMEOUT_MS);
      c.client.exec(cmd, (err, stream) => {
        if (err) {
          clearTimeout(timer);
          reject(new SshError(friendly(err)));
          return;
        }
        let out = '';
        let errOut = '';
        stream.on('data', (d: Buffer) => {
          if (out.length < 200_000) out += d.toString('utf8');
        });
        stream.stderr.on('data', (d: Buffer) => {
          if (errOut.length < 20_000) errOut += d.toString('utf8');
        });
        stream.on('close', (code: number | null) => {
          clearTimeout(timer);
          resolve({ code, out, err: errOut });
        });
      });
    });
  }

  // ---------------------------------------------------------------- 测试连接 / 状态

  async check(userId: string, id: string) {
    const row = await this.own(userId, id);
    const t0 = Date.now();
    let ok = false;
    let message: string;
    let latencyMs: number | null = null;
    let info: ComputeHostInfo | null = row.info ?? null;
    try {
      info = await this.with(row, async (c) => {
        latencyMs = Date.now() - t0;
        const r = await this.exec(c, INFO_SCRIPT);
        return parseInfo(r.out);
      });
      ok = true;
      message = info.slurm?.length
        ? `连接成功，检测到 Slurm（${info.slurm.length} 个分区）`
        : '连接成功';
    } catch (err) {
      message = err instanceof SshError ? err.message : friendly(err);
    }
    await this.db
      .update(computeHosts)
      .set({
        lastCheckAt: new Date(),
        lastCheckOk: ok,
        lastCheckMessage: message,
        ...(ok && info ? { info } : {}),
      })
      .where(eq(computeHosts.id, id));
    return { ok, message, latencyMs, host: await this.view(await this.own(userId, id)) };
  }

  async stats(userId: string, id: string): Promise<ComputeHostStats> {
    const row = await this.own(userId, id);
    return this.with(row, async (c) => parseStats((await this.exec(c, STATS_SCRIPT)).out));
  }

  // ---------------------------------------------------------------- SFTP

  private sftp(c: Conn): Promise<SFTPWrapper> {
    return new Promise((resolve, reject) =>
      c.client.sftp((err, s) => (err ? reject(new SshError(friendly(err))) : resolve(s))),
    );
  }

  /** 相对路径按家目录解析；空 = 家目录 */
  private async absPath(s: SFTPWrapper, p: string | undefined): Promise<string> {
    const raw = (p ?? '').trim();
    if (raw.includes('\0')) throw new ApiError('validation_failed', '路径不合法');
    const home = await new Promise<string>((resolve, reject) =>
      s.realpath('.', (err, abs) => (err ? reject(new SshError(err.message)) : resolve(abs))),
    );
    if (!raw || raw === '~') return home;
    if (raw.startsWith('~/')) return posix.normalize(posix.join(home, raw.slice(2)));
    return posix.normalize(raw.startsWith('/') ? raw : posix.join(home, raw));
  }

  async listFiles(userId: string, id: string, path?: string) {
    const row = await this.own(userId, id);
    return this.with(row, async (c) => {
      const s = await this.sftp(c);
      const abs = await this.absPath(s, path);
      const list = await new Promise<FileEntryWithStats[]>((resolve, reject) =>
        s.readdir(abs, (err, l) =>
          err ? reject(new ApiError('not_found', `打不开目录：${err.message}`)) : resolve(l),
        ),
      );
      const entries: ComputeFileEntry[] = list
        .filter((e) => e.filename !== '.' && e.filename !== '..')
        .slice(0, LIST_MAX)
        .map((e) => ({
          name: e.filename,
          type: e.attrs.isDirectory() ? 'dir' : e.attrs.isSymbolicLink() ? 'link' : 'file',
          size: e.attrs.size,
          mtime: new Date(e.attrs.mtime * 1000).toISOString(),
        }));
      entries.sort((a, b) =>
        a.type === 'dir' && b.type !== 'dir'
          ? -1
          : b.type === 'dir' && a.type !== 'dir'
            ? 1
            : a.name.localeCompare(b.name),
      );
      return { path: abs, entries };
    });
  }

  /** 下载：返回可读流（连接在流结束时关闭） */
  async download(userId: string, id: string, path: string) {
    const row = await this.own(userId, id);
    const c = await this.connect(row);
    try {
      const s = await this.sftp(c);
      const abs = await this.absPath(s, path);
      const st = await new Promise<{ size: number; dir: boolean }>((resolve, reject) =>
        s.stat(abs, (err, a) =>
          err
            ? reject(new ApiError('not_found', `文件不存在：${err.message}`))
            : resolve({ size: a.size, dir: a.isDirectory() }),
        ),
      );
      if (st.dir) throw new ApiError('validation_failed', '目录不能直接下载');
      const stream = s.createReadStream(abs) as unknown as Readable;
      const done = () => c.client.end();
      stream.once('close', done);
      stream.once('error', done);
      return { stream, size: st.size, name: posix.basename(abs) };
    } catch (err) {
      c.client.end();
      throw err;
    }
  }

  async upload(userId: string, id: string, dir: string, name: string, data: Readable) {
    const safe = name.replace(/[/\\\0]/gu, '_').slice(0, 200);
    if (!safe || safe === '.' || safe === '..')
      throw new ApiError('validation_failed', '文件名不合法');
    const row = await this.own(userId, id);
    return this.with(row, async (c) => {
      const s = await this.sftp(c);
      const abs = posix.join(await this.absPath(s, dir), safe);
      await new Promise<void>((resolve, reject) => {
        const w = s.createWriteStream(abs);
        w.once('close', () => resolve());
        w.once('error', (err: Error) => reject(new SshError(`写入失败：${err.message}`)));
        data.once('error', reject);
        data.pipe(w);
      });
      return abs;
    });
  }

  async mkdir(userId: string, id: string, path: string) {
    const row = await this.own(userId, id);
    return this.with(row, async (c) => {
      const s = await this.sftp(c);
      const abs = await this.absPath(s, path);
      await new Promise<void>((resolve, reject) =>
        s.mkdir(abs, (err) => (err ? reject(new SshError(`新建失败：${err.message}`)) : resolve())),
      );
      return abs;
    });
  }

  /** 删除文件或空目录（不递归，避免误删整棵目录） */
  async remove1(userId: string, id: string, path: string) {
    const row = await this.own(userId, id);
    return this.with(row, async (c) => {
      const s = await this.sftp(c);
      const abs = await this.absPath(s, path);
      if (abs === '/' || abs === (await this.absPath(s, '')))
        throw new ApiError('validation_failed', '不能删除根目录或家目录');
      const dir = await new Promise<boolean>((resolve, reject) =>
        s.lstat(abs, (err, a) =>
          err ? reject(new ApiError('not_found', '文件不存在')) : resolve(a.isDirectory()),
        ),
      );
      await new Promise<void>((resolve, reject) => {
        const cb = (err: Error | null | undefined) =>
          err
            ? reject(
                new SshError(
                  dir ? `删除失败（目录不是空的？）：${err.message}` : `删除失败：${err.message}`,
                ),
              )
            : resolve();
        if (dir) s.rmdir(abs, cb);
        else s.unlink(abs, cb);
      });
    });
  }

  // ---------------------------------------------------------------- 终端

  async shell(
    row: HostRow,
    size: { cols: number; rows: number },
  ): Promise<{ conn: Conn; stream: ClientChannel }> {
    const conn = await this.connect(row);
    try {
      const stream = await new Promise<ClientChannel>((resolve, reject) =>
        conn.client.shell(
          { term: 'xterm-256color', cols: size.cols, rows: size.rows },
          (err, st) => (err ? reject(new SshError(friendly(err))) : resolve(st)),
        ),
      );
      return { conn, stream };
    } catch (err) {
      conn.client.end();
      throw err;
    }
  }
}

// ------------------------------------------------------------------ 远端脚本与解析

const MARK = '__SRH__';

export const INFO_SCRIPT = [
  `echo ${MARK}os; (. /etc/os-release 2>/dev/null && echo "$PRETTY_NAME") || uname -s`,
  `echo ${MARK}kernel; uname -sr`,
  `echo ${MARK}hostname; hostname`,
  `echo ${MARK}cpus; nproc 2>/dev/null || getconf _NPROCESSORS_ONLN`,
  `echo ${MARK}cpumodel; grep -m1 'model name' /proc/cpuinfo 2>/dev/null | cut -d: -f2-`,
  `echo ${MARK}mem; grep -m1 MemTotal /proc/meminfo 2>/dev/null`,
  `echo ${MARK}slurm; command -v sinfo >/dev/null 2>&1 && sinfo -h -o '%P|%a|%D|%c|%m' 2>/dev/null | head -20`,
  `echo ${MARK}end`,
].join('; ');

export const STATS_SCRIPT = [
  `echo ${MARK}uptime; cat /proc/uptime 2>/dev/null`,
  `echo ${MARK}load; cat /proc/loadavg 2>/dev/null`,
  `echo ${MARK}mem; grep -E '^(MemTotal|MemAvailable):' /proc/meminfo 2>/dev/null`,
  `echo ${MARK}df; df -kPT -x tmpfs -x devtmpfs -x squashfs -x overlay -x efivarfs -x vfat 2>/dev/null | tail -n +2 | head -20`,
  `echo ${MARK}end`,
].join('; ');

function sections(out: string): Map<string, string> {
  const m = new Map<string, string>();
  const parts = out.split(MARK);
  for (const p of parts.slice(1)) {
    const nl = p.indexOf('\n');
    const key = (nl < 0 ? p : p.slice(0, nl)).trim();
    m.set(key, nl < 0 ? '' : p.slice(nl + 1).trim());
  }
  return m;
}

export function parseInfo(out: string): ComputeHostInfo {
  const s = sections(out);
  const memKb = Number(/(\d+)/u.exec(s.get('mem') ?? '')?.[1] ?? NaN);
  const slurm = (s.get('slurm') ?? '')
    .split('\n')
    .map((l) => l.trim())
    .filter(Boolean)
    .map((l) => {
      const [partition = '', avail = '', nodes = '0', cpus = '', mem = ''] = l.split('|');
      return { partition, avail, nodes: Number(nodes) || 0, cpus, memMb: mem };
    });
  const info: ComputeHostInfo = {};
  if (s.get('os')) info.os = s.get('os')!.slice(0, 120);
  if (s.get('kernel')) info.kernel = s.get('kernel')!.slice(0, 120);
  if (s.get('hostname')) info.hostname = s.get('hostname')!.slice(0, 120);
  const cpus = Number(s.get('cpus'));
  if (Number.isFinite(cpus) && cpus > 0) info.cpus = cpus;
  if (s.get('cpumodel')) info.cpuModel = s.get('cpumodel')!.trim().slice(0, 120);
  if (Number.isFinite(memKb)) info.memMb = Math.round(memKb / 1024);
  if (slurm.length) info.slurm = slurm;
  return info;
}

export function parseStats(out: string): ComputeHostStats {
  const s = sections(out);
  const up = Number((s.get('uptime') ?? '').split(/\s+/u)[0]);
  const load = (s.get('load') ?? '').split(/\s+/u).slice(0, 3).map(Number);
  const mem = s.get('mem') ?? '';
  const total = Number(/MemTotal:\s+(\d+)/u.exec(mem)?.[1] ?? NaN);
  const avail = Number(/MemAvailable:\s+(\d+)/u.exec(mem)?.[1] ?? NaN);
  const disks = (s.get('df') ?? '')
    .split('\n')
    .map((l) => l.trim().split(/\s+/u))
    .filter((c) => c.length >= 7)
    .map((c) => ({
      fs: c[1]!,
      sizeKb: Number(c[2]),
      usedKb: Number(c[3]),
      mount: c.slice(6).join(' '),
    }))
    .filter((d) => Number.isFinite(d.sizeKb) && d.sizeKb > 0);
  return {
    uptimeSec: Number.isFinite(up) ? Math.round(up) : null,
    load:
      load.length === 3 && load.every(Number.isFinite) ? (load as [number, number, number]) : null,
    memTotalMb: Number.isFinite(total) ? Math.round(total / 1024) : null,
    memUsedMb:
      Number.isFinite(total) && Number.isFinite(avail) ? Math.round((total - avail) / 1024) : null,
    disks,
  };
}
