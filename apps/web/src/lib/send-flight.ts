/**
 * 发送动效（kk-design STYLE §7.1-1 身份保持 / §7.4「输入 → 发送」，模板 ui-lib F06）：
 * 输入框里的那段字本身飞成消息气泡，不是「输入框清空 + 列表里淡入一条新消息」。
 *
 * 分两步，因为发送是异步的（乐观消息要等 onMutate 之后才进列表）：
 * 1. launchFlight：按下发送的那一帧，在输入框原位放一份同字体同位置的替身文字，
 *    输入框清空也不会有一帧空白；
 * 2. landFlight：自己那条乐观消息挂载时认领替身，气泡底色从输入框的形状收成气泡
 *    （clip-path，不拉伸），文字只平移不缩放；真气泡在落定的同一帧显示、替身移除。
 * 没被认领（斜杠命令、发送被拦下）的替身原地淡出。系统「减少动态效果」时整套不启用。
 */

/** 与 lib/motion.ts 的 spring.flight / spring.yield 相同（kk 令牌 --spring-flight 250/26，让位 300/30） */
const FLIGHT = { k: 250, c: 26 };
const YIELD = { k: 300, c: 30 };
/** 替身等认领的最长时间；超过就原地淡出 */
const CLAIM_MS = 1200;
/** 等待认领时上浮的距离（px） */
const LIFT = -6;

export interface Launch {
  text: string;
  at: number;
  layer: HTMLDivElement;
  bg: HTMLDivElement;
  ghost: HTMLDivElement;
  /** 替身文字在输入框里的原始位移 */
  ghostBase: string;
  /** 输入框（整张卡片）的外框与圆角，气泡底色从这里收拢 */
  from: { left: number; top: number; right: number; bottom: number; radius: number };
  /** 替身第一个字的位置（视口坐标） */
  glyph: { x: number; y: number };
  claimed: boolean;
  expire: number;
}

const launches: Launch[] = [];

export function prefersReducedMotion(): boolean {
  return (
    typeof matchMedia !== 'undefined' && matchMedia('(prefers-reduced-motion: reduce)').matches
  );
}

const clamp01 = (n: number) => (n < 0 ? 0 : n > 1 ? 1 : n);
const lerp = (a: number, b: number, p: number) => a + (b - a) * p;

function firstGlyph(root: Element, skip?: Element | null): { x: number; y: number } | null {
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT, {
    acceptNode: (node) =>
      skip?.contains(node) || !node.textContent?.trim()
        ? NodeFilter.FILTER_REJECT
        : NodeFilter.FILTER_ACCEPT,
  });
  const node = walker.nextNode() as Text | null;
  if (!node) return null;
  const text = node.textContent ?? '';
  const start = text.search(/\S/u);
  const range = document.createRange();
  range.setStart(node, Math.max(0, start));
  range.setEnd(node, Math.max(0, start) + 1);
  const rect = range.getBoundingClientRect();
  if (!rect.width && !rect.height) return null;
  return { x: rect.left, y: rect.top };
}

/** 弹簧 0 → 1（半隐式欧拉，4 个子步），落到精确终点的同一帧回调 done；返回取消函数。 */
function runSpring(update: (p: number) => void, done: () => void, params = FLIGHT) {
  let x = 0;
  let v = 0;
  let last = performance.now();
  let raf = 0;
  const step = (t: number) => {
    const dt = Math.min(0.032, (t - last) / 1000 || 0.016);
    last = t;
    for (let i = 0; i < 4; i++) {
      const h = dt / 4;
      v += (-params.k * (x - 1) - params.c * v) * h;
      x += v * h;
    }
    // 落定阈值按进度算：飞行距离几百像素时，0.003 已不到 1px，再往下跟只是拖尾
    if (Math.abs(v) < 0.05 && Math.abs(x - 1) < 0.003) {
      update(1);
      done();
      return;
    }
    update(x);
    raf = requestAnimationFrame(step);
  };
  update(0);
  raf = requestAnimationFrame(step);
  return () => cancelAnimationFrame(raf);
}

function fadeOut(launch: Launch) {
  if (launch.claimed) return;
  launch.claimed = true;
  const i = launches.indexOf(launch);
  if (i >= 0) launches.splice(i, 1);
  const anim = launch.layer.animate([{ opacity: 1 }, { opacity: 0 }], {
    duration: 160,
    easing: 'cubic-bezier(.2,.8,.2,1)',
    fill: 'forwards',
  });
  anim.onfinish = () => launch.layer.remove();
}

