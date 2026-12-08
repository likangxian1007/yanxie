import type { MotionDir, SlideAnim, SlideTransition } from '@srh/shared';

/**
 * 放映动效的关键帧（Web Animations API）。纯函数，不碰 DOM。
 *
 * 元素动画：一律用独立的 `translate` / `scale` / `rotate` 属性，不写 `transform`——
 * 元素自己的旋转在内联 transform 里，独立属性先于 transform 作用，两者自然叠加
 * （translate 在父坐标系里，飞入方向不会跟着元素转）。长度单位都是 pt：整页由外层 transform 缩放。
 *
 * 方向（MotionDir）一律指「运动方向」：left = 往左走（进入时从右边进来，退出时从左边离开）。
 */

export interface FxBox {
  x: number;
  y: number;
  w: number;
  h: number;
  /** 元素自身的顺时针角度 */
  rot?: number;
}

export interface FxContext {
  /** 页面尺寸（pt） */
  pageW: number;
  pageH: number;
  /** 元素在页面里的盒子（pt）；按段落播放时仍是整个元素的盒子 */
  box: FxBox;
  /** 动画目标自身的尺寸（pt），按段落播放时是这一段；不传时取 box */
  size?: { w: number; h: number };
}

export interface Fx {
  keyframes: Keyframe[];
  easing: string;
}

/** 曲线（与 lib/motion.ts 的 ease 令牌一致，另加几条常用的） */
export const EASE = {
  /** expo-out：入场 */
  out: 'cubic-bezier(.16,1,.3,1)',
  /** expo-in：离场 */
  in: 'cubic-bezier(.7,0,.84,0)',
  standard: 'cubic-bezier(.2,0,0,1)',
  outCubic: 'cubic-bezier(.33,1,.68,1)',
  inCubic: 'cubic-bezier(.32,0,.67,0)',
  inOut: 'cubic-bezier(.65,0,.35,1)',
  inOutQuart: 'cubic-bezier(.76,0,.24,1)',
  sine: 'cubic-bezier(.37,0,.63,1)',
  /** 自由落体（加速） / 弹起（减速） */
  gravity: 'cubic-bezier(.55,0,1,.45)',
  lift: 'cubic-bezier(0,.55,.45,1)',
} as const;

/** 减少动态效果时的最长时长（秒） */
export const REDUCED_MAX_S = 0.2;

/** 实际播放时长（秒）：减少动态效果时封顶 200ms */
export function fxDuration(dur: number, reduced: boolean): number {
  const d = Math.max(0, dur);
  return reduced ? Math.min(d, REDUCED_MAX_S) : d;
}

const r2 = (n: number) => Math.round(n * 100) / 100;
const ptv = (n: number) => `${r2(n)}pt`;
const tr2 = (x: number, y: number) => `${ptv(x)} ${ptv(y)}`;
const ZERO = tr2(0, 0);

/** 运动方向 → 单位向量（y 向下为正） */
export function dirVec(dir: MotionDir): [number, number] {
  switch (dir) {
    case 'left':
      return [-1, 0];
    case 'right':
      return [1, 0];
    case 'up':
      return [0, -1];
    case 'down':
      return [0, 1];
  }
}

export function mirrorDir(dir: MotionDir): MotionDir {
  return dir === 'left' ? 'right' : dir === 'right' ? 'left' : dir === 'up' ? 'down' : 'up';
}

/** 旋转后外接矩形比盒子多出来的半边宽 / 高，再留 6pt 余量（阴影、描边） */
function rotMargin(b: FxBox): [number, number] {
  const a = (((b.rot ?? 0) % 360) * Math.PI) / 180;
  const c = Math.abs(Math.cos(a));
  const s = Math.abs(Math.sin(a));
  const aw = b.w * c + b.h * s;
  const ah = b.w * s + b.h * c;
  return [Math.max(0, (aw - b.w) / 2) + 6, Math.max(0, (ah - b.h) / 2) + 6];
}

/**
 * 完全移出页面所需的位移（pt）。entering：起点在与运动方向相反的一侧之外；否则终点在运动方向一侧之外。
 */
