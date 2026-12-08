import { tr } from './i18n';
/**
 * 幻灯片动画：页面切换（transition）与元素动画（anims）的数据模型、规整、排序成「放映步骤」，
 * 以及 Markdown 指令（`<!-- transition: morph -->`、`<!-- build: rise -->` …）的解析。
 * 前端编辑器 / 放映 / 导出 PPTX、服务端 agent 写入共用这一份。纯函数，不依赖 Yjs / DOM。
 *
 * 存储（页 Y.Map 上的两个普通值，整体替换写入）：
 *   transition: { type, dur, dir? }                       进入这一页时的切换效果
 *   anims: Array<{ id, el, kind, effect, trigger, dur, delay, dir?, by? }>   按数组顺序播放
 *
 * 播放规则（与 PowerPoint 一致）：
 *   - trigger = click：单击开始；with：与上一个同时开始；after：上一个结束后开始。
 *   - 第一个动画不是 click 时，进入这一页就自动播放（第 0 步）。
 *   - by = para（只对文本 / 形状）：按段落逐个出现；click 触发时每段要单击一次，with / after 时自动错开。
 *   - 有进入动画的元素在播放前不可见；退出动画播完后不可见；强调动画播完回到原样。
 *   - morph（平滑）切换：前后两页「同一个」元素（同 id、同名且名字以 !! 开头、同一张图片、同样的文字）
 *     从旧位置 / 大小平滑移动到新位置，其余元素淡入淡出（对应 PowerPoint 的「平滑」切换）。
 */

// ---------------------------------------------------------------- 类型

export const SLIDE_TRANSITIONS = [
  'none',
  'fade',
  'push',
  'wipe',
  'cover',
  'zoom',
  'flip',
  'blur',
  'morph',
] as const;
export type SlideTransitionType = (typeof SLIDE_TRANSITIONS)[number];

export const MOTION_DIRS = ['left', 'right', 'up', 'down'] as const;
export type MotionDir = (typeof MOTION_DIRS)[number];

export interface SlideTransition {
  type: SlideTransitionType;
  /** 秒 */
  dur: number;
  /** push / wipe / cover / flip 的方向：新页从哪边来（left = 从右往左推进） */
  dir?: MotionDir;
}

export type AnimKind = 'in' | 'emph' | 'out';
export const ANIM_EFFECTS = {
  in: ['appear', 'fade', 'rise', 'fly', 'zoom', 'pop', 'wipe', 'blur', 'drop', 'spin-in'],
  emph: ['pulse', 'grow', 'wobble', 'spin', 'flash'],
  out: ['fade', 'sink', 'fly', 'zoom', 'wipe', 'blur'],
} as const satisfies Record<AnimKind, readonly string[]>;
export type AnimEffect =
  | (typeof ANIM_EFFECTS.in)[number]
  | (typeof ANIM_EFFECTS.emph)[number]
  | (typeof ANIM_EFFECTS.out)[number];

/** 需要方向的效果 */
export const DIRECTIONAL_EFFECTS: readonly string[] = ['fly', 'wipe'];

export type AnimTrigger = 'click' | 'with' | 'after';

export interface SlideAnim {
  id: string;
  /** 元素 id */
  el: string;
  kind: AnimKind;
  effect: AnimEffect;
  trigger: AnimTrigger;
  /** 秒 */
  dur: number;
  /** 秒 */
  delay: number;
  dir?: MotionDir;
  /** all：整个元素；para：按段落 */
  by?: 'all' | 'para';
}

export const DEFAULT_TRANSITION_DUR = 0.7;
export const DEFAULT_ANIM_DUR = 0.6;
export const MAX_ANIMS_PER_SLIDE = 60;

// ---------------------------------------------------------------- 文案

export function transitionLabel(t: SlideTransitionType): string {
  switch (t) {
    case 'none':
      return tr('无');
    case 'fade':
      return tr('淡入');
    case 'push':
      return tr('推入');
    case 'wipe':
      return tr('擦除');
    case 'cover':
      return tr('覆盖');
    case 'zoom':
      return tr('缩放');
    case 'flip':
      return tr('翻转');
    case 'blur':
      return tr('模糊');
    case 'morph':
      return tr('平滑');
  }
}

