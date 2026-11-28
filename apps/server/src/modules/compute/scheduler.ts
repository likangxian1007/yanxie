import type {
  ComputeDecisionCandidate,
  ComputeLoad,
  ComputePrivacy,
  ComputeServiceKind,
  ComputeTier,
} from '@srh/shared';

/**
 * 调度器（docs/compute.md §3）：纯函数，不碰网络和数据库，便于测试与解释。
 * 输入是一组候选算力（.env 本机模型 + 在线节点）的快照，输出按分数排好的可用候选，
 * 以及每个候选的分数或被排除的原因（写进决策日志）。
 */

/** 一个候选算力的快照 */
export interface SchedCandidate {
  id: string;
  name: string;
  tier: ComputeTier;
  online: boolean;
  /** 离线 / 探活失败时的说明 */
  downReason?: string | null;
  services: { kind: ComputeServiceKind; model: string | null; device: string | null }[];
  load: ComputeLoad | null;
  /** 主站正在发给它、还没结束的请求数 */
  queue: number;
  /** 实测平均输出速度（tokens/s） */
  tps: number | null;
  /** 刚失败，冷却到这个时间点（ms） */
  coolUntil?: number;
}

export interface SchedInput {
  service: 'llm' | 'embedding';
  privacy: ComputePrivacy;
  preferLocal: boolean;
  candidates: SchedCandidate[];
  now?: number;
}

export interface SchedPick {
  candidate: SchedCandidate;
  device: string | null;
  model: string | null;
  score: number;
}

export interface SchedResult {
  /** 可用的候选，分数从高到低 */
  ordered: SchedPick[];
  /** 全部候选（含被排除的），写进决策日志 */
  report: ComputeDecisionCandidate[];
}

/** 每个节点同时处理的推理请求上限，超过就算「排队已满」 */
export const MAX_QUEUE = 4;
/** 一次调用最多依次尝试几个本地候选，再往后就回退云端 */
export const MAX_ATTEMPTS = 3;

/** 隐私级别允许的层：仅本机 = 端；私域 = 端 + 边；可上云 = 全部 */
export function tierAllowed(privacy: ComputePrivacy, tier: ComputeTier): boolean {
  if (privacy === 'local-only') return tier === 'pc';
  if (privacy === 'private') return tier !== 'cloud';
  return true;
}

const TIER_LABEL: Record<ComputeTier, string> = {
  pc: '个人电脑',
  private: '私域算力',
  cloud: '公有云',
};
const PRIVACY_LABEL: Record<ComputePrivacy, string> = {
  'local-only': '仅本机',
  private: '私域可',
  'cloud-ok': '可上云',
};

export function privacyLabel(p: ComputePrivacy): string {
  return PRIVACY_LABEL[p];
}

/** 没有实测速度时按设备估一个（tokens/s），只用来排序 */
export function estimateTps(device: string | null): number {
  const d = (device ?? '').toUpperCase();
  if (d.includes('NPU')) return 12;
  if (d.includes('GPU') || d.includes('CUDA') || d.includes('ARC')) return 20;
  return 6;
}

function busyFraction(load: ComputeLoad | null, device: string | null): number {
  if (!load) return 0;
  const d = (device ?? '').toUpperCase();
  let pct: number | null;
  if (d.includes('NPU')) pct = load.npu;
  else if (d.includes('GPU') || d.includes('CUDA') || d.includes('ARC')) {
    const utils = load.gpu.map((g) => g.util).filter((x): x is number => x !== null);
    pct = utils.length ? Math.max(...utils) : null;
  } else pct = load.cpu;
  return Math.min(Math.max(pct ?? 0, 0), 100) / 100;
}

export function schedule(input: SchedInput): SchedResult {
  const now = input.now ?? Date.now();
  const report: ComputeDecisionCandidate[] = [];
  const ordered: SchedPick[] = [];
  for (const c of input.candidates) {
    const reject = (why: string) =>
      report.push({ nodeId: c.id, name: c.name, score: null, rejected: why });
    if (!c.online) {
      reject(c.downReason ? `离线：${c.downReason}` : '离线');
      continue;
    }
    const svc = c.services.find((s) => s.kind === input.service);
    if (!svc) {
      reject(input.service === 'llm' ? '没有大模型服务' : '没有嵌入模型服务');
      continue;
    }
    if (!tierAllowed(input.privacy, c.tier)) {
      reject(`${TIER_LABEL[c.tier]}不满足「${PRIVACY_LABEL[input.privacy]}」`);
      continue;
    }
    if (c.coolUntil && c.coolUntil > now) {
      reject('刚调用失败，冷却中');
      continue;
    }
    if (c.queue >= MAX_QUEUE) {
      reject('排队已满');
      continue;
    }
    const base = c.tps ?? estimateTps(svc.device);
    let score = (base / (1 + c.queue)) * (1 - busyFraction(c.load, svc.device) / 2);
    if (input.preferLocal && c.tier === 'pc') score *= 1.2;
    score = Math.round(score * 10) / 10;
    report.push({ nodeId: c.id, name: c.name, score });
    ordered.push({ candidate: c, device: svc.device, model: svc.model, score });
  }
  // 分数相同按原顺序（.env 本机模型在前）
  ordered.sort((a, b) => b.score - a.score);
  return { ordered: ordered.slice(0, MAX_ATTEMPTS), report };
}
