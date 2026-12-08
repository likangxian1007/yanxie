import {
  ANIM_EFFECTS,
  DEFAULT_ANIM_DUR,
  DIRECTIONAL_EFFECTS,
  buildSteps,
  planMotionAnims,
  slideTopBlocks,
  type AnimEffect,
  type AnimKind,
  type BuildStep,
  type MotionDir,
  type SlideAnim,
  type SlideMotionSpec,
  type SlideTransition,
} from '@srh/shared';
import type { PlaceholderKind, SlideElement } from '../model/types';

/**
 * 动画面板用到的纯函数：排序、增删改、放映步骤编号（列表序号 / 画布角标）、一键动画预设。
 * 不依赖 Yjs / DOM，写入由调用方用 setSlideAnims 整体替换。
 */

/** 规划 / 预设只需要元素的这几项 */
export interface AnimElementInfo {
  id: string;
  type: string;
  ph: PlaceholderKind | null;
  x: number;
  y: number;
  /** 文字的顶层段落数（没有文字为 0） */
  paras: number;
}

export function elementInfo(el: SlideElement): AnimElementInfo {
  return {
    id: el.id,
    type: el.type,
    ph: el.ph,
    x: el.x,
    y: el.y,
    paras: el.type === 'text' || el.type === 'shape' ? slideTopBlocks(el.doc) : 0,
  };
}

/** 元素 id → 段落数（buildSteps 的 paraCount） */
export function paraCounter(els: readonly AnimElementInfo[]): (id: string) => number {
  const m = new Map(els.map((e) => [e.id, e.paras]));
  return (id) => m.get(id) ?? 0;
}

/** 只有文本框 / 形状可以按段落播放 */
export const canByPara = (type: string) => type === 'text' || type === 'shape';

export const isDirectional = (effect: string) => DIRECTIONAL_EFFECTS.includes(effect);

/** 方向效果的默认方向：进入从下往上，退出往下走 */
export const defaultDir = (kind: AnimKind): MotionDir => (kind === 'out' ? 'down' : 'up');

/** 时长 / 延迟下拉的候选值：当前值不在列表里时补进去（例如 agent 写入的 0.45 秒），升序 */
export function secondsOptions(list: readonly number[], current: number): number[] {
  const v = Math.round(current * 100) / 100;
  return list.includes(v) ? [...list] : [...list, v].sort((a, b) => a - b);
}

/** 0.5 → 「0.5」，1 → 「1」，0.12 → 「0.12」 */
export const fmtSeconds = (v: number) => String(Math.round(v * 100) / 100);

// ---------------------------------------------------------------- 增删改、排序

/** 把 from 位置的动画挪到 to（越界时夹到首尾）；位置不变时原样返回 */
export function moveAnim(anims: readonly SlideAnim[], from: number, to: number): SlideAnim[] {
  const t = Math.max(0, Math.min(anims.length - 1, to));
  if (from < 0 || from >= anims.length || from === t) return [...anims];
  const next = [...anims];
  const [a] = next.splice(from, 1);
  if (a) next.splice(t, 0, a);
  return next;
}

export function removeAnim(anims: readonly SlideAnim[], id: string): SlideAnim[] {
  return anims.filter((a) => a.id !== id);
}

/**
 * 改一条动画。换效果时：新效果不属于这一类就退回这一类的第一个；
 * 不需要方向的效果去掉 dir，需要方向却没有时补上默认方向。
 */
export function patchAnim(
  anims: readonly SlideAnim[],
  id: string,
  patch: Partial<Omit<SlideAnim, 'id' | 'el'>>,
): SlideAnim[] {
  return anims.map((a) => {
    if (a.id !== id) return a;
    const next: SlideAnim = { ...a, ...patch };
    const pool = ANIM_EFFECTS[next.kind] as readonly string[];
    if (!pool.includes(next.effect)) next.effect = pool[0] as AnimEffect;
    if (!isDirectional(next.effect)) delete next.dir;
    else if (!next.dir) next.dir = defaultDir(next.kind);
    if (next.by !== 'para') delete next.by;
    return next;
  });
}

/**
 * 给选中的几个元素各加一条动画，接在末尾：第一条单击开始，其余与它同时（一起选中的东西一起动）。
 */
export function createAnims(
  elIds: readonly string[],
  kind: AnimKind,
  effect: AnimEffect,
  makeId: () => string,
): SlideAnim[] {
  return elIds.map((el, i) => {
    const a: SlideAnim = {
      id: makeId(),
      el,
      kind,
      effect,
      trigger: i === 0 ? 'click' : 'with',
      dur: effect === 'appear' ? 0.01 : DEFAULT_ANIM_DUR,
      delay: 0,
    };
    if (isDirectional(effect)) a.dir = defaultDir(kind);
    return a;
  });
}

// ---------------------------------------------------------------- 步骤编号

/** 第 s 步显示的编号：进入页面自动播放的那一步是 0，单击的从 1 开始（与 PowerPoint 一致） */
export function stepNumber(steps: readonly BuildStep[], s: number): number {
  return steps[0]?.auto ? s : s + 1;
}