export function effectLabel(kind: AnimKind, e: AnimEffect): string {
  const m: Record<string, string> = {
    appear: tr('出现'),
    fade: kind === 'out' ? tr('淡出') : tr('淡入'),
    rise: tr('上浮'),
    sink: tr('下沉'),
    fly: kind === 'out' ? tr('飞出') : tr('飞入'),
    zoom: kind === 'out' ? tr('缩小消失') : tr('放大'),
    pop: tr('弹出'),
    wipe: tr('擦除'),
    blur: kind === 'out' ? tr('模糊消失') : tr('模糊聚焦'),
    drop: tr('坠落回弹'),
    'spin-in': tr('旋转进入'),
    pulse: tr('脉冲'),
    grow: tr('放大强调'),
    wobble: tr('摇摆'),
    spin: tr('陀螺旋'),
    flash: tr('闪烁'),
  };
  return m[e] ?? e;
}

export function kindLabel(k: AnimKind): string {
  return k === 'in' ? tr('进入') : k === 'emph' ? tr('强调') : tr('退出');
}

export function dirLabel(d: MotionDir): string {
  return d === 'left'
    ? tr('自右向左')
    : d === 'right'
      ? tr('自左向右')
      : d === 'up'
        ? tr('自下而上')
        : tr('自上而下');
}

export function triggerLabel(t: AnimTrigger): string {
  return t === 'click' ? tr('单击时') : t === 'with' ? tr('与上一动画同时') : tr('上一动画之后');
}

// ---------------------------------------------------------------- 规整（读文档里的值）

function num(v: unknown, d: number, min: number, max: number): number {
  const n = typeof v === 'number' && Number.isFinite(v) ? v : d;
  return Math.min(max, Math.max(min, n));
}

function isDir(v: unknown): v is MotionDir {
  return typeof v === 'string' && (MOTION_DIRS as readonly string[]).includes(v);
}

export function isEffectOf(kind: AnimKind, e: unknown): e is AnimEffect {
  return typeof e === 'string' && (ANIM_EFFECTS[kind] as readonly string[]).includes(e);
}

export function normalizeTransition(v: unknown): SlideTransition | null {
  if (!v || typeof v !== 'object') return null;
  const o = v as Record<string, unknown>;
  const type = o.type;
  if (typeof type !== 'string' || !(SLIDE_TRANSITIONS as readonly string[]).includes(type))
    return null;
  if (type === 'none') return null;
  const t: SlideTransition = {
    type: type as SlideTransitionType,
    dur: num(o.dur, DEFAULT_TRANSITION_DUR, 0.1, 5),
  };
  if (isDir(o.dir)) t.dir = o.dir;
  return t;
}

export function normalizeAnim(v: unknown, i = 0): SlideAnim | null {
  if (!v || typeof v !== 'object') return null;
  const o = v as Record<string, unknown>;
  if (typeof o.el !== 'string' || !o.el) return null;
  const kind: AnimKind = o.kind === 'emph' || o.kind === 'out' ? o.kind : 'in';
  const effect = isEffectOf(kind, o.effect) ? o.effect : kind === 'emph' ? 'pulse' : 'fade';
  const trigger: AnimTrigger = o.trigger === 'with' || o.trigger === 'after' ? o.trigger : 'click';
  const a: SlideAnim = {
    id: typeof o.id === 'string' && o.id ? o.id : `a${i}`,
    el: o.el,
    kind,
    effect,
    trigger,
    dur: num(o.dur, DEFAULT_ANIM_DUR, 0.05, 10),
    delay: num(o.delay, 0, 0, 30),
  };
  if (isDir(o.dir)) a.dir = o.dir;
  if (o.by === 'para') a.by = 'para';
  return a;
}

/** 读页上的 anims：去掉坏数据；existing 给出时去掉指向已删除元素的动画 */
export function normalizeAnims(v: unknown, existing?: ReadonlySet<string>): SlideAnim[] {
  if (!Array.isArray(v)) return [];
  const out: SlideAnim[] = [];
  const ids = new Set<string>();
  v.slice(0, MAX_ANIMS_PER_SLIDE).forEach((x, i) => {
    const a = normalizeAnim(x, i);
    if (!a || (existing && !existing.has(a.el))) return;
    let id = a.id;
    while (ids.has(id)) id = `${id}_`;
    ids.add(id);
    out.push({ ...a, id });
  });
  return out;
}

