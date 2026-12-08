import {
  buildSteps,
  matchMorph,
  type BuildStep,
  type MorphElementInfo,
  type MotionDir,
  type SlideAnim,
  type SlideTransition,
  type TimedAnim,
} from '@srh/shared';
import { pmPlainText, type PmNode } from './model/richtext';
import type { ElementType, Fill, SlideElement, SlideModel } from './model/types';

/**
 * 导出 PPTX 的后处理：pptxgenjs 不支持切换、动画和渐变，这里直接改它生成的 ppt/slides/slideN.xml。
 *
 *   - 切换：在 </p:clrMapOvr> 之后插入 <p:transition>（CT_Slide 顺序：cSld、clrMapOvr、transition、timing、extLst）。
 *     一律包在 mc:AlternateContent 里：Choice 带 p14:dur（精确时长）以及 p14:flip / p159:morph，
 *     Fallback 是只认 2007 规范的阅读器（Keynote、旧版 WPS）能播的同类效果或淡入。
 *   - 平滑（morph）：PowerPoint 按名字配对以 "!!" 开头的对象。前后两页 matchMorph 配上的元素起同一个名字 !!m<k>，
 *     连续多页平滑时沿用上一页的名字（一条链一个名字）。
 *   - 动画：<p:timing> 用 PowerPoint 自己写的结构（tmRoot > mainSeq > 每次单击一个 par > 按「之后」分组的 par > 效果 par），
 *     步骤和时间直接取 buildSteps 的结果（与编辑器放映一致）。按段落的目标用 txEl/pRg，并写 bldLst/bldP build="p"。
 *   - 渐变：背景（slide.bg）和文本 / 形状的填充（el.fill）改成 <a:gradFill>。
 *
 * 形状对应：pptxgenjs 按 addText / addShape / addImage / addTable 的调用顺序把对象写进 spTree，每个调用一个顶层对象，
 * 所以 spTree 顶层对象与 buildPptx 记下的「实际导出的元素」按顺序一一对应（数量对不上时这一页只做切换和背景）。
 * pptxgenjs 的表格 id 是「表格序号 × 页码 + 1」，会和别的形状撞号，所以顶层对象的 cNvPr id 统一重排成 2、3、4…
 *
 * 纯字符串处理（不依赖 DOM），transformSlideXml 可以直接测；injectMotion 是 JSZip 的薄包装。
 */

// ---------------------------------------------------------------- 输入

/** spTree 顶层的一个导出对象（与 buildPptx 的导出顺序一致） */
export interface MotionObject {
  /** 元素 id */
  id: string;
  type: ElementType;
  /** 文本 / 形状的填充（只处理渐变） */
  fill?: Fill | null;
  /** 第 p 段对应的 a:p 下标范围 [起, 止]（含两端）；不给或对不上时扫描 txBody */
  paras?: Array<[number, number]> | null;
  /** 导出时改用的名字（平滑切换的 !!m<k>） */
  rename?: string;
}

export interface MotionSlide {
  transition: SlideTransition | null;
  anims: readonly SlideAnim[];
  bg: Fill | null;
  objects: MotionObject[];
}

// ---------------------------------------------------------------- 常量与小工具

const PPTX_MIME = 'application/vnd.openxmlformats-officedocument.presentationml.presentation';
const NS_MC = 'http://schemas.openxmlformats.org/markup-compatibility/2006';
const NS_P14 = 'http://schemas.microsoft.com/office/powerpoint/2010/main';
const NS_P159 = 'http://schemas.microsoft.com/office/powerpoint/2015/09/main';

/** 秒 → 毫秒（时长至少 1） */
const durMs = (sec: number) => Math.max(1, Math.round(sec * 1000));
/** 秒 → 毫秒（延迟可以是 0） */
const delayMs = (sec: number) => Math.max(0, Math.round(sec * 1000));

