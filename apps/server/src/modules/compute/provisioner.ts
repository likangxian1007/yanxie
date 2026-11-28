import { randomBytes } from 'node:crypto';
import { and, desc, eq, gte, inArray, isNull } from 'drizzle-orm';
import { ProxyAgent, fetch as undiciFetch } from 'undici';
import { newId, type ComputeCloudInstance, type ComputeCloudStatus } from '@srh/shared';
import { computeCloudInstances, computeNodes } from '../../db/schema';
import type { CloudOffer } from './science';
import { hashToken, newNodeToken, type ComputeHub } from './service';

/**
 * Vultr 按需开机（docs/compute.md §6）：没有在线云节点、任务又大时，临时开一台 Intel 实例
 * （vc2 / vhf / vhp-*-intel 里能装下任务的最便宜套餐），cloud-init 装好节点程序并用一次性
 * 注册码换节点令牌接入；任务做完或空闲 N 分钟即销毁，费用 = 时长 × 小时单价。
 *
 * 安全边界：只创建带 COMPUTE_CLOUD_TAG 标签的实例；销毁前先 GET 实例确认标签与 label 前缀，
 * 不符就拒绝——账号里其他服务器一律不碰。默认关闭（需要 VULTR_API_KEY 与每日预算 > 0）。
 */

type Row = typeof computeCloudInstances.$inferSelect;
type FetchLike = (url: string, init?: RequestInit) => Promise<Response>;

export interface VultrPlan {
  id: string;
  vcpu_count: number;
  ram: number;
  disk?: number;
  bandwidth?: number;
  monthly_cost: number;
  hourly_cost?: number;
  type?: string;
  locations?: string[];
  /** Vultr 返回的 CPU 厂商（Intel / AMD）；有就再核对一次 */
  cpu_vendor?: string;
}

export interface VultrRegion {
  id: string;
  city: string;
  country: string;
  continent: string;
  options?: string[];
}

export interface VultrInstance {
  id: string;
  tags?: string[];
  label?: string;
  main_ip?: string;
  status?: string;
  power_status?: string;
  server_status?: string;
  disk?: number;
}

/** 成员可以看到的错误（预算、规格不对等），路由里转成 409 */
export class RentError extends Error {}

/** 只用 Intel 套餐：vc2（普通云主机）、vhf（高频）、vhp-*-intel（高性能 Intel） */
export function isIntelPlan(id: string): boolean {
  return /^vc2-/u.test(id) || /^vhf-/u.test(id) || /^vhp-.*-intel$/u.test(id);
}

/**
 * 实际计费的小时单价。Vultr 账单按「月价 ÷ 672 小时」计（vc2-4c-8gb：$40 → $0.0595/小时），
 * 比 /plans 里的 hourly_cost（月价 ÷ 730）高约 9%；取两者较大的，预算才不会低估。
 */
export function hourlyOf(p: VultrPlan): number {
  return Math.round(Math.max(p.hourly_cost ?? 0, p.monthly_cost / 672) * 1e4) / 1e4;
}

/** Vultr 按开始的小时计费：不足 1 小时按 1 小时 */
export function billedHours(ms: number): number {
  return Math.max(1, Math.ceil(ms / 3600_000 - 1e-9));
}

/** 能装下任务（核数、内存留 512 MB 给系统）的最便宜 Intel 套餐；同价取核多的 */
export function pickPlan(
  plans: VultrPlan[],
  region: string,
  wantCores: number,
  memGb: number,
): VultrPlan | null {
  const fit = plans.filter(
    (p) =>
      isIntelPlan(p.id) &&
      (!p.cpu_vendor || /intel/iu.test(p.cpu_vendor)) &&
      (!p.locations || p.locations.includes(region)) &&
      p.vcpu_count >= wantCores &&
      p.ram >= memGb * 1024 + 512,
  );
  fit.sort((a, b) => hourlyOf(a) - hourlyOf(b) || b.vcpu_count - a.vcpu_count);
  return fit[0] ?? null;
}

