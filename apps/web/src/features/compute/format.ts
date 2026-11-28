import { HybridTask } from '@srh/shared';
import { taskLabel } from '@/features/hybrid/labels';
import { tr } from '@/lib/i18n';
import type {
  ComputeDecision,
  ComputeGpu,
  ComputeNode,
  ComputePrivacy,
  ComputeService,
  ComputeTier,
} from './types';

/** 设备种类：决定芯片颜色（色板序号）和中文名 */
export type DeviceKind = 'cpu' | 'igpu' | 'npu' | 'dgpu';

export const DEVICE_COLOR: Record<DeviceKind, number> = {
  cpu: 7, // 石板灰
  igpu: 2, // 蓝（Intel Arc）
  npu: 3, // 青
  dgpu: 4, // 绿
};

export function deviceKindLabel(kind: DeviceKind): string {
  switch (kind) {
    case 'cpu':
      return 'CPU';
    case 'igpu':
      return tr('核显');
    case 'npu':
      return 'NPU';
    case 'dgpu':
      return tr('独显');
  }
}

export function isIntegratedGpu(g: ComputeGpu): boolean {
  return /intel/iu.test(g.vendor) || /\barc\b|iris|uhd/iu.test(g.name);
}

/** 显卡按「核显在前、独显在后」排，保留原序号（负载数组按原序号对应） */
export function orderedGpus(gpus: ComputeGpu[]): { gpu: ComputeGpu; index: number }[] {
  return gpus
    .map((gpu, index) => ({ gpu, index }))
    .sort((a, b) => Number(!isIntegratedGpu(a.gpu)) - Number(!isIntegratedGpu(b.gpu)));
}

export function gpuKind(g: ComputeGpu): DeviceKind {
  return isIntegratedGpu(g) ? 'igpu' : 'dgpu';
}

/** GPU 名称精简：去掉厂商前缀里重复的词，避免芯片标签太长 */
export function shortGpuName(g: ComputeGpu): string {
  const name = g.name
    .replace(/\(R\)|\(TM\)|®|™/gu, '')
    .replace(/\s+/gu, ' ')
    .trim();
  if (isIntegratedGpu(g)) return /arc/iu.test(name) ? 'Intel Arc' : 'Intel';
  return name
    .replace(/^NVIDIA\s+(GeForce\s+)?/iu, '')
    .replace(/^AMD\s+Radeon\s+/iu, 'Radeon ')
    .replace(/\s+(Laptop\s+)?GPU$/iu, '');
}

/** 服务运行的设备：OpenVINO 设备名（CPU / GPU / NPU）或 cuda */
export function serviceDeviceKind(node: ComputeNode, device: string | null): DeviceKind {
  const d = (device ?? '').toLowerCase();
  if (d.startsWith('npu')) return 'npu';
  if (d.startsWith('cpu')) return 'cpu';
  if (d.startsWith('cuda') || d.includes('nvidia')) return 'dgpu';
  if (d.startsWith('gpu')) {
    // OpenVINO 的 GPU / GPU.0 指 Intel 显卡；没有 Intel 显卡时就是独显
    const hasIntel = node.hardware?.gpus.some(isIntegratedGpu) ?? false;
    if (d === 'gpu.1') return 'dgpu';
    return hasIntel ? 'igpu' : 'dgpu';
  }
  return 'cpu';
}

/** 服务 / 决策里的设备名：核显、NPU、CPU；独立显卡统一叫 GPU（服务器卡叫「独显」不合适） */
export function serviceDeviceLabel(kind: DeviceKind): string {
  return kind === 'dgpu' ? 'GPU' : deviceKindLabel(kind);
}

export function deviceShortLabel(device: string | null | undefined, node?: ComputeNode): string {
  if (!device) return '';
  if (node) return serviceDeviceLabel(serviceDeviceKind(node, device));
  const d = device.toLowerCase();
  if (d.startsWith('npu')) return 'NPU';
  if (d.startsWith('cpu')) return 'CPU';
  if (d.startsWith('cuda')) return 'GPU';
  if (d.startsWith('gpu')) return tr('核显');
  return device;
}