export function offPage(ctx: FxContext, dir: MotionDir, entering: boolean): [number, number] {
  const { x, y, w, h } = ctx.box;
  const [mx, my] = rotMargin(ctx.box);
  const [vx, vy] = dirVec(dir);
  // 进入：从 -v 一侧来；退出：往 +v 一侧去
  const sx = entering ? -vx : vx;
  const sy = entering ? -vy : vy;
  const dx = sx > 0 ? ctx.pageW - x + mx : sx < 0 ? -(x + w) - mx : 0;
  const dy = sy > 0 ? ctx.pageH - y + my : sy < 0 ? -(y + h) - my : 0;
  return [dx, dy];
}

/** 擦除的外扩余量（pt）：文字溢出盒子、线条箭头伸出盒子时，播放期间也不被裁掉 */
const WIPE_PAD = 24;

/**
 * 擦除的 clip-path（pt）。dir 是擦除线的运动方向。
 * enter=true 返回起点（完全遮住，之后向 dir 方向展开）；false 返回离场终点（向 dir 方向收起）。
 */
export function wipeClip(dir: MotionDir, size: { w: number; h: number }, enter: boolean): string {
  const p = WIPE_PAD;
  const fullW = size.w + p;
  const fullH = size.h + p;
  // inset(上 右 下 左)
  let t = -p;
  let r = -p;
  let b = -p;
  let l = -p;
  if (enter) {
    // 可见区从「来的一侧」长出来：left = 从右边缘往左长 → 起点左侧全部裁掉
    if (dir === 'left') l = fullW;
    else if (dir === 'right') r = fullW;
    else if (dir === 'up') t = fullH;
    else b = fullH;
  } else {
    // 裁切线沿运动方向扫过：left = 从右往左收 → 终点右侧全部裁掉
    if (dir === 'left') r = fullW;
    else if (dir === 'right') l = fullW;
    else if (dir === 'up') b = fullH;
    else t = fullH;
  }
  return `inset(${ptv(t)} ${ptv(r)} ${ptv(b)} ${ptv(l)})`;
}

// ---------------------------------------------------------------- 元素动画
//
// 高级感来自克制（调研：Material 3 动效令牌、Carbon Motion、Emil Kowalski、Keynote 神奇移动）：
// 只动透明度 / 位移 / 缩放 / 模糊；位移短（12–24pt，最多 64pt），缩放不从 0 开始（0.92–0.96），
// 不旋转、不弹跳；进入用 expo-out，退出更短、用加速曲线；同一组元素错峰而不是同时。

/** 演示动效的三条主曲线（另加切页 / 神奇移动用的 inOutQuart） */
export const MOTION_EASE = {
  /** 进入：先快后稳 */
  enter: EASE.out,
  /** 正文进入：比 expo 稍柔 */
  body: 'cubic-bezier(.22,1,.36,1)',
  /** 强调、屏内移动 */
  move: EASE.inOut,
  /** 退出：加速离开 */
  exit: 'cubic-bezier(.3,0,.8,.15)',
  /** 切页与神奇移动：两端慢，像 Keynote */
  page: EASE.inOutQuart,
} as const;

/** 进入位移：页面高的 3.5%，限制在 12–24pt */
function riseDist(ctx: FxContext): number {
  return Math.min(24, Math.max(12, ctx.pageH * 0.035));
}

/** 方向偏移进入的距离：不从画面外飞进来，只走一小段（≤ 64pt） */
function flyDist(ctx: FxContext, dir: MotionDir): number {
  const span = dir === 'left' || dir === 'right' ? ctx.pageW : ctx.pageH;
  return Math.min(64, Math.max(28, span * 0.06));
}

/** 元素越小越不该被放大缩小得明显：小图标可以 0.9 起，大块内容只从 0.96 起 */
function startScale(ctx: FxContext): number {
  const area = (ctx.box.w * ctx.box.h) / Math.max(1, ctx.pageW * ctx.pageH);
  return area < 0.03 ? 0.9 : area < 0.2 ? 0.94 : 0.96;
}

/** 模糊量：大字（标题）10pt，正文 6pt */
function blurAmount(ctx: FxContext): number {
  const h = (ctx.size ?? ctx.box).h;
  return h >= ctx.pageH * 0.14 ? 10 : 6;
}