// ---------------------------------------------------------------- 放映步骤

/** 一个具体要播放的目标：整个元素，或元素里的第 para 段 */
export interface AnimTarget {
  el: string;
  /** null = 整个元素 */
  para: number | null;
}

export interface TimedAnim {
  anim: SlideAnim;
  target: AnimTarget;
  /** 相对这一步开始的秒数 */
  start: number;
}

export interface BuildStep {
  /** auto = 进入页面时自动播放（只可能是第 0 步） */
  auto: boolean;
  items: TimedAnim[];
  /** 这一步全部播完的秒数 */
  end: number;
}

/**
 * anims → 放映步骤。paraCount(elId) 返回元素的段落数（by=para 时展开），没有文字时返回 0。
 */
export function buildSteps(
  anims: readonly SlideAnim[],
  paraCount: (el: string) => number = () => 1,
): BuildStep[] {
  // 先把 by=para 展开成逐段的「虚拟动画」：click 的每段各占一次单击，with/after 的后续段自动错开
  type Unit = { anim: SlideAnim; target: AnimTarget; trigger: AnimTrigger; delay: number };
  const units: Unit[] = [];
  for (const a of anims) {
    const n = a.by === 'para' ? paraCount(a.el) : 0;
    if (a.by === 'para' && n > 1) {
      for (let p = 0; p < n; p += 1) {
        units.push({
          anim: a,
          target: { el: a.el, para: p },
          trigger: p === 0 ? a.trigger : a.trigger === 'click' ? 'click' : 'with',
          // with 的起点是上一段的开始，所以后续段只加一个固定间隔（不按 p 累乘，也不重复加 delay）
          delay: p === 0 ? a.delay : a.trigger === 'click' ? 0 : Math.min(0.1, a.dur * 0.25),
        });
      }
    } else {
      units.push({ anim: a, target: { el: a.el, para: null }, trigger: a.trigger, delay: a.delay });
    }
  }
  const steps: BuildStep[] = [];
  let cur: BuildStep | null = null;
  let prevStart = 0;
  let prevEnd = 0;
  for (const u of units) {
    if (!cur || u.trigger === 'click') {
      cur = { auto: !cur && u.trigger !== 'click', items: [], end: 0 };
      steps.push(cur);
      prevStart = 0;
      prevEnd = 0;
    }
    const base = u.trigger === 'after' ? prevEnd : prevStart;
    const start = base + u.delay;
    cur.items.push({ anim: u.anim, target: u.target, start });
    prevStart = start;
    prevEnd = start + u.anim.dur;
    cur.end = Math.max(cur.end, prevEnd);
  }
  return steps;
}

export type TargetKey = string;
export const targetKey = (t: AnimTarget): TargetKey =>
  t.para === null ? t.el : `${t.el}#${t.para}`;

/**
 * 播放完前 done 步后，各目标是否可见（只列出被动画影响的目标；没列出的始终可见）。
 * 段落目标：元素级动画也会影响段落的可见性，取二者都可见。
 */
export function visibilityAt(steps: readonly BuildStep[], done: number): Map<TargetKey, boolean> {
  const vis = new Map<TargetKey, boolean>();
  // 初始：有进入动画的目标，第一个动作是进入时初始不可见
  const first = new Map<TargetKey, AnimKind>();
  for (const s of steps)
    for (const it of s.items) {
      const k = targetKey(it.target);
      if (!first.has(k) && it.anim.kind !== 'emph') first.set(k, it.anim.kind);
    }
  for (const [k, kind] of first) vis.set(k, kind !== 'in');
  for (let i = 0; i < Math.min(done, steps.length); i += 1) {
    for (const it of steps[i]!.items) {
      if (it.anim.kind === 'emph') continue;
      vis.set(targetKey(it.target), it.anim.kind === 'in');
    }
  }
  return vis;
}

// ---------------------------------------------------------------- Markdown 指令

