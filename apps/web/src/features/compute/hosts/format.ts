import type { ComputeCloudInstance, ComputeHost, ComputePlanOffer } from '@srh/shared';
import type { BadgeTone } from '@/components/ui';
import { tr } from '@/lib/i18n';

export function fmtUsd(v: number | null | undefined, digits?: number): string {
  if (v == null) return '—';
  const d = digits ?? (v < 1 ? 3 : 2);
  return `$${v.toFixed(d)}`;
}

export function fmtMb(mb: number | null | undefined): string {
  if (mb == null) return '—';
  if (mb >= 1024) {
    const g = mb / 1024;
    return `${Number.isInteger(g) ? g : g.toFixed(1)} GB`;
  }
  return `${mb} MB`;
}

export function fmtBytes(b: number | null | undefined): string {
  if (b == null) return '—';
  if (b < 1024) return `${b} B`;
  const units = ['KB', 'MB', 'GB', 'TB'];
  let v = b / 1024;
  let i = 0;
  while (v >= 1024 && i < units.length - 1) {
    v /= 1024;
    i++;
  }
  return `${v < 10 ? v.toFixed(1) : Math.round(v)} ${units[i]}`;
}

export function fmtUptime(sec: number | null | undefined): string {
  if (sec == null) return '—';
  const d = Math.floor(sec / 86400);
  const h = Math.floor((sec % 86400) / 3600);
  const m = Math.floor((sec % 3600) / 60);
  if (d) return tr('{d} 天 {h} 小时', { d, h });
  if (h) return tr('{h} 小时 {m} 分', { h, m });
  return tr('{m} 分钟', { m });
}

/** 开机至今（或到销毁） */
export function runningMs(i: ComputeCloudInstance, now = Date.now()): number {
  const end = i.destroyedAt ? new Date(i.destroyedAt).getTime() : now;
  return Math.max(0, end - new Date(i.createdAt).getTime());
}

export function fmtSpan(ms: number): string {
  const s = Math.floor(ms / 1000);
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  if (h) return tr('{h} 小时 {m} 分', { h, m });
  if (m) return tr('{m} 分钟', { m });
  return tr('{s} 秒', { s });
}

/** 公网 IP 默认打码：只露第一段 */
export function maskIp(ip: string | null | undefined): string {
  if (!ip) return '—';
  if (ip.includes(':')) return `${ip.split(':')[0]}:••••`;
  const [a] = ip.split('.');
  return `${a}.•••.•••.•••`;
}

export function familyLabel(f: ComputePlanOffer['family']): string {
  switch (f) {
    case 'vc2':
      return tr('通用型');
    case 'vhf':
      return tr('高频型');
    case 'vhp':
      return tr('高性能型');
  }
}

export function instanceStatusLabel(s: ComputeCloudInstance['status']): string {
  switch (s) {
    case 'creating':
      return tr('创建中');
    case 'booting':
      return tr('开机中');
    case 'ready':
      return tr('运行中');
    case 'destroying':
      return tr('销毁中');
    case 'destroyed':
      return tr('已销毁');
    case 'failed':
      return tr('失败');
  }
}

export const INSTANCE_TONE: Record<ComputeCloudInstance['status'], BadgeTone> = {
  creating: 'accent',
  booting: 'accent',
  ready: 'success',
  destroying: 'warning',
  destroyed: 'neutral',
  failed: 'danger',
};

export function isLive(s: ComputeCloudInstance['status']): boolean {
  return s === 'creating' || s === 'booting' || s === 'ready';
}

export function categoryLabel(c: ComputeHost['category']): string {
  switch (c) {
    case 'school':
      return tr('学校算力');
    case 'server':
      return tr('自有服务器');
    case 'cloud':
      return tr('云主机');
  }
}

export function authLabel(a: ComputeHost['authType']): string {
  switch (a) {
    case 'srh-key':
      return tr('研协密钥');
    case 'password':
      return tr('密码');
    case 'private-key':
      return tr('私钥');
  }
}

/** 主机能不能连（云主机要开机完成） */
export function hostReachable(h: ComputeHost): boolean {
  if (h.kind === 'vultr') return h.cloud?.status === 'ready' && !!h.host;
  return !!h.host;
}

/** 规格的地区：Vultr 机房代码 → 城市（读不到时用代码） */
export function regionName(
  id: string,
  regions: { id: string; city: string; country: string }[],
): string {
  const r = regions.find((x) => x.id === id);
  return r ? `${r.city}` : id.toUpperCase();
}