/**
 * 软边擦除：渐变遮罩（可见 40% → 透明 60%，条带 250% 大）从「来的一侧」扫过，比硬边 clip-path 柔和。
 * dir 是揭示的运动方向：right = 从左往右露出。from 完全遮住，to 完全露出。
 */
function softMask(dir: MotionDir): { image: string; size: string; from: string; to: string } {
  switch (dir) {
    case 'right':
      return {
        image: 'linear-gradient(90deg, #000 40%, transparent 60%)',
        size: '250% 100%',
        from: '100% 0%',
        to: '0% 0%',
      };
    case 'left':
      return {
        image: 'linear-gradient(270deg, #000 40%, transparent 60%)',
        size: '250% 100%',
        from: '0% 0%',
        to: '100% 0%',
      };
    case 'down':
      return {
        image: 'linear-gradient(180deg, #000 40%, transparent 60%)',
        size: '100% 250%',
        from: '0% 100%',
        to: '0% 0%',
      };
    case 'up':
      return {
        image: 'linear-gradient(0deg, #000 40%, transparent 60%)',
        size: '100% 250%',
        from: '0% 0%',
        to: '0% 100%',
      };
  }
}

/** 遮罩关键帧 */
function maskFrame(m: ReturnType<typeof softMask>, at: 'from' | 'to'): Keyframe {
  return { maskImage: m.image, maskSize: m.size, maskRepeat: 'no-repeat', maskPosition: m[at] };
}

function enterFx(a: SlideAnim, ctx: FxContext): Fx {
  const d = riseDist(ctx);
  switch (a.effect) {
    case 'appear':
      // 瞬间出现：等待期间（fill backwards）保持不可见，开始那一刻跳到可见
      return { keyframes: [{ opacity: 0 }, { opacity: 1 }], easing: 'steps(1, jump-start)' };
    case 'rise':
      // 上浮：透明度在 60% 处已到 1，后段只剩位移的「落稳」
      return {
        keyframes: [
          { opacity: 0, translate: tr2(0, d), offset: 0 },
          { opacity: 1, offset: 0.6 },
          { opacity: 1, translate: ZERO, offset: 1 },
        ],
        easing: MOTION_EASE.enter,
      };
    case 'fly': {
      const dir = a.dir ?? 'up';
      const [vx, vy] = dirVec(dir);
      const k = flyDist(ctx, dir);
      return {
        keyframes: [
          { opacity: 0, translate: tr2(-vx * k, -vy * k), offset: 0 },
          { opacity: 1, offset: 0.5 },
          { opacity: 1, translate: ZERO, offset: 1 },
        ],
        easing: MOTION_EASE.enter,
      };
    }
    case 'zoom':
      return {
        keyframes: [
          { opacity: 0, scale: String(startScale(ctx)) },
          { opacity: 1, scale: '1' },
        ],
        easing: MOTION_EASE.enter,
      };
    case 'pop':
      // 克制的弹出：0.9 → 1，约 3% 过冲，只适合图标、徽标这类小元素
      return {
        keyframes: [
          { opacity: 0, scale: '0.9', offset: 0 },
          { opacity: 1, offset: 0.5 },
          { opacity: 1, scale: '1', offset: 1 },
        ],
        easing: 'cubic-bezier(.34,1.3,.64,1)',
      };
    case 'wipe': {
      const m = softMask(a.dir ?? 'right');
      return {
        keyframes: [maskFrame(m, 'from'), maskFrame(m, 'to')],
        easing: MOTION_EASE.move,
      };
    }
    case 'blur': {
      // 模糊聚焦：模糊在 70% 前清零，同时轻微上移
      const b = blurAmount(ctx);
      return {
        keyframes: [
          { opacity: 0, filter: `blur(${b}pt)`, translate: tr2(0, d / 2), offset: 0 },
          { opacity: 1, filter: 'blur(0pt)', offset: 0.7 },
          { opacity: 1, filter: 'blur(0pt)', translate: ZERO, offset: 1 },
        ],
        easing: MOTION_EASE.enter,
      };
    }
    case 'drop':
      // 从上方落下一小段，不弹跳
      return {
        keyframes: [
          { opacity: 0, translate: tr2(0, -Math.max(16, d)), offset: 0 },
          { opacity: 1, offset: 0.6 },
          { opacity: 1, translate: ZERO, offset: 1 },
        ],
        easing: MOTION_EASE.enter,
      };
    case 'spin-in':
      // 只留一点角度：-6° + 0.96，旋转是点缀不是主角
      return {
        keyframes: [
          { opacity: 0, rotate: '-6deg', scale: '0.96', offset: 0 },
          { opacity: 1, offset: 0.6 },
          { opacity: 1, rotate: '0deg', scale: '1', offset: 1 },
        ],
        easing: MOTION_EASE.enter,
      };
    case 'fade':
    default:
      // 不做纯淡入：带 8pt 的上移，才有「落位」感
      return {
        keyframes: [
          { opacity: 0, translate: tr2(0, 8) },
          { opacity: 1, translate: ZERO },
        ],
        easing: MOTION_EASE.body,
      };
  }
}