export function serviceTitle(s: ComputeService): string {
  switch (s.kind) {
    case 'llm':
      return s.model || tr('大模型');
    case 'embedding':
      return s.model ? tr('嵌入 · {model}', { model: s.model }) : tr('嵌入');
    case 'kernel-gateway':
      return tr('Notebook 内核');
  }
}

export function tierLabel(tier: ComputeTier): string {
  return tier === 'pc' ? tr('端') : tier === 'private' ? tr('边') : tr('云');
}

export function tierTitle(tier: ComputeTier): string {
  return tier === 'pc' ? tr('个人 AI PC') : tier === 'private' ? tr('私域算力') : tr('云端');
}

export function tierHint(tier: ComputeTier): string {
  return tier === 'pc'
    ? tr('CPU、核显、NPU 各跑各的，论文原文不出本机')
    : tier === 'private'
      ? tr('学校算力与租用 GPU，数据不出私域')
      : tr('模型 API 与云 GPU，处理复杂推理');
}

export function privacyLabel(p: ComputePrivacy): string {
  return p === 'local-only' ? tr('仅本机') : p === 'private' ? tr('私域可') : tr('可上云');
}

export function privacyTone(p: ComputePrivacy): 'success' | 'accent' | 'neutral' {
  return p === 'local-only' ? 'success' : p === 'private' ? 'accent' : 'neutral';
}

const HYBRID_TASKS = new Set<string>(HybridTask.options);

export function computeTaskLabel(task: string): string {
  if (HYBRID_TASKS.has(task)) return taskLabel(task as HybridTask);
  switch (task) {
    case 'embedding':
    case 'embed':
      return tr('文献语义检索（嵌入）');
    case 'chat':
      return tr('对话');
    case 'kernel':
    case 'notebook':
      return tr('Notebook 内核');
    case 'job':
      return tr('计算任务');
    default:
      return task;
  }
}

export function chosenLabel(d: ComputeDecision): string {
  if (d.chosen.kind === 'cloud') return tr('云端模型');
  return d.chosen.nodeName || d.chosen.nodeId || tr('未知节点');
}

export function fmtMs(ms: number | null | undefined): string {
  if (ms == null) return '—';
  return ms >= 1000 ? `${(ms / 1000).toFixed(1)} s` : `${Math.round(ms)} ms`;
}

/** 任务时长：90 s → 1 分 30 秒 */
export function fmtDuration(ms: number | null | undefined): string {
  if (ms == null || ms < 0) return '—';
  if (ms < 60_000) return fmtMs(ms);
  const s = Math.round(ms / 1000);
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  return h ? tr('{h} 小时 {m} 分', { h, m }) : tr('{m} 分 {s} 秒', { m, s: s % 60 });
}

export function fmtPct(v: number | null | undefined): string {
  return v == null ? '—' : `${Math.round(v)}%`;
}

export function fmtClock(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  const p = (n: number) => String(n).padStart(2, '0');
  return `${p(d.getHours())}:${p(d.getMinutes())}:${p(d.getSeconds())}`;
}

export function isToday(iso: string, now = new Date()): boolean {
  const d = new Date(iso);
  return (
    d.getFullYear() === now.getFullYear() &&
    d.getMonth() === now.getMonth() &&
    d.getDate() === now.getDate()
  );
}

export interface DeviceCounts {
  cpu: number;
  igpu: number;
  npu: number;
  dgpu: number;
}

export function countDevices(nodes: ComputeNode[]): DeviceCounts {
  const c: DeviceCounts = { cpu: 0, igpu: 0, npu: 0, dgpu: 0 };
  for (const n of nodes) {
    if (n.status !== 'online' || !n.hardware) continue;
    if (n.hardware.cpu) c.cpu += 1;
    if (n.hardware.npu) c.npu += 1;
    for (const g of n.hardware.gpus) c[gpuKind(g)] += 1;
  }
  return c;
}

export function nodeOsLabel(os: string | null): string {
  if (!os) return '';
  const o = os.toLowerCase();
  if (o.startsWith('win') || o.includes('windows')) return 'Windows';
  if (o.startsWith('linux') || /ubuntu|debian|centos|rocky|red hat|linux/u.test(o)) return 'Linux';
  if (o.startsWith('darwin') || o.startsWith('mac')) return 'macOS';
  return os;
}