export interface AnimRow {
  anim: SlideAnim;
  /** 显示编号（见 stepNumber）：这条动画开始的那一步 */
  step: number;
  /** 按段落单击时会跨几步：最后一步的编号 */
  lastStep: number;
  /** 这一步的第一条（列表里显示编号；否则显示「与上一条同一步」的连接线） */
  lead: boolean;
}

/** 列表每一行的步骤编号 */
export function animRows(
  anims: readonly SlideAnim[],
  paraCount: (el: string) => number,
): AnimRow[] {
  const steps = buildSteps(anims, paraCount);
  const first = new Map<string, number>();
  const last = new Map<string, number>();
  steps.forEach((s, i) => {
    const n = stepNumber(steps, i);
    for (const it of s.items) {
      if (!first.has(it.anim.id)) first.set(it.anim.id, n);
      last.set(it.anim.id, n);
    }
  });
  const rows: AnimRow[] = [];
  for (const a of anims) {
    const step = first.get(a.id) ?? 0;
    const prev = rows[rows.length - 1];
    rows.push({
      anim: a,
      step,
      lastStep: last.get(a.id) ?? step,
      lead: !prev || prev.lastStep !== step,
    });
  }
  return rows;
}

/** 画布角标：元素 id → 「1」「1,3」「2–4」（同一元素出现在哪几步） */
export function animBadges(
  anims: readonly SlideAnim[],
  paraCount: (el: string) => number,
): Map<string, string> {
  const steps = buildSteps(anims, paraCount);
  const nums = new Map<string, number[]>();
  steps.forEach((s, i) => {
    const n = stepNumber(steps, i);
    for (const it of s.items) {
      const list = nums.get(it.anim.el) ?? [];
      if (list[list.length - 1] !== n) list.push(n);
      nums.set(it.anim.el, list);
    }
  });
  const out = new Map<string, string>();
  nums.forEach((list, el) => out.set(el, compactNumbers(list)));
  return out;
}

/** [1,2,3,5] → 「1–3,5」 */
export function compactNumbers(list: readonly number[]): string {
  const parts: string[] = [];
  let i = 0;
  while (i < list.length) {
    let j = i;
    while (j + 1 < list.length && list[j + 1] === list[j]! + 1) j += 1;
    parts.push(j - i >= 2 ? `${list[i]}–${list[j]}` : list.slice(i, j + 1).join(','));
    i = j + 1;
  }
  return parts.join(',');
}

// ---------------------------------------------------------------- 一键动画

/** 动效风格：切换 + 进入方式成套给出（参数见 premium-motion skill：克制、短位移、同一套曲线） */
export type AnimLook = 'launch' | 'academic' | 'data' | 'minimal';
export type AnimPreset = 'build' | 'enter' | AnimLook | 'clear';

export const ANIM_LOOKS: readonly AnimLook[] = ['launch', 'academic', 'data', 'minimal'];

const PRESET_SPECS: Record<Exclude<AnimPreset, 'clear'>, SlideMotionSpec> = {
  // 逐条出现：正文按段落单击上浮
  build: { build: { effect: 'rise' } },
  // 依次浮现：进入页面后全部元素自动上浮，错开 0.08 秒
  enter: { enter: { effect: 'rise' } },
  // 发布会：景深切换；标题模糊聚焦，正文单击逐段上浮
  launch: {
    transition: { type: 'zoom', dur: 0.7 },
    enter: { effect: 'blur' },
    build: { effect: 'rise' },
  },
  // 学术：同向推入；正文单击逐段淡入，不用模糊
  academic: {
    transition: { type: 'push', dur: 0.6, dir: 'left' },
    build: { effect: 'fade' },
  },
  // 数据揭示：软边擦除切换；标题淡入，图表和正文单击从左向右揭示
  data: {
    transition: { type: 'wipe', dur: 0.8, dir: 'right' },
    enter: { effect: 'fade' },
    build: { effect: 'wipe', dir: 'right' },
  },
  // 极简：带一点模糊的交叉淡化；全部元素自动轻淡入
  minimal: {
    transition: { type: 'fade', dur: 0.45 },
    enter: { effect: 'fade' },
  },
};

/** 预设附带的页面切换（逐条出现 / 依次浮现 / 清除不改切换，返回 undefined） */
export function presetTransition(preset: AnimPreset): SlideTransition | undefined {
  if (preset === 'build' || preset === 'enter' || preset === 'clear') return undefined;
  return PRESET_SPECS[preset].transition ?? undefined;
}

/** 阅读顺序：从上到下（8pt 以内算同一行），同一行从左到右 */
function readingOrder(els: readonly AnimElementInfo[]): AnimElementInfo[] {
  return [...els].sort((a, b) => Math.round(a.y / 8) - Math.round(b.y / 8) || a.x - b.x);
}

/** 一页的预设动画（整体替换这一页原有的动画） */
export function presetAnims(
  preset: AnimPreset,
  els: readonly AnimElementInfo[],
  makeId: () => string,
): SlideAnim[] {
  if (preset === 'clear') return [];
  const planned = planMotionAnims(
    PRESET_SPECS[preset],
    readingOrder(els).map((e) => ({ key: e.id, ph: e.ph, type: e.type, paras: e.paras })),
  );
  return planned.map(({ key, ...a }) => ({ ...a, id: makeId(), el: key }));
}