const BOOT_SEC = 240;
const BOOT_TIMEOUT_MS = 20 * 60_000;
const OFFLINE_DESTROY_MS = 5 * 60_000;
const ENROLL_TTL_MS = 2 * 3600_000;
const PLANS_TTL_MS = 3600_000;

function startOfToday(): Date {
  const d = new Date();
  d.setHours(0, 0, 0, 0);
  return d;
}

export function costOf(
  row: Pick<Row, 'hourlyUsd' | 'createdAt' | 'destroyedAt' | 'instanceId'>,
  now = Date.now(),
): number {
  if (!row.instanceId) return 0;
  const end = row.destroyedAt ? row.destroyedAt.getTime() : now;
  const hours = billedHours(Math.max(0, end - row.createdAt.getTime()));
  return Math.round(hours * row.hourlyUsd * 1e4) / 1e4;
}

export function view(row: Row, hostId: string | null = null): ComputeCloudInstance {
  return {
    id: row.id,
    provider: row.provider,
    instanceId: row.instanceId,
    plan: row.plan,
    region: row.region,
    status: row.status,
    nodeId: row.nodeId,
    hourlyUsd: row.hourlyUsd,
    costUsd: costOf(row),
    reason: row.reason,
    error: row.error,
    createdAt: row.createdAt.toISOString(),
    readyAt: row.readyAt?.toISOString() ?? null,
    destroyedAt: row.destroyedAt?.toISOString() ?? null,
    manual: row.manual,
    label: row.label,
    mainIp: row.mainIp,
    vcpus: row.vcpus,
    ramMb: row.ramMb,
    diskGb: row.diskGb,
    power: row.power,
    autoDestroyAt: row.autoDestroyAt?.toISOString() ?? null,
    hostId,
  };
}

const ACTIVE: Row['status'][] = ['creating', 'booting', 'ready'];

/** 默认的 Vultr 请求：配了 VULTR_API_PROXY 就经它发出（IP 白名单只认代理出口时开机 / 销毁才一致） */
export function vultrFetch(proxy: string): FetchLike {
  if (!proxy.trim()) return (url, init) => fetch(url, init);
  const dispatcher = new ProxyAgent(proxy.trim());
  return (url, init) =>
    undiciFetch(url, { ...(init as object), dispatcher }) as unknown as Promise<Response>;
}

/** Vultr 请求失败后重试的间隔；只读 / 幂等请求（GET、DELETE）网络错误与 5xx 也重试 */
export const VULTR_RETRY_DELAYS_MS = [2_000, 5_000];

/**
 * 这次失败能不能重试：IP 白名单拒绝（401 Unauthorized IP，出口在变）与 429 对任何方法都安全
 * （请求没被受理）；网络错误与 5xx 只对幂等方法重试——POST /instances 重试可能重复开机。
 */
export function retryableVultr(method: string, status: number | null, body = ''): boolean {
  if (status === 429 || (status === 401 && /unauthorized ip/iu.test(body))) return true;
  if (method === 'POST') return false;
  return status === null || status >= 500;
}

export class VultrProvisioner {
  private plansCache: { at: number; plans: VultrPlan[] } | null = null;
  private enrollCodes = new Map<string, { rowId: string; userId: string; exp: number }>();
  /** 实例最后一次有任务在跑的时间 */
  private lastBusy = new Map<string, number>();
  /** 为哪个科研任务开的：那个任务结束且节点空闲就销毁 */
  private forJob = new Map<string, string>();
  private sweeper: NodeJS.Timeout | null = null;
  /** 实例被销毁时回调（还在等它的任务片退回本机） */
  onDestroyed: ((rowId: string, why: string) => void) | null = null;

  constructor(
    readonly hub: ComputeHub,
    /** 测试里换成假的 Vultr API */
    public fetchImpl: FetchLike = vultrFetch(hub.ctx.config.VULTR_API_PROXY),
    /** 测试里设成 [] 不等待 */
    public retryDelaysMs: number[] = VULTR_RETRY_DELAYS_MS,
  ) {}