export interface FlightSnapshot {
  text: string;
  raw: string;
  ta: DOMRect;
  box: DOMRect;
  boxRadius: number;
  scrollTop: number;
  pad: { l: number; r: number; t: number; b: number };
  font: string;
  letterSpacing: string;
  color: string;
}

/**
 * 按下发送、输入框还没清空时调用：记下文字和输入框的位置、字体。
 * 斜杠命令不是消息，不起飞；减少动态效果时返回 null。
 */
export function captureFlight(
  textarea: HTMLTextAreaElement | null,
  card: HTMLElement | null,
  raw: string,
): FlightSnapshot | null {
  const text = raw.trim();
  if (!textarea || !card || !text || text.startsWith('/') || prefersReducedMotion()) return null;
  if (typeof document === 'undefined' || typeof document.body.animate !== 'function') return null;
  const ta = textarea.getBoundingClientRect();
  const box = card.getBoundingClientRect();
  if (!ta.width || !box.width) return null;
  const cs = getComputedStyle(textarea);
  return {
    text,
    raw: raw.replace(/^\s+|\s+$/gu, ''),
    ta,
    box,
    boxRadius: parseFloat(getComputedStyle(card).borderTopLeftRadius) || 12,
    scrollTop: textarea.scrollTop,
    pad: {
      l: parseFloat(cs.paddingLeft) || 0,
      r: parseFloat(cs.paddingRight) || 0,
      t: parseFloat(cs.paddingTop) || 0,
      b: parseFloat(cs.paddingBottom) || 0,
    },
    font: cs.font,
    letterSpacing: cs.letterSpacing,
    color: cs.color,
  };
}

/**
 * 输入框真的清空的那一次提交（同一帧、绘制之前）调用：把字原样留在原位，等消息来认领。
 */
export function launchFlight(snap: FlightSnapshot) {
  const { ta, box, pad } = snap;
  const layer = document.createElement('div');
  layer.setAttribute('aria-hidden', 'true');
  layer.dataset.sendFlight = '';
  Object.assign(layer.style, {
    position: 'fixed',
    inset: '0',
    pointerEvents: 'none',
    zIndex: '60',
    contain: 'strict',
  });

  const bg = document.createElement('div');
  Object.assign(bg.style, { position: 'absolute', inset: '0', opacity: '0' });

  const ghost = document.createElement('div');
  ghost.textContent = snap.raw;
  Object.assign(ghost.style, {
    position: 'absolute',
    left: '0',
    top: '0',
    width: `${ta.width - pad.l - pad.r}px`,
    maxHeight: `${Math.max(0, ta.height - pad.t - pad.b) + snap.scrollTop}px`,
    overflow: 'hidden',
    clipPath: snap.scrollTop ? `inset(${snap.scrollTop}px 0 0 0)` : '',
    transform: `translate(${ta.left + pad.l}px, ${ta.top + pad.t - snap.scrollTop}px)`,
    font: snap.font,
    letterSpacing: snap.letterSpacing,
    color: snap.color,
    whiteSpace: 'pre-wrap',
    overflowWrap: 'break-word',
    willChange: 'transform, opacity',
  });

  layer.append(bg, ghost);
  document.body.appendChild(layer);
  const glyph = firstGlyph(ghost) ?? { x: ta.left + pad.l, y: ta.top + pad.t };

  const launch: Launch = {
    text: snap.text,
    at: performance.now(),
    layer,
    bg,
    ghost,
    ghostBase: ghost.style.transform,
    from: {
      left: box.left,
      top: box.top,
      right: box.right,
      bottom: box.bottom,
      radius: snap.boxRadius,
    },
    glyph,
    claimed: false,
    expire: 0,
  };
  launch.expire = window.setTimeout(() => fadeOut(launch), CLAIM_MS);
  launches.push(launch);
  // 等消息进列表的这几十毫秒里，字先轻轻上浮：按下发送的那一帧就有回应，不会像卡住
  requestAnimationFrame(() => {
    if (launch.claimed) return;
    ghost.style.transition = `transform 180ms cubic-bezier(0.16, 1, 0.3, 1)`;
    ghost.style.transform = `translate(0px, ${LIFT}px) ${launch.ghostBase}`;
  });
}