function emphFx(a: SlideAnim): Fx {
  switch (a.effect) {
    case 'grow':
      // 放大到 1.05 停一下再回来（模型约定强调结束回到原状）
      return {
        keyframes: [
          { scale: '1', offset: 0, easing: MOTION_EASE.enter },
          { scale: '1.05', offset: 0.35 },
          { scale: '1.05', offset: 0.65, easing: MOTION_EASE.move },
          { scale: '1', offset: 1 },
        ],
        easing: 'linear',
      };
    case 'wobble':
      // 轻摆：±2°，两次
      return {
        keyframes: [0, 2, -2, 1, 0].map((deg, i, arr) => ({
          rotate: `${deg}deg`,
          offset: i / (arr.length - 1),
          ...(i < arr.length - 1 ? { easing: MOTION_EASE.move } : {}),
        })),
        easing: 'linear',
      };
    case 'spin':
      return {
        keyframes: [{ rotate: '0deg' }, { rotate: '360deg' }],
        easing: MOTION_EASE.page,
      };
    case 'flash':
      // 一次短暂变淡再回来，不闪烁
      return {
        keyframes: [
          { opacity: 1, offset: 0, easing: MOTION_EASE.move },
          { opacity: 0.35, offset: 0.4, easing: MOTION_EASE.move },
          { opacity: 1, offset: 1 },
        ],
        easing: 'linear',
      };
    case 'pulse':
    default:
      return {
        keyframes: [
          { scale: '1', offset: 0, easing: MOTION_EASE.move },
          { scale: '1.04', offset: 0.4, easing: MOTION_EASE.move },
          { scale: '1', offset: 1 },
        ],
        easing: 'linear',
      };
  }
}

function exitFx(a: SlideAnim, ctx: FxContext): Fx {
  const d = riseDist(ctx);
  switch (a.effect) {
    case 'sink':
      return {
        keyframes: [
          { opacity: 1, translate: ZERO },
          { opacity: 0, translate: tr2(0, d) },
        ],
        easing: MOTION_EASE.exit,
      };
    case 'fly': {
      const dir = a.dir ?? 'down';
      const [vx, vy] = dirVec(dir);
      const k = flyDist(ctx, dir);
      return {
        keyframes: [
          { opacity: 1, translate: ZERO },
          { opacity: 0, translate: tr2(vx * k, vy * k) },
        ],
        easing: MOTION_EASE.exit,
      };
    }
    case 'zoom':
      return {
        keyframes: [
          { opacity: 1, scale: '1' },
          { opacity: 0, scale: String(startScale(ctx)) },
        ],
        easing: MOTION_EASE.exit,
      };
    case 'wipe': {
      const m = softMask(mirrorDir(a.dir ?? 'right'));
      return {
        keyframes: [maskFrame(m, 'to'), maskFrame(m, 'from')],
        easing: MOTION_EASE.move,
      };
    }
    case 'blur':
      return {
        keyframes: [
          { opacity: 1, filter: 'blur(0pt)', translate: ZERO },
          { opacity: 0, filter: 'blur(4pt)', translate: tr2(0, -8) },
        ],
        easing: MOTION_EASE.exit,
      };
    case 'fade':
    default:
      return {
        keyframes: [
          { opacity: 1, translate: ZERO },
          { opacity: 0, translate: tr2(0, -8) },
        ],
        easing: MOTION_EASE.exit,
      };
  }
}

