import type { LucideIcon } from 'lucide-react';

/** 中英两份文字 */
export interface Bi {
  zh: string;
  en: string;
}

export type Tone = 'user' | 'agent' | 'model' | 'store' | 'service' | 'neutral';
export type Accent = 'accent' | 'success' | 'warning' | 'danger' | 'muted';

/**
 * 流程图节点。坐标是节点中心，设计坐标系 640×360（宽屏）。
 * 窄屏（容器 < 520px）默认把 x、y 对调（转置成 360×640 纵向）；个别节点可用 narrow 指定窄屏坐标。
 */
export interface FlowNode {
  id: string;
  x: number;
  y: number;
  w?: number;
  h?: number;
  label: Bi;
  /** 副标签；可以用 \n 换行（节点自动加高） */
  sub?: Bi;
  tone: Tone;
  icon?: LucideIcon;
  /** 节点右上角的小标签（例如「本地模型」） */
  badge?: { text: Bi; tone: Accent };
  narrow?: { x: number; y: number; w?: number };
}

/** 虚线分组框（例如「Node 服务」里的几个入口） */
export interface FlowGroup {
  id: string;
  x: number;
  y: number;
  w: number;
  h: number;
  label: Bi;
  narrow?: { x: number; y: number; w: number; h: number };
}

export interface FlowEdge {
  id: string;
  from: string;
  to: string;
  label?: Bi;
  dashed?: boolean;
  /** 二次贝塞尔弯曲：控制点离中点的垂直距离（设计坐标） */
  bend?: number;
  /** 窄屏下的弯曲（不填按转置自动换算） */
  narrowBend?: number;
  /** 激活时的颜色（默认强调蓝） */
  tone?: Accent;
  /** 窄屏下不画标签（空间不够、说明里已经讲清楚时） */
  hideNarrowLabel?: boolean;
  /** 标签放在曲线上的位置（0–1，默认 0.5） */
  labelAt?: number;
}

export interface FlowPacket {
  edge: string;
  label?: Bi;
  reverse?: boolean;
  /** 相对步骤开始的延迟（毫秒） */
  delay?: number;
  tone?: Accent;
}

export interface FlowStep {
  caption: Bi;
  nodes: string[];
  edges: string[];
  packets?: FlowPacket[];
  /** 这一步停留的毫秒数（默认 2900） */
  ms?: number;
}

export interface FlowSpec {
  title: Bi;
  nodes: FlowNode[];
  edges: FlowEdge[];
  groups?: FlowGroup[];
  steps: FlowStep[];
  /** 宽屏设计高度（默认 360） */
  height?: number;
  /** 窄屏设计高度（默认 640） */
  narrowHeight?: number;
}