/** 渲染时判断：这条自己的消息是不是有替身在等它（有就不播普通入场动画）。 */
export function hasPendingFlight(body: string): boolean {
  const text = body.trim();
  const now = performance.now();
  return launches.some((l) => !l.claimed && l.text === text && now - l.at < CLAIM_MS);
}

/** 自己刚发的那条消息挂载时调用：有同正文的替身就认领。 */
export function claimFlight(body: string): Launch | null {
  const text = body.trim();
  const now = performance.now();
  for (let i = launches.length - 1; i >= 0; i--) {
    const l = launches[i]!;
    if (!l.claimed && l.text === text && now - l.at < CLAIM_MS) {
      l.claimed = true;
      launches.splice(i, 1);
      window.clearTimeout(l.expire);
      return l;
    }
  }
  return null;
}

function scrollParent(el: HTMLElement): HTMLElement | null {
  for (let node = el.parentElement; node; node = node.parentElement) {
    const oy = getComputedStyle(node).overflowY;
    if ((oy === 'auto' || oy === 'scroll') && node.scrollHeight > node.clientHeight) return node;
  }
  return null;
}

/**
 * 气泡最终会停在哪：发送后列表正被弹簧滚到底（MessageFeed → glideScroll），
 * 所以落点 = 现在的位置再往上挪「还没滚完的距离」。直接飞向终点，不会先跟着
 * 还在屏幕外的气泡往下掉一截再折回来。
 */
function finalRect(bubble: HTMLElement, scroller: HTMLElement | null): DOMRect {
  const r = bubble.getBoundingClientRect();
  if (!scroller) return r;
  const rest = Math.max(0, scroller.scrollHeight - scroller.clientHeight - scroller.scrollTop);
  return new DOMRect(r.left, r.top - rest, r.width, r.height);
}

function canvasColor(): string {
  for (const el of [document.getElementById('app-scroll'), document.body]) {
    if (!el) continue;
    const c = getComputedStyle(el).backgroundColor;
    if (c && c !== 'transparent' && !/rgba\(.*,\s*0\)$/u.test(c)) return c;
  }
  return 'transparent';
}

/**
 * 落地：bubble 是最终的气泡（调用方已设 visibility:hidden），head 是气泡里的名字行。
 * 每帧重新量 bubble 的位置，所以列表在飞行中让位、滚动也能准确落到它身上。
 */