  get config() {
    return this.hub.ctx.config;
  }

  get tag(): string {
    return this.config.COMPUTE_CLOUD_TAG;
  }

  serverUrl(): string {
    return (this.config.COMPUTE_SERVER_URL.trim() || this.config.PUBLIC_URL).replace(/\/+$/u, '');
  }

  /** 为什么不能开机（null = 可以） */
  disabledReason(): string | null {
    if (!this.config.VULTR_API_KEY) return '没有配置 VULTR_API_KEY';
    if (!(this.config.COMPUTE_CLOUD_BUDGET_USD_PER_DAY > 0)) return '每日云端预算为 0';
    if (this.config.COMPUTE_CLOUD_MAX_INSTANCES <= 0) return '最多实例数为 0';
    return null;
  }

  enabled(): boolean {
    return this.disabledReason() === null;
  }

  start() {
    if (!this.enabled() || this.sweeper) return;
    this.sweeper = setInterval(() => void this.sweep().catch(() => undefined), 60_000);
    this.sweeper.unref();
  }

  close() {
    if (this.sweeper) clearInterval(this.sweeper);
    this.sweeper = null;
  }

  // ------------------------------------------------------------ Vultr API

  private async api<T>(method: string, path: string, body?: unknown): Promise<T> {
    let res!: Response;
    for (let attempt = 0; ; attempt++) {
      const delay = this.retryDelaysMs[attempt];
      let status: number;
      let text: string;
      try {
        res = await this.fetchImpl(`${this.config.VULTR_API_URL.replace(/\/+$/u, '')}${path}`, {
          method,
          headers: {
            authorization: `Bearer ${this.config.VULTR_API_KEY}`,
            ...(body ? { 'content-type': 'application/json' } : {}),
          },
          ...(body ? { body: JSON.stringify(body) } : {}),
          signal: AbortSignal.timeout(30_000),
        });
        if (res.ok) break;
        status = res.status;
        text = (await res.text().catch(() => '')).slice(0, 300);
      } catch (err) {
        if (delay === undefined || !retryableVultr(method, null)) throw err;
        console.warn(`[compute] Vultr ${method} ${path} 失败，重试`, (err as Error).message);
        await new Promise((r) => setTimeout(r, delay));
        continue;
      }
      if (delay === undefined || !retryableVultr(method, status, text))
        throw new Error(`Vultr ${method} ${path} → HTTP ${status} ${text}`.trim());
      console.warn(`[compute] Vultr ${method} ${path} → HTTP ${status}，重试`);
      await new Promise((r) => setTimeout(r, delay));
    }
    if (res.status === 204) return undefined as T;
    const text = await res.text();
    return (text ? JSON.parse(text) : undefined) as T;
  }

  async plans(): Promise<VultrPlan[]> {
    if (this.plansCache && Date.now() - this.plansCache.at < PLANS_TTL_MS)
      return this.plansCache.plans;
    const j = await this.api<{ plans: VultrPlan[] }>('GET', '/plans?type=all&per_page=500');
    const plans = (j.plans ?? []).filter((p) => isIntelPlan(p.id));
    this.plansCache = { at: Date.now(), plans };
    return plans;
  }

  // ------------------------------------------------------------ 预算

  async spentToday(): Promise<number> {
    const rows = await this.hub.ctx.db.db
      .select()
      .from(computeCloudInstances)
      .where(gte(computeCloudInstances.createdAt, startOfToday()));
    const active = await this.activeRows();
    const seen = new Set(rows.map((r) => r.id));
    const all = [...rows, ...active.filter((r) => !seen.has(r.id))];
    return Math.round(all.reduce((s, r) => s + costOf(r), 0) * 1e4) / 1e4;
  }

  async budgetLeft(): Promise<number> {
    return Math.max(0, this.config.COMPUTE_CLOUD_BUDGET_USD_PER_DAY - (await this.spentToday()));
  }