/** 一页的动画指令（Markdown 注释、front-matter，或 SlideInput 的同名字段） */
export interface SlideMotionSpec {
  transition?: SlideTransition | null;
  /** 正文按段落逐个出现（单击） */
  build?: { effect: AnimEffect; dir?: MotionDir } | null;
  /** 进入页面时其余元素自动依次出现 */
  enter?: { effect: AnimEffect; dir?: MotionDir } | null;
  /** 背景：颜色 / 渐变 / 图片 */
  bg?: SlideBgSpec | null;
}

export type SlideBgSpec =
  | { type: 'color'; color: string }
  | { type: 'gradient'; angle: number; stops: Array<{ pos: number; color: string }> }
  | { type: 'image'; src: string };

export const MOTION_DIRECTIVES = ['transition', 'build', 'enter', 'animate', 'bg', 'background'];

const DIR_WORDS: Record<string, MotionDir> = {
  left: 'left',
  right: 'right',
  up: 'up',
  down: 'down',
  top: 'down',
  bottom: 'up',
  左: 'left',
  右: 'right',
  上: 'up',
  下: 'down',
};

const TRANSITION_ALIASES: Record<string, SlideTransitionType> = {
  morph: 'morph',
  smooth: 'morph',
  'magic-move': 'morph',
  magicmove: 'morph',
  平滑: 'morph',
  fade: 'fade',
  'fade-out': 'fade',
  dissolve: 'fade',
  淡入: 'fade',
  push: 'push',
  slide: 'push',
  'slide-left': 'push',
  'slide-right': 'push',
  'slide-up': 'push',
  'slide-down': 'push',
  推入: 'push',
  wipe: 'wipe',
  reveal: 'wipe',
  擦除: 'wipe',
  cover: 'cover',
  覆盖: 'cover',
  zoom: 'zoom',
  'zoom-in': 'zoom',
  缩放: 'zoom',
  flip: 'flip',
  cube: 'flip',
  翻转: 'flip',
  blur: 'blur',
  模糊: 'blur',
  none: 'none',
  无: 'none',
};

