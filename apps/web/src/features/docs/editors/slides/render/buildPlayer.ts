import {
  buildSteps,
  matchMorph,
  slideTopBlocks,
  targetKey,
  visibilityAt,
  type AnimTarget,
  type BuildStep,
  type MorphElementInfo,
} from '@srh/shared';
import { pmPlainText } from '../model/richtext';
import type { SlideElement, SlideModel } from '../model/types';
import { EASE, MOTION_EASE, effectKeyframes, fxDuration, type FxBox } from './motionFx';

/**
 * 放映时的元素动画播放器（命令式，只操作 DOM，不经过 React 状态）。
 *
 * 约定：
 * - root 是一页的根节点（AnimatedSlide 外面那一层），元素是 `[data-el="id"]`；
 * - 可见性只写内联 `visibility`（可见写空串，继承父级，所以「元素隐藏、段落可见」时段落仍然不可见）；
 * - 每个 root 登记自己发出的 Animation，cancelAll 时一起取消，并让旧动画的结束回调失效（代数 gen）；
 * - jsdom 等没有 element.animate 的环境：直接落到结束状态。
 */

// ---------------------------------------------------------------- 模型侧的小工具

function hasText(el: SlideElement): el is Extract<SlideElement, { type: 'text' | 'shape' }> {
  return el.type === 'text' || el.type === 'shape';
}

/** 一页的放映步骤（按段落的动画按顶层段落数展开） */
export function slideSteps(model: Pick<SlideModel, 'anims' | 'elements'>): BuildStep[] {
  if (!model.anims.length) return [];
  const byId = new Map(model.elements.map((e) => [e.id, e]));
  return buildSteps(model.anims, (id) => {
    const el = byId.get(id);
    return el && hasText(el) ? slideTopBlocks(el.doc) : 0;
  });
}

export interface StepContext {
  pageW: number;
  pageH: number;
  boxes: ReadonlyMap<string, FxBox>;
}

export function stepContext(
  model: Pick<SlideModel, 'elements'>,
  deck: { width: number; height: number },
): StepContext {
  return {
    pageW: deck.width,
    pageH: deck.height,
    boxes: new Map(
      model.elements.map((e) => [e.id, { x: e.x, y: e.y, w: e.w, h: e.h, rot: e.rot }]),
    ),
  };
}

/** 平滑切换用的元素信息：名字、类型、图片地址、去掉空白的文字 */
export function morphInfos(model: Pick<SlideModel, 'elements'>): MorphElementInfo[] {
  return model.elements.map((e) => {
    const info: MorphElementInfo = { id: e.id, name: e.name, type: e.type };
    if (e.type === 'image' && e.src) info.src = e.src;
    if (hasText(e)) {
      const text = pmPlainText(e.doc).replace(/\s+/gu, '');
      if (text) info.text = text;
    }
    return info;
  });
}

// ---------------------------------------------------------------- 目标节点

/** 按 data-el 找元素（不用 CSS.escape：id 里可能有任意字符，jsdom 也不一定有 CSS.escape） */
export function findEl(root: ParentNode, id: string): HTMLElement | null {
  for (const n of root.querySelectorAll<HTMLElement>('[data-el]')) {
    if (n.getAttribute('data-el') === id) return n;
  }
  return null;
}

/** 空段落渲染成 `<p><br></p>`：没有文字、只有 <br> */
function isEmptyParagraph(n: Element): boolean {
  if ((n.textContent ?? '') !== '') return false;
  return Array.from(n.children).every((c) => c.tagName === 'BR');
}

/**
 * 元素文字的「段落」列表，与 slideTopBlocks 一致：列表的每个 li 算一段，空段落跳过，其余顶层块各算一段。
 */
export function paragraphNodes(elNode: Element): HTMLElement[] {
  const body = elNode.querySelector('.sl-text-body');
  if (!body) return [];
  const out: HTMLElement[] = [];
  for (const child of Array.from(body.children)) {
    if (!(child instanceof HTMLElement)) continue;
    if (child.tagName === 'UL' || child.tagName === 'OL') {
      for (const li of Array.from(child.children)) {
        if (li instanceof HTMLElement && li.tagName === 'LI') out.push(li);
      }
    } else if (child.tagName === 'P' && isEmptyParagraph(child)) {
      continue;
    } else {
      out.push(child);
    }
  }
  return out;
}

export function resolveTarget(root: ParentNode, t: AnimTarget): HTMLElement | null {
  const el = findEl(root, t.el);
  if (!el || t.para === null) return el;
  return paragraphNodes(el)[t.para] ?? null;
}

// ---------------------------------------------------------------- 动画登记

const registry = new WeakMap<Element, Set<Animation>>();
const generation = new WeakMap<Element, number>();

const genOf = (root: Element) => generation.get(root) ?? 0;