  /** 给调度器的开机报价；不能开机（关闭、预算不足、实例数已满、没有合适套餐）时 null */
  async offerFor(wantCores: number, memGb: number): Promise<CloudOffer | null> {
    if (!this.enabled()) return null;
    if ((await this.activeRows()).length >= this.config.COMPUTE_CLOUD_MAX_INSTANCES) return null;
    let plans: VultrPlan[];
    try {
      plans = await this.plans();
    } catch (err) {
      console.warn('[compute] 读取 Vultr 套餐失败', (err as Error).message);
      return null;
    }
    const cores = Math.min(Math.max(1, wantCores), 8);
    const p =
      pickPlan(plans, this.config.COMPUTE_CLOUD_REGION, cores, memGb) ??
      pickPlan(plans, this.config.COMPUTE_CLOUD_REGION, 1, memGb);
    if (!p) return null;
    return {
      plan: p.id,
      vcpus: p.vcpu_count,
      ramGb: Math.round((p.ram / 1024) * 10) / 10,
      hourlyUsd: hourlyOf(p),
      bootSec: BOOT_SEC,
    };
  }

  // ------------------------------------------------------------ 实例

  async activeRows(): Promise<Row[]> {
    return this.hub.ctx.db.db
      .select()
      .from(computeCloudInstances)
      .where(inArray(computeCloudInstances.status, ACTIVE));
  }

  async row(id: string): Promise<Row | null> {
    const [r] = await this.hub.ctx.db.db
      .select()
      .from(computeCloudInstances)
      .where(eq(computeCloudInstances.id, id));
    return r ?? null;
  }

  private async update(id: string, patch: Partial<Row>) {
    await this.hub.ctx.db.db
      .update(computeCloudInstances)
      .set(patch)
      .where(eq(computeCloudInstances.id, id));
  }

  /** cloud-init：装 Python 科学计算环境与 Node 22，下载节点程序，用一次性注册码接入，systemd 常驻 */
  userData(rowId: string, code: string, offer: CloudOffer): string {
    const server = this.serverUrl();
    const cfg = {
      server,
      name: `Vultr ${offer.plan}（自动）`,
      labels: ['vultr', 'intel', 'auto'],
      discover: false,
      python: 'python3',
      allowScripts: true,
      pricePerHourUsd: offer.hourlyUsd,
      cloudInstanceId: rowId,
      stateFile: '/opt/srh/state.json',
      workRoot: '/opt/srh/jobs',
    };
    return [
      '#!/bin/bash',
      'set -eu',
      'export DEBIAN_FRONTEND=noninteractive',
      'apt-get update -y',
      'apt-get install -y ca-certificates curl python3 python3-numpy python3-scipy python3-psutil',
      'curl -fsSL https://deb.nodesource.com/setup_22.x | bash -',
      'apt-get install -y nodejs',
      'id srh >/dev/null 2>&1 || useradd -m -s /usr/sbin/nologin srh',
      'mkdir -p /opt/srh/jobs',
      `curl -fsSL '${server}/api/v1/compute/node.mjs' -o /opt/srh/node.mjs`,
      `cat > /opt/srh/config.json <<'SRHCFG'\n${JSON.stringify(cfg, null, 2)}\nSRHCFG`,
      'chown -R srh:srh /opt/srh && chmod 700 /opt/srh',
      `cat > /etc/systemd/system/srh-node.service <<'SRHUNIT'`,
      '[Unit]',
      'Description=SRH compute node',
      'After=network-online.target',
      '[Service]',
      'User=srh',
      'WorkingDirectory=/opt/srh',
      `Environment=SRH_ENROLL=${code}`,
      'ExecStart=/usr/bin/node /opt/srh/node.mjs --config /opt/srh/config.json',
      'Restart=on-failure',
      'RestartSec=5',
      '[Install]',
      'WantedBy=multi-user.target',
      'SRHUNIT',
      'systemctl daemon-reload',
      'systemctl enable --now srh-node',
      '',
    ].join('\n');
  }

