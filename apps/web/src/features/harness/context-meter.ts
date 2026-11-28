import type { AgentContextUsage } from '@srh/shared';

/** 上下文占用的档位：决定圆环颜色与提示 */
export type ContextLevel = 'ok' | 'high' | 'full';

export interface ContextView {
  /** 占自动压缩线的比例（0–1，可能略超 1） */
  ratio: number;
  /** 圆环显示的百分比（0–100 的整数） */
  percent: number;
  level: ContextLevel;
  /** 离自动压缩还剩多少 tokens（不会小于 0） */
  left: number;
  /** 各部分占压缩线的比例，画分段条用；总和不超过 1 */
  segments: { key: 'system' | 'tools' | 'messages'; tokens: number; share: number }[];
}

/** 70% 起提醒，90% 起下一轮大概率会自动压缩 */
export const HIGH_AT = 0.7;
export const FULL_AT = 0.9;

export function contextView(usage: AgentContextUsage): ContextView {
  const limit = Math.max(1, usage.limit);
  const ratio = Math.max(0, usage.used / limit);
  const level: ContextLevel = ratio >= FULL_AT ? 'full' : ratio >= HIGH_AT ? 'high' : 'ok';
  const estimate = usage.parts.system + usage.parts.tools + usage.parts.messages;
  // 拆分是估算：按估算比例分摊实际用量，分段条加起来与 used 一致
  const scale = estimate > 0 ? Math.min(usage.used, limit) / estimate : 0;
  const segments = (['system', 'tools', 'messages'] as const).map((key) => ({
    key,
    tokens: usage.parts[key],
    share: (usage.parts[key] * scale) / limit,
  }));
  return {
    ratio,
    percent: Math.min(100, Math.round(ratio * 100)),
    level,
    left: Math.max(0, limit - usage.used),
    segments,
  };
}