function track(root: Element, a: Animation): void {
  let set = registry.get(root);
  if (!set) {
    set = new Set();
    registry.set(root, set);
  }
  set.add(a);
}

function untrack(root: Element, a: Animation): void {
  registry.get(root)?.delete(a);
}

export function canAnimate(node: Element): boolean {
  return typeof (node as Partial<Pick<Element, 'animate'>>).animate === 'function';
}

/**
 * 在 node 上播放并登记到 root。返回的 Promise 在播完或被取消时都会 resolve。
 * onFinish 只在自然播完（或被 finish()）且期间没有 cancelAll 时调用；
 * 不支持 animate 的环境里同步调用 onFinish（直接落到结束状态）。
 */
export function animateTracked(
  root: Element,
  node: Element,
  keyframes: Keyframe[],
  options: KeyframeAnimationOptions,
  onFinish?: (a: Animation | null) => void,
): Promise<void> {
  if (!canAnimate(node)) {
    onFinish?.(null);
    return Promise.resolve();
  }
  const a = node.animate(keyframes, options);
  track(root, a);
  const g = genOf(root);
  return new Promise<void>((resolve) => {
    a.onfinish = () => {
      untrack(root, a);
      if (genOf(root) === g) onFinish?.(a);
      resolve();
    };
    a.oncancel = () => {
      untrack(root, a);
      resolve();
    };
  });
}

/** 取消 root 里所有正在跑的动画（包括 root 自身的切换动画），并让它们的结束回调失效 */
export function cancelAll(root: Element): void {
  generation.set(root, genOf(root) + 1);
  const set = registry.get(root);
  if (set) {
    const list = [...set];
    set.clear();
    for (const a of list) a.cancel();
  }
}

/** 让 root 里所有动画立刻跳到结尾（结束回调照常执行） */
export function finishAll(root: Element): void {
  const set = registry.get(root);
  if (!set) return;
  for (const a of [...set]) {
    try {
      a.finish();
    } catch {
      // 无限循环的动画不能 finish：直接取消
      a.cancel();
    }
  }
}

/** 动画可能留下的内联样式（我们只在 fallback 里写过 visibility，这里一并兜底清掉） */
const FX_PROPS = ['visibility', 'opacity', 'translate', 'scale', 'rotate', 'filter', 'clip-path'];

function resetNode(n: HTMLElement): void {
  for (const p of FX_PROPS) n.style.removeProperty(p);
}

/**
 * 不播动画，直接摆成「已播完前 done 步」的样子：取消动画，复原所有元素与段落，再按 visibilityAt 隐藏。
 * 协作编辑、跳步、倒退、打断都走这里。
 */
export function applyStatic(root: Element, steps: readonly BuildStep[], done: number): void {
  cancelAll(root);
  for (const el of root.querySelectorAll<HTMLElement>('[data-el]')) {
    resetNode(el);
    for (const p of paragraphNodes(el)) resetNode(p);
  }
  if (!steps.length) return;
  const vis = visibilityAt(steps, done);
  for (const s of steps) {
    for (const it of s.items) {
      const node = resolveTarget(root, it.target);
      if (node) node.style.visibility = vis.get(targetKey(it.target)) === false ? 'hidden' : '';
    }
  }
}

/** 目标自身尺寸（pt）：offsetWidth 不受外层缩放影响，单位是 CSS px（1pt = 4/3px） */
function sizeOf(node: HTMLElement): { w: number; h: number } | undefined {
  const w = node.offsetWidth;
  const h = node.offsetHeight;
  return w > 0 && h > 0 ? { w: w * 0.75, h: h * 0.75 } : undefined;
}

/**
 * 播放一步。进入：先显示再从首帧开始（fill both，等待期间停在首帧）；
 * 退出：fill forwards，播完隐藏；强调：fill none，播完回到原样。
 */
export function playStep(
  root: Element,
  step: BuildStep,
  ctx: StepContext,
  reduced: boolean,
): Promise<void> {
  const runs: Promise<void>[] = [];
  for (const it of step.items) {
    const node = resolveTarget(root, it.target);
    const box = ctx.boxes.get(it.target.el);
    if (!node || !box) continue;
    const { anim } = it;
    const size = it.target.para === null ? undefined : sizeOf(node);
    const fx = effectKeyframes(
      anim,
      { pageW: ctx.pageW, pageH: ctx.pageH, box, ...(size ? { size } : {}) },
      reduced,
    );
    const options: KeyframeAnimationOptions = {
      duration: Math.max(1, fxDuration(anim.dur, reduced) * 1000),
      delay: Math.max(0, it.start * 1000),
      easing: fx.easing,
      fill: anim.kind === 'in' ? 'both' : anim.kind === 'out' ? 'forwards' : 'none',
    };
    if (anim.kind === 'in') {
      node.style.visibility = '';
      // 播完即取消：终态就是元素本来的样子，不让 fill 一直占着
      runs.push(animateTracked(root, node, fx.keyframes, options, (a) => a?.cancel()));
    } else if (anim.kind === 'out') {
      runs.push(
        animateTracked(root, node, fx.keyframes, options, (a) => {
          node.style.visibility = 'hidden';
          a?.cancel();
        }),
      );
    } else {
      runs.push(animateTracked(root, node, fx.keyframes, options));
    }
  }
  return Promise.all(runs).then(() => undefined);
}