  /** 开一台实例。调用前调度器已按 offerFor 与预算决定要开 */
  async create(
    userId: string,
    offer: CloudOffer,
    reason: string,
    forScienceJob?: string,
  ): Promise<Row> {
    const why = this.disabledReason();
    if (why) throw new Error(`不能自动开机：${why}`);
    if ((await this.activeRows()).length >= this.config.COMPUTE_CLOUD_MAX_INSTANCES)
      throw new Error('自动开机的实例数已达上限');
    if ((await this.budgetLeft()) < offer.hourlyUsd)
      throw new Error('今日云端预算不足一小时的费用');
    const id = newId('cloudInstance');
    const [row] = await this.hub.ctx.db.db
      .insert(computeCloudInstances)
      .values({
        id,
        userId,
        plan: offer.plan,
        region: this.config.COMPUTE_CLOUD_REGION,
        status: 'creating',
        hourlyUsd: offer.hourlyUsd,
        reason,
      })
      .returning();
    if (forScienceJob) this.forJob.set(id, forScienceJob);
    const code = `cen_${randomBytes(24).toString('base64url')}`;
    this.enrollCodes.set(hashToken(code), { rowId: id, userId, exp: Date.now() + ENROLL_TTL_MS });
    try {
      const res = await this.api<{ instance: { id: string } }>('POST', '/instances', {
        region: this.config.COMPUTE_CLOUD_REGION,
        plan: offer.plan,
        os_id: this.config.COMPUTE_CLOUD_OS_ID,
        label: `srh-${id}`,
        hostname: `srh-${id.slice(-8).toLowerCase()}`,
        tags: [this.tag],
        user_data: Buffer.from(this.userData(id, code, offer), 'utf8').toString('base64'),
        backups: 'disabled',
        enable_ipv6: false,
        activation_email: false,
      });
      const instanceId = res.instance?.id ?? null;
      if (!instanceId) throw new Error('Vultr 没有返回实例 id');
      // 开机时刻从拿到实例 id 起算
      await this.update(id, { instanceId, status: 'booting', createdAt: new Date() });
      this.lastBusy.set(id, Date.now());
      return (await this.row(id)) ?? row!;
    } catch (err) {
      this.enrollCodes.delete(hashToken(code));
      await this.update(id, { status: 'failed', error: (err as Error).message.slice(0, 500) });
      throw err;
    }
  }

  /** 云主机用一次性注册码换节点令牌（码用过即作废） */
  async enroll(code: string): Promise<{ nodeId: string; token: string; name: string } | null> {
    const key = hashToken(code);
    const e = this.enrollCodes.get(key);
    this.enrollCodes.delete(key);
    if (!e || e.exp < Date.now()) return null;
    const row = await this.row(e.rowId);
    if (!row || !ACTIVE.includes(row.status)) return null;
    const token = newNodeToken();
    const nodeId = newId('computeNode');
    const name = `Vultr ${row.plan}（自动）`;
    await this.hub.ctx.db.db.insert(computeNodes).values({
      id: nodeId,
      userId: e.userId,
      projectId: null,
      name,
      tier: 'cloud',
      tokenHash: hashToken(token),
    });
    await this.update(row.id, { nodeId });
    return { nodeId, token, name };
  }

  /** 节点上线（hello 带 cloudInstanceId）：标记就绪 */
  async nodeReady(rowId: string, nodeId: string): Promise<boolean> {
    const row = await this.row(rowId);
    if (!row || row.nodeId !== nodeId || !ACTIVE.includes(row.status)) return false;
    if (row.status !== 'ready') await this.update(rowId, { status: 'ready', readyAt: new Date() });
    this.lastBusy.set(rowId, Date.now());
    return true;
  }