export function landFlight(
  launch: Launch,
  bubble: HTMLElement,
  head: HTMLElement | null,
  /** 跟着气泡一起到位的伙伴（头像）：原位从 .8 长到 1，不让它比气泡先到 */
  companion?: HTMLElement | null,
) {
  const cs = getComputedStyle(bubble);
  const radius = parseFloat(cs.borderTopLeftRadius) || 12;
  const start = bubble.getBoundingClientRect();
  const glyph = firstGlyph(bubble, head);
  const off = glyph
    ? { x: glyph.x - start.left, y: glyph.y - start.top }
    : { x: parseFloat(cs.paddingLeft) || 0, y: parseFloat(cs.paddingTop) || 0 };

  // 气泡底色：半透明的 accent-soft 先垫一层页面底色，飞过别的消息时不发灰
  const color = cs.backgroundColor;
  Object.assign(launch.bg.style, {
    backgroundColor: canvasColor(),
    backgroundImage: `linear-gradient(${color}, ${color})`,
    willChange: 'clip-path, opacity',
  });

  // 气泡的真实排版（含名字行），只平移；底色交给 bg 层
  const clone = bubble.cloneNode(true) as HTMLElement;
  clone.removeAttribute('id');
  Object.assign(clone.style, {
    position: 'absolute',
    left: '0',
    top: '0',
    margin: '0',
    width: `${start.width}px`,
    height: `${start.height}px`,
    visibility: 'visible',
    background: 'transparent',
    boxShadow: 'none',
    opacity: '0',
    willChange: 'transform, opacity',
  });
  launch.layer.appendChild(clone);

  const scroller = scrollParent(bubble);
  let chaseReal = false;
  let settleFrames = 0;
  const vw = () => document.documentElement.clientWidth;
  const vh = () => document.documentElement.clientHeight;
  const { from } = launch;
  // 接住上浮到一半的字：从它此刻真实的位置起飞，不跳回原位
  const lifted = new DOMMatrix(getComputedStyle(launch.ghost).transform);
  const base = new DOMMatrix(launch.ghostBase);
  const liftY = lifted.m42 - base.m42;
  launch.ghost.style.transition = 'none';
  launch.ghostBase = `translate(0px, ${liftY}px) ${launch.ghostBase}`;
  const g0 = { x: launch.glyph.x, y: launch.glyph.y + liftY };
  let alive = true;
  // 落点每帧重新量，但先过一道低通：飞行途中上方插进别的消息、列表被推动时，
  // 落点平滑地挪过去，替身不会一帧跳几百像素；落定前等它追上真实位置
  let target: DOMRect | null = null;
  const follow = (r: DOMRect) => {
    if (!target) target = r;
    else {
      const k = 0.45;
      target = new DOMRect(
        target.left + (r.left - target.left) * k,
        target.top + (r.top - target.top) * k,
        r.width,
        r.height,
      );
    }
    return target;
  };
  const finish = () => {
    if (!alive) return;
    alive = false;
    bubble.style.visibility = '';
    if (companion) {
      companion.style.opacity = '';
      companion.style.transform = '';
    }
    launch.layer.remove();
  };
  const paint = (p: number) => {
    if (!alive) return;
    if (!bubble.isConnected) {
      finish();
      return;
    }
    // 弹簧走完后改追真实位置（滚动被人打断时，替身也会落回气泡真正所在的地方）
    const r = follow(chaseReal ? bubble.getBoundingClientRect() : finalRect(bubble, scroller));
    const t = lerp(from.top, r.top, p);
    const l = lerp(from.left, r.left, p);
    const b = lerp(from.bottom, r.bottom, p);
    const rt = lerp(from.right, r.right, p);
    const rad = lerp(from.radius, radius, p);
    launch.bg.style.clipPath = `inset(${t}px ${vw() - rt}px ${vh() - b}px ${l}px round ${rad}px)`;
    launch.bg.style.opacity = String(clamp01(p * 3));
    // 第一个字：从输入框里的位置平移到气泡里的位置
    const gx = r.left + off.x;
    const gy = r.top + off.y;
    launch.ghost.style.transform = `translate(${(gx - g0.x) * p}px, ${(gy - g0.y) * p}px) ${launch.ghostBase}`;
    launch.ghost.style.opacity = String(1 - clamp01(p * 3));
    clone.style.transform = `translate(${r.left + (g0.x - gx) * (1 - p)}px, ${r.top + (g0.y - gy) * (1 - p)}px)`;
    clone.style.opacity = String(clamp01(p * 3 - 0.3));
    if (companion) {
      companion.style.opacity = String(clamp01(p * 2 - 0.4));
      companion.style.transform = `scale(${lerp(0.8, 1, p)})`;
    }
  };
  runSpring(paint, settle);

  function settle() {
    if (!alive) return;
    const real = bubble.isConnected ? bubble.getBoundingClientRect() : null;
    if (
      !real ||
      !target ||
      (Math.abs(real.top - target.top) < 0.5 && Math.abs(real.left - target.left) < 0.5)
    ) {
      finish();
      return;
    }
    // 弹簧已到终点、落点还在追：保持 p = 1 再跟几帧（最多约半秒）
    chaseReal = true;
    if (++settleFrames > 30) {
      finish();
      return;
    }
    paint(1);
    requestAnimationFrame(settle);
  }
}

/**
 * 发送后列表让位：把滚动位置用弹簧推到底（目标每帧重算，内容在推的过程中长高也能贴住）。
 * 人一碰滚轮或触屏就停下，交还给人。返回取消函数。
 */
export function glideScroll(el: HTMLElement, onEnd: () => void): () => void {
  const from = el.scrollTop;
  let stopped = false;
  const stop = () => {
    if (stopped) return;
    stopped = true;
    cancel();
    el.removeEventListener('wheel', stop);
    el.removeEventListener('touchstart', stop);
    onEnd();
  };
  el.addEventListener('wheel', stop, { passive: true });
  el.addEventListener('touchstart', stop, { passive: true });
  const cancel = runSpring(
    (p) => {
      const to = el.scrollHeight - el.clientHeight;
      el.scrollTop = from + (to - from) * p;
    },
    () => {
      el.scrollTop = el.scrollHeight - el.clientHeight;
      stop();
    },
    YIELD,
  );
  return stop;
}