/** 一个元素动画的关键帧。reduced：只做透明度变化（时长由 fxDuration 封顶） */
export function effectKeyframes(anim: SlideAnim, ctx: FxContext, reduced: boolean): Fx {
  if (reduced) {
    if (anim.kind === 'in')
      return anim.effect === 'appear'
        ? { keyframes: [{ opacity: 0 }, { opacity: 1 }], easing: 'steps(1, jump-start)' }
        : { keyframes: [{ opacity: 0 }, { opacity: 1 }], easing: EASE.standard };
    if (anim.kind === 'out')
      return { keyframes: [{ opacity: 1 }, { opacity: 0 }], easing: EASE.standard };
    return {
      keyframes: [
        { opacity: 1, offset: 0 },
        { opacity: 0.55, offset: 0.5 },
        { opacity: 1, offset: 1 },
      ],
      easing: EASE.sine,
    };
  }
  if (anim.kind === 'in') return enterFx(anim, ctx);
  if (anim.kind === 'out') return exitFx(anim, ctx);
  return emphFx(anim);
}

// ---------------------------------------------------------------- 页面切换

export interface TransitionFx {
  /** 新页那一层 */
  enter: Fx;
  /** 旧页那一层 */
  exit: Fx;
  /** 旧页层叠在新页之上（默认新页在上） */
  exitOnTop?: boolean;
}

const STILL: Fx = { keyframes: [{ opacity: 1 }, { opacity: 1 }], easing: 'linear' };

/** 透视放进 transform 里，不依赖舞台的 perspective；层本身 backface-visibility: hidden */
const PERSPECTIVE = 'perspective(1600px)';

function pct(dir: MotionDir, k: number): string {
  const [vx, vy] = dirVec(dir);
  return `${r2(vx * k * 100)}% ${r2(vy * k * 100)}%`;
}

/** 交叉淡化，两层都带 bridge px 的模糊当「桥」 */
function crossfade(bridge: number): TransitionFx {
  // 新页在上淡入，旧页在下只加模糊不变透明：中途不会透出黑底
  return {
    enter: {
      keyframes: [
        { opacity: 0, filter: `blur(${bridge}px)` },
        { opacity: 1, filter: 'blur(0px)' },
      ],
      easing: MOTION_EASE.page,
    },
    exit: {
      keyframes: [{ filter: 'blur(0px)' }, { filter: `blur(${bridge}px)` }],
      easing: MOTION_EASE.page,
    },
  };
}

/**
 * 页面切换两层的关键帧。back = 倒退（往前翻页）：方向镜像，缩放 / 覆盖倒放。
 * 层的单位是 CSS px（层在缩放之外），位移用层自身的百分比。
 */