  /**
   * 销毁实例。先 GET 实例核对：标签里有我们的 tag、label 以 srh- 开头，才 DELETE；
   * 否则拒绝并记错误（绝不碰账号里的其他服务器）。吊销该实例的节点令牌。
   */
  async destroy(rowId: string, reason: string): Promise<void> {
    const row = await this.row(rowId);
    if (!row || row.status === 'destroyed' || row.status === 'destroying') return;
    this.forJob.delete(rowId);
    if (row.instanceId) {
      await this.update(rowId, { status: 'destroying' });
      try {
        const got = await this.api<{ instance: { id: string; tags?: string[]; label?: string } }>(
          'GET',
          `/instances/${encodeURIComponent(row.instanceId)}`,
        );
        const inst = got.instance;
        if (!inst?.tags?.includes(this.tag) || !String(inst.label ?? '').startsWith('srh-'))
          throw new Error(`实例 ${row.instanceId} 没有 ${this.tag} 标签，拒绝销毁`);
        await this.api('DELETE', `/instances/${encodeURIComponent(row.instanceId)}`);
      } catch (err) {
        const msg = (err as Error).message;
        // 已经不存在（404）视为销毁成功；其他错误保留 ready 状态，下次再试
        if (!/HTTP 404/u.test(msg)) {
          await this.update(rowId, { status: row.status, error: msg.slice(0, 500) });
          throw err;
        }
      }
    }
    await this.update(rowId, {
      status: row.instanceId ? 'destroyed' : 'failed',
      destroyedAt: new Date(),
      reason: row.reason ? `${row.reason}；销毁：${reason}` : `销毁：${reason}`,
    });
    this.onDestroyed?.(rowId, reason);
    if (row.nodeId) {
      // 断线挂起、等重连的任务不会再回来了
      this.hub.failNodeJobs(row.nodeId, '云主机已销毁');
      await this.hub.ctx.db.db
        .update(computeNodes)
        .set({ revokedAt: new Date() })
        .where(and(eq(computeNodes.id, row.nodeId), isNull(computeNodes.revokedAt)));
      const live = this.hub.live.get(row.nodeId);
      if (live) {
        live.socket.close(4401, 'revoked');
        this.hub.disconnected(live, '云主机已销毁', { keepJobs: false });
      }
    }
  }

  /** 科研任务结束：为它开的实例空闲了就立即销毁 */
  async jobDone(scienceJobId: string, status = 'succeeded') {
    for (const [rowId, jobId] of this.forJob) {
      if (jobId !== scienceJobId) continue;
      const row = await this.row(rowId);
      if (!row) continue;
      if (row.nodeId && this.hub.activeJobs(row.nodeId) > 0) continue;
      await this.destroy(
        rowId,
        status === 'succeeded' ? '任务完成' : `任务结束（${status}）`,
      ).catch((err: unknown) => console.warn('[compute] 销毁云主机失败', (err as Error).message));
    }
  }

  /** 每分钟：开机超时、节点掉线、空闲超时、超预算的实例销毁 */
  async sweep(now = Date.now()) {
    await this.refreshManual(true).catch(() => undefined);
    const rows = await this.activeRows();
    const overBudget = (await this.budgetLeft()) <= 0;
    const idleMs = this.config.COMPUTE_CLOUD_IDLE_MINUTES * 60_000;
    for (const r of rows) {
      const busy = r.nodeId ? this.hub.activeJobs(r.nodeId) > 0 : false;
      if (busy) this.lastBusy.set(r.id, now);
      const last = this.lastBusy.get(r.id) ?? r.createdAt.getTime();
      let why: string | null = null;
      if (overBudget) why = '今日预算已用完';
      else if (r.manual) {
        if (r.autoDestroyAt && now >= r.autoDestroyAt.getTime()) why = '到了设定的自动销毁时间';
        else if (r.status !== 'ready' && now - r.createdAt.getTime() > BOOT_TIMEOUT_MS)
          why = '开机超时';
      } else if (r.status !== 'ready' && now - r.createdAt.getTime() > BOOT_TIMEOUT_MS)
        why = '开机超时';
      else if (
        r.status === 'ready' &&
        r.nodeId &&
        !this.hub.live.has(r.nodeId) &&
        now - last > OFFLINE_DESTROY_MS
      )
        why = '节点掉线';
      else if (r.status === 'ready' && !busy && now - last > idleMs)
        why = `空闲超过 ${this.config.COMPUTE_CLOUD_IDLE_MINUTES} 分钟`;
      if (why)
        await this.destroy(r.id, why).catch((err: unknown) =>
          console.warn('[compute] 销毁云主机失败', (err as Error).message),
        );
    }
  }