const escAttr = (s: string) =>
  s.replace(/&/gu, '&amp;').replace(/</gu, '&lt;').replace(/>/gu, '&gt;').replace(/"/gu, '&quot;');

/** 开始 / 结束 / 自闭合标签；属性值里的引号整体跳过 */
const TAG_SRC = String.raw`<(\/?)([A-Za-z_][\w.:-]*)((?:[^>"']|"[^"]*"|'[^']*')*?)(\/?)>`;

interface XmlEl {
  name: string;
  start: number;
  end: number;
}

/** start 处元素的结束位置（自闭合或配对的结束标签之后） */
function elementEnd(xml: string, start: number): number {
  const re = new RegExp(TAG_SRC, 'gu');
  re.lastIndex = start;
  let depth = 0;
  for (let m = re.exec(xml); m; m = re.exec(xml)) {
    if (m[1] === '/') {
      depth -= 1;
      if (depth <= 0) return m.index + m[0].length;
    } else if (m[4] === '/') {
      if (depth === 0) return m.index + m[0].length;
    } else depth += 1;
  }
  return -1;
}

/** 开始标签结束（> 之后）的位置；自闭合元素返回 -1 */
function openTagEnd(xml: string, el: XmlEl): number {
  const re = new RegExp(TAG_SRC, 'gy');
  re.lastIndex = el.start;
  const m = re.exec(xml);
  if (!m || m[4] === '/') return -1;
  return m.index + m[0].length;
}

/** [from, to) 里第一个名为 name 的元素 */
function findEl(xml: string, name: string, from = 0, to = xml.length): XmlEl | null {
  const re = new RegExp(`<${name.replace(/\./gu, '\\.')}(?=[\\s/>])`, 'gu');
  re.lastIndex = from;
  const m = re.exec(xml);
  if (!m || m.index >= to) return null;
  const end = elementEnd(xml, m.index);
  if (end < 0 || end > to) return null;
  return { name, start: m.index, end };
}

/** 元素的直接子元素 */
function childElements(xml: string, parent: XmlEl): XmlEl[] {
  const from = openTagEnd(xml, parent);
  if (from < 0) return [];
  const out: XmlEl[] = [];
  const re = new RegExp(TAG_SRC, 'gu');
  re.lastIndex = from;
  let depth = 0;
  let cur: { name: string; start: number } | null = null;
  for (let m = re.exec(xml); m && m.index < parent.end; m = re.exec(xml)) {
    const name = m[2]!;
    if (m[1] === '/') {
      depth -= 1;
      if (depth < 0) break;
      if (depth === 0 && cur) {
        out.push({ name: cur.name, start: cur.start, end: m.index + m[0].length });
        cur = null;
      }
    } else if (m[4] === '/') {
      if (depth === 0) out.push({ name, start: m.index, end: m.index + m[0].length });
    } else {
      if (depth === 0) cur = { name, start: m.index };
      depth += 1;
    }
  }
  return out;
}

const splice = (xml: string, el: { start: number; end: number }, rep: string) =>
  xml.slice(0, el.start) + rep + xml.slice(el.end);

// ---------------------------------------------------------------- 渐变

/** '#RGB' / '#RRGGBB' / '#RRGGBBAA' → <a:srgbClr>（带透明度） */
function srgbXml(color: string): string {
  const s = color.trim().replace(/^#/u, '');
  let rgb = '000000';
  let alpha: number | null = null;
  if (/^[0-9a-f]{3}$/iu.test(s)) rgb = s.replace(/./gu, (c) => c + c);
  else if (/^[0-9a-f]{6}$/iu.test(s)) rgb = s;
  else if (/^[0-9a-f]{8}$/iu.test(s)) {
    rgb = s.slice(0, 6);
    alpha = Number.parseInt(s.slice(6), 16) / 255;
  }
  rgb = rgb.toUpperCase();
  return alpha !== null && alpha < 1
    ? `<a:srgbClr val="${rgb}"><a:alpha val="${Math.round(alpha * 100000)}"/></a:srgbClr>`
    : `<a:srgbClr val="${rgb}"/>`;
}

/** 线性渐变：angle 与 OOXML 一致（0 = 从左到右，顺时针） */
export function gradFillXml(fill: {
  angle: number;
  stops: Array<{ pos: number; color: string }>;
}): string {
  const stops = [...fill.stops].filter((s) => Number.isFinite(s.pos)).sort((a, b) => a.pos - b.pos);
  if (!stops.length) stops.push({ pos: 0, color: '#FFFFFF' });
  // gsLst 至少两个色标
  if (stops.length === 1) stops.push({ pos: 1, color: stops[0]!.color });
  const gs = stops
    .map((s) => {
      const pos = Math.round(Math.min(1, Math.max(0, s.pos)) * 100000);
      return `<a:gs pos="${pos}">${srgbXml(s.color)}</a:gs>`;
    })
    .join('');
  const deg = Number.isFinite(fill.angle) ? ((fill.angle % 360) + 360) % 360 : 0;
  const ang = Math.round(deg * 60000) % 21600000;
  return `<a:gradFill rotWithShape="1"><a:gsLst>${gs}</a:gsLst><a:lin ang="${ang}" scaled="0"/></a:gradFill>`;
}

function setBackgroundGradient(xml: string, fill: Extract<Fill, { type: 'gradient' }>): string {
  const node = `<p:bg><p:bgPr>${gradFillXml(fill)}<a:effectLst/></p:bgPr></p:bg>`;
  const bg = findEl(xml, 'p:bg');
  if (bg) return splice(xml, bg, node);
  const cSld = findEl(xml, 'p:cSld');
  if (!cSld) return xml;
  const at = openTagEnd(xml, cSld);
  return at < 0 ? xml : xml.slice(0, at) + node + xml.slice(at);
}

const FILL_TAGS = new Set([
  'a:noFill',
  'a:solidFill',
  'a:gradFill',
  'a:blipFill',
  'a:pattFill',
  'a:grpFill',
]);

/** 只换 p:spPr 的直接子填充（a:ln 里的线条颜色不动） */
function setShapeGradient(chunk: string, fill: Extract<Fill, { type: 'gradient' }>): string {
  const spPr = findEl(chunk, 'p:spPr');
  if (!spPr) return chunk;
  const kids = childElements(chunk, spPr);
  const grad = gradFillXml(fill);
  const old = kids.find((k) => FILL_TAGS.has(k.name));
  if (old) return splice(chunk, old, grad);
  // 没有填充：插在几何之后（顺序 xfrm、geometry、fill、ln …）
  const after =
    kids.find((k) => k.name === 'a:prstGeom' || k.name === 'a:custGeom') ??
    kids.find((k) => k.name === 'a:xfrm');
  const at = after ? after.end : openTagEnd(chunk, spPr);
  return at < 0 ? chunk : chunk.slice(0, at) + grad + chunk.slice(at);
}

// ---------------------------------------------------------------- 段落

/**
 * 文本框 PM JSON → 每个「段落」（与 slideTopBlocks 一致：顶层段落、顶层列表项各算一段，空段落不算）
 * 对应的 a:p 下标范围。与 exportPptx 的 pmToRuns 同构：每个 paragraph 节点输出一个 a:p。
 * 出现 pmToRuns 不输出的块（或空列表项）时返回 null，交给 txBody 扫描。
 */
export function paraRanges(doc: PmNode): Array<[number, number]> | null {
  const out: Array<[number, number]> = [];
  let i = 0;
  const countItem = (item: PmNode): number => {
    let n = 0;
    for (const c of item.content ?? []) {
      if (c.type === 'paragraph') n += 1;
      else if (c.type === 'bulletList' || c.type === 'orderedList')
        for (const sub of c.content ?? []) n += countItem(sub);
    }
    return n;
  };
  for (const b of doc.content ?? []) {
    if (b.type === 'paragraph') {
      if ((b.content ?? []).length) out.push([i, i]);
      i += 1;
    } else if (b.type === 'bulletList' || b.type === 'orderedList') {
      for (const item of b.content ?? []) {
        const n = countItem(item);
        if (n === 0) return null;
        out.push([i, i + n - 1]);
        i += n;
      }
    } else return null;
  }
  return out;
}

/**
 * 形状 txBody 里每段的 a:p 范围：没有文字的 a:p 跳过；lvl 为空或 0 的有字 a:p 开始新的一段，
 * 一段一直到下一段开始之前（嵌套列表项跟着父项）。given 合法时直接用。
 */
function paraGroups(
  chunk: string,
  given?: Array<[number, number]> | null,
): Array<[number, number]> {
  const body = findEl(chunk, 'p:txBody');
  if (!body) return [];
  const ps = childElements(chunk, body).filter((k) => k.name === 'a:p');
  if (given && given.length && given.every(([a, b]) => a >= 0 && a <= b && b < ps.length))
    return given.map(([a, b]) => [a, b]);
  const groups: Array<[number, number]> = [];
  let cur: [number, number] | null = null;
  ps.forEach((p, i) => {
    const s = chunk.slice(p.start, p.end);
    if (!/<a:t(?:\s[^>]*)?>[^<]+<\/a:t>/u.test(s)) return;
    const lvl = Number(/<a:pPr\b[^>]*?\slvl="(\d+)"/u.exec(s)?.[1] ?? 0);
    if (lvl === 0 || !cur) {
      cur = [i, i];
      groups.push(cur);
    } else cur[1] = i;
  });
  return groups;
}

// ---------------------------------------------------------------- 切换

const SIDE: Record<MotionDir, string> = { left: 'l', right: 'r', up: 'u', down: 'd' };

/**
 * <p:transition>（包在 mc:AlternateContent 里）。方向：OOXML 的 dir 是画面移动的方向，
 * 与我们的约定相同（left = 往左移、新页从右边进来），所以直接 left→l、up→u。
 */
export function transitionXml(t: SlideTransition): string {
  if (t.type === 'none') return '';
  const ms = durMs(t.dur);
  // 2007 规范只有三档：fast 0.5s、med 0.75s、slow 1s
  const spd = ms < 625 ? 'fast' : ms < 875 ? 'med' : 'slow';
  const dir = t.dir ? ` dir="${SIDE[t.dir]}"` : '';
  let ns = ` xmlns:p14="${NS_P14}"`;
  let requires = 'p14';
  let choice: string;
  let fallback: string;
  switch (t.type) {
    case 'push':
      choice = fallback = `<p:push${dir}/>`;
      break;
    case 'wipe':
      choice = fallback = `<p:wipe${dir}/>`;
      break;
    case 'cover':
      choice = fallback = `<p:cover${dir}/>`;
      break;
    case 'zoom':
      choice = fallback = '<p:zoom/>';
      break;
    case 'flip':
      // p14:flip 只有左右
      choice = `<p14:flip${t.dir === 'left' || t.dir === 'right' ? dir : ''}/>`;
      fallback = '<p:fade/>';
      break;
    case 'morph':
      ns += ` xmlns:p159="${NS_P159}"`;
      requires = 'p159';
      choice = '<p159:morph option="byObject"/>';
      fallback = '<p:fade/>';
      break;
    default:
      // fade；blur 没有对应的规范效果，用淡入（dissolve 是随机方块，观感差得远）
      choice = fallback = '<p:fade/>';
  }
  return (
    `<mc:AlternateContent xmlns:mc="${NS_MC}">` +
    `<mc:Choice${ns} Requires="${requires}"><p:transition spd="${spd}" p14:dur="${ms}">${choice}</p:transition></mc:Choice>` +
    `<mc:Fallback><p:transition spd="${spd}">${fallback}</p:transition></mc:Fallback>` +
    '</mc:AlternateContent>'
  );
}

// ---------------------------------------------------------------- 动画

interface ShapeRef {
  spid: number;
  /** p:sp / p:pic / p:graphicFrame … */
  tag: string;
  paras: Array<[number, number]>;
}

/** cTn id 计数器（每页从 1 开始，按文档顺序递增） */
interface Ctx {
  n: number;
}
const nextId = (c: Ctx) => {
  c.n += 1;
  return c.n;
};

type TavValue = string | number;
const tavVal = (v: TavValue) =>
  typeof v === 'number' ? `<p:fltVal val="${v}"/>` : `<p:strVal val="${escAttr(v)}"/>`;

const tgtEl = (tgt: string) => `<p:tgtEl>${tgt}</p:tgtEl>`;
const attrs = (name: string) => `<p:attrNameLst><p:attrName>${name}</p:attrName></p:attrNameLst>`;
const startAt = (ms: number) => `<p:stCondLst><p:cond delay="${ms}"/></p:stCondLst>`;

/** 设置 style.visibility（进入前显示、退出后隐藏） */
function bSet(c: Ctx, tgt: string, val: 'visible' | 'hidden', delay = 0): string {
  const id = nextId(c);
  return (
    `<p:set><p:cBhvr><p:cTn id="${id}" dur="1" fill="hold">${startAt(delay)}</p:cTn>` +
    `${tgtEl(tgt)}${attrs('style.visibility')}</p:cBhvr><p:to><p:strVal val="${val}"/></p:to></p:set>`
  );
}

/** 滤镜过渡（fade、wipe(dir) …） */
function bFilter(
  c: Ctx,
  tgt: string,
  transition: 'in' | 'out',
  filter: string,
  dur: number,
): string {
  const id = nextId(c);
  return (
    `<p:animEffect transition="${transition}" filter="${filter}">` +
    `<p:cBhvr><p:cTn id="${id}" dur="${dur}"/>${tgtEl(tgt)}</p:cBhvr></p:animEffect>`
  );
}

/** 属性插值（ppt_x / ppt_y / ppt_w / ppt_h / style.rotation） */
function bAnim(
  c: Ctx,
  tgt: string,
  attr: string,
  from: TavValue,
  to: TavValue,
  dur: number,
  additive = false,
): string {
  const id = nextId(c);
  return (
    `<p:anim calcmode="lin" valueType="num"><p:cBhvr${additive ? ' additive="base"' : ''}>` +
    `<p:cTn id="${id}" dur="${dur}" fill="hold"/>${tgtEl(tgt)}${attrs(attr)}</p:cBhvr>` +
    `<p:tavLst><p:tav tm="0"><p:val>${tavVal(from)}</p:val></p:tav>` +
    `<p:tav tm="100000"><p:val>${tavVal(to)}</p:val></p:tav></p:tavLst></p:anim>`
  );
}

/** 缩放（百分比；autoRev 时 dur 是单程） */
function bScale(c: Ctx, tgt: string, pct: number, dur: number, autoRev: boolean): string {
  const id = nextId(c);
  const v = Math.round(pct * 1000);
  return (
    `<p:animScale><p:cBhvr><p:cTn id="${id}" dur="${dur}"${autoRev ? ' autoRev="1"' : ''} fill="hold"/>` +
    `${tgtEl(tgt)}</p:cBhvr><p:by x="${v}" y="${v}"/></p:animScale>`
  );
}

/** 旋转（度，顺时针为正） */
function bRot(c: Ctx, tgt: string, deg: number, dur: number, delay = 0): string {
  const id = nextId(c);
  const cTn = delay
    ? `<p:cTn id="${id}" dur="${dur}" fill="hold">${startAt(delay)}</p:cTn>`
    : `<p:cTn id="${id}" dur="${dur}" fill="hold"/>`;
  return `<p:animRot by="${Math.round(deg * 60000)}"><p:cBhvr>${cTn}${tgtEl(tgt)}${attrs('r')}</p:cBhvr></p:animRot>`;
}

/** 闪烁：style.visibility 离散切换两次，最后停在可见 */
function bBlink(c: Ctx, tgt: string, dur: number): string {
  const id = nextId(c);
  const tav = (tm: number, v: string) =>
    `<p:tav tm="${tm}"><p:val><p:strVal val="${v}"/></p:val></p:tav>`;
  return (
    `<p:anim calcmode="discrete" valueType="str"><p:cBhvr><p:cTn id="${id}" dur="${dur}" fill="hold"/>` +
    `${tgtEl(tgt)}${attrs('style.visibility')}</p:cBhvr><p:tavLst>` +
    `${tav(0, 'hidden')}${tav(25000, 'visible')}${tav(50000, 'hidden')}${tav(75000, 'visible')}` +
    '</p:tavLst></p:anim>'
  );
}

interface Preset {
  id: number;
  cls: 'entr' | 'emph' | 'exit';
  sub: number;
  body: (c: Ctx, tgt: string) => string;
}

/** 进入：从哪边来（PowerPoint presetSubtype：上 1、右 2、下 4、左 8）；dir 是移动方向 */
const SUB_FROM: Record<MotionDir, number> = { up: 4, down: 1, left: 2, right: 8 };
/** 退出：往哪边去 */
const SUB_TO: Record<MotionDir, number> = { up: 1, down: 4, left: 8, right: 2 };
const OPPOSITE: Record<MotionDir, MotionDir> = {
  up: 'down',
  down: 'up',
  left: 'right',
  right: 'left',
};
/** 飞入的起点（屏幕外） */
const OFF_FROM: Record<MotionDir, ['ppt_x' | 'ppt_y', string]> = {
  up: ['ppt_y', '1+#ppt_h/2'],
  down: ['ppt_y', '0-#ppt_h/2'],
  left: ['ppt_x', '1+#ppt_w/2'],
  right: ['ppt_x', '0-#ppt_w/2'],
};
/** 飞出的终点（屏幕外） */
const OFF_TO: Record<MotionDir, ['ppt_x' | 'ppt_y', string]> = {
  up: ['ppt_y', '0-#ppt_h/2'],
  down: ['ppt_y', '1+#ppt_h/2'],
  left: ['ppt_x', '0-#ppt_w/2'],
  right: ['ppt_x', '1+#ppt_w/2'],
};

/** 没写方向时的默认（与编辑器 ui/animations 的 defaultDir 一致）：进入往上（从下方来），退出往下 */
const DEFAULT_FLY_IN: MotionDir = 'up';
const DEFAULT_FLY_OUT: MotionDir = 'down';
const DEFAULT_WIPE_IN: MotionDir = 'up';
const DEFAULT_WIPE_OUT: MotionDir = 'down';

function entrance(a: SlideAnim, d: number): Preset {
  const show = (c: Ctx, t: string) => bSet(c, t, 'visible');
  switch (a.effect) {
    case 'appear':
      return { id: 1, cls: 'entr', sub: 0, body: show };
    case 'fly':
    case 'drop': {
      // 坠落：总是从上方落下
      const dir: MotionDir = a.effect === 'drop' ? 'down' : (a.dir ?? DEFAULT_FLY_IN);
      const [attr, from] = OFF_FROM[dir];
      return {
        id: 2,
        cls: 'entr',
        sub: SUB_FROM[dir],
        body: (c, t) =>
          show(c, t) +
          bAnim(c, t, 'ppt_x', attr === 'ppt_x' ? from : '#ppt_x', '#ppt_x', d, true) +
          bAnim(c, t, 'ppt_y', attr === 'ppt_y' ? from : '#ppt_y', '#ppt_y', d, true),
      };
    }
    case 'rise':
      // 浮入：淡入 + 从下方 10% 处上移
      return {
        id: 42,
        cls: 'entr',
        sub: 0,
        body: (c, t) =>
          show(c, t) +
          bFilter(c, t, 'in', 'fade', d) +
          bAnim(c, t, 'ppt_x', '#ppt_x', '#ppt_x', d) +
          bAnim(c, t, 'ppt_y', '#ppt_y+.1', '#ppt_y', d),
      };
    case 'zoom':
    case 'pop':
      return {
        id: 53,
        cls: 'entr',
        sub: 16,
        body: (c, t) =>
          show(c, t) +
          bAnim(c, t, 'ppt_w', 0, '#ppt_w', d) +
          bAnim(c, t, 'ppt_h', 0, '#ppt_h', d) +
          bFilter(c, t, 'in', 'fade', d),
      };
    case 'wipe': {
      const dir = a.dir ?? DEFAULT_WIPE_IN;
      return {
        id: 22,
        cls: 'entr',
        sub: SUB_FROM[dir],
        body: (c, t) => show(c, t) + bFilter(c, t, 'in', `wipe(${dir})`, d),
      };
    }
    case 'spin-in':
      // 翻转式由远及近：放大 + 旋转 90°→0 + 淡入
      return {
        id: 31,
        cls: 'entr',
        sub: 0,
        body: (c, t) =>
          show(c, t) +
          bAnim(c, t, 'ppt_w', 0, '#ppt_w', d) +
          bAnim(c, t, 'ppt_h', 0, '#ppt_h', d) +
          bAnim(c, t, 'style.rotation', 90, 0, d) +
          bFilter(c, t, 'in', 'fade', d),
      };
    default:
      // fade；blur 没有对应效果，用淡入
      return {
        id: 10,
        cls: 'entr',
        sub: 0,
        body: (c, t) => show(c, t) + bFilter(c, t, 'in', 'fade', d),
      };
  }
}

function exit(a: SlideAnim, d: number): Preset {
  const hide = (c: Ctx, t: string) => bSet(c, t, 'hidden', Math.max(0, d - 1));
  switch (a.effect) {
    case 'sink':
      return {
        id: 42,
        cls: 'exit',
        sub: 0,
        body: (c, t) =>
          bFilter(c, t, 'out', 'fade', d) +
          bAnim(c, t, 'ppt_x', '#ppt_x', '#ppt_x', d) +
          bAnim(c, t, 'ppt_y', '#ppt_y', '#ppt_y+.1', d) +
          hide(c, t),
      };
    case 'fly': {
      const dir = a.dir ?? DEFAULT_FLY_OUT;
      const [attr, to] = OFF_TO[dir];
      return {
        id: 2,
        cls: 'exit',
        sub: SUB_TO[dir],
        body: (c, t) =>
          bAnim(c, t, 'ppt_x', '#ppt_x', attr === 'ppt_x' ? to : '#ppt_x', d, true) +
          bAnim(c, t, 'ppt_y', '#ppt_y', attr === 'ppt_y' ? to : '#ppt_y', d, true) +
          hide(c, t),
      };
    }
    case 'zoom':
      return {
        id: 53,
        cls: 'exit',
        sub: 16,
        body: (c, t) =>
          bAnim(c, t, 'ppt_w', '#ppt_w', 0, d) +
          bAnim(c, t, 'ppt_h', '#ppt_h', 0, d) +
          bFilter(c, t, 'out', 'fade', d) +
          hide(c, t),
      };
    case 'wipe': {
      // 退出的滤镜倒着播：擦除边沿往 dir 移动时，滤镜方向取反
      const dir = a.dir ?? DEFAULT_WIPE_OUT;
      return {
        id: 22,
        cls: 'exit',
        sub: SUB_FROM[dir],
        body: (c, t) => bFilter(c, t, 'out', `wipe(${OPPOSITE[dir]})`, d) + hide(c, t),
      };
    }
    default:
      // fade、blur
      return {
        id: 10,
        cls: 'exit',
        sub: 0,
        body: (c, t) => bFilter(c, t, 'out', 'fade', d) + hide(c, t),
      };
  }
}

/** 强调：播完回到原样（与编辑器放映一致），所以缩放用 autoRev */
function emphasis(a: SlideAnim, d: number): Preset {
  switch (a.effect) {
    case 'grow':
      return {
        id: 6,
        cls: 'emph',
        sub: 0,
        body: (c, t) => bScale(c, t, 150, Math.max(1, Math.round(d / 2)), true),
      };
    case 'spin':
      return { id: 8, cls: 'emph', sub: 0, body: (c, t) => bRot(c, t, 360, d) };
    case 'wobble': {
      // 跷跷板：+5° → -5° → 0°
      const q = Math.max(1, Math.round(d / 4));
      return {
        id: 32,
        cls: 'emph',
        sub: 0,
        body: (c, t) => bRot(c, t, 5, q) + bRot(c, t, -10, 2 * q, q) + bRot(c, t, 5, q, 3 * q),
      };
    }
    case 'flash':
      return { id: 35, cls: 'emph', sub: 0, body: (c, t) => bBlink(c, t, d) };
    default:
      // pulse
      return {
        id: 6,
        cls: 'emph',
        sub: 0,
        body: (c, t) => bScale(c, t, 110, Math.max(1, Math.round(d / 2)), true),
      };
  }
}

function presetOf(a: SlideAnim): Preset {
  const d = durMs(a.dur);
  return a.kind === 'in' ? entrance(a, d) : a.kind === 'out' ? exit(a, d) : emphasis(a, d);
}

type NodeType = 'clickEffect' | 'withEffect' | 'afterEffect';

function nodeTypeOf(step: BuildStep, it: TimedAnim, i: number): NodeType {
  if (i === 0) {
    if (!step.auto) return 'clickEffect';
    return it.anim.trigger === 'after' ? 'afterEffect' : 'withEffect';
  }
  // 按段落展开的后续段一律「同时」（buildSteps 已经算好错开的延迟）
  return it.anim.trigger === 'after' && (it.target.para === null || it.target.para === 0)
    ? 'afterEffect'
    : 'withEffect';
}

function targetXml(ref: ShapeRef, para: number | null): string {
  const r = para === null ? undefined : ref.paras[para];
  return r
    ? `<p:spTgt spid="${ref.spid}"><p:txEl><p:pRg st="${r[0]}" end="${r[1]}"/></p:txEl></p:spTgt>`
    : `<p:spTgt spid="${ref.spid}"/>`;
}

/** 一次单击（或进入页面自动播放）：按「之后」切成若干组，组内「同时」，组的开始 = 第一个效果的开始 - 它自己的延迟 */
function stepXml(
  c: Ctx,
  step: BuildStep,
  seqId: number,
  shapes: ReadonlyMap<string, ShapeRef>,
  grp: ReadonlyMap<SlideAnim, number>,
): string {
  const id = nextId(c);
  const cond = step.auto
    ? `<p:cond delay="indefinite"/><p:cond evt="onBegin" delay="0"><p:tn val="${seqId}"/></p:cond>`
    : '<p:cond delay="indefinite"/>';
  const groups: Array<{ start: number; items: Array<{ it: TimedAnim; node: NodeType }> }> = [];
  step.items.forEach((it, i) => {
    const node = nodeTypeOf(step, it, i);
    const last = groups[groups.length - 1];
    if (!last || node === 'afterEffect') {
      groups.push({
        start: i === 0 ? 0 : Math.max(0, it.start - it.anim.delay),
        items: [{ it, node }],
      });
    } else last.items.push({ it, node });
  });
  let inner = '';
  for (const g of groups) {
    const gid = nextId(c);
    let effects = '';
    for (const { it, node } of g.items) {
      const ref = shapes.get(it.target.el);
      if (!ref) continue;
      const p = presetOf(it.anim);
      const eid = nextId(c);
      const body = p.body(c, targetXml(ref, it.target.para));
      effects +=
        `<p:par><p:cTn id="${eid}" presetID="${p.id}" presetClass="${p.cls}" presetSubtype="${p.sub}" ` +
        `fill="hold" grpId="${grp.get(it.anim) ?? 0}" nodeType="${node}">` +
        `${startAt(delayMs(it.start - g.start))}<p:childTnLst>${body}</p:childTnLst></p:cTn></p:par>`;
    }
    inner += `<p:par><p:cTn id="${gid}" fill="hold">${startAt(delayMs(g.start))}<p:childTnLst>${effects}</p:childTnLst></p:cTn></p:par>`;
  }
  return `<p:par><p:cTn id="${id}" fill="hold"><p:stCondLst>${cond}</p:stCondLst><p:childTnLst>${inner}</p:childTnLst></p:cTn></p:par>`;
}

/** <p:timing>（没有可导出的动画时返回空串） */
function timingXml(anims: readonly SlideAnim[], shapes: ReadonlyMap<string, ShapeRef>): string {
  const usable = anims.filter((a) => shapes.has(a.el));
  if (!usable.length) return '';
  const steps = buildSteps(usable, (el) => shapes.get(el)?.paras.length ?? 0);
  // 每个动画一个 grpId（同一元素上依次 0、1、2…）；p:sp 写 bldP：按段落 build="p"，整体 animBg="1"（连同形状底色一起动）
  const grp = new Map<SlideAnim, number>();
  const perEl = new Map<string, number>();
  const bld: string[] = [];
  for (const a of usable) {
    const ref = shapes.get(a.el);
    if (!ref) continue;
    const g = perEl.get(a.el) ?? 0;
    perEl.set(a.el, g + 1);
    grp.set(a, g);
    if (ref.tag !== 'p:sp') continue;
    const byPara = a.by === 'para' && ref.paras.length > 1;
    bld.push(`<p:bldP spid="${ref.spid}" grpId="${g}"${byPara ? ' build="p"' : ' animBg="1"'}/>`);
  }
  const c: Ctx = { n: 0 };
  const rootId = nextId(c);
  const seqId = nextId(c);
  let clicks = '';
  for (const s of steps) clicks += stepXml(c, s, seqId, shapes, grp);
  const slideTgt = '<p:tgtEl><p:sldTgt/></p:tgtEl>';
  return (
    `<p:timing><p:tnLst><p:par><p:cTn id="${rootId}" dur="indefinite" restart="never" nodeType="tmRoot"><p:childTnLst>` +
    `<p:seq concurrent="1" nextAc="seek"><p:cTn id="${seqId}" dur="indefinite" nodeType="mainSeq"><p:childTnLst>${clicks}</p:childTnLst></p:cTn>` +
    `<p:prevCondLst><p:cond evt="onPrev" delay="0">${slideTgt}</p:cond></p:prevCondLst>` +
    `<p:nextCondLst><p:cond evt="onNext" delay="0">${slideTgt}</p:cond></p:nextCondLst></p:seq>` +
    '</p:childTnLst></p:cTn></p:par></p:tnLst>' +
    (bld.length ? `<p:bldLst>${bld.join('')}</p:bldLst>` : '') +
    '</p:timing>'
  );
}

// ---------------------------------------------------------------- 形状

const OBJECT_TAGS = new Set([
  'p:sp',
  'p:pic',
  'p:graphicFrame',
  'p:cxnSp',
  'p:grpSp',
  'p:contentPart',
]);

/** 重排 cNvPr id、改名、换渐变填充；数量对得上时返回 元素 id → 形状 */
function processShapes(
  xml: string,
  objects: readonly MotionObject[],
): { xml: string; shapes: Map<string, ShapeRef> | null } {
  const tree = findEl(xml, 'p:spTree');
  if (!tree) return { xml, shapes: null };
  const kids = childElements(xml, tree).filter((k) => OBJECT_TAGS.has(k.name));
  const mapped = kids.length === objects.length;
  const shapes = new Map<string, ShapeRef>();
  let next = 2;
  let out = '';
  let pos = 0;
  kids.forEach((k, i) => {
    let spid = 0;
    let chunk = xml
      .slice(k.start, k.end)
      .replace(/(<p:cNvPr\b[^>]*?\sid=")(\d+)(")/gu, (_m, a: string, _old: string, b: string) => {
        const id = next;
        next += 1;
        if (!spid) spid = id;
        return `${a}${id}${b}`;
      });
    const obj = mapped ? objects[i] : undefined;
    if (obj) {
      if (obj.rename) {
        const name = escAttr(obj.rename);
        chunk = chunk.replace(
          /(<p:cNvPr\b[^>]*?\sname=")([^"]*)(")/u,
          (_m, a: string, _n: string, b: string) => `${a}${name}${b}`,
        );
      }
      if (obj.fill?.type === 'gradient' && k.name === 'p:sp')
        chunk = setShapeGradient(chunk, obj.fill);
      shapes.set(obj.id, {
        spid,
        tag: k.name,
        paras: k.name === 'p:sp' ? paraGroups(chunk, obj.paras) : [],
      });
    }
    out += xml.slice(pos, k.start) + chunk;
    pos = k.end;
  });
  out += xml.slice(pos);
  return { xml: out, shapes: mapped ? shapes : null };
}

/** 去掉已有的切换 / 动画，在 clrMapOvr（没有时 cSld）之后插入新的 */
function insertMotion(xml: string, motion: string): string {
  const root = findEl(xml, 'p:sld');
  if (!root) return xml;
  let kids = childElements(xml, root);
  const stale = kids.filter(
    (k) =>
      k.name === 'p:transition' ||
      k.name === 'p:timing' ||
      (k.name === 'mc:AlternateContent' && xml.slice(k.start, k.end).includes('<p:transition')),
  );
  for (const k of [...stale].reverse()) xml = splice(xml, k, '');
  if (!motion) return xml;
  const r2 = findEl(xml, 'p:sld');
  if (!r2) return xml;
  kids = childElements(xml, r2);
  const after = kids.find((k) => k.name === 'p:clrMapOvr') ?? kids.find((k) => k.name === 'p:cSld');
  const at = after ? after.end : openTagEnd(xml, r2);
  return at < 0 ? xml : xml.slice(0, at) + motion + xml.slice(at);
}

/** 改一页 slideN.xml：背景渐变、形状（id / 名字 / 渐变）、切换、动画 */
export function transformSlideXml(xml: string, slide: MotionSlide): string {
  let out = xml;
  if (slide.bg?.type === 'gradient') out = setBackgroundGradient(out, slide.bg);
  const r = processShapes(out, slide.objects);
  out = r.xml;
  const transition = slide.transition ? transitionXml(slide.transition) : '';
  const timing = r.shapes ? timingXml(slide.anims, r.shapes) : '';
  return insertMotion(out, transition + timing);
}

// ---------------------------------------------------------------- 平滑命名

/**
 * 每页 元素 id → 导出名。平滑切换的页与上一页 matchMorph 配上的一对起同一个 !!m<k>；
 * 上一页的元素已经因为更早的平滑有名字时沿用，所以一条链上的元素名字一致、同一页内不重名。
 */
export function planMorphNames(
  slides: ReadonlyArray<{ morph: boolean; elements: readonly MorphElementInfo[] }>,
): Array<Map<string, string>> {
  const names = slides.map(() => new Map<string, string>());
  let k = 0;
  slides.forEach((s, i) => {
    const prev = slides[i - 1];
    const prevNames = names[i - 1];
    const cur = names[i];
    if (!s.morph || !prev || !prevNames || !cur) return;
    for (const [to, from] of matchMorph(prev.elements, s.elements)) {
      let n = prevNames.get(from);
      if (!n) {
        n = `!!m${k}`;
        k += 1;
        prevNames.set(from, n);
      }
      cur.set(to, n);
    }
  });
  return names;
}

function morphInfo(el: SlideElement): MorphElementInfo {
  const info: MorphElementInfo = { id: el.id, name: el.name, type: el.type };
  if (el.type === 'image') info.src = el.src;
  else if (el.type === 'text' || el.type === 'shape')
    info.text = pmPlainText(el.doc).replace(/\s+/gu, '');
  else if (el.type === 'table')
    info.text = el.cells
      .flat()
      .map((c) => c.text)
      .join('')
      .replace(/\s+/gu, '');
  return info;
}

// ---------------------------------------------------------------- 入口

/**
 * SlideModel → 每页的处理说明。exported[i] 是 buildPptx 实际写进第 i 页的元素 id（按顺序）；
 * 不给时假定 slide.elements 全部导出。
 */
export function motionSlides(
  slides: readonly SlideModel[],
  exported?: ReadonlyArray<readonly string[]>,
): MotionSlide[] {
  const lists = slides.map((s, i) => {
    const byId = new Map(s.elements.map((e) => [e.id, e] as const));
    const ids = exported?.[i] ?? s.elements.map((e) => e.id);
    // 找不到的 id 直接丢掉：数量对不上时 transformSlideXml 会跳过形状相关的处理
    return ids.map((id) => byId.get(id)).filter((e): e is SlideElement => !!e);
  });
  const names = planMorphNames(
    slides.map((s, i) => ({
      morph: s.transition?.type === 'morph',
      elements: (lists[i] ?? []).map(morphInfo),
    })),
  );
  return slides.map((s, i) => ({
    transition: s.transition,
    anims: s.anims,
    bg: s.bg,
    objects: (lists[i] ?? []).map((el): MotionObject => {
      const textLike = el.type === 'text' || el.type === 'shape';
      const rename = names[i]?.get(el.id);
      return {
        id: el.id,
        type: el.type,
        fill: textLike ? el.fill : null,
        paras: textLike ? paraRanges(el.doc) : null,
        ...(rename ? { rename } : {}),
      };
    }),
  }));
}

/** 改写 pptxgenjs 生成的 PPTX：加切换、动画、渐变。单页出错时保留那一页原样 */
export async function injectMotion(
  data: ArrayBuffer | Uint8Array,
  slides: readonly SlideModel[],
  exported?: ReadonlyArray<readonly string[]>,
): Promise<Blob> {
  const { default: JSZip } = await import('jszip');
  const zip = await JSZip.loadAsync(data);
  const specs = motionSlides(slides, exported);
  for (const [i, spec] of specs.entries()) {
    const path = `ppt/slides/slide${i + 1}.xml`;
    const file = zip.file(path);
    if (!file) continue;
    const xml = await file.async('string');
    try {
      zip.file(path, transformSlideXml(xml, spec));
    } catch (e) {
      console.warn(`[slides] 第 ${i + 1} 页的动画 / 渐变导出失败，保留原样`, e);
    }
  }
  return zip.generateAsync({ type: 'blob', mimeType: PPTX_MIME, compression: 'DEFLATE' });
}