// ---------------------------------------------------------------- 平滑切换

function normDeg(d: number): number {
  const x = (((d % 360) + 540) % 360) - 180;
  return x === -180 ? 180 : x;
}

const isHidden = (n: HTMLElement | null) => !n || n.style.visibility === 'hidden';
const r3 = (n: number) => Math.round(n * 1000) / 1000;
/** 播完即取消：终态就是元素本来的样子，不让 fill 一直占着 */
const release = (a: Animation | null) => a?.cancel();

/**
 * 平滑（morph，参照 Keynote 神奇移动 / PowerPoint 平滑）切换。newRoot 是新页，oldRoot 是叠在下面的旧页（可省略）。
 * - 匹配上的元素：同一条 in-out 曲线、同一时长做 FLIP（位置、尺寸、角度一起插值）；
 *   文字只做等比缩放（按字号比），以左上角为锚，不拉伸；两边文字不同时新旧两份交叉淡化（旧 0–50% 淡出，新 25–75% 淡入）；
 * - 旧页其余元素在前 35% 时间里淡出并微缩到 0.98，新页其余元素在 45–100% 淡入；背景整体交叉淡化。
 * - reveal：新页里这些元素虽然还没进入（进入动画在开场自动那一步），也参与匹配——匹配上就直接由形变带进来，
 *   返回值是这样被带进来的元素 id，调用方据此跳过它们自己的进入动画（神奇移动本身就是进入）。
 * 旧页一侧不可见（已经退出）的元素不参与匹配。
 */
export function playMorph(
  newRoot: Element,
  oldModel: Pick<SlideModel, 'elements'>,
  newModel: Pick<SlideModel, 'elements'>,
  dur: number,
  reduced: boolean,
  oldRoot?: Element | null,
  reveal?: ReadonlySet<string>,
): { done: Promise<void>; revealed: Set<string> } {
  const revealed = new Set<string>();
  const ms = Math.max(1, fxDuration(dur, reduced) * 1000);
  if (reduced) {
    const done = animateTracked(newRoot, newRoot, [{ opacity: 0 }, { opacity: 1 }], {
      duration: ms,
      easing: EASE.standard,
      fill: 'both',
    });
    return { done, revealed };
  }
  const ease = MOTION_EASE.page;
  const runs: Promise<void>[] = [];
  const pairs = matchMorph(morphInfos(oldModel), morphInfos(newModel));
  const oldById = new Map(oldModel.elements.map((e) => [e.id, e]));
  const textOf = (e: SlideElement) => (hasText(e) ? pmPlainText(e.doc).replace(/\s+/gu, '') : '');
  const usedOld = new Set<string>();
  /** 旧页里要和新页交叉淡化（而不是立刻隐藏）的元素：旧 id → 新元素 */
  const crossOld = new Map<string, SlideElement>();

  for (const n of newModel.elements) {
    const node = findEl(newRoot, n.id);
    if (!node) continue;
    const oid = pairs.get(n.id);
    const o = oid === undefined ? undefined : oldById.get(oid);
    const oldNode = o && oldRoot ? findEl(oldRoot, o.id) : null;
    const hiddenNew = isHidden(node);
    const canReveal = hiddenNew && !!reveal?.has(n.id);
    if (o && (!oldRoot || !isHidden(oldNode)) && (!hiddenNew || canReveal)) {
      usedOld.add(o.id);
      if (canReveal) {
        node.style.visibility = '';
        revealed.add(n.id);
      }
      const g = morphGeometry(o, n);
      if (!g) continue;
      const differentText = hasText(o) && hasText(n) && textOf(o) !== textOf(n);
      if (g.origin) node.style.transformOrigin = g.origin;
      const restore = (a: Animation | null) => {
        a?.cancel();
        if (g.origin) node.style.transformOrigin = '';
      };
      const frames: Keyframe[] = differentText
        ? [
            { ...g.from, opacity: 0, filter: 'blur(2px)', offset: 0 },
            { opacity: 0, filter: 'blur(2px)', offset: 0.25 },
            { opacity: 1, filter: 'blur(0px)', offset: 0.75 },
            { ...g.to, opacity: 1, filter: 'blur(0px)', offset: 1 },
          ]
        : [g.from, g.to];
      runs.push(
        animateTracked(
          newRoot,
          node,
          frames,
          { duration: ms, easing: ease, fill: 'both' },
          restore,
        ),
      );
      if (differentText) crossOld.set(o.id, n);
    } else if (!hiddenNew) {
      runs.push(
        animateTracked(
          newRoot,
          node,
          [
            { opacity: 0, translate: '0pt 6pt' },
            { opacity: 1, translate: '0pt 0pt' },
          ],
          { duration: ms * 0.55, delay: ms * 0.45, easing: MOTION_EASE.enter, fill: 'both' },
          release,
        ),
      );
    }
  }

  const bg = newRoot.querySelector<HTMLElement>('[data-sl-bg]');
  if (bg) {
    const opts: KeyframeAnimationOptions = { duration: ms, easing: ease, fill: 'both' };
    runs.push(animateTracked(newRoot, bg, [{ opacity: 0 }, { opacity: 1 }], opts, release));
  }

  if (oldRoot) {
    for (const o of oldModel.elements) {
      const node = findEl(oldRoot, o.id);
      if (!node || isHidden(node)) continue;
      const toEl = crossOld.get(o.id);
      if (toEl) {
        // 旧文字跟着走同一条路径（反向 FLIP），前半程淡出
        const g = morphGeometry(toEl, o);
        if (g?.origin) node.style.transformOrigin = g.origin;
        runs.push(
          animateTracked(
            oldRoot,
            node,
            [
              { ...(g ? g.to : {}), opacity: 1, filter: 'blur(0px)', offset: 0 },
              { opacity: 0, filter: 'blur(2px)', offset: 0.5 },
              { ...(g ? g.from : {}), opacity: 0, filter: 'blur(2px)', offset: 1 },
            ],
            { duration: ms, easing: ease, fill: 'forwards' },
          ),
        );
        continue;
      }
      if (usedOld.has(o.id)) {
        node.style.visibility = 'hidden';
        continue;
      }
      runs.push(
        animateTracked(
          oldRoot,
          node,
          [
            { opacity: 1, scale: '1' },
            { opacity: 0, scale: '0.98' },
          ],
          { duration: ms * 0.35, easing: MOTION_EASE.exit, fill: 'forwards' },
        ),
      );
    }
  }
  return { done: Promise.all(runs).then(() => undefined), revealed };
}