  // ------------------------------------------------------------ 可租规格（成员手动租用，§8）

  private regionsCache: { at: number; regions: VultrRegion[] } | null = null;
  private refreshedAt = 0;

  async regions(): Promise<VultrRegion[]> {
    if (this.regionsCache && Date.now() - this.regionsCache.at < PLANS_TTL_MS)
      return this.regionsCache.regions;
    const j = await this.api<{ regions: VultrRegion[] }>('GET', '/regions?per_page=500');
    const regions = j.regions ?? [];
    this.regionsCache = { at: Date.now(), regions };
    return regions;
  }

  /** 为什么现在不能手动租（null = 可以） */
  async rentBlockedReason(hourlyUsd = 0): Promise<string | null> {
    const why = this.disabledReason();
    if (why) return why;
    if ((await this.activeRows()).length >= this.config.COMPUTE_CLOUD_MAX_INSTANCES)
      return `同时在租的实例已达上限（${this.config.COMPUTE_CLOUD_MAX_INSTANCES} 台）`;
    const left = await this.budgetLeft();
    if (left <= 0 || left < hourlyUsd) return '今日云端预算不足一小时的费用';
    return null;
  }

  /**
   * 成员在「可租规格」里手动租一台：不装节点程序，cloud-init 只写入成员的研协 SSH 公钥
   * （不在 Vultr 账号里新建 SSH 密钥对象）。同样带 tag、label 以 srh- 开头，受每日预算约束。
   */
  async rent(
    userId: string,
    input: { plan: string; region: string; label: string; autoDestroyHours: number },
    publicKey: string,
  ): Promise<Row> {
    const plans = await this.plans();
    const p = plans.find((x) => x.id === input.plan);
    if (!p) throw new RentError('没有这个规格（只提供 Intel 套餐）');
    if (p.locations && !p.locations.includes(input.region))
      throw new RentError('这个机房没有该规格');
    const hourly = hourlyOf(p);
    const blocked = await this.rentBlockedReason(hourly);
    if (blocked) throw new RentError(blocked);
    const id = newId('cloudInstance');
    const auto =
      input.autoDestroyHours > 0 ? new Date(Date.now() + input.autoDestroyHours * 3600_000) : null;
    await this.hub.ctx.db.db.insert(computeCloudInstances).values({
      id,
      userId,
      plan: p.id,
      region: input.region,
      status: 'creating',
      hourlyUsd: hourly,
      reason: '成员手动租用',
      manual: true,
      label: input.label,
      vcpus: p.vcpu_count,
      ramMb: p.ram,
      diskGb: p.disk ?? null,
      autoDestroyAt: auto,
    });
    const cloudInit = ['#cloud-config', 'ssh_authorized_keys:', `  - ${publicKey.trim()}`, ''].join(
      '\n',
    );
    try {
      const res = await this.api<{ instance: { id: string } }>('POST', '/instances', {
        region: input.region,
        plan: p.id,
        os_id: this.config.COMPUTE_CLOUD_OS_ID,
        label: `srh-${id}`,
        hostname: `srh-${id.slice(-8).toLowerCase()}`,
        tags: [this.tag],
        user_data: Buffer.from(cloudInit, 'utf8').toString('base64'),
        backups: 'disabled',
        enable_ipv6: false,
        activation_email: false,
      });
      const instanceId = res.instance?.id ?? null;
      if (!instanceId) throw new Error('Vultr 没有返回实例 id');
      await this.update(id, { instanceId, status: 'booting', createdAt: new Date() });
      return (await this.row(id))!;
    } catch (err) {
      await this.update(id, { status: 'failed', error: (err as Error).message.slice(0, 500) });
      throw err;
    }
  }