function words(v: string): string[] {
  return v
    .replace(/["']/gu, '')
    .split(/[\s,，]+/u)
    .map((w) => w.trim().toLowerCase())
    .filter(Boolean);
}

function secondsOf(w: string): number | null {
  const m = /^(\d+(?:\.\d+)?)(ms|s)?$/u.exec(w);
  if (!m) return null;
  const n = Number(m[1]);
  return m[2] === 'ms' ? n / 1000 : n;
}

/** `morph` / `push left 0.8s` / `slide-up` → 切换；不认识的返回 undefined */
export function parseTransitionDirective(v: string): SlideTransition | null | undefined {
  const ws = words(v);
  if (!ws.length) return undefined;
  const type = TRANSITION_ALIASES[ws[0]!];
  if (!type) return undefined;
  if (type === 'none') return null;
  const t: SlideTransition = { type, dur: DEFAULT_TRANSITION_DUR };
  const suffix = /^slide-(left|right|up|down)$/u.exec(ws[0]!);
  if (suffix) t.dir = suffix[1] as MotionDir;
  for (const w of ws.slice(1)) {
    const d = DIR_WORDS[w];
    const s = secondsOf(w);
    if (d) t.dir = d;
    else if (s !== null) t.dur = Math.min(5, Math.max(0.1, s));
  }
  if (type === 'morph') t.dur = Math.max(t.dur, 0.8);
  return t;
}

const EFFECT_ALIASES: Record<string, AnimEffect> = {
  appear: 'appear',
  出现: 'appear',
  fade: 'fade',
  'fade-in': 'fade',
  淡入: 'fade',
  rise: 'rise',
  'fade-up': 'rise',
  float: 'rise',
  'float-in': 'rise',
  上浮: 'rise',
  fly: 'fly',
  'fly-in': 'fly',
  飞入: 'fly',
  zoom: 'zoom',
  'zoom-in': 'zoom',
  scale: 'zoom',
  放大: 'zoom',
  pop: 'pop',
  bounce: 'pop',
  spring: 'pop',
  弹出: 'pop',
  wipe: 'wipe',
  reveal: 'wipe',
  擦除: 'wipe',
  blur: 'blur',
  focus: 'blur',
  模糊: 'blur',
  drop: 'drop',
  fall: 'drop',
  坠落: 'drop',
  spin: 'spin-in',
  'spin-in': 'spin-in',
  旋转: 'spin-in',
};

/** `rise` / `fly left` / `none` → 进入效果；不认识的返回 undefined */
export function parseEffectDirective(
  v: string,
): { effect: AnimEffect; dir?: MotionDir } | null | undefined {
  const ws = words(v);
  if (!ws.length) return undefined;
  if (ws[0] === 'none' || ws[0] === 'off' || ws[0] === 'false' || ws[0] === '无') return null;
  const effect = EFFECT_ALIASES[ws[0]!];
  if (!effect) return undefined;
  const out: { effect: AnimEffect; dir?: MotionDir } = { effect };
  for (const w of ws.slice(1)) {
    const d = DIR_WORDS[w];
    if (d) out.dir = d;
  }
  return out;
}

const HEX = /^#(?:[0-9a-f]{3}|[0-9a-f]{6}|[0-9a-f]{8})$/iu;
const VALID_BG_SRC = /^(?:https?:\/\/|\/(?!\/)|data:image\/)/iu;

/** `#0b1020` / `gradient #0b1020 #4338ca 135` / `linear-gradient(135deg, #a, #b)` / 图片地址 */
export function parseBgDirective(v: string): SlideBgSpec | null | undefined {
  const s = v.trim().replace(/^["']|["']$/gu, '');
  if (!s) return undefined;
  if (/^(?:none|default|无)$/iu.test(s)) return null;
  if (HEX.test(s)) return { type: 'color', color: s.toUpperCase() };
  const colors = s.match(/#(?:[0-9a-f]{8}|[0-9a-f]{6}|[0-9a-f]{3})\b/giu) ?? [];
  if (/gradient/iu.test(s) && colors.length >= 2) {
    const ang = /(-?\d+(?:\.\d+)?)\s*deg/iu.exec(s) ?? /\s(-?\d+(?:\.\d+)?)\s*$/u.exec(s);
    // CSS 的角度 0deg = 向上；模型里的 angle 与 OOXML 一致（0 = 从左到右），渲染时 +90
    const cssAngle = ang ? Number(ang[1]) : 135;
    return {
      type: 'gradient',
      angle: (((cssAngle - 90) % 360) + 360) % 360,
      stops: colors.slice(0, 4).map((c, i, arr) => ({
        pos: arr.length === 1 ? 0 : i / (arr.length - 1),
        color: c.toUpperCase(),
      })),
    };
  }
  const url = /^url\((.+)\)$/iu.exec(s);
  const src = (url ? url[1]! : s).trim().replace(/^["']|["']$/gu, '');
  if (VALID_BG_SRC.test(src)) return { type: 'image', src };
  return undefined;
}

/**
 * 应用一条指令到 spec（键不区分大小写，Marp 的 `_` 前缀照样认）。
 * 返回是否认识这个键（认识的键不进演讲者备注）。
 */
export function applyMotionDirective(spec: SlideMotionSpec, key: string, value: string): boolean {
  const k = key.replace(/^_/u, '').toLowerCase();
  if (k === 'transition') {
    const t = parseTransitionDirective(value);
    if (t !== undefined) spec.transition = t;
    return true;
  }
  if (k === 'build' || k === 'animate') {
    const e = parseEffectDirective(value);
    if (e !== undefined) spec.build = e;
    return true;
  }
  if (k === 'enter') {
    const e = parseEffectDirective(value);
    if (e !== undefined) spec.enter = e;
    return true;
  }
  if (k === 'bg' || k === 'background' || k === 'backgroundcolor' || k === 'backgroundimage') {
    const b = parseBgDirective(value);
    if (b !== undefined) spec.bg = b;
    return true;
  }
  return false;
}

/** 整份文档的默认值（文档开头 front-matter）+ 单页覆盖 */
export function mergeMotion(base: SlideMotionSpec, page: SlideMotionSpec): SlideMotionSpec {
  return {
    ...base,
    ...Object.fromEntries(Object.entries(page).filter(([, v]) => v !== undefined)),
  };
}

export function isEmptyMotion(s: SlideMotionSpec | undefined | null): boolean {
  return !s || Object.values(s).every((v) => v === undefined);
}

/** SlideInput / 工具参数里的字符串字段 → spec */
export function motionFromFields(f: {
  transition?: string | null;
  build?: string | null;
  enter?: string | null;
  bg?: string | null;
}): SlideMotionSpec {
  const spec: SlideMotionSpec = {};
  if (f.transition) applyMotionDirective(spec, 'transition', f.transition);
  if (f.build) applyMotionDirective(spec, 'build', f.build);
  if (f.enter) applyMotionDirective(spec, 'enter', f.enter);
  if (f.bg) applyMotionDirective(spec, 'bg', f.bg);
  return spec;
}

// ---------------------------------------------------------------- 指令 → 一页的动画

/** 规划阶段用来挑元素的最小信息 */
export interface MotionElementInfo {
  key: string;
  ph: 'title' | 'subtitle' | 'body' | null;
  type: string;
  /** 文字段落数（没有文字为 0） */
  paras: number;
}

export interface PlannedAnim extends Omit<SlideAnim, 'id' | 'el'> {
  /** 元素 key（规划阶段还没有元素 id） */
  key: string;
}

/**
 * build：正文（body 占位符，以及两栏的第二栏）按段落单击逐个出现；没有正文时对表格 / 图片整体单击出现。
 * enter：标题等其余元素进入页面后自动依次出现（错开 0.08 秒）。
 */
export function planMotionAnims(spec: SlideMotionSpec, els: MotionElementInfo[]): PlannedAnim[] {
  const out: PlannedAnim[] = [];
  const isBody = (e: MotionElementInfo) =>
    e.ph === 'body' || /^body\d*$/u.test(e.key) || e.type === 'table' || e.type === 'image';
  const deco = (e: MotionElementInfo) => e.type === 'shape' && e.paras === 0;
  const buildEls = spec.build ? els.filter((e) => isBody(e) && !deco(e)) : [];
  const enterEls = spec.enter ? els.filter((e) => !buildEls.includes(e)) : [];
  if (spec.enter) {
    enterEls.forEach((e, i) => {
      out.push({
        key: e.key,
        kind: 'in',
        effect: spec.enter!.effect,
        trigger: 'with',
        dur: spec.enter!.effect === 'appear' ? 0.01 : DEFAULT_ANIM_DUR,
        // with 的起点是上一个元素的开始，所以每个只加固定间隔（不按 i 累乘）
        delay: i === 0 ? 0 : 0.08,
        ...(spec.enter!.dir ? { dir: spec.enter!.dir } : {}),
      });
    });
  }
  if (spec.build) {
    for (const e of buildEls) {
      const para = (e.type === 'text' || e.type === 'shape') && e.paras > 1;
      out.push({
        key: e.key,
        kind: 'in',
        effect: spec.build.effect,
        trigger: 'click',
        dur: spec.build.effect === 'appear' ? 0.01 : 0.5,
        delay: 0,
        ...(spec.build.dir ? { dir: spec.build.dir } : {}),
        ...(para ? { by: 'para' as const } : {}),
      });
    }
  }
  return out;
}

// ---------------------------------------------------------------- 平滑（morph）匹配

export interface MorphElementInfo {
  id: string;
  name: string;
  type: string;
  /** 图片地址 */
  src?: string;
  /** 文字（去掉空白） */
  text?: string;
}

/** 新页元素 id → 旧页元素 id */
export function matchMorph(
  from: readonly MorphElementInfo[],
  to: readonly MorphElementInfo[],
): Map<string, string> {
  const out = new Map<string, string>();
  const used = new Set<string>();
  const tryMatch = (pred: (a: MorphElementInfo, b: MorphElementInfo) => boolean) => {
    for (const b of to) {
      if (out.has(b.id)) continue;
      const a = from.find((x) => !used.has(x.id) && pred(x, b));
      if (a) {
        out.set(b.id, a.id);
        used.add(a.id);
      }
    }
  };
  tryMatch((a, b) => a.name.startsWith('!!') && a.name === b.name);
  tryMatch((a, b) => a.id === b.id && a.type === b.type);
  tryMatch((a, b) => a.type === 'image' && b.type === 'image' && !!a.src && a.src === b.src);
  tryMatch((a, b) => a.type === b.type && !!a.text && a.text === b.text);
  return out;
}
