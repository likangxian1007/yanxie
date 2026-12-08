import { createHash, randomBytes, randomUUID } from 'node:crypto';
import type { z } from 'zod';
import type {
  DesktopActionKind,
  DesktopAuditMsg,
  DesktopCuResultMsg,
  DesktopNode,
  DesktopStateMsg,
} from '@srh/shared';
import type { computeNodes } from '../../db/schema';
import type { ComputeHub, LiveNode } from './service';

const hashToken = (s: string) => createHash('sha256').update(s).digest('hex');

/**
 * 研协本机助手（docs/desktop-client.md）在主站这边的状态：配对码、电脑控制的在途请求、
 * 本机上报的能力与授权、操作记录。全部在内存里（重启清零；本机自己另有带哈希链的审计日志）。
 *
 * 安全边界在本机：主站只能在本机主人打开的能力范围内发指令，电脑控制每个会话还要本机弹窗确认。
 * 主站这边再加一层：只有电脑主人本人（发起会话为之工作的成员）能对自己的电脑发电脑控制指令。
 */

type State = z.infer<typeof DesktopStateMsg>;
type Audit = Omit<z.infer<typeof DesktopAuditMsg>, 'type'>;
type CuResult = z.infer<typeof DesktopCuResultMsg>;

/** 配对码：8 位，去掉易混字符（0/O/1/I/L），10 分钟有效、一次性 */
const PAIR_ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
const PAIR_LEN = 8;
const PAIR_TTL_MS = 10 * 60_000;
/** 每个成员同时有效的配对码最多几个 */
const PAIR_PER_USER = 3;
/** 全站每分钟最多几次错误的配对尝试（防暴力猜码） */
const PAIR_FAIL_PER_MIN = 20;
const AUDIT_CAP = 200;
/** 第一次控制要等主人在本机点「允许」，给足时间 */
export const CU_FIRST_TIMEOUT_MS = 90_000;
export const CU_TIMEOUT_MS = 45_000;

export class DesktopDenied extends Error {
  constructor(
    message: string,
    readonly reason: NonNullable<CuResult['denied']>,
  ) {
    super(message);
  }
}

interface Pending {
  nodeId: string;
  resolve: (v: unknown) => void;
  reject: (e: Error) => void;
  timer: NodeJS.Timeout;
}

/**
 * STORAGE_DIR/desktop/ 下的安装包文件名 → 平台；不是安装包返回 null。
 * .exe / .zip 是 Windows；.dmg / .pkg、Mac 的脚本安装包 .tar.gz（yanxie-desktop-mac.tar.gz）
 * 和名字里带 mac 的是 macOS。
 */
export function desktopDownloadPlatform(name: string): 'windows' | 'mac' | null {
  if (!/^[\w.\-\u4e00-\u9fff ]+\.(exe|zip|dmg|pkg|tar\.gz)$/u.test(name)) return null;
  return /\.(dmg|pkg|tar\.gz)$/u.test(name) || /mac/iu.test(name) ? 'mac' : 'windows';
}

export function newPairCode(): string {
  const bytes = randomBytes(PAIR_LEN);
  let s = '';
  for (const b of bytes) s += PAIR_ALPHABET[b % PAIR_ALPHABET.length];
  return s;
}

export function normalizePairCode(code: string): string {
  return code.toUpperCase().replace(/[\s-]/gu, '');
}

export class DesktopManager {
  private codes = new Map<string, { userId: string; exp: number }>();
  private failures: number[] = [];
  private pending = new Map<string, Pending>();
  readonly states = new Map<string, State>();
  readonly audits = new Map<string, Audit[]>();

  constructor(private hub: ComputeHub) {}

  // ------------------------------------------------------------ 配对

  createPairCode(userId: string): { code: string; expiresAt: string } {
    const now = Date.now();
    for (const [k, v] of this.codes) if (v.exp < now) this.codes.delete(k);
    const mine = [...this.codes.entries()].filter(([, v]) => v.userId === userId);
    // 同一成员只留最近几个，旧的作废
    for (const [k] of mine.slice(0, Math.max(0, mine.length - PAIR_PER_USER + 1)))
      this.codes.delete(k);
    const code = newPairCode();
    const exp = now + PAIR_TTL_MS;
    this.codes.set(hashToken(code), { userId, exp });
    return { code, expiresAt: new Date(exp).toISOString() };
  }

  /** 用配对码换成员 id（一次性）；错误太频繁时一律拒绝 */
  consumePairCode(raw: string): string | null {
    const now = Date.now();
    this.failures = this.failures.filter((t) => now - t < 60_000);
    if (this.failures.length >= PAIR_FAIL_PER_MIN) return null;
    const key = hashToken(normalizePairCode(raw));
    const got = this.codes.get(key);
    this.codes.delete(key);
    if (!got || got.exp < now) {
      this.failures.push(now);
      return null;
    }
    return got.userId;
  }