  /** 读回实例：核对是我们的（tag + label 前缀），否则抛错 */
  private async ours(instanceId: string): Promise<VultrInstance> {
    const got = await this.api<{ instance: VultrInstance }>(
      'GET',
      `/instances/${encodeURIComponent(instanceId)}`,
    );
    const inst = got.instance;
    if (!inst?.tags?.includes(this.tag) || !String(inst.label ?? '').startsWith('srh-'))
      throw new Error(`实例 ${instanceId} 没有 ${this.tag} 标签，拒绝操作`);
    return inst;
  }

  /** 手动租用的实例：读 IP、开机状态；就绪后标记 ready */
  async refreshManual(force = false): Promise<void> {
    if (!force && Date.now() - this.refreshedAt < 10_000) return;
    this.refreshedAt = Date.now();
    const rows = (await this.activeRows()).filter((r) => r.manual && r.instanceId);
    for (const r of rows) {
      try {
        const inst = await this.ours(r.instanceId!);
        const ip = inst.main_ip && inst.main_ip !== '0.0.0.0' ? inst.main_ip : null;
        const ready = inst.status === 'active' && inst.server_status === 'ok' && !!ip;
        const patch: Partial<Row> = { mainIp: ip, power: inst.power_status ?? null };
        if (inst.disk) patch.diskGb = inst.disk;
        if (ready && r.status !== 'ready') {
          patch.status = 'ready';
          patch.readyAt = new Date();
        }
        await this.update(r.id, patch);
        if (ready) await this.onManualReady?.(r.id);
      } catch (err) {
        const msg = (err as Error).message;
        if (/HTTP 404/u.test(msg))
          await this.update(r.id, {
            status: 'destroyed',
            destroyedAt: new Date(),
            reason: `${r.reason}；在 Vultr 上已不存在`,
          });
      }
    }
  }

  /** 实例就绪时回调（hosts 记录补上 IP） */
  onManualReady: ((rowId: string) => Promise<void>) | null = null;

  async action(rowId: string, act: 'reboot' | 'halt' | 'start'): Promise<void> {
    const row = await this.row(rowId);
    if (!row?.instanceId || !ACTIVE.includes(row.status)) throw new RentError('实例不在运行');
    await this.ours(row.instanceId);
    await this.api('POST', `/instances/${encodeURIComponent(row.instanceId)}/${act}`, {});
    await this.update(rowId, { power: act === 'halt' ? 'stopped' : 'running' });
  }

  async setAutoDestroy(rowId: string, hours: number): Promise<void> {
    await this.update(rowId, {
      autoDestroyAt: hours > 0 ? new Date(Date.now() + hours * 3600_000) : null,
    });
  }

  async setLabel(rowId: string, label: string): Promise<void> {
    await this.update(rowId, { label });
  }

  async history(userId: string): Promise<Row[]> {
    return this.hub.ctx.db.db
      .select()
      .from(computeCloudInstances)
      .where(eq(computeCloudInstances.userId, userId))
      .orderBy(desc(computeCloudInstances.createdAt))
      .limit(200);
  }

  async status(userId: string, hostIds = new Map<string, string>()): Promise<ComputeCloudStatus> {
    const rows = await this.hub.ctx.db.db
      .select()
      .from(computeCloudInstances)
      .where(eq(computeCloudInstances.userId, userId))
      .orderBy(computeCloudInstances.createdAt);
    return {
      enabled: this.enabled(),
      provider: this.enabled() ? 'vultr' : null,
      budgetPerDayUsd: this.config.COMPUTE_CLOUD_BUDGET_USD_PER_DAY,
      spentTodayUsd: await this.spentToday(),
      region: this.config.COMPUTE_CLOUD_REGION,
      idleMinutes: this.config.COMPUTE_CLOUD_IDLE_MINUTES,
      instances: rows
        .reverse()
        .slice(0, 50)
        .map((r) => view(r, hostIds.get(r.id) ?? null)),
    };
  }
}