/**
 * 从元素 a 的盒子形变到元素 b 的盒子（在 b 上播放）：返回首帧 / 末帧与需要的 transform-origin。
 * 文字（没有旋转时）按字号比等比缩放、以左上角为锚，避免拉伸；其他元素按盒子中心做非等比 FLIP。
 * 完全没动时返回 null。
 */
function morphGeometry(
  a: SlideElement,
  b: SlideElement,
): { from: Keyframe; to: Keyframe; origin?: string } | null {
  const rot = normDeg(a.rot - b.rot);
  const to: Keyframe = { translate: '0pt 0pt', scale: '1 1', rotate: '0deg' };
  if (hasText(a) && hasText(b) && Math.abs(a.rot) < 0.05 && Math.abs(b.rot) < 0.05) {
    const fa = a.style.fontSize * (a.fontScale || 1);
    const fb = b.style.fontSize * (b.fontScale || 1);
    const k = fa > 0 && fb > 0 ? Math.min(4, Math.max(0.25, fa / fb)) : 1;
    const dx = a.x - b.x;
    const dy = a.y - b.y;
    if (Math.abs(dx) < 0.05 && Math.abs(dy) < 0.05 && Math.abs(k - 1) < 0.001) return null;
    return {
      from: { translate: `${r3(dx)}pt ${r3(dy)}pt`, scale: `${r3(k)} ${r3(k)}`, rotate: '0deg' },
      to,
      origin: '0 0',
    };
  }
  const dx = a.x + a.w / 2 - (b.x + b.w / 2);
  const dy = a.y + a.h / 2 - (b.y + b.h / 2);
  // 线条的宽或高可能是 0：那一轴不缩放
  const sx = b.w > 0.01 && a.w > 0.01 ? a.w / b.w : 1;
  const sy = b.h > 0.01 && a.h > 0.01 ? a.h / b.h : 1;
  const still =
    Math.abs(dx) < 0.05 &&
    Math.abs(dy) < 0.05 &&
    Math.abs(sx - 1) < 0.001 &&
    Math.abs(sy - 1) < 0.001 &&
    Math.abs(rot) < 0.05;
  if (still) return null;
  return {
    from: {
      translate: `${r3(dx)}pt ${r3(dy)}pt`,
      scale: `${r3(sx)} ${r3(sy)}`,
      rotate: `${r3(rot)}deg`,
    },
    to,
  };
}