  // ------------------------------------------------------------ 节点消息

  onHello(n: LiveNode) {
    // 重连后由本机重新上报授权（desk.state），旧的作废
    if (!n.info?.desktop) this.states.delete(n.id);
  }

  onState(n: LiveNode, msg: State) {
    this.states.set(n.id, msg);
    if (n.info)
      n.info.desktop = { platform: n.info.desktop?.platform ?? '', capabilities: msg.capabilities };
  }

  onAudit(n: LiveNode, msg: z.infer<typeof DesktopAuditMsg>) {
    const { type: _t, ...a } = msg;
    const list = this.audits.get(n.id) ?? [];
    list.unshift(a);
    if (list.length > AUDIT_CAP) list.length = AUDIT_CAP;
    this.audits.set(n.id, list);
  }

  onResult(n: LiveNode, msg: CuResult) {
    const p = this.pending.get(msg.id);
    if (!p || p.nodeId !== n.id) return;
    this.pending.delete(msg.id);
    clearTimeout(p.timer);
    if (msg.ok) p.resolve(msg.result ?? null);
    else if (msg.denied) p.reject(new DesktopDenied(msg.error ?? '本机拒绝了这个操作', msg.denied));
    else p.reject(new Error(msg.error ?? '本机操作失败'));
  }

  /** 节点断开：在途的电脑控制请求全部失败 */
  disconnected(nodeId: string) {
    for (const [id, p] of this.pending)
      if (p.nodeId === nodeId) {
        this.pending.delete(id);
        clearTimeout(p.timer);
        p.reject(new Error('电脑已断开连接'));
      }
  }

  // ------------------------------------------------------------ 电脑控制

  /** 这个会话在这台电脑上有没有本机授权（本机上报的） */
  granted(nodeId: string, sessionId: string): boolean {
    const s = this.states.get(nodeId);
    return Boolean(
      s?.grants.some((g) => g.sessionId === sessionId && Date.parse(g.expiresAt) > Date.now()),
    );
  }

  /**
   * 发一个电脑控制动作。调用方（agent 工具）负责确认 requester 就是电脑主人；
   * 本机还会再核对一次，并按会话弹窗确认。
   */
  action(
    n: LiveNode,
    action: DesktopActionKind,
    args: Record<string, unknown>,
    requester: { userId: string; name: string },
    session: { id: string; label: string },
  ): Promise<unknown> {
    if (n.userId !== requester.userId)
      return Promise.reject(new DesktopDenied('只能控制你自己的电脑', 'not-owner'));
    const caps = this.states.get(n.id)?.capabilities ?? n.info?.desktop?.capabilities;
    if (!caps?.computerUse)
      return Promise.reject(
        new DesktopDenied(
          '这台电脑没有打开「电脑控制」（只能在电脑上的研协本机助手里打开）',
          'disabled',
        ),
      );
    const id = randomUUID();
    const timeout = this.granted(n.id, session.id) ? CU_TIMEOUT_MS : CU_FIRST_TIMEOUT_MS;
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        this.pending.delete(id);
        reject(new Error('电脑没有在规定时间内回应（可能在等主人确认，或已离线）'));
      }, timeout);
      timer.unref();
      this.pending.set(id, { nodeId: n.id, resolve, reject, timer });
      if (!this.hub.send(n, { type: 'cu.action', id, action, args, requester, session })) {
        this.pending.delete(id);
        clearTimeout(timer);
        reject(new Error('电脑连接已关闭'));
      }
    });
  }

  /** 网页上「立即收回」 */
  revoke(n: LiveNode, sessionId?: string) {
    this.hub.send(n, { type: 'cu.revoke', ...(sessionId ? { sessionId } : {}) });
    const s = this.states.get(n.id);
    if (s) s.grants = sessionId ? s.grants.filter((g) => g.sessionId !== sessionId) : [];
  }

  // ------------------------------------------------------------ 面板

  view(row: typeof computeNodes.$inferSelect): DesktopNode {
    const n = this.hub.live.get(row.id);
    const info = n?.info ?? row.info;
    const st = n ? this.states.get(row.id) : undefined;
    return {
      nodeId: row.id,
      name: row.name,
      status: n?.info ? 'online' : 'offline',
      agentVersion: info?.agentVersion || null,
      os: info?.os || null,
      platform: info?.desktop?.platform || null,
      capabilities: st?.capabilities ?? info?.desktop?.capabilities ?? null,
      grants: (st?.grants ?? []).filter((g) => Date.parse(g.expiresAt) > Date.now()),
      audit: this.audits.get(row.id) ?? [],
      lastSeenAt: n
        ? new Date(n.lastSeenAt).toISOString()
        : (row.lastSeenAt?.toISOString() ?? null),
    };
  }
}