export function transitionKeyframes(
  t: SlideTransition,
  back: boolean,
  reduced: boolean,
): TransitionFx {
  if (reduced) {
    return {
      enter: { keyframes: [{ opacity: 0 }, { opacity: 1 }], easing: EASE.standard },
      exit: STILL,
    };
  }
  const base: MotionDir = t.dir ?? 'left';
  const dir = back ? mirrorDir(base) : base;
  switch (t.type) {
    case 'push':
      // 视差：新页走完整一页，旧页只走 28% 并压暗，像镜头跟着内容移动
      return {
        enter: {
          keyframes: [{ translate: pct(dir, -1) }, { translate: '0% 0%' }],
          easing: MOTION_EASE.page,
        },
        exit: {
          keyframes: [
            { translate: '0% 0%', filter: 'brightness(1)' },
            { translate: pct(dir, 0.28), filter: 'brightness(0.75)' },
          ],
          easing: MOTION_EASE.page,
        },
      };
    case 'wipe': {
      // 整页软边擦除
      const m = softMask(dir);
      return {
        enter: {
          keyframes: [maskFrame(m, 'from'), maskFrame(m, 'to')],
          easing: MOTION_EASE.move,
        },
        exit: STILL,
      };
    }
    case 'cover': {
      const under: Keyframe[] = [
        { scale: '0.96', filter: 'brightness(0.7)' },
        { scale: '1', filter: 'brightness(1)' },
      ];
      const shadow = '0 0 48px rgba(0,0,0,.45)';
      if (back) {
        return {
          enter: { keyframes: under, easing: MOTION_EASE.page },
          exit: {
            keyframes: [
              { translate: '0% 0%', boxShadow: shadow },
              { translate: pct(dir, 1), boxShadow: shadow },
            ],
            easing: MOTION_EASE.page,
          },
          exitOnTop: true,
        };
      }
      return {
        enter: {
          keyframes: [
            { translate: pct(dir, -1), boxShadow: shadow },
            { translate: '0% 0%', boxShadow: '0 0 0 rgba(0,0,0,0)' },
          ],
          easing: MOTION_EASE.page,
        },
        exit: { keyframes: [...under].reverse(), easing: MOTION_EASE.page },
      };
    }
    case 'zoom': {
      // 景深：在上面的那一层淡入 / 淡出，下面那一层始终不透明，中途不会透出黑底。
      // 前进：新页在上，0.96 → 1 淡入；旧页在下，轻微放大并压暗，像镜头推近。
      if (back) {
        return {
          enter: {
            keyframes: [
              { scale: '1.04', filter: 'brightness(.8)' },
              { scale: '1', filter: 'brightness(1)' },
            ],
            easing: MOTION_EASE.page,
          },
          exit: {
            keyframes: [
              { opacity: 1, scale: '1' },
              { opacity: 0, scale: '0.96' },
            ],
            easing: MOTION_EASE.page,
          },
          exitOnTop: true,
        };
      }
      return {
        enter: {
          keyframes: [
            { opacity: 0, scale: '0.96' },
            { opacity: 1, scale: '1' },
          ],
          easing: MOTION_EASE.page,
        },
        exit: {
          keyframes: [
            { scale: '1', filter: 'brightness(1)' },
            { scale: '1.04', filter: 'brightness(.8)' },
          ],
          easing: MOTION_EASE.page,
        },
      };
    }
    case 'flip': {
      // 克制的 3D：±8° 加小幅平移的交叉淡化，不做 180° 翻面
      const horiz = dir === 'left' || dir === 'right';
      const fn = horiz ? 'rotateY' : 'rotateX';
      const sign = dir === 'left' || dir === 'up' ? 1 : -1;
      const [vx, vy] = dirVec(dir);
      const tf = (deg: number, k: number) =>
        `${PERSPECTIVE} translate(${vx * k}%, ${vy * k}%) ${fn}(${deg}deg)`;
      return {
        enter: {
          keyframes: [
            { opacity: 0, transform: tf(-8 * sign, -4), offset: 0 },
            { opacity: 0, offset: 0.3 },
            { opacity: 1, transform: tf(0, 0), offset: 1 },
          ],
          easing: MOTION_EASE.page,
        },
        exit: {
          keyframes: [
            { opacity: 1, transform: tf(0, 0), offset: 0 },
            { opacity: 0, offset: 0.55 },
            { opacity: 0, transform: tf(8 * sign, 4), offset: 1 },
          ],
          easing: MOTION_EASE.page,
        },
      };
    }
    case 'blur': {
      const fx = crossfade(8);
      return fx;
    }
    case 'fade':
      return crossfade(3);
    // morph 由 playMorph 逐元素处理，两层本身不动；none 由调用方直接切换
    case 'morph':
    case 'none':
    default:
      return { enter: STILL, exit: STILL };
  }
}

/** 没有设置切换时的默认效果：0.45 秒的交叉淡化，中段 2px 模糊当桥 */
export const DEFAULT_PAGE_TRANSITION: SlideTransition = { type: 'fade', dur: 0.45 };

export function defaultTransitionKeyframes(back: boolean, reduced: boolean): TransitionFx {
  if (reduced) return transitionKeyframes(DEFAULT_PAGE_TRANSITION, back, true);
  return crossfade(2);
}
